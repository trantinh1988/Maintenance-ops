"""Hai chiều trên Zalo (GĐ3): mã trả lời thay nút bấm, ảnh hiện trường, ghi chú ngày.

Tin việc gửi qua Zalo mang dòng «↩️ Nhắn mã: A12 ▶️ Bắt đầu làm · A13 📝 Ghi chú …» (services/messaging.py
ghi mã → callback_data của nút Telegram). Người dùng nhắn mã → `dispatch`:
- st / pt / pw / pj (trạng thái việc, tiến độ dự án, «Đã làm hôm nay», chuyển Chờ nghiệm thu) → gọi ĐÚNG hàm xử lý
  nút của Telegram (`telegram_actions.apply_action`, `telegram_project_actions.HANDLERS`) dưới `set_current_user`
  + `via_telegram` → trả lời kết quả + mã của bước kế tiếp (`telegram_actions._render`).
- 📷 Ảnh / 📝 Ghi chú → `telegram_photos._prepare` (cùng luật: người phụ trách, việc đang mở, hôm nay trong khoảng
  việc, 120 phút sau Hoàn thành) → phiên 10 phút ở cache `zl:sess:<chat>`; ảnh đến (photo_url của Zalo, chỉ tải từ
  máy chủ ảnh Zalo — `PHOTO_HOSTS`) → `add_work_photo`; chữ đến → nối dòng vào ghi chú ngày. Nhắn «xong» = đóng phiên.
- ot / tv (tăng ca, di chuyển, xin / duyệt OT, xác nhận giờ) → `zalo_bridge.run_callback`: callback giả vào
  `telegram_actions.handle_callback` (cùng kiểm người, cùng hàm nghiệp vụ). Ảnh khi đang chờ ảnh OT / di chuyển →
  `telegram_overtime.handle_photo_message`; giờ / lý do gõ tay của «Cần ở lại» → `handle_text_message`;
  «dichuyen» (có hoặc không «/») → `telegram_travel.handle_command`.
Người không liên kết / đã nghỉ việc: không đổi gì. Nhật ký ghi vào TelegramMessageLog (kind action, «[Zalo] …»).

Ảnh chỉ tải từ máy chủ ảnh của Zalo (https, `PHOTO_HOSTS`), KHÔNG theo chuyển hướng (link hợp lệ chuyển sang máy
nội bộ = SSRF), tối đa 8 MB; nội dung phải là JPEG / PNG / WEBP (`prepare_work_image` kiểm lại khi lưu).
Mọi chữ người dùng / tên việc đưa vào tin trả lời (HTML) đều qua `html.escape`.
"""
import html
import logging
import time
import urllib.error
import urllib.parse
import urllib.request

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.utils import timezone

from app.models import TelegramMessageLog

logger = logging.getLogger(__name__)

SESSION_TTL = 600
PHOTO_MAX = 8 * 1024 * 1024
# Ảnh người dùng gửi cho bot nằm ở photo-stal-*.zdn.vn (thử thật 2026-12-04). Chỉ tải từ máy chủ của Zalo.
PHOTO_HOSTS = ('.zdn.vn', '.zadn.vn', '.zalo.me', '.zaloapp.com')
DONE_WORDS = {'xong', 'xong.', 'done', 'ok xong', 'het', 'hết'}
HELP_TTL = 3600
TRAVEL_WORDS = {'dichuyen', 'di chuyen', 'di chuyển', 'dichuyển', 'dc'}
BRIDGED_PREFIXES = ('ot', 'tv', 'sg')
OT_PHOTO_MODES = ('start_photo', 'end_photo', 'travel_photo')
OT_TEXT_MODES = ('stay_time_text', 'stay_reason_text')
IMAGE_MAGIC = (b'\xff\xd8\xff', b'\x89PNG\r\n\x1a\n', b'RIFF')


def _e(value):
    return html.escape(str(value or ''), quote=False)


def _session_key(chat_id):
    return f'zl:sess:{chat_id}'


