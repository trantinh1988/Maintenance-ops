"""Bot Zalo (Zalo Bot Platform — docs.zaloplatforms.com/docs/BOT) — giai đoạn thử nghiệm.

Trang Hệ thống → Telegram, tab «Zalo»: nhập token, kiểm tra bot, nhận tin (poller / webhook) và gửi thử
để biết Zalo làm được gì trước khi gửi việc thật (GĐ1+): nhắn trước sau bao lâu, định dạng, hạn mức, ảnh.

- Gọi Bot API bằng urllib: POST JSON tới https://bot-api.zaloplatforms.com/bot<TOKEN>/<method>,
  trả {ok, result, description, error_code}. Token không bao giờ ghi vào nhật ký (`_redact`).
- Bảng riêng (ZaloSettings, ZaloChat, ZaloMessageLog), đọc qua `tables_ready()` — worker chạy code mới
  trước migrate không lỗi.
- Nhận tin: luồng nền trong `telegram_poll` gọi `poll_once` (getUpdates long polling) khi chưa bật webhook;
  máy local không có https nên chỉ dùng được cách này. Webhook: POST /api/zalo/webhook/ với header
  X-Bot-Api-Secret-Token = HMAC(SECRET_KEY, token) (không lưu).
- Thẻ việc mẫu trả lời bằng mã A1 / A2 / A3 (Zalo không có nút bấm): bot nhận mã thì trả lời xác nhận.
"""
import hashlib
import hmac
import json
import logging
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings as django_settings
from django.core.cache import cache
from django.db import connection
from django.utils import timezone

from app.secret_box import decrypt_secret, encrypt_secret

logger = logging.getLogger(__name__)

API = 'https://bot-api.zaloplatforms.com/bot{token}/{method}'
WEBHOOK_PATH = '/api/zalo/webhook/'
TEXT_LIMIT = 2000
LOG_KEEP = 2000
POLLER_KEY = 'zl:poller:alive'
POLLER_TTL = 90
POLLER_STATUS_KEY = 'zl:poller:status'
# Zalo trả 408 ngay khi chưa có tin (không giữ kết nối chờ) → nghỉ ngắn rồi hỏi lại.
QUICK_EMPTY_SECONDS = 3
QUICK_EMPTY_PAUSE = 3
BURST_MAX = 50
PHOTO_PROBE_BYTES = 20 * 1024 * 1024

TABLES = {'zalo_settings', 'zalo_chats', 'zalo_message_logs'}
_tables = {'ok': False, 'at': 0.0}


class ZaloError(RuntimeError):
    """Lỗi gọi Bot API. `network` = không tới được máy chủ Zalo / hết giờ chờ."""

    def __init__(self, message, network=False, code=None):
        super().__init__(message)
        self.network = network
        self.code = code


def tables_ready():
    now = time.monotonic()
    if _tables['ok'] or now - _tables['at'] < 60:
        return _tables['ok']
    _tables['at'] = now
    try:
        names = set(connection.introspection.table_names())
    except Exception:
        return False
    _tables['ok'] = TABLES <= names
    return _tables['ok']


def get_settings():
    """Dòng cài đặt; None khi chưa migrate."""
    if not tables_ready():
        return None
    from app.models import ZaloSettings

    row, _ = ZaloSettings.objects.get_or_create(pk=1)
    return row


def bot_token(row):
    if row is None:
        return ''
    return (decrypt_secret(row.bot_token or '') or '').strip()


def _redact(text, token=''):
    text = str(text or '')
    if token:
        text = text.replace(token, '<TOKEN>')
    return re.sub(r'/bot[^/\s]+/', '/bot<TOKEN>/', text)


# ---------------------------------------------------------------- gọi API

