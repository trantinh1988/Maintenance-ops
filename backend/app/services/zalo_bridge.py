"""Cầu nối Zalo ↔ luồng nút bấm của Telegram (2026-12-04).

OT, di chuyển, xin duyệt OT, Quên mật khẩu… viết cho Telegram: gửi tin bằng `telegram_api(token, 'sendMessage')`,
sửa tin (`editMessageText`) khi người dùng bấm nút, trả lời lượt bấm (`answerCallbackQuery`), nhớ trạng thái theo
chat (`tg:ot:<chat>`). Thay vì viết lại cho Zalo, người nhận Zalo có **chat ảo** `zl:<chat Zalo>`:

- `messaging.chat_ref(user)` trả chat Telegram (số) hoặc chat ảo (chuỗi) theo kênh của người đó; mọi chỗ chọn
  người nhận của OT / di chuyển / mật khẩu tạm / thiệp mời dùng hàm này.
- `telegram_service.telegram_api` thấy `chat_id` / `callback_query_id` là chat ảo → `call()` ở đây:
  · sendMessage → gửi Zalo (nút → mã trả lời, `messaging.render`), trả `message_id` ảo (đếm theo chat);
  · editMessageText → Zalo không sửa được tin: gửi tin mới cùng `message_id` ảo (nội dung + nút không đổi = bỏ qua);
  · editMessageReplyMarkup → gửi dòng đầu tin + mã mới (không còn nút = chỉ cập nhật bản nhớ);
  · answerCallbackQuery → gửi câu trả lời khi là cảnh báo, hoặc lượt bấm không gửi tin nào khác;
  · deleteMessage, setMyCommands… → bỏ qua (Zalo không có).
- Token Telegram không có nhưng bot Zalo chạy → các luồng dùng `TOKEN` (giả), gửi tới chat Telegram thật bằng
  token giả = lỗi «Bot Telegram chưa có token».
- Mỗi tin ảo nhớ (3 ngày, cache `zl:msg:<chat>:<id>`) chữ + bàn phím; mã trả lời nhớ tin nó thuộc về, nên khi
  người dùng nhắn mã, `run_callback` dựng lại đúng `message` như Telegram gửi kèm callback (`_drop_task_row`,
  `_decision_action` đọc chữ / nút của tin). Callback giả đi vào `telegram_actions.handle_callback`: cùng kiểm
  người (chat ảo → ZaloChat đã liên kết, đang làm), cùng hàm nghiệp vụ, không có đường tắt riêng cho Zalo.
"""
import contextlib
import contextvars
import html
import logging

from django.core.cache import cache

logger = logging.getLogger(__name__)

PREFIX = 'zl:'
TOKEN = 'zalo-bridge'
MSG_TTL = 3 * 24 * 3600

_scope = contextvars.ContextVar('zalo_bridge_scope', default=None)


def is_ref(chat_id):
    return isinstance(chat_id, str) and chat_id.startswith(PREFIX) and len(chat_id) > len(PREFIX)


def ref(zalo_chat_id):
    return f'{PREFIX}{zalo_chat_id}'


def zalo_id(chat_ref):
    return chat_ref[len(PREFIX):]


def handles(payload):
    payload = payload if isinstance(payload, dict) else {}
    return is_ref(payload.get('chat_id')) or is_ref(payload.get('callback_query_id'))


# ---------------------------------------------------------------- tin ảo

def _msg_key(chat, mid):
    return f'zl:msg:{chat}:{mid}'


def new_message_id(chat):
    key = f'zl:mid:{chat}'
    try:
        if cache.add(key, 1, MSG_TTL * 10):
            return 1
        return int(cache.incr(key))
    except Exception:
        import time
        return int(time.time() * 1000) % 1_000_000_000


def remember(chat, mid, text, *, is_html, markup=None):
    try:
        cache.set(_msg_key(chat, mid), {'text': text or '', 'html': bool(is_html), 'markup': markup or None}, MSG_TTL)
    except Exception:
        logger.warning('zalo bridge remember failed', exc_info=True)


def recall(chat, mid):
    if not mid:
        return None
    try:
        return cache.get(_msg_key(chat, mid))
    except Exception:
        return None


def fake_message(chat, mid):
    """`message` kiểu Telegram của tin ảo (chữ thường, không HTML — như Telegram gửi kèm callback)."""
    chat_ref = ref(chat)
    message = {'chat': {'id': chat_ref, 'type': 'private'}, 'from': {'id': chat_ref}, 'message_id': mid}
    stored = recall(chat, mid)
    if stored:
        text = stored.get('text') or ''
        if stored.get('html'):
            from app.services.telegram_service import _html_message_to_plain
            text = _html_message_to_plain(text)
        message['text'] = text
        if stored.get('markup'):
            message['reply_markup'] = stored['markup']
    return message