def _reply(chat_id, text, markup=None):
    from app.services.messaging import send_plain

    return send_plain(chat_id, text, kind='reply', markup=markup)


def _log(user, detail, *, changed=True, source_type='', source_id=None):
    from app.services.telegram_service import _log as tg_log

    try:
        tg_log(user, kind=TelegramMessageLog.KIND_ACTION,
               status=TelegramMessageLog.STATUS_SENT if changed else TelegramMessageLog.STATUS_SKIPPED,
               detail=f'[Zalo] {detail}', source_type=source_type, source_id=source_id)
    except Exception:
        logger.warning('zalo action log failed', exc_info=True)


# ---------------------------------------------------------------- vào

def _ot_state(chat_id):
    from app.services import telegram_overtime as tgo, zalo_bridge
    try:
        return tgo._state(zalo_bridge.ref(chat_id))
    except Exception:
        return None


def awaiting_text(chat_id, user):
    """Đang chờ người này gõ chữ (ghi chú ngày, giờ / lý do OT) — chuỗi số là nội dung, không phải mã liên kết."""
    session = _get_session(chat_id, user)
    if session and session.get('mode') == 'note':
        return True
    from app.services import bot_doc_search, zalo_bridge
    if bot_doc_search.session_active(zalo_bridge.ref(chat_id), user.id):
        return True  # đang hỏi tài liệu: chuỗi 6 số (mã model…) là câu hỏi, không phải mã liên kết
    state = _ot_state(chat_id)
    return bool(state and state.get('mode') in OT_TEXT_MODES and state.get('user_id') == user.id)


def is_travel_text(text):
    from app.services.telegram_travel import is_command

    word = (text or '').strip().lower().lstrip('/')
    return is_command(text) or word in TRAVEL_WORDS


def dispatch(chat, user, *, text='', photo_url='', event=''):
    """Tin của người đã liên kết. Trả True nếu đã xử lý (đã trả lời)."""
    from app.services import messaging, zalo_bridge

    text = (text or '').strip()
    session = _get_session(chat.chat_id, user)
    if photo_url:
        state = _ot_state(chat.chat_id)
        if state and state.get('mode') in OT_PHOTO_MODES and state.get('user_id') == user.id:
            return _ot_photo(chat, photo_url)
        return _photo(chat, user, session, photo_url, caption=text)
    if not text:
        return False
    if session and text.lower() in DONE_WORDS:
        return _close(chat, session)
    code, data, mid = messaging.lookup_entry(chat.chat_id, text)
    if code:
        if not data:
            _reply(chat.chat_id, f'Mã {code} đã hết hạn hoặc không phải của bạn. Dùng mã trên tin mới nhất.')
            return True
        return handle_data(chat, user, data, mid=mid)
    state = _ot_state(chat.chat_id)
    if state and state.get('mode') in OT_TEXT_MODES:
        from app.services.telegram_overtime import handle_text_message
        with zalo_bridge.callback_scope():
            handled = handle_text_message(None, zalo_bridge.fake_text_message(chat.chat_id, text))
        if handled is not None:
            return True
    from app.services import bot_doc_search
    if bot_doc_search.zalo_wants(chat.chat_id, user, text, other_session=bool(session)):
        return bot_doc_search.handle_zalo(chat, user, text)
    if is_travel_text(text):
        from app.services.telegram_travel import handle_command
        with zalo_bridge.callback_scope():
            handle_command(None, zalo_bridge.fake_text_message(chat.chat_id, '/dichuyen'))
        return True
    if session and session.get('mode') == 'note':
        return _note(chat, user, session, text)
    if session and session.get('mode') == 'photo':
        _reply(chat.chat_id, 'Đang chờ ảnh. Gửi ảnh vào đây, hoặc nhắn «xong» để kết thúc.')
        return True
    return _help_once(chat)


