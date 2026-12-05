"""
Quên mật khẩu qua Telegram + bắt đổi mật khẩu ở lần đăng nhập kế tiếp.

Luồng (người dùng chốt 2026-11-11):
1. Trang đăng nhập → «Quên mật khẩu?» → nhập số điện thoại → `request_reset`.
   Màn hình báo rõ kết quả (đã gửi tới ai / chưa liên kết Telegram / không tìm thấy) — người dùng chốt
   2026-11-12, chấp nhận lộ việc số có tài khoản; giới hạn 5 lần / giờ / IP chặn dò hàng loạt.
2. Số khớp đúng MỘT tài khoản đăng nhập đang hoạt động, vào được web — kể cả technician đã được cấp
   quyền trên ma trận (`_can_use_web`) — (số trên tài khoản, hoặc trên hồ sơ nhân viên mà tài khoản
   trỏ tới qua `staff_profile`) và có Telegram (tài khoản hoặc hồ sơ) → bot gửi mật khẩu
   tạm, hiệu lực TEMP_MINUTES. Mật khẩu cũ VẪN dùng được: người khác bấm hộ không khóa được ai.
3. Đăng nhập bằng mật khẩu tạm (`TempPasswordBackend`) → mật khẩu tạm thành mật khẩu thật,
   bật must_change_password → modal đổi mật khẩu; đổi xong xóa tin Telegram chứa mật khẩu.
4. Tài khoản admin yêu cầu → báo thêm các admin khác đã liên kết Telegram.

Đây là ngoại lệ tự phục vụ duy nhất của luật «chỉ admin được đặt mật khẩu».
Mật khẩu không bao giờ ghi vào log (TelegramMessageLog / ActivityLog).
"""
import html
import logging
import re
import secrets
import threading
from datetime import timedelta

from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.db import DatabaseError, connection, transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

TEMP_MINUTES = 30
PHONE_DAILY_LIMIT = 3
PHONE_COOLDOWN_SECONDS = 120
PASSWORD_LENGTH = 8

# Cùng luật tab Mật khẩu của Công cụ kỹ thuật (frontend/src/pages/tools/passwordMath.js):
# đủ 4 nhóm, ký tự đặc biệt dễ gõ trên điện thoại (BASIC_SYMBOLS), bỏ ký tự dễ nhầm.
LOWER = 'abcdefghijkmnpqrstuvwxyz'      # bỏ l, o
UPPER = 'ABCDEFGHJKMNPQRSTUVWXYZ'       # bỏ I, L, O
DIGITS = '23456789'                     # bỏ 0, 1
SYMBOLS = '!@#$%&*?=+'
GROUPS = (LOWER, UPPER, DIGITS, SYMBOLS)

REASON_TEMP = 'temp'
REASON_ADMIN_SET = 'admin_set'

# Test đặt True để gửi Telegram ngay trong request.
RUN_INLINE = False

_tables_checked = {'ok': False, 'at': 0.0}


# ---------------------------------------------------------------- mật khẩu

def generate_password(length=PASSWORD_LENGTH):
    chars = [secrets.choice(group) for group in GROUPS]
    pool = ''.join(GROUPS)
    chars += [secrets.choice(pool) for _ in range(max(0, length - len(chars)))]
    secrets.SystemRandom().shuffle(chars)
    return ''.join(chars)


def strength_errors(password):
    """Luật mật khẩu tự đặt: ≥ 8 ký tự, có chữ thường, chữ hoa, chữ số, ký tự đặc biệt."""
    password = password or ''
    errors = []
    if len(password) < PASSWORD_LENGTH:
        errors.append(f'ít nhất {PASSWORD_LENGTH} ký tự')
    if not re.search(r'[a-z]', password):
        errors.append('chữ thường')
    if not re.search(r'[A-Z]', password):
        errors.append('chữ hoa')
    if not re.search(r'\d', password):
        errors.append('chữ số')
    if not re.search(r'[^A-Za-z0-9\s]', password):
        errors.append('ký tự đặc biệt')
    if re.search(r'\s', password):
        errors.append('không có dấu cách')
    return errors


def strength_message(password):
    errors = strength_errors(password)
    if not errors:
        return ''
    return 'Mật khẩu mới cần: ' + ', '.join(errors) + '.'


