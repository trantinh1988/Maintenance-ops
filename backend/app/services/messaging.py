"""Một người — một kênh nhận tin: Telegram hoặc Zalo (người dùng chốt 2026-12-03).

- Kênh của người: chỉ liên kết một kênh → kênh đó; liên kết cả hai → Telegram, trừ khi đã chọn Zalo làm kênh
  chính (`ZaloChat.prefer`). `channel_of(user)`.
- Bật / tắt từng kênh (tab Gửi việc, 2026-12-04): Telegram = `MessagingSettings.telegram_enabled`, Zalo =
  `ZaloSettings.is_active`. Kênh chính đang tắt → gửi ở kênh còn lại nếu người đó đã liên kết; cả hai tắt =
  không gửi (`_deliver` ghi «Kênh nhận tin đang tắt»). Chỉ áp cho tin đi qua `_deliver` — OT / di chuyển, Quên
  mật khẩu, thiệp mời, thông báo nghỉ lễ vẫn gửi Telegram (chưa có trên Zalo).
- Tin công việc / giám sát / cảnh báo / vật tư đều đi qua `telegram_service._deliver` → gọi `deliver_zalo` khi
  kênh là Zalo. Nội dung giữ nguyên chữ của tin Telegram, chỉ đổi định dạng (`to_zalo_html`):
  · `<a href>` Zalo bỏ link → ghi link trần (Zalo tự biến thành link bấm được);
  · `<blockquote>` Zalo bỏ thẻ và dính chữ → xuống dòng;
  · `<code>`, `<pre>`, `<span>`… → chữ thường.
  Tin > 2000 ký tự (trần của Zalo) tách thành nhiều tin theo dòng.
- Zalo không có nút bấm: mỗi nút callback của Telegram thành **mã trả lời** (A1, A2…, đếm tiếp theo từng chat,
  nhớ 3 ngày ở cache `zl:act:<chat>:<MÃ>` → callback_data). Dòng mã đặt ngay dưới tiêu đề thẻ vì Zalo thu gọn
  tin dài («Xem thêm»). Nút link (url) → ghi «Tên nút: link». Trả lời mã → `zalo_actions.dispatch`.
"""
import html
import logging
import re

from django.core.cache import cache
from django.db.models import Q
from django.utils import timezone

logger = logging.getLogger(__name__)

TEXT_LIMIT = 1990  # Zalo: tối đa 2000 ký tự / tin (thử thật 2026-12-04: 2001 → lỗi 400)
CODE_TTL = 3 * 24 * 3600
CODE_MAX = 999
CODE_RE = re.compile(r'^\s*([A-Za-z])\s*(\d{1,3})\s*$')

CHANNEL_TELEGRAM = 'telegram'
CHANNEL_ZALO = 'zalo'


# ---------------------------------------------------------------- kênh của người

_channel_table = {'ok': False, 'at': 0.0}


def _channel_table_ready():
    import time

    from django.db import connection

    now = time.monotonic()
    if _channel_table['ok'] or now - _channel_table['at'] < 60:
        return _channel_table['ok']
    _channel_table['at'] = now
    try:
        _channel_table['ok'] = 'messaging_settings' in set(connection.introspection.table_names())
    except Exception:
        return False
    return _channel_table['ok']


def telegram_enabled():
    """Kênh Telegram đang bật cho tin công việc (chưa có bảng = bật như trước)."""
    if not _channel_table_ready():
        return True
    from app.models import MessagingSettings

    value = MessagingSettings.objects.filter(pk=1).values_list('telegram_enabled', flat=True).first()
    return True if value is None else bool(value)


def set_telegram_enabled(value):
    if not _channel_table_ready():
        raise ValueError('CSDL chưa cập nhật (migration 0233) — chưa tắt được kênh Telegram')
    from app.models import MessagingSettings

    MessagingSettings.objects.update_or_create(pk=1, defaults={'telegram_enabled': bool(value)})


def zalo_enabled():
    """Công tắc kênh Zalo (ZaloSettings.is_active); None khi chưa có bảng Zalo."""
    from app.services import zalo_service

    row = zalo_service.get_settings()
    return None if row is None else bool(row.is_active)