def zalo_api(token, method, payload=None, timeout=20):
    """Gọi một hàm Bot API. Trả (result, ms). Lỗi → ZaloError (đã che token)."""
    if not token:
        raise ZaloError('Chưa có token bot Zalo')
    url = API.format(token=token, method=method)
    data = json.dumps(payload or {}).encode('utf-8')
    request = urllib.request.Request(url, data=data, method='POST', headers={'Content-Type': 'application/json'})
    started = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=timeout) as resp:
            raw = resp.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode('utf-8', 'replace')
        if not raw.strip():
            raise ZaloError(f'HTTP {exc.code}', code=exc.code) from None
    except Exception as exc:  # mạng, TLS, hết giờ
        raise ZaloError(f'Không kết nối được Zalo: {_redact(exc, token)}', network=True) from None
    ms = int((time.monotonic() - started) * 1000)
    try:
        body = json.loads(raw)
    except ValueError:
        raise ZaloError(f'Zalo trả dữ liệu lạ: {_redact(raw[:200], token)}') from None
    if not body.get('ok'):
        desc = body.get('description') or body.get('message') or 'lỗi không rõ'
        code = body.get('error_code')
        raise ZaloError(_redact(f'{desc}' + (f' (mã {code})' if code is not None else ''), token), code=code)
    return body.get('result'), ms


# ---------------------------------------------------------------- cài đặt

def poller_alive():
    try:
        return bool(cache.get(POLLER_KEY))
    except Exception:
        return False


def mark_poller_alive():
    try:
        cache.set(POLLER_KEY, 1, POLLER_TTL)
    except Exception:
        logger.warning('zalo poller heartbeat failed', exc_info=True)


def webhook_secret(row):
    token = bot_token(row)
    if not token:
        return ''
    key = (django_settings.SECRET_KEY or '').encode('utf-8')
    return hmac.new(key, f'zalo-webhook:{token}'.encode('utf-8'), hashlib.sha256).hexdigest()


def verify_webhook_secret(row, header_value):
    expected = webhook_secret(row)
    if not expected or not header_value:
        return False
    return hmac.compare_digest(expected.encode('utf-8'), str(header_value).encode('utf-8'))


def webhook_url():
    """Địa chỉ webhook theo «Địa chỉ ứng dụng» của tab Telegram. Zalo chỉ nhận https."""
    from app.services.telegram_service import app_base_url, get_settings as tg_settings

    base = app_base_url(tg_settings())
    return f'{base}{WEBHOOK_PATH}' if base else ''


def _iso(value):
    return value.isoformat() if value else None


def settings_payload(row, can_edit=False):
    if row is None:
        return {'ready': False}
    url = webhook_url()
    return {
        'ready': True,
        'can_edit': can_edit,
        'is_active': row.is_active,
        'has_token': bool(row.bot_token),
        'token_readable': bool(bot_token(row)) if row.bot_token else True,
        'bot_ok': row.bot_ok,
        'bot_id': row.bot_id,
        'bot_name': row.bot_name,
        'bot_checked_at': _iso(row.bot_checked_at),
        'webhook_on': row.webhook_on,
        'webhook_url': url,
        'webhook_possible': url.startswith('https://'),
        'poller_alive': poller_alive(),
        'poller_status': poller_status(),
        'last_update_at': _iso(row.last_update_at),
    }


def apply_settings(row, data):
    """Lưu token / công tắc. Đổi token → bỏ webhook của bot cũ, xóa trạng thái kiểm tra."""
    fields = ['updated_at']
    token_changed = False
    if 'bot_token' in data:
        new = str(data.get('bot_token') or '').strip()
        if new and (len(new) > 512 or re.search(r'\s', new)):
            raise ValueError('Token không hợp lệ')
        old = bot_token(row)
        if new != old:
            if old and row.webhook_on:
                try:
                    zalo_api(old, 'deleteWebhook', timeout=10)
                except ZaloError:
                    logger.warning('zalo retire old webhook failed', exc_info=True)
            row.bot_token = encrypt_secret(new) if new else ''
            row.bot_ok = False
            row.bot_id = ''
            row.bot_name = ''
            row.bot_checked_at = None
            row.webhook_on = False
            fields += ['bot_token', 'bot_ok', 'bot_id', 'bot_name', 'bot_checked_at', 'webhook_on']
            token_changed = True
    if 'is_active' in data:
        row.is_active = bool(data.get('is_active'))
        fields.append('is_active')
    row.save(update_fields=fields)
    row.token_changed = token_changed
    return row