# ---------------------------------------------------------------- phạm vi một lượt «bấm»

@contextlib.contextmanager
def callback_scope():
    token = _scope.set({'sent': 0})
    try:
        yield
    finally:
        _scope.reset(token)


def _mark_sent():
    state = _scope.get()
    if state is not None:
        state['sent'] += 1


# ---------------------------------------------------------------- Bot API giả

def _ok(result=True):
    return {'ok': True, 'result': result}


def _deliver(chat, mid, text, is_html, markup, *, secret=False):
    from app.services import messaging

    body = text if is_html else html.escape(text or '', quote=False)
    ok, error = messaging.send_rendered(
        chat, body, markup, mid=mid, kind='bridge',
        log_text='(đã ẩn — tin chứa mật khẩu tạm)' if secret else None,
    )
    if not ok:
        raise RuntimeError(error or 'Gửi Zalo lỗi')
    _mark_sent()


def _send(payload):
    chat = zalo_id(payload['chat_id'])
    text = str(payload.get('text') or '')
    is_html = str(payload.get('parse_mode') or '').upper() == 'HTML'
    markup = payload.get('reply_markup') or None
    secret = bool(payload.get('_secret'))
    mid = new_message_id(chat)
    # Tin có mật khẩu tạm: không giữ chữ trong cache (bản nhớ chỉ để dựng lại tin khi bấm mã).
    remember(chat, mid, '' if secret else text, is_html=is_html, markup=markup)
    _deliver(chat, mid, text, is_html, markup, secret=secret)
    return _ok({'message_id': mid, 'chat': {'id': payload['chat_id']}, 'text': text})


def _same_markup(a, b):
    rows = lambda m: (m or {}).get('inline_keyboard') or []  # noqa: E731
    return rows(a) == rows(b)


def _edit(payload):
    chat = zalo_id(payload['chat_id'])
    mid = payload.get('message_id')
    text = str(payload.get('text') or '')
    is_html = str(payload.get('parse_mode') or '').upper() == 'HTML'
    markup = payload.get('reply_markup') or None
    if not mid:
        return _send(payload)
    previous = recall(chat, mid)
    if previous and previous.get('text') == text and _same_markup(previous.get('markup'), markup):
        return _ok({'message_id': mid})
    remember(chat, mid, text, is_html=is_html, markup=markup)
    _deliver(chat, mid, text, is_html, markup)
    return _ok({'message_id': mid})


def _edit_markup(payload):
    chat = zalo_id(payload['chat_id'])
    mid = payload.get('message_id')
    markup = payload.get('reply_markup') or None
    previous = recall(chat, mid)
    if not previous:
        return _ok()
    if _same_markup(previous.get('markup'), markup):
        return _ok()
    remember(chat, mid, previous.get('text') or '', is_html=previous.get('html'), markup=markup)
    if (markup or {}).get('inline_keyboard'):
        head = (previous.get('text') or '').split('\n', 1)[0]
        _deliver(chat, mid, head, previous.get('html'), markup)
    return _ok()


def _answer(payload):
    chat = zalo_id(payload['callback_query_id'])
    text = str(payload.get('text') or '').strip()
    alert = bool(payload.get('show_alert'))
    state = _scope.get()
    if text and (alert or state is None or not state['sent']):
        from app.services import messaging
        messaging.send_plain(chat, ('⚠️ ' if alert else '') + html.escape(text, quote=False), kind='reply')
    return _ok()


IGNORED = {'deleteMessage', 'sendChatAction', 'setMyCommands', 'deleteMyCommands', 'pinChatMessage'}


def call(method, payload):
    """`telegram_api` cho chat ảo. Lỗi gửi → RuntimeError (như Telegram từ chối)."""
    payload = payload or {}
    if method == 'sendMessage':
        return _send(payload)
    if method == 'editMessageText':
        return _edit(payload)
    if method == 'editMessageReplyMarkup':
        return _edit_markup(payload)
    if method == 'answerCallbackQuery':
        return _answer(payload)
    if method in IGNORED:
        return _ok()
    raise RuntimeError(f'Zalo chưa hỗ trợ {method}')


# ---------------------------------------------------------------- vào: mã trả lời → callback Telegram

def run_callback(chat_id, data, mid=None):
    """Người dùng Zalo nhắn mã của một nút → xử lý như bấm nút trên Telegram."""
    from app.services import telegram_actions

    message = fake_message(chat_id, mid)
    chat_ref = ref(chat_id)
    callback = {'id': chat_ref, 'from': {'id': chat_ref}, 'message': message, 'data': data}
    with callback_scope():
        telegram_actions.handle_callback(None, callback)


def fake_text_message(chat_id, text):
    chat_ref = ref(chat_id)
    return {'chat': {'id': chat_ref, 'type': 'private'}, 'from': {'id': chat_ref}, 'message_id': None,
            'text': text}