# ---------------------------------------------------------------- trạng thái

def tables_ready():
    import time
    now = time.monotonic()
    if _tables_checked['ok'] or now - _tables_checked['at'] < 60:
        return _tables_checked['ok']
    _tables_checked['at'] = now
    try:
        _tables_checked['ok'] = 'user_password_states' in set(connection.introspection.table_names())
    except Exception:
        return False
    return _tables_checked['ok']


def get_state(user):
    if not tables_ready() or not getattr(user, 'pk', None):
        return None
    from app.models import UserPasswordState
    try:
        return UserPasswordState.objects.filter(user_id=user.pk).first()
    except DatabaseError:
        return None


def must_change(user):
    state = get_state(user)
    return bool(state and state.must_change_password)


def require_change(user, reason=REASON_ADMIN_SET):
    """Bắt đổi mật khẩu ở lần đăng nhập tới (admin vừa đặt mật khẩu cho người khác)."""
    if not tables_ready() or not getattr(user, 'pk', None):
        return
    from app.models import UserPasswordState
    UserPasswordState.objects.update_or_create(
        user_id=user.pk,
        defaults={'must_change_password': True, 'must_change_reason': reason,
                  'temp_password': '', 'temp_expires_at': None},
    )


def after_password_changed(user):
    """Người dùng tự đổi mật khẩu xong: tắt cờ, hủy mật khẩu tạm, xóa tin Telegram chứa mật khẩu."""
    state = get_state(user)
    if state is None:
        return
    chat_id, message_id = state.temp_chat_id, state.temp_message_id
    state.must_change_password = False
    state.must_change_reason = ''
    state.temp_password = ''
    state.temp_expires_at = None
    state.temp_chat_id = None
    state.temp_message_id = None
    state.save()
    if chat_id and message_id:
        _delete_message(chat_id, message_id)


def consume_temp_password(user, raw_password):
    """
    Đúng mật khẩu tạm còn hạn → đặt làm mật khẩu thật, bật must_change. Trả True nếu dùng được.
    Gọi từ TempPasswordBackend (sau khi mật khẩu thường đã sai).
    """
    if not raw_password or not tables_ready():
        return False
    from app.models import UserPasswordState
    with transaction.atomic():
        state = UserPasswordState.objects.select_for_update().filter(user_id=user.pk).first()
        if not state or not state.temp_password or not state.temp_expires_at:
            return False
        if state.temp_expires_at <= timezone.now():
            return False
        if not check_password(raw_password, state.temp_password):
            return False
        user.set_password(raw_password)
        user.save(update_fields=['password'])
        state.temp_password = ''
        state.temp_expires_at = None
        state.must_change_password = True
        state.must_change_reason = REASON_TEMP
        state.save()
    _log_activity(user, 'Đăng nhập bằng mật khẩu tạm (Quên mật khẩu) — phải đổi mật khẩu mới.')
    return True


# ---------------------------------------------------------------- tìm tài khoản

def normalize_phone(raw):
    """Chỉ giữ chữ số; +84 / 84xxxxxxxxx → 0xxxxxxxxx. Trả '' nếu không giống số điện thoại."""
    digits = re.sub(r'\D', '', str(raw or ''))
    if digits.startswith('84') and len(digits) >= 11:
        digits = '0' + digits[2:]
    if not digits.startswith('0') and len(digits) == 9:
        digits = '0' + digits
    if not 9 <= len(digits) <= 12:
        return ''
    return digits


def _can_use_web(user):
    """
    Vào được web: vai trò khác technician, hoặc technician đã được cấp quyền trên ma trận Vai trò
    (khớp FE utils/permissions.js#isNoUiRole — kỹ thuật phụ trách vẫn đăng nhập web).
    """
    from app.constants import UserRole
    if user.role not in UserRole.NO_UI_ROLES:
        return True
    from app.services.role_permissions import BOT_ONLY_MODULES
    try:
        from app.services.role_permissions import resolve_effective_permissions
        perms = resolve_effective_permissions(user) or {}
    except Exception:
        perms = user.permissions or {}
    return any(
        isinstance(actions, dict) and any(v is True for v in actions.values())
        for module, actions in perms.items() if module not in BOT_ONLY_MODULES
    )