def check_bot(row):
    """getMe + getWebhookInfo. Lưu tên bot; đồng bộ cờ webhook theo Zalo."""
    token = bot_token(row)
    try:
        me, ms = zalo_api(token, 'getMe')
    except ZaloError:
        row.bot_ok = False
        row.bot_checked_at = timezone.now()
        row.save(update_fields=['bot_ok', 'bot_checked_at', 'updated_at'])
        raise
    me = me or {}
    row.bot_ok = True
    row.bot_id = str(me.get('id') or '')[:64]
    row.bot_name = str(me.get('account_name') or me.get('display_name') or me.get('name') or '')[:128]
    row.bot_checked_at = timezone.now()
    info = {}
    try:
        info, _ = zalo_api(token, 'getWebhookInfo')
        info = info or {}
        row.webhook_on = bool(info.get('url'))
    except ZaloError:
        pass
    row.save(update_fields=['bot_ok', 'bot_id', 'bot_name', 'bot_checked_at', 'webhook_on', 'updated_at'])
    return {'me': me, 'webhook': info, 'ms': ms}


def set_webhook(row):
    url = webhook_url()
    if not url.startswith('https://'):
        raise ZaloError('Webhook cần địa chỉ ứng dụng https (tab Kết nối bot). Máy local dùng cách tự hỏi Zalo.')
    zalo_api(bot_token(row), 'setWebhook', {'url': url, 'secret_token': webhook_secret(row)})
    from app import webhook_guard
    webhook_guard.reset('zalo')
    row.webhook_on = True
    row.save(update_fields=['webhook_on', 'updated_at'])
    return {'webhook_on': True, 'url': url}


def delete_webhook(row):
    zalo_api(bot_token(row), 'deleteWebhook')
    row.webhook_on = False
    row.save(update_fields=['webhook_on', 'updated_at'])
    return {'webhook_on': False}


def test_webhook(row):
    """Zalo gửi thử một update tới webhook (giới hạn số lần mỗi ngày)."""
    result, ms = zalo_api(bot_token(row), 'testWebhook', timeout=30)
    return {'result': result, 'ms': ms}


# ---------------------------------------------------------------- nhật ký

def log_message(direction, chat_id='', display_name='', kind='', ok=True, text='', detail='', photo_url='',
                ms=None):
    from app.models import ZaloMessageLog

    try:
        row = ZaloMessageLog.objects.create(
            direction=direction, chat_id=str(chat_id or '')[:128], display_name=str(display_name or '')[:255],
            kind=str(kind or '')[:40], ok=ok, text=str(text or '')[:4000], detail=str(detail or '')[:2000],
            photo_url=str(photo_url or '')[:2000], ms=ms,
        )
        if row.id % 100 == 0:
            cutoff = ZaloMessageLog.objects.order_by('-id').values_list('id', flat=True)[LOG_KEEP:LOG_KEEP + 1]
            cutoff = list(cutoff)
            if cutoff:
                ZaloMessageLog.objects.filter(id__lte=cutoff[0]).delete()
        return row
    except Exception:
        logger.warning('zalo log failed', exc_info=True)
        return None


# ---------------------------------------------------------------- nhận tin

def _events(result):
    if not result:
        return []
    if isinstance(result, list):
        return result
    return [result]