def _help_once(chat):
    try:
        first = cache.add(f'zl:help:{chat.chat_id}', 1, HELP_TTL)
    except Exception:
        first = True
    if first:
        _reply(chat.chat_id, 'Bot nhận lệnh bằng <b>mã trả lời</b> in trên tin việc (ví dụ A12). '
                             'Nhắn đúng mã để cập nhật việc, gửi ảnh, ghi chú, tăng ca. '
                             'Nhắn <b>dichuyen</b> để ghi giờ di chuyển đi / về công trình. '
                             'Hỏi tài liệu kỹ thuật: nhắn <b>tl</b> + câu hỏi (ví dụ «tl cách reset tủ báo cháy»).')
    return True


# ---------------------------------------------------------------- mã → thao tác

def handle_data(chat, user, data, mid=None):
    from app.middleware.current_user import get_current_user, set_current_user
    from app.services import telegram_actions as ta
    from app.services.telegram_cleanup import via_telegram
    from app.services.telegram_project_actions import HANDLERS

    if data.startswith('test:'):
        _reply(chat.chat_id, f'✅ Bot đã nhận mã (thử nghiệm: {data[5:]}). Chưa đổi gì.')
        return True
    match = ta.CALLBACK_RE.match(data)
    if not match:
        _reply(chat.chat_id, 'Mã không hợp lệ.')
        return True
    prefix, action, obj_id, n = match.group(1), match.group(2), int(match.group(3)), int(match.group(4))
    if prefix == 'bd':
        # Ảnh trang tài liệu của câu trả lời tra cứu (services/bot_doc_search.py): obj_id = tài liệu, n = trang.
        from app.services import bot_doc_search, messaging, zalo_bridge
        chat_ref = zalo_bridge.ref(chat.chat_id)
        error = bot_doc_search.send_page(messaging.bot_token_for(chat_ref), chat_ref, user, obj_id, n)
        if error:
            _reply(chat.chat_id, '⚠️ ' + _e(error))
        return True
    if prefix == 'sg' and action in (ta.ACT_GROUP_PHOTO, ta.ACT_GROUP_NOTE):
        # «Cả công trình» của thẻ gom nhiều hệ thống: phiên ảnh / ghi chú Zalo cho mọi việc trên tin.
        from app.services import zalo_bridge
        ids = [obj for pre, obj, _n in ta._entries_from_message(zalo_bridge.fake_message(chat.chat_id, mid))
               if pre == 'st']
        if not ids:
            _reply(chat.chat_id, 'Tin đã cũ, mở lại tin việc mới nhất rồi nhắn mã.')
            return True
        mode = 'note' if action == ta.ACT_GROUP_NOTE else 'photo'
        return _open_session(chat, user, 'st', ids[0], mode, group_ids=ids)
    if prefix in BRIDGED_PREFIXES:
        from app.services import zalo_bridge
        try:
            zalo_bridge.run_callback(chat.chat_id, data, mid)
        except Exception:
            logger.exception('zalo bridged action failed %s', data)
            _reply(chat.chat_id, 'Không xử lý được. Thử lại hoặc mở Bảng công việc trên web.')
        return True
    if action in (ta.ACT_PHOTO, ta.ACT_NOTE) and prefix in ('st', 'pt'):
        return _open_session(chat, user, prefix, obj_id, 'note' if action == ta.ACT_NOTE else 'photo')
    if prefix == 'ph':
        session = _get_session(chat.chat_id, user)
        return _close(chat, session) if session else True
    handler = ta.apply_action if prefix == 'st' else HANDLERS.get(prefix)
    if handler is None:
        _reply(chat.chat_id, 'Mã không hợp lệ.')
        return True
    previous = get_current_user()
    set_current_user(user)
    try:
        with via_telegram():
            outcome = handler(user, obj_id, action)
    except Exception:
        logger.exception('zalo action failed %s#%s', prefix, obj_id)
        _reply(chat.chat_id, 'Không cập nhật được việc. Thử lại hoặc mở Bảng công việc trên web.')
        return True
    finally:
        set_current_user(previous)
    task = outcome.task
    found = task is not None or outcome.found
    markup = None
    if found:
        try:
            markup = ta._render(user, [(prefix, obj_id, n)],
                                confirming=(prefix, obj_id) if outcome.confirming else None)
        except Exception:
            logger.warning('zalo next codes failed', exc_info=True)
    head = ('⚠️ ' if outcome.alert else '✅ ' if outcome.changed else '') + _e(outcome.text or 'Đã nhận.')
    if markup and markup.get('inline_keyboard'):
        head += '\nBước tiếp theo:'
    _reply(chat.chat_id, head, markup=markup)
    if action in ta.WRITE_ACTIONS or not found:
        _log(user, f'{"Cập nhật" if outcome.changed else "Không đổi"} {prefix}#{obj_id}: {outcome.text}',
             changed=outcome.changed,
             source_type=outcome.source_type or getattr(task, 'source_type', '') or '',
             source_id=outcome.source_id if outcome.source_id is not None else getattr(task, 'source_id', None))
    return True