def _is_login_account(user):
    """Tài khoản đăng nhập: đang hoạt động, có mật khẩu, vào được web."""
    return (
        user.is_active
        and user.has_usable_password()
        and _can_use_web(user)
    )


def find_account(phone):
    """
    Tài khoản đăng nhập duy nhất khớp số điện thoại → (user, 'ok'); không có → (None, 'no_account');
    khớp nhiều tài khoản → (None, 'ambiguous').
    Số nằm trên hồ sơ nhân viên mà đã có tài khoản trỏ tới (staff_profile) → chỉ tính tài khoản đó.
    """
    from app.models import User

    target = normalize_phone(phone)
    if not target:
        return None, 'invalid_phone'
    # Số lưu nhiều kiểu (cách, chấm, +84): so sau khi chuẩn hóa. Vài trăm dòng, đọc hết được.
    matches = [
        u for u in User.objects.exclude(phone__isnull=True).exclude(phone='')
        if normalize_phone(u.phone) == target
    ]
    if not matches:
        return None, 'no_match'
    accounts = {}
    for person in matches:
        linked = User.objects.filter(staff_profile_id=person.pk).first()
        if linked is not None:
            if _is_login_account(linked):
                accounts[linked.pk] = linked
            continue
        if _is_login_account(person):
            accounts[person.pk] = person
    if not accounts:
        return None, 'no_account'
    if len(accounts) > 1:
        return None, 'ambiguous'
    return next(iter(accounts.values())), 'ok'


def telegram_chat_for(user):
    """Nơi nhận mật khẩu tạm: kênh của tài khoản (Telegram / Zalo), không có thì của hồ sơ nó trỏ tới.
    Zalo = chat ảo `zl:<id>` (services/zalo_bridge.py)."""
    from app.services.messaging import chat_ref
    chat = chat_ref(user)
    if chat:
        return chat
    profile = getattr(user, 'staff_profile', None)
    if profile is not None:
        return chat_ref(profile)
    return None


# ---------------------------------------------------------------- giới hạn

def _phone_allowed(phone):
    """Tối đa PHONE_DAILY_LIMIT lần / ngày / số, cách nhau PHONE_COOLDOWN_SECONDS."""
    try:
        if not cache.add(f'auth:reset:cool:{phone}', 1, PHONE_COOLDOWN_SECONDS):
            return False
        key = f'auth:reset:day:{phone}'
        if cache.add(key, 1, 24 * 3600):
            return True
        return cache.incr(key) <= PHONE_DAILY_LIMIT
    except Exception:
        # Cache hỏng: vẫn cho (đã có throttle theo IP ở view).
        return True


# ---------------------------------------------------------------- gửi

# Kết quả báo cho người dùng (người dùng chốt 2026-11-12: hiện rõ đã gửi / chưa liên kết Telegram).
RESULT_MESSAGES = {
    'sent': 'Đã gửi mật khẩu tạm tới Telegram / Zalo của {name}. Mở tin của bot, đăng nhập bằng mật khẩu tạm '
            f'trong {TEMP_MINUTES} phút rồi đặt mật khẩu mới.',
    'no_telegram': 'Tài khoản của {name} chưa liên kết Telegram / Zalo nên không gửi được mật khẩu tạm. '
                   'Vui lòng liên hệ quản trị viên để liên kết Telegram / Zalo hoặc cấp lại mật khẩu.',
    'no_account': 'Không tìm thấy tài khoản đăng nhập dùng số điện thoại này. '
                  'Vui lòng kiểm tra lại số hoặc liên hệ quản trị viên.',
    'ambiguous': 'Số điện thoại này đang gắn với nhiều tài khoản. Vui lòng liên hệ quản trị viên.',
    'rate_limited': 'Bạn vừa yêu cầu cho số này. Vui lòng đợi 2 phút rồi thử lại '
                    f'(tối đa {PHONE_DAILY_LIMIT} lần / ngày).',
    'send_failed': 'Bot không gửi được tin cho {name} (có thể đã chặn bot hoặc chưa nhắn bot). '
                   'Vui lòng liên hệ quản trị viên.',
    'not_ready': 'Chức năng chưa sẵn sàng. Vui lòng liên hệ quản trị viên.',
    'invalid_phone': 'Số điện thoại không hợp lệ.',
}