def probe_photo(url):
    """Tải thử ảnh (không lưu) — chỉ máy chủ ảnh của Zalo, không theo chuyển hướng (chống SSRF)."""
    from app.services.zalo_actions import open_photo_url, photo_allowed

    parts = urllib.parse.urlsplit(url or '')
    if not photo_allowed(url):
        return f'bỏ qua: link ảnh không thuộc máy chủ ảnh Zalo ({parts.hostname or "?"})'
    started = time.monotonic()
    try:
        with open_photo_url(url, timeout=20) as resp:
            size = len(resp.read(PHOTO_PROBE_BYTES))
            kind = resp.headers.get('Content-Type') or '?'
    except urllib.error.HTTPError as exc:
        return f'tải ảnh lỗi HTTP {exc.code} ({parts.hostname})'
    except Exception as exc:
        return f'tải ảnh lỗi: {exc!r}'[:300]
    ms = int((time.monotonic() - started) * 1000)
    return f'tải được ảnh {size // 1024} KB, {kind}, {ms} ms ({parts.hostname})'


def _linked_user(record):
    """Nhân viên đang làm việc đã gắn với chat này (None nếu chưa / đã nghỉ)."""
    user = record.user if record.user_id else None
    if user is None or getattr(user, 'is_terminated', False) or (user.status or '') != 'active':
        return None
    return user


UPDATE_SEEN_TTL = 2 * 24 * 3600


def claim_update(update):
    """True nếu update này chưa xử lý. Zalo gửi lại webhook khi trả lỗi / chậm; poller và webhook có thể chồng
    nhau lúc đổi chế độ — không xử lý hai lần (ảnh lưu đôi, OT bắt đầu hai lần)."""
    message = update.get('message') or {}
    chat_id = str((message.get('chat') or {}).get('id') or '')
    message_id = message.get('message_id') or update.get('message_id')
    if message_id:
        key = f'zl:update:{chat_id}:{message_id}'
    else:
        raw = json.dumps(update, sort_keys=True, ensure_ascii=False, default=str)
        key = 'zl:update:h:' + hashlib.sha256(raw.encode('utf-8')).hexdigest()[:32]
    try:
        return bool(cache.add(key[:240], 1, UPDATE_SEEN_TTL))
    except Exception:
        logger.warning('zalo update dedupe cache unavailable', exc_info=True)
        return True


def handle_update(row, update):
    """Một update (webhook hoặc getUpdates): ghi người nhắn + nhật ký, rồi
    mã liên kết 6 số → zalo_link; người đã liên kết → zalo_actions (mã trả lời, ảnh, ghi chú);
    còn lại chỉ trả lời mã của tin thử / hướng dẫn liên kết."""
    from app.models import ZaloChat
    from app.services import messaging, zalo_link

    if not isinstance(update, dict):
        return False
    message = update.get('message') or {}
    if not isinstance(message, dict):
        return False
    chat = message.get('chat') or {}
    sender = message.get('from') or {}
    chat_id = str(chat.get('id') or '').strip()
    if not chat_id:
        return False
    if sender.get('is_bot'):
        return False
    if not claim_update(update):
        return False
    now = timezone.now()
    name = str(sender.get('display_name') or '')[:255]
    record, _ = ZaloChat.objects.select_related('user').get_or_create(chat_id=chat_id[:128])
    record.display_name = name or record.display_name
    record.chat_type = str(chat.get('chat_type') or '')[:16]
    record.last_in_at = now
    record.save(update_fields=['display_name', 'chat_type', 'last_in_at'])
    row.last_update_at = now
    row.save(update_fields=['last_update_at', 'updated_at'])

    event = str(update.get('event_name') or message.get('message_type') or '')
    text = str(message.get('text') or message.get('caption') or '')[:4000]
    photo = message.get('photo_url') or message.get('photo') or ''
    photo = photo if isinstance(photo, str) else ''
    user = _linked_user(record)
    detail = ''
    if photo:
        try:
            host = urllib.parse.urlsplit(photo).hostname or '?'
        except ValueError:
            host = '?'
        detail = f'ảnh từ {host}'
    elif event and event not in ('message.text.received',):
        detail = json.dumps({k: v for k, v in message.items() if k not in ('from', 'chat')},
                            ensure_ascii=False)[:1500]
    log_message('in', chat_id, name, event, True, text, detail, photo)

    if record.chat_type and record.chat_type.upper() != 'PRIVATE':
        return True  # chỉ làm việc trong chat riêng với bot
    if not photo and zalo_link.is_link_text(text) and not _in_text_session(chat_id, user):
        messaging.send_plain(chat_id, zalo_link.handle_link_text(record, text), kind='link')
        return True
    if user is not None:
        from app.services import zalo_actions
        zalo_actions.dispatch(record, user, text=text, photo_url=photo, event=event)
        return True
    code, data = messaging.lookup_code(chat_id, text)
    if code and data and data.startswith('test:'):
        messaging.send_plain(chat_id, f'✅ Bot đã nhận mã <b>{code}</b> (thử nghiệm, chưa đổi gì).', kind='reply_code')
        return True
    if text or photo:
        try:
            first = cache.add(f'zl:unlinked:{chat_id}', 1, 3600)
        except Exception:
            first = True
        if first:
            messaging.send_plain(chat_id, 'Zalo này chưa liên kết với nhân viên. Nhờ quản lý mở hồ sơ của bạn '
                                          '(trang Nhân viên) → «Liên kết Zalo» để lấy mã 6 số, rồi nhắn mã đó vào đây.',
                                 kind='link')
    return True


