"""Liên kết nhân viên với bot Zalo (GĐ1).

Zalo không có link «/start <mã>» như Telegram, nên: quản lý bấm «Liên kết Zalo» trên hồ sơ → máy chủ cấp
**mã 6 số** (dùng một lần, hết hạn 24 giờ, nhớ ở cache `zl:link:<mã>` → user id) → nhân viên mở chat với bot
trên Zalo và nhắn đúng mã đó → `handle_link_text` gắn chat vào hồ sơ (`ZaloChat.user`).

- Một chat chỉ gắn một người; một người chỉ một chat (gắn chat mới thì gỡ chat cũ, báo chat cũ).
- Quyền quản lý liên kết = cùng luật Telegram (`telegram_service.can_manage_link`): kênh đã liên kết là nơi nhận
  tin của người đó (sau này cả mật khẩu tạm), nên HR không được gắn Zalo của mình vào tài khoản quản lý.
- Nhắn sai mã: tối đa `MAX_TRIES` lần / giờ / chat; cả hệ thống quá `GLOBAL_MAX_FAILS` lần sai / giờ (dò mã bằng
  nhiều tài khoản Zalo) → tạm khóa nhận mã liên kết tới hết giờ đó, ghi cảnh báo.
- Chat đang gắn người khác mà nhắn mã của người mới → chuyển sang người mới, ghi nhật ký cho cả hai hồ sơ.
- Nghỉ việc / ngừng hoạt động → tự gỡ (signals.py, cùng chỗ gỡ Telegram).
- Kênh chính khi có cả hai: `set_prefer` (ZaloChat.prefer), xem services/messaging.py.
"""
import html
import logging
import re
import secrets

from django.core.cache import cache
from django.utils import timezone

logger = logging.getLogger(__name__)

LINK_TTL = 24 * 3600
MAX_TRIES = 5
GLOBAL_MAX_FAILS = 100
GLOBAL_FAIL_KEY = 'zl:linkfail:global'
CODE_RE = re.compile(r'^\s*(\d{3})\s*-?\s*(\d{3})\s*$')


def _code_key(code):
    return f'zl:link:{code}'


def _user_key(user_id):
    return f'zl:linkuser:{user_id}'


def _active(user):
    return user is not None and not getattr(user, 'is_terminated', False) and (user.status or '') == 'active'


def _bot_name():
    from app.services import zalo_service

    row = zalo_service.get_settings()
    return (row.bot_name if row else '') or ''


def link_status(user, *, can_manage=True):
    from app.services import messaging, zalo_service

    ready = zalo_service.tables_ready()
    chat = messaging.zalo_chat_of(user) if ready else None
    code = ''
    expires = None
    if can_manage and ready:
        try:
            code = cache.get(_user_key(user.pk)) or ''
            if code and cache.get(_code_key(code)) != user.pk:
                code = ''
            info = cache.get(f'zl:linkexp:{user.pk}') if code else None
            expires = info
        except Exception:
            code = ''
    return {
        'ready': ready,
        'bot_ready': messaging.zalo_ready() if ready else False,
        'bot_name': _bot_name() if ready else '',
        'linked': chat is not None,
        'display_name': chat.display_name if chat else '',
        'linked_at': chat.linked_at.isoformat() if chat and chat.linked_at else None,
        'prefer': bool(chat.prefer) if chat else False,
        'has_telegram': bool(getattr(user, 'telegram_chat_id', None)),
        'channel': messaging.channel_of(user, chat) if ready else (
            'telegram' if getattr(user, 'telegram_chat_id', None) else None),
        'code': code,
        'code_expires_at': expires,
        'can_manage': bool(can_manage),
    }


def prepare_link(user):
    """Cấp (hoặc cấp lại) mã 6 số cho người này."""
    from app.services import messaging

    if not _active(user):
        raise RuntimeError('Nhân viên không còn hoạt động, không liên kết Zalo')
    if not messaging.zalo_ready():
        raise RuntimeError('Chưa cấu hình bot Zalo ở Hệ thống → Telegram → tab Zalo (lưu token)')
    old = cache.get(_user_key(user.pk))
    if old:
        cache.delete(_code_key(old))
    for _ in range(20):
        code = f'{secrets.randbelow(900000) + 100000}'
        if cache.add(_code_key(code), user.pk, LINK_TTL):
            break
    else:
        raise RuntimeError('Không cấp được mã, thử lại')
    expires = (timezone.now() + timezone.timedelta(seconds=LINK_TTL)).isoformat()
    cache.set(_user_key(user.pk), code, LINK_TTL)
    cache.set(f'zl:linkexp:{user.pk}', expires, LINK_TTL)
    return link_status(user)


def is_link_text(text):
    return bool(CODE_RE.match(text or ''))


def _too_many(chat_id):
    key = f'zl:linktry:{chat_id}'
    try:
        if cache.add(key, 1, 3600):
            return False
        return cache.incr(key) > MAX_TRIES
    except Exception:
        return False


def _global_blocked():
    try:
        return int(cache.get(GLOBAL_FAIL_KEY) or 0) >= GLOBAL_MAX_FAILS
    except Exception:
        return False