# ---------------------------------------------------------------- phiên ảnh / ghi chú

def _get_session(chat_id, user):
    try:
        session = cache.get(_session_key(chat_id))
    except Exception:
        return None
    if not session or session.get('user_id') != user.id or session.get('expires_at', 0) < time.time():
        return None
    return session


def _store(chat_id, session):
    session['expires_at'] = time.time() + SESSION_TTL
    try:
        cache.set(_session_key(chat_id), session, SESSION_TTL + 60)
    except Exception:
        logger.warning('zalo session store failed', exc_info=True)


def _open_session(chat, user, prefix, obj_id, mode, group_ids=None):
    from app.services.telegram_photos import _prepare, prepare_group

    if group_ids:
        outcome, session = prepare_group(user, list(group_ids), mode)
    else:
        outcome, session = _prepare(user, prefix, obj_id, mode)
    if session is None:
        _reply(chat.chat_id, '⚠️ ' + _e(outcome.text or 'Không mở được.'))
        return True
    _store(chat.chat_id, session)
    if mode == 'note':
        prompt = (f'📝 Ghi chú cho <b>{_e(session["label"])}</b>\nHôm nay còn vướng gì? Nhắn nội dung vào đây '
                  '(mỗi tin thành một dòng ghi chú ngày). Nhắn «xong» để kết thúc. Phiên mở 10 phút.')
    else:
        prompt = (f'📷 Gửi ảnh cho <b>{_e(session["label"])}</b>\nGửi ảnh vào đây trong 10 phút (gửi nhiều ảnh được). '
                  'Nhắn «xong» khi gửi hết.')
    _reply(chat.chat_id, prompt)
    return True


def _close(chat, session):

    saved = int(session.get('saved') or 0)
    try:
        cache.delete(_session_key(chat.chat_id))
    except Exception:
        pass
    what = 'ghi chú' if session.get('mode') == 'note' else 'ảnh'
    tail = f'đã lưu {saved} {what}.' if saved else f'chưa lưu {what} nào.'
    _reply(chat.chat_id, f'✔️ Kết thúc phiên {_e(session.get("label"))}: {tail}')
    return True


def photo_allowed(url):
    try:
        parts = urllib.parse.urlsplit(url or '')
    except ValueError:
        return False
    host = (parts.hostname or '').lower()
    if parts.scheme != 'https' or parts.username or parts.password or parts.port not in (None, 443):
        return False
    return any(host.endswith(suffix) for suffix in PHOTO_HOSTS)


_photo_allowed = photo_allowed


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, 'Ảnh Zalo chuyển hướng — không theo', headers, fp)


def open_photo_url(url, timeout=30):
    """Mở link ảnh Zalo (đã kiểm `photo_allowed`), không theo chuyển hướng."""
    if not photo_allowed(url):
        raise ValueError('Link ảnh không phải máy chủ ảnh của Zalo')
    opener = urllib.request.build_opener(_NoRedirect)
    return opener.open(urllib.request.Request(url, headers={'User-Agent': 'maintenance-ops'}), timeout=timeout)