def _in_text_session(chat_id, user):
    """Người đã liên kết đang gõ ghi chú / giờ OT: chuỗi 6 số là nội dung, không phải mã liên kết."""
    if user is None:
        return False
    from app.services import zalo_actions
    return zalo_actions.awaiting_text(chat_id, user)


def poll_once(timeout=25):
    """Một lượt getUpdates. Trả {'mode': ..., 'handled': n}."""
    row = get_settings()
    if row is None:
        return {'mode': 'not_ready'}
    if not row.is_active:
        return {'mode': 'inactive'}
    token = bot_token(row)
    if not token:
        return {'mode': 'no_token'}
    if row.webhook_on:
        return {'mode': 'webhook'}
    try:
        result, _ = zalo_api(token, 'getUpdates', {'timeout': str(timeout)}, timeout=timeout + 15)
    except ZaloError as exc:
        text = str(exc).lower()
        # Hết thời gian chờ mà không có tin: Zalo có thể trả lỗi thay vì danh sách rỗng.
        if 'timeout' in text or 'time out' in text or exc.code == 408:
            return {'mode': 'poll', 'handled': 0}
        return {'mode': 'network' if exc.network else 'error', 'error': str(exc)}
    handled = 0
    for update in _events(result):
        try:
            if handle_update(row, update):
                handled += 1
        except Exception:
            logger.exception('zalo update failed')
    return {'mode': 'poll', 'handled': handled}


def poller_status():
    """Lượt hỏi gần nhất của luồng nhận tin: {mode, error, at, seconds} — hiện ở tab Zalo để biết kẹt ở đâu."""
    try:
        return cache.get(POLLER_STATUS_KEY) or None
    except Exception:
        return None


def _set_poller_status(result, seconds):
    try:
        cache.set(POLLER_STATUS_KEY, {
            'mode': result.get('mode'),
            'error': str(result.get('error') or '')[:300],
            'handled': result.get('handled', 0),
            'seconds': round(seconds, 1),
            'at': timezone.now().isoformat(),
        }, 3600)
    except Exception:
        pass


def _say(text):
    """In ra log container (docker logs) — logger của app không phải lúc nào cũng hiện mức INFO."""
    try:
        print(f'[zalo-poller] {text}', flush=True)
    except (UnicodeError, OSError, ValueError):
        pass  # bàn điều khiển không in được tiếng Việt (Windows) — không được làm vỡ luồng nhận tin