def set_zalo_enabled(value):
    from app.services import zalo_service

    row = zalo_service.get_settings()
    if row is None:
        raise ValueError('CSDL chưa cập nhật (migration 0231) — chưa có bot Zalo')
    if bool(value) and not zalo_service.bot_token(row):
        raise ValueError('Chưa có token bot Zalo — nhập ở tab Zalo trước')
    if row.is_active != bool(value):
        row.is_active = bool(value)
        row.save(update_fields=['is_active', 'updated_at'])


def zalo_ready():
    """Bot Zalo gửi được (có bảng + token + đang bật)."""
    from app.services import zalo_service

    row = zalo_service.get_settings()
    return bool(row is not None and row.is_active and zalo_service.bot_token(row))


def is_linked(user):
    """Đã liên kết ít nhất một kênh (không xét kênh đang bật / tắt)."""
    if user is None:
        return False
    return bool(getattr(user, 'telegram_chat_id', None)) or zalo_chat_of(user) is not None


def zalo_chat_of(user):
    """ZaloChat đã liên kết với đúng bản ghi này (không suy theo hồ sơ / tài khoản — như telegram_chat_id)."""
    from app.services import zalo_service

    if user is None or not getattr(user, 'pk', None) or not zalo_service.tables_ready():
        return None
    from app.models import ZaloChat

    return ZaloChat.objects.filter(user_id=user.pk).order_by('-linked_at', '-id').first()


def channel_of(user, zalo_chat=None):
    """'telegram' | 'zalo' | None."""
    if user is None:
        return None
    has_tg = bool(getattr(user, 'telegram_chat_id', None)) and telegram_enabled()
    chat = zalo_chat if zalo_chat is not None else zalo_chat_of(user)
    if chat is not None and not zalo_ready():
        chat = None
    if chat is not None and (chat.prefer or not has_tg):
        return CHANNEL_ZALO
    if has_tg:
        return CHANNEL_TELEGRAM
    return None


def reachable(user):
    return channel_of(user) is not None


def reachable_q(prefix=''):
    """Q cho queryset User: đã liên kết Telegram hoặc Zalo. prefix='staff_profile__' cho quan hệ."""
    from app.services import zalo_service

    query = Q(**{f'{prefix}telegram_chat_id__isnull': False})
    if zalo_service.tables_ready():
        query |= Q(**{f'{prefix}zalo_chats__isnull': False})
    return query


def any_channel(tg_row):
    """Có ít nhất một bot gửi được: Telegram có token hoặc Zalo có token."""
    from app.services.telegram_service import bot_token

    return (bool(bot_token(tg_row)) and telegram_enabled()) or zalo_ready()


# ---------------------------------------------------------------- định dạng

_A_RE = re.compile(r'<a\s+[^>]*href="([^"]*)"[^>]*>(.*?)</a>', re.I | re.S)
_TAG_RE = re.compile(r'</?([a-zA-Z0-9-]+)(?:\s[^>]*)?>')
KEEP_TAGS = {'b', 'strong', 'i', 'em', 'u', 's', 'del', 'strike'}


def _link(match):
    url = html.unescape(match.group(1)).strip()
    label = _TAG_RE.sub('', match.group(2)).strip()
    if not url:
        return label
    plain = html.unescape(label)
    if not plain or plain == url or plain.startswith('http'):
        return url
    return f'{label}: {url}'


def to_zalo_html(text):
    """HTML Telegram → HTML Zalo hiện được (xem docstring đầu file)."""
    body = _A_RE.sub(_link, text or '')
    body = re.sub(r'<blockquote[^>]*>', '\n', body, flags=re.I)
    body = re.sub(r'</blockquote>', '\n', body, flags=re.I)

    def keep(match):
        return match.group(0) if match.group(1).lower() in KEEP_TAGS else ''

    body = _TAG_RE.sub(keep, body)
    body = re.sub(r'\n{3,}', '\n\n', body)
    return body.strip()


def split_text(text, limit=TEXT_LIMIT):
    """Tách theo dòng để mỗi tin ≤ limit ký tự (dòng quá dài thì cắt cứng)."""
    if len(text) <= limit:
        return [text]
    parts, current = [], ''
    for line in text.split('\n'):
        while len(line) > limit:
            if current:
                parts.append(current)
                current = ''
            parts.append(line[:limit])
            line = line[limit:]
        candidate = f'{current}\n{line}' if current else line
        if len(candidate) > limit:
            parts.append(current)
            current = line
        else:
            current = candidate
    if current:
        parts.append(current)
    return parts