def _count_global_fail():
    try:
        if not cache.add(GLOBAL_FAIL_KEY, 1, 3600):
            if cache.incr(GLOBAL_FAIL_KEY) == GLOBAL_MAX_FAILS:
                logger.warning('zalo link: quá %s mã sai / giờ — tạm khóa liên kết bằng mã', GLOBAL_MAX_FAILS)
    except Exception:
        pass


def handle_link_text(chat, text):
    """Tin chữ là mã 6 số. Trả câu trả lời cho chat (đã gắn hoặc lý do không gắn)."""
    from app.models import User, ZaloChat
    from app.services import messaging

    match = CODE_RE.match(text or '')
    code = f'{match.group(1)}{match.group(2)}'
    if _too_many(chat.chat_id):
        return 'Bạn đã nhập sai mã quá nhiều lần. Thử lại sau 1 giờ.'
    if _global_blocked():
        return 'Tạm thời chưa nhận mã liên kết. Thử lại sau ít phút hoặc báo quản lý.'
    user_id = cache.get(_code_key(code))
    user = User.objects.filter(pk=user_id).first() if user_id else None
    if not _active(user):
        _count_global_fail()
        return 'Mã liên kết không đúng hoặc đã hết hạn. Nhờ quản lý cấp mã mới ở hồ sơ nhân viên.'
    # Mã dùng một lần: xóa trước khi gắn; hai tin cùng mã đến cùng lúc thì chỉ tin xóa được mới gắn.
    if not cache.delete(_code_key(code)):
        return 'Mã liên kết không đúng hoặc đã hết hạn. Nhờ quản lý cấp mã mới ở hồ sơ nhân viên.'
    cache.delete(_user_key(user.pk))
    previous = list(ZaloChat.objects.filter(user=user).exclude(pk=chat.pk))
    for old in previous:
        ZaloChat.objects.filter(pk=old.pk).update(user=None, prefer=False, linked_at=None)
        messaging.send_plain(old.chat_id, f'Zalo này đã được gỡ khỏi {html.escape(user.full_name or user.username, quote=False)}: '
                                          'nhân viên đã liên kết một tài khoản Zalo khác.', kind='link')
    prefer = bool(previous and previous[0].prefer)
    former = User.objects.filter(pk=chat.user_id).first() if chat.user_id and chat.user_id != user.pk else None
    ZaloChat.objects.filter(pk=chat.pk).update(user=user, linked_at=timezone.now(), prefer=prefer)
    if former is not None:
        _audit(former, f'Gỡ liên kết Zalo: chat đã chuyển sang {user.full_name or user.username}')
    _audit(user, f'Liên kết Zalo «{chat.display_name or chat.chat_id}»')
    name = html.escape(user.full_name or user.username, quote=False)
    channel = messaging.channel_of(user)
    tail = ('Bạn sẽ nhận tin công việc tại đây.' if channel == messaging.CHANNEL_ZALO else
            'Bạn đang nhận tin công việc qua Telegram (kênh chính). Đổi kênh ở hồ sơ nhân viên.')
    return f'✅ Đã liên kết Zalo với <b>{name}</b>. {tail}'


def unlink(user, *, reason='Gỡ liên kết trên trang Nhân viên.', notify=True):
    from app.models import ZaloChat
    from app.services import messaging, zalo_service

    if not zalo_service.tables_ready():
        return link_status(user)
    chats = list(ZaloChat.objects.filter(user=user))
    ZaloChat.objects.filter(user=user).update(user=None, prefer=False, linked_at=None)
    code = cache.get(_user_key(user.pk))
    if code:
        cache.delete(_code_key(code))
        cache.delete(_user_key(user.pk))
    for chat in chats:
        if notify:
            messaging.send_plain(chat.chat_id, f'Zalo này đã được gỡ khỏi '
                                               f'{html.escape(user.full_name or user.username, quote=False)}: '
                                               f'{html.escape(reason, quote=False)}',
                                 kind='link')
    if chats:
        _audit(user, 'Gỡ liên kết Zalo')
    return link_status(user)


def set_prefer(user, prefer):
    from app.models import ZaloChat

    chat = ZaloChat.objects.filter(user=user).first()
    if chat is None:
        raise RuntimeError('Nhân viên chưa liên kết Zalo')
    ZaloChat.objects.filter(pk=chat.pk).update(prefer=bool(prefer))
    _audit(user, 'Kênh chính: ' + ('Zalo' if prefer else 'Telegram'))
    return link_status(user)


def send_test(user):
    from app.services import messaging

    chat = messaging.zalo_chat_of(user)
    if chat is None:
        raise RuntimeError('Nhân viên chưa liên kết Zalo')
    ok, error = messaging.deliver_zalo(
        user, f'Tin thử từ hệ thống bảo trì.\nXin chào <b>{html.escape(user.full_name or user.username, quote=False)}</b>. Liên kết Zalo đã hoạt động.',
        kind='test', chat=chat,
    )
    if not ok:
        raise RuntimeError(error)
    return {'detail': 'Đã gửi tin thử qua Zalo'}


def _audit(user, text):
    try:
        from app.models import ActivityLog

        ActivityLog.log(action='update', module='hr_employees', object_name=user.full_name or user.username,
                        object_id=user.pk, description=text)
    except Exception:
        logger.warning('zalo link audit failed', exc_info=True)