def run_poller_loop(stop_event=None):
    """Vòng nhận tin trong luồng nền của telegram_poll. Không bao giờ raise.

    Heartbeat ghi ở MỖI vòng (luồng còn sống), không đợi getUpdates trả kết quả. Zalo trả lỗi 408 ngay lập tức
    khi không có tin (không giữ kết nối như Telegram) → nghỉ QUICK_EMPTY_PAUSE giây để không hỏi dồn dập."""
    from django.db import close_old_connections

    _say('bắt đầu')
    fails = 0
    last_mode = None
    while stop_event is None or not stop_event.is_set():
        pause = 0
        try:
            # Như middleware/db_connection.py: trong atomic (test) đóng kết nối = hỏng transaction.
            if not connection.in_atomic_block:
                close_old_connections()
            mark_poller_alive()
            started = time.monotonic()
            result = poll_once()
            seconds = time.monotonic() - started
            _set_poller_status(result, seconds)
            mode = result.get('mode')
            if mode != last_mode:
                _say(f'chế độ {mode}' + (f": {result.get('error')}" if result.get('error') else ''))
                last_mode = mode
            if mode == 'poll':
                mark_poller_alive()
                fails = 0
                if result.get('handled'):
                    _say(f"nhận {result['handled']} tin")
                elif seconds < QUICK_EMPTY_SECONDS:
                    pause = QUICK_EMPTY_PAUSE
            elif mode in ('network', 'error'):
                fails += 1
                pause = min(2 * 2 ** (fails - 1), 30)
                logger.warning('zalo poller: %s — thử lại sau %ss', result.get('error'), pause)
            else:
                pause = 30
        except Exception as exc:
            logger.exception('zalo poller failed')
            _say(f'lỗi {exc!r}')
            pause = 5
        if pause:
            if stop_event is not None:
                stop_event.wait(pause)
            else:
                time.sleep(pause)


# ---------------------------------------------------------------- gửi

def _touch_chat(chat_id, ok):
    from app.models import ZaloChat

    ZaloChat.objects.filter(chat_id=chat_id).update(last_out_at=timezone.now(), last_out_ok=ok)


def _chat_name(chat_id):
    from app.models import ZaloChat

    return ZaloChat.objects.filter(chat_id=chat_id).values_list('display_name', flat=True).first() or ''


def send_text(row, chat_id, text, kind='text', parse_mode=None, log_text=None):
    """Gửi một tin chữ. Không raise: trả {'ok', 'error', 'ms'} và ghi nhật ký.
    log_text = chữ ghi vào nhật ký thay cho nội dung thật (tin chứa mật khẩu tạm không bao giờ ghi log)."""
    payload = {'chat_id': chat_id, 'text': text}
    if parse_mode:
        payload['parse_mode'] = parse_mode
    name = _chat_name(chat_id)
    logged = text if log_text is None else log_text
    try:
        _, ms = zalo_api(bot_token(row), 'sendMessage', payload)
    except ZaloError as exc:
        log_message('out', chat_id, name, kind, False, logged, str(exc))
        _touch_chat(chat_id, False)
        return {'ok': False, 'error': str(exc)}
    log_message('out', chat_id, name, kind, True, logged, '', ms=ms)
    _touch_chat(chat_id, True)
    return {'ok': True, 'ms': ms}


def send_photo(row, chat_id, url, caption=''):
    name = _chat_name(chat_id)
    payload = {'chat_id': chat_id, 'photo': url}
    if caption:
        payload['caption'] = caption
    try:
        _, ms = zalo_api(bot_token(row), 'sendPhoto', payload, timeout=40)
    except ZaloError as exc:
        log_message('out', chat_id, name, 'photo', False, caption, str(exc), url)
        _touch_chat(chat_id, False)
        return {'ok': False, 'error': str(exc)}
    log_message('out', chat_id, name, 'photo', True, caption, '', url, ms=ms)
    _touch_chat(chat_id, True)
    return {'ok': True, 'ms': ms}