def result_message(code, user=None):
    name = getattr(user, 'full_name', None) or getattr(user, 'username', None) or 'bạn'
    return RESULT_MESSAGES.get(code, RESULT_MESSAGES['no_account']).format(name=name)


def request_reset(phone, ip_address=''):
    """
    Xử lý yêu cầu Quên mật khẩu, gửi Telegram ngay trong request.
    Trả (mã kết quả, user hoặc None); view dùng `result_message` để báo cho người dùng.
    """
    target = normalize_phone(phone)
    if not target:
        return 'invalid_phone', None
    if not _phone_allowed(target):
        _log_activity(None, f'Quên mật khẩu: số …{target[-3:]} bị giới hạn số lần (IP {ip_address or "?"}).')
        return 'rate_limited', None
    if not tables_ready():
        return 'not_ready', None
    user, reason = find_account(target)
    if user is None:
        _log_activity(None, f'Quên mật khẩu: số …{target[-3:]} không cấp được ({reason}, IP {ip_address or "?"}).')
        return ('ambiguous' if reason == 'ambiguous' else 'no_account'), None
    chat_id = telegram_chat_for(user)
    if not chat_id:
        _log_activity(user, f'Quên mật khẩu: tài khoản chưa liên kết Telegram (IP {ip_address or "?"}).')
        return 'no_telegram', user

    password = generate_password()
    expires = timezone.now() + timedelta(minutes=TEMP_MINUTES)
    from app.models import UserPasswordState
    UserPasswordState.objects.update_or_create(
        user_id=user.pk,
        defaults={'temp_password': make_password(password), 'temp_expires_at': expires},
    )
    if not _send_temp_password(user.pk, chat_id, password, expires, ip_address):
        # Không gửi được: hủy mật khẩu tạm vừa tạo.
        UserPasswordState.objects.filter(user_id=user.pk).update(temp_password='', temp_expires_at=None)
        _log_activity(user, f'Quên mật khẩu: bot không gửi được tin (IP {ip_address or "?"}).')
        return 'send_failed', user
    channel = 'Zalo' if isinstance(chat_id, str) else 'Telegram'
    _log_activity(user, f'Quên mật khẩu: đã gửi mật khẩu tạm qua {channel} (IP {ip_address or "?"}).')
    return 'sent', user


def _bot(chat_id=None):
    """(telegram_service, cài đặt, token cho chat). Chat ảo Zalo → token giả của cầu nối (zalo_bridge)."""
    from app.services import telegram_service as ts
    from app.services.messaging import bot_token_for
    row = ts.get_settings()
    token = bot_token_for(chat_id, row) if chat_id is not None else ts.bot_token(row)
    return ts, row, token


def _send_temp_password(user_id, chat_id, password, expires, ip_address):
    from app.models import TelegramMessageLog, User

    user = User.objects.filter(pk=user_id).first()
    if user is None:
        return False
    ts, row, token = _bot(chat_id)
    if not token:
        ts._log(user, kind=TelegramMessageLog.KIND_ACCOUNT, status=TelegramMessageLog.STATUS_FAILED,
                detail='Mật khẩu tạm: bot nhắn tin chưa cấu hình / đang tắt')
        return False
    local_expires = timezone.localtime(expires)
    text = (
        '🔑 <b>Mật khẩu tạm đăng nhập</b>\n'
        f'Tài khoản: <code>{html.escape(user.username)}</code>\n'
        f'Mật khẩu tạm: <code>{html.escape(password)}</code>\n'
        f'Hiệu lực tới {local_expires:%H:%M %d/%m}. Đăng nhập xong bạn phải đặt mật khẩu mới; '
        'tin này sẽ tự xóa sau khi đổi.\n\n'
        'Không phải bạn yêu cầu? Bỏ qua tin này — mật khẩu hiện tại của bạn vẫn dùng được.'
    )
    try:
        # `_secret` (chỉ chat ảo Zalo): cầu nối không ghi nội dung tin — có mật khẩu — vào nhật ký Zalo.
        payload = {'chat_id': chat_id, 'text': text, 'parse_mode': 'HTML', 'disable_web_page_preview': True}
        if isinstance(chat_id, str):
            payload['_secret'] = True
        body = ts.telegram_api(token, 'sendMessage', payload)
    except RuntimeError as exc:
        ts._log(user, kind=TelegramMessageLog.KIND_ACCOUNT, status=TelegramMessageLog.STATUS_FAILED,
                detail=f'Mật khẩu tạm (đã ẩn): {exc}')
        return False
    message_id = (body.get('result') or {}).get('message_id')
    from app.models import UserPasswordState
    if isinstance(chat_id, str):
        # Zalo không xóa được tin: không nhớ chat ảo (cột số); mật khẩu tạm dùng một lần, hết hạn TEMP_MINUTES.
        chat_id, message_id = None, None
    UserPasswordState.objects.filter(user_id=user_id).update(
        temp_chat_id=chat_id, temp_message_id=message_id,
    )
    ts._log(user, kind=TelegramMessageLog.KIND_ACCOUNT, status=TelegramMessageLog.STATUS_SENT,
            detail='Mật khẩu tạm (đã ẩn) — Quên mật khẩu')
    if user.role == 'admin':
        _alert_admins_async(ts, None, user, ip_address)
    return True


