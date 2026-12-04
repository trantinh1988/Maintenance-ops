"""Một người — một kênh nhận tin: Telegram hoặc Zalo (người dùng chốt 2026-12-03).

- Kênh của người: chỉ liên kết một kênh → kênh đó; liên kết cả hai → Telegram, trừ khi đã chọn Zalo làm kênh
  chính (`ZaloChat.prefer`). `channel_of(user)`.
- Bật / tắt từng kênh (tab Gửi việc, 2026-12-04): Telegram = `MessagingSettings.telegram_enabled`, Zalo =
  `ZaloSettings.is_active`. Kênh chính đang tắt → gửi ở kênh còn lại nếu người đó đã liên kết; cả hai tắt =
  không gửi (`_deliver` ghi «Kênh nhận tin đang tắt»). Bot Telegram chưa có token / token không đọc được = coi như
  kênh Telegram tắt (`telegram_ready`).
- Luồng nút bấm của Telegram (OT, di chuyển, xin duyệt OT, Quên mật khẩu) chọn người nhận bằng `chat_ref(user)`
  (chat Telegram hoặc chat ảo `zl:<id>`) — services/zalo_bridge.py chuyển sang Zalo. Thiệp mời, thông báo nghỉ lễ,
  nhắc HR gửi bằng `send_to(user, …)`.
- Tin công việc / giám sát / cảnh báo / vật tư đều đi qua `telegram_service._deliver` → gọi `deliver_zalo` khi
  kênh là Zalo. Nội dung giữ nguyên chữ của tin Telegram, chỉ đổi định dạng (`to_zalo_html`):
  · `<a href>` Zalo bỏ link → ghi link trần (Zalo tự biến thành link bấm được);
  · `<blockquote>` Zalo bỏ thẻ và dính chữ → xuống dòng;
  · `<code>`, `<pre>`, `<span>`… → chữ thường.
  Tin > 2000 ký tự (trần của Zalo) tách thành nhiều tin theo dòng.
- Zalo không có nút bấm: mỗi nút callback của Telegram thành **mã trả lời** (A1, A2…, đếm tiếp theo từng chat,
  nhớ 3 ngày ở cache `zl:act:<chat>:<MÃ>` → {callback_data, tin ảo}; cùng tin + cùng nút giữ mã cũ). Dòng mã đặt ngay dưới tiêu đề thẻ vì Zalo thu gọn
  tin dài («Xem thêm»). Nút link (url) → ghi «Tên nút: link»; link việc rút gọn thành /t/<mã> (`short_url`, FE utils/shortLink.js). Trả lời mã → `zalo_actions.dispatch`.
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

CODE_COLOR = '#0068ff'  # mã trả lời in đậm màu xanh Zalo (thuộc tính style của thẻ b — docs Zalo Bot API)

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


def telegram_ready():
    """Kênh Telegram gửi được: đang bật + bot có token đọc được (token hỏng / chưa nhập = coi như tắt)."""
    if not telegram_enabled():
        return False
    try:
        from app.services.telegram_service import bot_token, get_settings

        return bool(bot_token(get_settings()))
    except Exception:
        return False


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
    has_tg = bool(getattr(user, 'telegram_chat_id', None)) and telegram_ready()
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


SHORT_KINDS = {'maintenance': 'm', 'incident': 'i', 'repair': 'r', 'construction': 'c', 'project': 'p'}
SHORT_LEAD_PAGES = {'/assignments': 'm', '/incidents': 'i', '/repairs': 'r', '/assignments/construction': 'c'}


def short_url(url):
    """Link việc dài → /t/<mã> (frontend utils/shortLink.js mở lại đúng trang). Zalo không ẩn được link sau chữ.

    /tasks?source_type=&source_id=&day= → /t/<k><id>-<yymmdd>; /<trang nguồn>?id= → /t/<k><id>.
    Link có tham số khác (vd. complete=1) hoặc không khớp → giữ nguyên.
    """
    from datetime import date
    from urllib.parse import parse_qs, urlsplit, urlunsplit

    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    if parts.scheme not in ('http', 'https') or not parts.netloc:
        return url
    query = parse_qs(parts.query, keep_blank_values=True)
    if any(len(values) != 1 for values in query.values()):
        return url
    flat = {key: values[0] for key, values in query.items()}
    path = parts.path.rstrip('/') or '/'
    code = None
    if path == '/tasks' and set(flat) == {'source_type', 'source_id', 'day'}:
        kind = SHORT_KINDS.get(flat['source_type'])
        try:
            day = date.fromisoformat(flat['day'])
        except ValueError:
            day = None
        if kind and flat['source_id'].isdigit() and day:
            code = f"{kind}{int(flat['source_id'])}-{day:%y%m%d}"
    elif path in SHORT_LEAD_PAGES and set(flat) == {'id'} and flat['id'].isdigit():
        code = f"{SHORT_LEAD_PAGES[path]}{int(flat['id'])}"
    if not code:
        return url
    return urlunsplit((parts.scheme, parts.netloc, f'/t/{code}', '', ''))


def _link(match):
    url = short_url(html.unescape(match.group(1)).strip())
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


def _code_key(chat_id, code):
    return f'zl:act:{chat_id}:{code}'


def register_code(chat_id, data, mid=None):
    """Cấp mã cho một nút. Cùng tin ảo (mid) + cùng nút → giữ mã cũ: tin «sửa» (gửi lại) không đổi mã người
    dùng đang nhìn (danh sách chọn người bấm nhiều lần)."""
    reuse_key = f'zl:mcodes:{chat_id}:{mid}' if mid else None
    if reuse_key:
        try:
            known = cache.get(reuse_key) or {}
            code = known.get(data)
            if code:
                entry = cache.get(_code_key(chat_id, code))
                if isinstance(entry, dict) and entry.get('d') == data and entry.get('m') == mid:
                    cache.set(_code_key(chat_id, code), entry, CODE_TTL)
                    return code
        except Exception:
            known = {}
    else:
        known = {}
    code = _next_code(chat_id)
    try:
        cache.set(_code_key(chat_id, code), {'d': data, 'm': mid}, CODE_TTL)
        if reuse_key:
            known[data] = code
            cache.set(reuse_key, known, CODE_TTL)
    except Exception:
        logger.warning('zalo code store failed', exc_info=True)
    return code


def lookup_entry(chat_id, text):
    """Tin trả lời là một mã (A12, a 12) đã cấp cho CHÍNH chat này → (mã, callback_data, mid tin ảo)."""
    match = CODE_RE.match(text or '')
    if not match:
        return None, None, None
    code = f'{match.group(1).upper()}{int(match.group(2))}'
    try:
        entry = cache.get(_code_key(chat_id, code))
    except Exception:
        entry = None
    if isinstance(entry, dict):
        return code, entry.get('d'), entry.get('m')
    if isinstance(entry, str):  # mã cấp trước 2026-12-04
        return code, entry, None
    return code, None, None


def lookup_code(chat_id, text):
    code, data, _mid = lookup_entry(chat_id, text)
    return code, data


_NUM_PREFIX = re.compile(r'^\d+\.\s*')


def markup_lines(chat_id, markup, mid=None):
    """inline_keyboard → (dòng mã trả lời, dòng link). Mỗi nút callback một mã."""
    codes, links = [], []
    for row in (markup or {}).get('inline_keyboard') or []:
        for button in row or []:
            label = _NUM_PREFIX.sub('', str(button.get('text') or '').strip())
            if button.get('url'):
                links.append(f'{html.escape(label, quote=False)}: {short_url(button["url"])}')
                continue
            data = str(button.get('callback_data') or '')
            if not data:
                continue
            codes.append(f'<b style="color:{CODE_COLOR}">{register_code(chat_id, data, mid)}</b> '
                         f'{html.escape(label, quote=False)}')
    return codes, links


def _with_codes(body, codes, links):
    """Chèn khối mã ngay sau dòng tiêu đề (Zalo thu gọn tin dài, mã phải luôn thấy)."""
    if not codes and not links:
        return body
    block = []
    if codes:
        block.append('↩️ Nhắn mã: ' + ' · '.join(codes))
    block.extend(links)
    head, sep, rest = body.partition('\n')
    joined = '\n'.join(block)
    return f'{head}\n{joined}\n{rest}' if sep else f'{head}\n{joined}'


def render(chat_id, text, markup=None, mid=None):
    """Chữ Telegram (HTML) + bàn phím → danh sách tin Zalo (HTML) đã chèn mã."""
    codes, links = markup_lines(chat_id, markup, mid)
    body = _with_codes(to_zalo_html(text), codes, links)
    return split_text(body)


def send_rendered(chat_id, text, markup=None, *, mid=None, kind='reply', log_text=None):
    """Gửi một tin HTML (kiểu Telegram) vào chat Zalo. Trả (ok, lỗi). Không raise."""
    from app.services import zalo_bridge, zalo_service

    row = zalo_service.get_settings()
    if row is None or not row.is_active or not zalo_service.bot_token(row):
        return False, 'Bot Zalo đang tắt hoặc chưa có token'
    if mid is None:
        mid = zalo_bridge.new_message_id(chat_id)
        zalo_bridge.remember(chat_id, mid, text, is_html=True, markup=markup)
    parts = render(chat_id, text, markup, mid)
    for part in parts:
        result = zalo_service.send_text(row, chat_id, part, kind=kind, parse_mode='html', log_text=log_text)
        if not result.get('ok'):
            return False, result.get('error') or 'Gửi Zalo lỗi'
    return True, ''


def deliver_zalo(user, text, markup=None, kind='work', chat=None):
    """Gửi một tin (đã dựng cho Telegram, HTML) qua Zalo. Trả (ok, lỗi)."""
    chat = chat or zalo_chat_of(user)
    if chat is None:
        return False, 'Chưa liên kết Zalo'
    return send_rendered(chat.chat_id, text, markup, kind=kind)


def send_plain(chat_id, text, kind='reply', markup=None):
    """Trả lời trong chat Zalo (không cần người đã liên kết). Lỗi không raise."""
    ok, _error = send_rendered(chat_id, text, markup, kind=kind)
    return ok


# ---------------------------------------------------------------- người nhận cho các luồng nút bấm Telegram

def chat_ref(user):
    """Nơi gửi tin cho người này theo kênh: chat Telegram (số), chat ảo Zalo `zl:<id>` (zalo_bridge) hoặc None.
    Bot Telegram chưa có token nhưng kênh Telegram không bị tắt → vẫn trả chat Telegram (như trước khi có Zalo:
    gửi lỗi «chưa có token» và ghi nhật ký). Kênh Telegram bị tắt ở tab Gửi việc → không trả."""
    if user is None:
        return None
    channel = channel_of(user)
    if channel == CHANNEL_ZALO:
        from app.services import zalo_bridge
        chat = zalo_chat_of(user)
        if chat is not None:
            return zalo_bridge.ref(chat.chat_id)
    if getattr(user, 'telegram_chat_id', None) and (channel == CHANNEL_TELEGRAM or telegram_enabled()):
        return user.telegram_chat_id
    return None


def bot_token_for(chat, tg_row=None):
    """Token đưa vào telegram_api cho chat này: token giả cho chat ảo Zalo, token thật cho chat Telegram."""
    from app.services import zalo_bridge

    if zalo_bridge.is_ref(chat):
        return zalo_bridge.TOKEN if zalo_ready() else ''
    from app.services.telegram_service import bot_token, get_settings
    if not telegram_enabled():
        return ''
    return bot_token(tg_row if tg_row is not None else get_settings())


def bridge_token():
    """Token cho các luồng gửi nhiều người (OT, di chuyển): token Telegram thật nếu có, không thì token giả khi
    bot Zalo chạy (tin tới người dùng Telegram sẽ lỗi «chưa có token», người dùng Zalo vẫn nhận)."""
    from app.services import zalo_bridge
    from app.services.telegram_service import bot_token, get_settings

    token = bot_token(get_settings()) if telegram_enabled() else ''
    if token:
        return token
    return zalo_bridge.TOKEN if zalo_ready() else ''


def send_to(user, text, *, parse_mode='HTML', markup=None, kind='work'):
    """Gửi một tin cho người theo kênh của họ. Lỗi → RuntimeError (như telegram_service.send_text)."""
    channel = channel_of(user)
    if channel is None and getattr(user, 'telegram_chat_id', None) and telegram_enabled():
        channel = CHANNEL_TELEGRAM  # bot Telegram chưa có token: send_text báo lỗi như trước khi có Zalo
    if channel is None:
        raise RuntimeError('Chưa liên kết Telegram / Zalo hoặc kênh đang tắt')
    if channel == CHANNEL_ZALO:
        body = text if str(parse_mode or '').upper() == 'HTML' else html.escape(text or '', quote=False)
        ok, error = deliver_zalo(user, body, markup, kind=kind)
        if not ok:
            raise RuntimeError(error)
        return {'ok': True, 'channel': CHANNEL_ZALO}
    from app.services.telegram_service import get_settings, send_text
    return send_text(get_settings(), user.telegram_chat_id, text, parse_mode=parse_mode, reply_markup=markup)