# Tin thử: (tên, parse_mode, nội dung). Mở Zalo trên điện thoại để xem từng tin hiện ra sao.
FORMAT_CASES = [
    ('HTML: đậm / nghiêng / gạch', 'html',
     '<b>Đậm</b> · <i>nghiêng</i> · <u>gạch chân</u> · <s>gạch ngang</s> — tiếng Việt: Bảo trì Điều phối'),
    ('HTML: link <a href>', 'html', 'Mở việc: <a href="https://example.com/tasks?id=1">bấm vào đây</a>'),
    ('HTML: blockquote', 'html', '<b>Mô tả</b><blockquote>Đây là mô tả dài trong blockquote</blockquote>'),
    ('HTML: tiêu đề + danh sách', 'html',
     '<h3>🛠️ Bảo trì · Co.opmart Cống Quỳnh</h3><ul><li>Hệ thống camera</li><li>Đợt 3</li></ul>'),
    ('HTML: ký tự & < >', 'html', 'Giá trị: 5 &lt; 7 &amp; 9 &gt; 3'),
    ('Thường: link trần', None, 'Link trần: https://example.com/tasks?source_type=repair&source_id=12&day=2026-12-03'),
    ('Thường: emoji', None, '🗓️ 03/12 · Cả ngày  ⭐ Phụ trách  👥 Thực hiện: A, B  ✅ ▶️ 📷 📝 🌙 🚐'),
    ('Markdown', 'markdown', '**Đậm** _nghiêng_\n> trích dẫn'),
    ('Thường: xuống dòng', None, 'Dòng 1\nDòng 2\n\nDòng 4 (sau dòng trống)'),
]

CARD = (
    '<b>🛠️ Sửa chữa · Co.opmart Cống Quỳnh</b>\n'
    'SC-COP_CQ-26-001 · Hệ thống camera\n'
    '🗓️ Thứ Năm 03/12 · Cả ngày\n'
    '⭐ Bạn phụ trách\n'
    '👥 Thực hiện: Nguyễn Văn A, Trần Văn B\n'
    'Mở trên web: {link}'
)

TEST_KINDS = ('text', 'format', 'card', 'length', 'burst', 'photo')