def _alert_admins_async(ts, token, user, ip_address):
    """Báo các admin khác chạy nền: người yêu cầu không phải chờ."""
    def _run():
        try:
            _alert_other_admins(ts, token, user, ip_address)
        except Exception:
            logger.warning('Báo admin (mật khẩu tạm) lỗi', exc_info=True)
        finally:
            if not RUN_INLINE:
                connection.close()

    if RUN_INLINE:
        _run()
    else:
        threading.Thread(target=_run, name='password-reset-alert', daemon=True).start()


def _alert_other_admins(ts, token, user, ip_address):
    from app.models import TelegramMessageLog, User

    text = (
        '⚠️ <b>Tài khoản quản trị yêu cầu mật khẩu tạm</b>\n'
        f'{html.escape(user.full_name or user.username)} (<code>{html.escape(user.username)}</code>) '
        f'vừa dùng «Quên mật khẩu» từ IP {html.escape(ip_address or "không rõ")}. '
        'Mật khẩu tạm đã gửi tới Telegram / Zalo của tài khoản đó.'
    )
    for admin in User.objects.filter(role='admin', status='active', is_terminated=False).exclude(pk=user.pk):
        chat_id = telegram_chat_for(admin)
        if not chat_id or chat_id == telegram_chat_for(user):
            continue
        _ts, _row, token = _bot(chat_id)
        try:
            ts.telegram_api(token, 'sendMessage', {
                'chat_id': chat_id, 'text': text, 'parse_mode': 'HTML', 'disable_web_page_preview': True,
            })
            status = TelegramMessageLog.STATUS_SENT
            detail = f'Báo admin: {user.username} yêu cầu mật khẩu tạm'
        except RuntimeError as exc:
            status = TelegramMessageLog.STATUS_FAILED
            detail = f'Báo admin: {user.username} yêu cầu mật khẩu tạm — {exc}'
        ts._log(admin, kind=TelegramMessageLog.KIND_ACCOUNT, status=status, detail=detail)


def _delete_message(chat_id, message_id):
    try:
        ts, _row, token = _bot(chat_id)
        if token:
            ts.telegram_api(token, 'deleteMessage', {'chat_id': chat_id, 'message_id': message_id})
    except Exception:
        # Tin quá 48 giờ hoặc người dùng đã xóa: bỏ qua, mật khẩu trong tin đã không còn dùng được.
        logger.info('Không xóa được tin mật khẩu tạm chat=%s msg=%s', chat_id, message_id)


def _log_activity(user, description):
    try:
        from app.models import ActivityLog
        ActivityLog.log(
            action='password_reset',
            module='auth',
            object_name=(getattr(user, 'full_name', None) or getattr(user, 'username', None) or 'Quên mật khẩu'),
            object_id=getattr(user, 'pk', None),
            description=description,
            user=user,
        )
    except Exception:
        logger.warning('ActivityLog password_reset lỗi (bỏ qua)', exc_info=True)