def download_photo(url):
    with open_photo_url(url, timeout=30) as resp:
        data = resp.read(PHOTO_MAX + 1)
    if len(data) > PHOTO_MAX:
        raise ValueError('Ảnh vượt 8 MB')
    if not data.startswith(IMAGE_MAGIC) or (data.startswith(b'RIFF') and data[8:12] != b'WEBP'):
        raise ValueError('Tệp gửi lên không phải ảnh JPEG / PNG / WEBP')
    return data


def _ot_photo(chat, url):
    """Ảnh Bắt đầu / Xong việc OT, ảnh khởi hành / đến nơi: đúng hàm của Telegram, ảnh tải từ Zalo."""
    from app.services import zalo_bridge
    from app.services.telegram_overtime import handle_photo_message

    message = zalo_bridge.fake_text_message(chat.chat_id, '')
    fetch = download_photo  # lấy hàm lúc nhận ảnh (không tra lại tên lúc tải)
    message['_fetch'] = lambda: fetch(url)
    with zalo_bridge.callback_scope():
        handle_photo_message(None, message)
    return True


def _photo(chat, user, session, url, caption=''):
    from app.services.staff_task_service import StaffTaskError, add_work_photo
    from app.services.telegram_photos import DONE_GRACE_MINUTES, DONE_PHASE, PHASE

    if not session or session.get('mode') != 'photo':
        _reply(chat.chat_id, 'Ảnh chưa được lưu: nhắn mã «📷 Ảnh» trên tin việc trước, rồi gửi ảnh trong 10 phút.')
        return True
    if session.get('caption_prefix'):
        caption = f'{session["caption_prefix"]}: {caption}' if caption else session['caption_prefix']
    try:
        data = download_photo(url)
        from app.services.telegram_photos import save_to_targets
        save_to_targets(user, session, data, caption, 'zalo.jpg')
    except StaffTaskError as exc:
        _reply(chat.chat_id, f'⚠️ {_e(exc.message)}')
        _store(chat.chat_id, session)
        return True
    except Exception as exc:
        logger.warning('zalo photo save failed', exc_info=True)
        _reply(chat.chat_id, f'⚠️ Không lưu được ảnh: {_e(str(exc)[:80])}')
        _store(chat.chat_id, session)
        return True
    session['saved'] = int(session.get('saved') or 0) + 1
    _store(chat.chat_id, session)
    _log(user, f'Lưu ảnh hiện trường: {session["label"]}', source_type=session['source_type'],
         source_id=session['source_id'])
    _reply(chat.chat_id, f'📷 Đã lưu ảnh {session["saved"]} — {_e(session["label"])}. Gửi tiếp hoặc nhắn «xong».')
    return True


def _note(chat, user, session, text):
    from app.models import WorkDailyNote
    from app.services.staff_task_service import StaffTaskError, save_daily_note
    from app.services.telegram_photos import NOTE_MAX

    body_text = ' '.join(text.split())
    if session.get('caption_prefix'):
        body_text = f'{session["caption_prefix"]}: {body_text}'
    today = timezone.localdate()
    line = f'{timezone.localtime().strftime("%H:%M")} {body_text}'
    try:
        from app.services.telegram_photos import append_note_to_targets
        append_note_to_targets(user, session, line, today)
    except StaffTaskError as exc:
        _reply(chat.chat_id, f'⚠️ {_e(exc.message)}')
        return True
    except Exception as exc:
        logger.warning('zalo note save failed', exc_info=True)
        _reply(chat.chat_id, f'⚠️ Không lưu được ghi chú: {_e(str(exc)[:80])}')
        return True
    session['saved'] = int(session.get('saved') or 0) + 1
    _store(chat.chat_id, session)
    _log(user, f'Lưu ghi chú ngày: {session["label"]}', source_type=session['source_type'],
         source_id=session['source_id'])
    _reply(chat.chat_id, f'📝 Đã ghi: {_e(body_text[:150])}\nNhắn tiếp hoặc «xong».')
    return True