def send_test(row, chat_id, kind, count=None, url=''):
    """Gửi thử theo loại. Trả {'sent', 'ok', 'failed', 'seconds', 'results': [...]}."""
    from app.models import ZaloChat

    if not ZaloChat.objects.filter(chat_id=chat_id).exists():
        raise ValueError('Người này chưa nhắn bot lần nào')
    if kind not in TEST_KINDS:
        raise ValueError('Loại tin thử không hợp lệ')
    results = []
    started = time.monotonic()

    def push(title, text, mode=None, tag=None):
        out = send_text(row, chat_id, text, kind=tag or f'test_{kind}', parse_mode=mode)
        results.append({'title': title, **out})
        return out

    if kind == 'text':
        last = ZaloChat.objects.get(chat_id=chat_id).last_in_at
        hours = (timezone.now() - last).total_seconds() / 3600 if last else None
        since = f' (bạn nhắn bot lần cuối {hours:.1f} giờ trước)' if hours is not None else ''
        push('Tin thử', f'🔔 Tin thử từ hệ thống lúc {timezone.localtime():%H:%M %d/%m}{since}. Không cần trả lời.')
    elif kind == 'format':
        for title, mode, text in FORMAT_CASES:
            push(title, f'[{title}]\n{text}', mode)
            time.sleep(0.5)
    elif kind == 'card':
        from app.services.telegram_service import app_base_url, get_settings as tg_settings

        base = app_base_url(tg_settings()) or 'https://example.com'
        from app.services import messaging

        markup = {'inline_keyboard': [[{'text': '▶️ Đang làm', 'callback_data': 'test:start'}],
                                      [{'text': '📷 Ảnh', 'callback_data': 'test:photo'},
                                       {'text': '📝 Ghi chú', 'callback_data': 'test:note'}]]}
        for part in messaging.render(chat_id, CARD.format(link=f'{base}/tasks'), markup):
            push('Thẻ việc mẫu', part, 'html', 'test_card')
    elif kind == 'length':
        push('2000 ký tự', 'x' * TEXT_LIMIT)
        push('2001 ký tự (mong đợi lỗi)', 'y' * (TEXT_LIMIT + 1))
        push('2000 ký tự tiếng Việt', ('Đường dây điện ổn định. ' * 90)[:TEXT_LIMIT])
    elif kind == 'burst':
        n = max(1, min(int(count or 30), BURST_MAX))
        for i in range(1, n + 1):
            push(f'Tin {i}/{n}', f'Tin liên tiếp {i}/{n}')
    elif kind == 'photo':
        if not str(url).startswith('https://'):
            raise ValueError('Cần link ảnh https công khai (Zalo tự tải ảnh từ link)')
        out = send_photo(row, chat_id, url, 'Ảnh thử từ hệ thống')
        results.append({'title': 'Ảnh', **out})
    ok = sum(1 for r in results if r.get('ok'))
    return {
        'sent': len(results), 'ok': ok, 'failed': len(results) - ok,
        'seconds': round(time.monotonic() - started, 1), 'results': results,
    }


# ---------------------------------------------------------------- đọc cho giao diện

def chats_payload():
    from app.models import ZaloChat

    now = timezone.now()
    rows = []
    for item in ZaloChat.objects.select_related('user').order_by('-last_in_at')[:200]:
        hours = (now - item.last_in_at).total_seconds() / 3600 if item.last_in_at else None
        rows.append({
            'chat_id': item.chat_id,
            'display_name': item.display_name,
            'chat_type': item.chat_type,
            'first_seen_at': _iso(item.first_seen_at),
            'last_in_at': _iso(item.last_in_at),
            'hours_since_in': round(hours, 1) if hours is not None else None,
            'last_out_at': _iso(item.last_out_at),
            'last_out_ok': item.last_out_ok,
        })
    return rows


def logs_payload(limit=50, offset=0, chat_id='', direction='', status='', q='', day_from=None, day_to=None):
    """Nhật ký Zalo (mục Nhật ký gửi → Zalo): lọc chiều in/out, kết quả ok/failed, tên / nội dung, khoảng ngày."""
    from django.db.models import Q
    from app.models import ZaloMessageLog

    qs = ZaloMessageLog.objects.all()
    if chat_id:
        qs = qs.filter(chat_id=chat_id)
    if direction in (ZaloMessageLog.DIR_IN, ZaloMessageLog.DIR_OUT):
        qs = qs.filter(direction=direction)
    if status == 'ok':
        qs = qs.filter(ok=True)
    elif status == 'failed':
        qs = qs.filter(ok=False)
    if q:
        qs = qs.filter(Q(display_name__icontains=q) | Q(text__icontains=q) | Q(detail__icontains=q))
    if day_from:
        qs = qs.filter(created_at__date__gte=day_from)
    if day_to:
        qs = qs.filter(created_at__date__lte=day_to)
    total = qs.count()
    rows = [{
        'id': item.id,
        'direction': item.direction,
        'chat_id': item.chat_id,
        'display_name': item.display_name,
        'kind': item.kind,
        'ok': item.ok,
        'text': item.text[:500],
        'detail': item.detail,
        'photo_url': item.photo_url,
        'ms': item.ms,
        'created_at': _iso(item.created_at),
    } for item in qs[offset:offset + limit]]
    return {'count': total, 'results': rows}