# ---------------------------------------------------------------- mã trả lời thay nút

def _next_code(chat_id):
    key = f'zl:actn:{chat_id}'
    try:
        if cache.add(key, 1, CODE_TTL * 10):
            n = 1
        else:
            n = cache.incr(key)
        if n > CODE_MAX:
            cache.set(key, 1, CODE_TTL * 10)
            n = 1
    except Exception:
        n = int(timezone.now().timestamp()) % CODE_MAX + 1
    return f'A{n}'


def register_code(chat_id, data):
    code = _next_code(chat_id)
    try:
        cache.set(f'zl:act:{chat_id}:{code}', data, CODE_TTL)
    except Exception:
        logger.warning('zalo code store failed', exc_info=True)
    return code


def lookup_code(chat_id, text):
    """Tin trả lời là một mã (A12, a 12) đã cấp cho chat này → callback_data, không thì None."""
    match = CODE_RE.match(text or '')
    if not match:
        return None, None
    code = f'{match.group(1).upper()}{int(match.group(2))}'
    try:
        return code, cache.get(f'zl:act:{chat_id}:{code}')
    except Exception:
        return code, None


_NUM_PREFIX = re.compile(r'^\d+\.\s*')
# Thao tác chưa có trên Zalo (GĐ4): bỏ nút, ghi chú một dòng.
UNSUPPORTED_PREFIXES = ('ot', 'tv')


def markup_lines(chat_id, markup):
    """inline_keyboard → (dòng mã trả lời, dòng link). Mỗi nút callback một mã."""
    codes, links = [], []
    for row in (markup or {}).get('inline_keyboard') or []:
        for button in row or []:
            label = _NUM_PREFIX.sub('', str(button.get('text') or '').strip())
            if button.get('url'):
                links.append(f'{label}: {button["url"]}')
                continue
            data = str(button.get('callback_data') or '')
            if not data or data.split(':', 1)[0] in UNSUPPORTED_PREFIXES:
                continue
            codes.append(f'{register_code(chat_id, data)} = {html.escape(label, quote=False)}')
    return codes, links


def _with_codes(body, codes, links):
    """Chèn khối mã ngay sau dòng tiêu đề (Zalo thu gọn tin dài, mã phải luôn thấy)."""
    if not codes and not links:
        return body
    block = []
    if codes:
        block.append('↩️ <b>Trả lời mã:</b> ' + ' · '.join(codes))
    block.extend(links)
    head, sep, rest = body.partition('\n')
    joined = '\n'.join(block)
    return f'{head}\n{joined}\n{rest}' if sep else f'{head}\n{joined}'


def render(chat_id, text, markup=None):
    """Chữ Telegram + bàn phím → danh sách tin Zalo (HTML) đã chèn mã."""
    codes, links = markup_lines(chat_id, markup)
    body = _with_codes(to_zalo_html(text), codes, links)
    return split_text(body)


def deliver_zalo(user, text, markup=None, kind='work', chat=None):
    """Gửi một tin (đã dựng cho Telegram) qua Zalo. Trả (ok, lỗi)."""
    from app.services import zalo_service

    chat = chat or zalo_chat_of(user)
    row = zalo_service.get_settings()
    if chat is None or row is None or not zalo_service.bot_token(row):
        return False, 'Chưa liên kết Zalo' if chat is None else 'Bot Zalo chưa có token'
    error = ''
    ok = True
    for part in render(chat.chat_id, text, markup):
        result = zalo_service.send_text(row, chat.chat_id, part, kind=kind, parse_mode='html')
        if not result.get('ok'):
            ok = False
            error = result.get('error') or 'Gửi Zalo lỗi'
            break
    return ok, error


def send_plain(chat_id, text, kind='reply', markup=None):
    """Trả lời trong chat Zalo (không cần người đã liên kết). Lỗi không raise."""
    from app.services import zalo_service

    row = zalo_service.get_settings()
    if row is None or not zalo_service.bot_token(row):
        return False
    ok = True
    for part in render(chat_id, text, markup):
        ok = zalo_service.send_text(row, chat_id, part, kind=kind, parse_mode='html').get('ok') and ok
    return ok
