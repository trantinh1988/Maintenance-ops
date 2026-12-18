"""Người phụ trách gửi ảnh hiện trường / ghi chú qua Telegram vào Bảng công việc.

Ghi chú (nút 📝, mode='note'): cùng cơ chế phiên; mỗi tin chữ nối thêm một dòng "HH:MM nội dung" vào ghi chú
ngày hôm nay của phiếu (save_daily_note, cùng luật web, ≤ 2000 ký tự / ngày). Mỗi lúc một phiên (ảnh hoặc ghi chú).

Luồng: bấm [📷 Ảnh] trên tin việc → mở phiên gửi ảnh 10 phút cho đúng việc đó (cache theo chat) →
gửi ảnh (thường hoặc dạng File, một hay nhiều ảnh) → mỗi ảnh lưu qua add_work_photo (cùng luật với web:
đúng người phụ trách, ngày trong khoảng việc, tối đa 12 ảnh / ngày / phiếu, ảnh trùng bỏ qua) với
ngày = hôm nay, giai đoạn = Đang làm (Hoàn thành nếu việc vừa xong, xem DONE_GRACE_MINUTES).

Hiển thị: mỗi phiên đúng MỘT tin của bot, trả lời vào tin việc (Telegram trích dẫn việc ở đầu tin).
Tin đó được sửa tại chỗ khi có ảnh / lỗi, và được chốt (mất nút Xong) khi bấm Xong, khi mở phiên cho việc khác
hoặc khi hết 10 phút (close_expired chạy trong telegram-poller). Bấm 📷 lại cùng việc không sinh tin mới.

Ảnh gửi khi không có phiên thì không lưu. Phiên gắn với chat + người + việc.
"""
from __future__ import annotations

import logging
import urllib.request
from datetime import timedelta

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.utils import timezone

from app.models import StaffTask, TelegramMessageLog

logger = logging.getLogger(__name__)

SESSION_TTL = 600
# Giữ phiên trong cache lâu hơn thời hạn để poller kịp chốt tin khi hết giờ.
CACHE_TTL = SESSION_TTL + 900
OPEN_INDEX = 'tg:photo:open'
PHASE = 'during'
DONE_PHASE = 'complete'
# Sau khi Hoàn thành vẫn hiện 📷 và nhận ảnh (giai đoạn Hoàn thành) trong ngần này phút.
DONE_GRACE_MINUTES = 120
PHASE_LABEL = {PHASE: 'Đang làm', DONE_PHASE: 'Hoàn thành'}
PROMPT = '📷 Bạn hãy gởi ảnh vào khung chat (thời gian gởi ảnh có thời hạn trong 10 phút)'
NOTE_PROMPT = '📝 Hôm nay bạn còn vướng gì? Hãy gởi thông tin vào khung chat'
NOTE_MAX = 2000
NO_NOTE_SESSION = 'Bấm 📝 Ghi chú trên tin việc trước, rồi gửi nội dung trong 10 phút.'
MAX_BYTES = 8 * 1024 * 1024
NOTICE_TTL = 60
NO_SESSION = 'Bấm 📷 Ảnh trên tin việc trước, rồi gửi ảnh trong 10 phút.'


def _key(chat_id):
    return f'tg:photo:{chat_id}'


def _outcome(*args, **kwargs):
    from app.services.telegram_actions import Outcome
    return Outcome(*args, **kwargs)


def _api(token, method, payload, timeout=20):
    from app.services.telegram_service import telegram_api
    return telegram_api(token, method, payload, timeout=timeout)


def _open_board_task(user, source_type, source_id):
    """Việc đang mở của người phụ trách trên phiếu (đồng bộ trước như Bảng công việc)."""
    from app.services.staff_task_service import sync_source, task_subject_ids

    sync_source(source_type, source_id)
    return StaffTask.objects.filter(
        source_type=source_type, source_id=source_id,
        assignee_id__in=task_subject_ids(user), status__in=StaffTask.OPEN_STATUSES,
    ).order_by('-id').first()


def start(user, chat_id, prefix, obj_id, mode='photo'):
    """Kiểm tra rồi mở (lưu) phiên. Trả Outcome để trả lời lượt bấm."""
    outcome, session = _prepare(user, prefix, obj_id, mode)
    if session is not None:
        _store(chat_id, session)
    return outcome


def _prepare(user, prefix, obj_id, mode='photo'):
    """Kiểm tra quyền + ngày, dựng phiên (chưa lưu). (Outcome, phiên hoặc None)."""
    from app.models import ProjectTask
    from app.services.staff_task_service import _date_in_task, recent_done_task_for, task_subject_ids
    from app.services.telegram_actions import NOT_YOURS
    from app.services.telegram_service import KIND_LABEL

    caption_prefix = ''
    phase = PHASE
    if prefix == 'st':
        peek = StaffTask.objects.filter(pk=obj_id).first()
        if peek is None or peek.assignee_id not in task_subject_ids(user):
            return _outcome(NOT_YOURS, True), None
        source_type, source_id = peek.source_type, peek.source_id
        label = f'{KIND_LABEL.get(source_type, "Việc")} — {peek.site_name or peek.title or ""}'.rstrip(' —')
    elif prefix == 'pt':
        ptask = ProjectTask.objects.select_related('project').filter(pk=obj_id).first()
        if ptask is None or ptask.project is None:
            return _outcome(NOT_YOURS, True), None
        source_type, source_id = 'project', ptask.project_id
        caption_prefix = ptask.name or ''
        if ptask.status == 'completed' or int(ptask.progress_percent or 0) >= 100:
            if not within_grace(ptask.updated_at):
                return _outcome(TOO_LATE, True), None
            phase = DONE_PHASE
        label = f'Dự án — {ptask.project.name or ptask.project.code} · {ptask.name}'
    else:
        return _outcome('Nút không hợp lệ.', True), None

    task = _open_board_task(user, source_type, source_id)
    today = timezone.localdate()
    if mode == 'note':
        if task is None:
            return _outcome('Chỉ người phụ trách việc đang mở mới ghi chú được.', True), None
        if not _date_in_task(task, today):
            return _outcome('Hôm nay không nằm trong khoảng ngày của việc, không ghi chú được.', True), None
    elif task is None:
        finished = recent_done_task_for(user, source_type, source_id, DONE_GRACE_MINUTES)
        if finished is None:
            done_before = StaffTask.objects.filter(
                source_type=source_type, source_id=source_id,
                assignee_id__in=task_subject_ids(user), status=StaffTask.STATUS_DONE,
            ).exists()
            return _outcome(TOO_LATE if done_before else 'Chỉ người phụ trách việc đang mở mới gửi ảnh được.', True), None
        phase = DONE_PHASE
    elif not _date_in_task(task, today):
        return _outcome('Hôm nay không nằm trong khoảng ngày của việc, không gửi ảnh được.', True), None
    session = {
        'task_key': f'{mode}:{prefix}:{obj_id}',
        'mode': mode,
        'expires_at': _now() + SESSION_TTL,
        'message_id': None,
        'user_id': user.id,
        'source_type': source_type,
        'source_id': source_id,
        'day': today.isoformat(),
        'label': label,
        'caption_prefix': caption_prefix,
        'phase': phase,
        'saved': 0,
        'errors': [],
    }
    return _outcome(f'Gửi ảnh vào chat trong 10 phút: {label}', False, open_photo_session=True,
                    source_type=source_type, source_id=source_id), session


TOO_LATE = f'Đã quá {DONE_GRACE_MINUTES} phút sau khi hoàn thành, không gửi thêm ảnh qua Telegram được.'


def targets(session):
    """Nơi ghi ảnh / ghi chú của phiên: việc chính + các việc thêm («Cả công trình» trên thẻ gom nhiều hệ thống)."""
    first = {'source_type': session['source_type'], 'source_id': session['source_id'], 'phase': session.get('phase')}
    return [first] + list(session.get('extra') or [])


def prepare_group(user, task_ids, mode='photo'):
    """Một phiên cho nhiều việc bảo trì cùng công trình (thẻ gom, 2026-12-18). Việc không mở được thì bỏ qua.

    (Outcome, phiên hoặc None). Phiên = phiên của việc đầu + `extra` các việc còn lại."""
    sessions, first_fail = [], None
    for task_id in task_ids:
        outcome, session = _prepare(user, 'st', task_id, mode)
        if session is None:
            first_fail = first_fail or outcome
            continue
        sessions.append(session)
    if not sessions:
        return (first_fail or _outcome('Không có hệ thống nào mở được.', True)), None
    base = sessions[0]
    if len(sessions) > 1:
        base['extra'] = [
            {'source_type': item['source_type'], 'source_id': item['source_id'], 'phase': item['phase']}
            for item in sessions[1:]
        ]
        site = StaffTask.objects.filter(pk=task_ids[0]).values_list('site_name', flat=True).first() or ''
        base['label'] = f'Bảo trì — {site} · {len(sessions)} hệ thống'.replace(' —  ·', ' —')
    base['task_key'] = f'{mode}:sg:{".".join(str(i) for i in task_ids)}'
    return _outcome(f'Gửi vào chat trong 10 phút: {base["label"]}', False), base


def within_grace(moment):
    return bool(moment) and timezone.now() - moment <= timedelta(minutes=DONE_GRACE_MINUTES)


def _now():
    return timezone.now().timestamp()


def _expired(session):
    return session.get('expires_at', 0) < _now() or session.get('day') != timezone.localdate().isoformat()


def _store(chat_id, session):
    cache.set(_key(chat_id), session, CACHE_TTL)
    try:
        index = cache.get(OPEN_INDEX) or {}
        index[str(chat_id)] = session['expires_at']
        cache.set(OPEN_INDEX, index, 24 * 3600)
    except Exception:
        logger.warning('telegram photo index failed', exc_info=True)


def _forget(chat_id):
    cache.delete(_key(chat_id))
    try:
        index = cache.get(OPEN_INDEX) or {}
        if index.pop(str(chat_id), None) is not None:
            cache.set(OPEN_INDEX, index, 24 * 3600)
    except Exception:
        logger.warning('telegram photo index failed', exc_info=True)


def prompt_markup():
    return {'inline_keyboard': [[{'text': '✔️ Xong', 'callback_data': 'ph:x:0:0'}]]}


def _note_text(session, *, final=False):
    saved = session.get('saved', 0)
    label = session.get('label') or ''
    day = timezone.localdate().strftime('%d/%m')
    if final:
        if saved:
            return f'📝 Đã lưu {saved} ghi chú ngày {day} vào Bảng công việc — {label}'
        return f'📝 Đã đóng, không có ghi chú nào — {label}'
    if not saved and not session.get('errors'):
        return NOTE_PROMPT
    lines = [f'📝 {label} · ghi chú {day}', f'✅ Đã lưu {saved} ghi chú · gửi tiếp hoặc bấm Xong']
    if session.get('last'):
        lines.append(f'› {session["last"]}')
    lines.extend(f'⚠️ {error}' for error in (session.get('errors') or [])[-3:])
    return '\n'.join(lines)


def _text(session, *, final=False):
    if session.get('mode') == 'note':
        return _note_text(session, final=final)
    phase = PHASE_LABEL.get(session.get('phase') or PHASE, 'Đang làm')
    saved = session.get('saved', 0)
    label = session.get('label') or ''
    if final:
        if saved:
            return f'📷 Đã lưu {saved} ảnh ({phase}) vào Bảng công việc — {label}'
        return f'📷 Đã đóng, không có ảnh nào — {label}'
    if not saved and not session.get('errors'):
        return PROMPT
    lines = [f'📷 {label} · {phase}', f'✅ Đã lưu {saved} ảnh · gửi tiếp hoặc bấm Xong']
    lines.extend(f'⚠️ {error}' for error in (session.get('errors') or [])[-3:])
    return '\n'.join(lines)


def _show(token, chat_id, session, *, final=False):
    """Sửa tin của phiên; chưa có (hoặc tin bị xóa) thì gửi tin mới trả lời vào tin việc."""
    payload = {
        'chat_id': chat_id,
        'text': _text(session, final=final),
        'reply_markup': {'inline_keyboard': []} if final else prompt_markup(),
    }
    if session.get('message_id'):
        try:
            _api(token, 'editMessageText', {**payload, 'message_id': session['message_id']}, timeout=10)
            return
        except RuntimeError as exc:
            if 'not modified' in str(exc):
                return
            logger.warning('telegram photo edit failed: %s', exc)
        except Exception:
            logger.warning('telegram photo edit failed', exc_info=True)
    if final:
        return
    if session.get('reply_to'):
        payload['reply_parameters'] = {'message_id': session['reply_to'], 'allow_sending_without_reply': True}
    try:
        body = _api(token, 'sendMessage', payload, timeout=10)
        session['message_id'] = ((body or {}).get('result') or {}).get('message_id')
    except Exception:
        logger.warning('telegram photo prompt failed', exc_info=True)
        return
    _track(chat_id, session.get('message_id'), session, 'session')


def _track(chat_id, message_id, session, purpose):
    """Ghi tin để dọn khi việc xong (telegram_cleanup). Không raise."""
    try:
        from app.models import TelegramSentMessage
        from app.services.telegram_cleanup import register
        register(
            chat_id, message_id,
            purpose={
                'session': TelegramSentMessage.PURPOSE_SESSION,
                'photo': TelegramSentMessage.PURPOSE_USER_PHOTO,
                'note': TelegramSentMessage.PURPOSE_USER_NOTE,
            }[purpose],
            source_type=session.get('source_type') or '', source_id=session.get('source_id'),
        )
    except Exception:
        logger.warning('telegram cleanup track failed', exc_info=True)


def _close(token, chat_id, session):
    _show(token, chat_id, session, final=True)
    _forget(chat_id)


def open_session(token, user, chat_id, prefix, obj_id, reply_to=None, mode='photo', group_ids=None):
    """Bấm 📷: (câu trả lời lượt bấm, có hiện hộp thoại?). Mỗi phiên một tin; bấm lại cùng việc không gửi tin mới.

    group_ids = «Cả công trình» trên thẻ gom nhiều hệ thống: một ảnh / ghi chú ghi cho mọi việc trong nhóm."""
    # Luôn kiểm tra lại (việc có thể vừa xong / quá 120 phút / đổi người phụ trách).
    if group_ids:
        outcome, session = prepare_group(user, list(group_ids), mode)
    else:
        outcome, session = _prepare(user, prefix, obj_id, mode)
    current = cache.get(_key(chat_id))
    if current:
        same = (
            session is not None
            and current.get('task_key') == session['task_key']
            and current.get('user_id') == user.id
            and current.get('phase') == session['phase']
        )
        if same and not _expired(current):
            current['expires_at'] = _now() + SESSION_TTL
            _store(chat_id, current)
            if mode == 'note':
                return 'Đang nhận ghi chú, cứ gửi tiếp vào khung chat.', False
            return 'Đang nhận ảnh, cứ gửi tiếp vào khung chat.', False
        _close(token, chat_id, current)
    if session is None:
        return outcome.text, outcome.alert
    session['reply_to'] = reply_to
    _show(token, chat_id, session)
    _store(chat_id, session)
    return ('Gửi ghi chú vào chat' if mode == 'note' else 'Gửi ảnh vào chat'), False


def close_session(token, chat_id, pressed_message_id=None):
    """Bấm ✔️ Xong: chốt tin của phiên. Nút Xong trên tin cũ (phiên đã đóng) thì chỉ gỡ nút."""
    session = cache.get(_key(chat_id))
    text = 'Phiên gửi ảnh đã kết thúc.'
    if session:
        _close(token, chat_id, session)
        saved = session.get('saved', 0)
        unit = 'ghi chú' if session.get('mode') == 'note' else 'ảnh'
        text = f'Đã lưu {saved} {unit} vào Bảng công việc.' if saved else f'Đã đóng, không có {unit} nào.'
    if pressed_message_id and (not session or session.get('message_id') != pressed_message_id):
        try:
            _api(token, 'editMessageReplyMarkup', {
                'chat_id': chat_id, 'message_id': pressed_message_id, 'reply_markup': {'inline_keyboard': []},
            }, timeout=10)
        except Exception:
            logger.warning('telegram photo old prompt cleanup failed', exc_info=True)
    return text


def close_expired():
    """Chốt tin của các phiên đã hết 10 phút (gọi mỗi vòng telegram-poller / telegram_tick)."""
    from app.services.telegram_service import bot_token, get_settings

    try:
        index = cache.get(OPEN_INDEX) or {}
    except Exception:
        return 0
    due = [chat for chat, expires in index.items() if expires < _now()]
    if not due:
        return 0
    token = bot_token(get_settings())
    closed = 0
    for chat in due:
        session = cache.get(_key(chat))
        if session is None:
            _forget(chat)
            continue
        if not _expired(session):
            continue
        if token:
            _close(token, int(chat), session)
        else:
            _forget(chat)
        closed += 1
    return closed


# ---------------------------------------------------------------- nhận ảnh

def _file_ref(message):
    """(file_id, kích thước) của ảnh trong tin, hoặc (None, lỗi)."""
    photos = message.get('photo') or []
    if photos:
        best = photos[-1]
        return best.get('file_id'), int(best.get('file_size') or 0), ''
    document = message.get('document') or {}
    if document:
        mime = (document.get('mime_type') or '').lower()
        if mime not in ('image/jpeg', 'image/png', 'image/webp'):
            return None, 0, 'Chỉ nhận ảnh JPEG, PNG hoặc WEBP.'
        return document.get('file_id'), int(document.get('file_size') or 0), ''
    return None, 0, ''


def download_file(token, file_path):
    url = f'https://api.telegram.org/file/bot{token}/{file_path}'
    with urllib.request.urlopen(url, timeout=30) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError('Ảnh vượt 8 MB.')
    return data


def is_photo_message(message):
    return bool(message.get('photo') or message.get('document'))


def _notice_once(token, chat_id, text):
    """Nhắc nhở không lặp (gửi album khi chưa mở phiên → chỉ một tin)."""
    try:
        if not cache.add(f'tg:photo:notice:{chat_id}', 1, NOTICE_TTL):
            return
        _api(token, 'sendMessage', {'chat_id': chat_id, 'text': text}, timeout=10)
    except Exception:
        logger.warning('telegram photo notice failed', exc_info=True)


def save_to_targets(user, session, data, caption, filename):
    """Lưu một ảnh cho mọi nơi của phiên (Telegram + Zalo). Lỗi ở việc đầu = báo lỗi; việc thêm lỗi thì bỏ qua."""
    from app.services.staff_task_service import add_work_photo

    for index, target in enumerate(targets(session)):
        phase = target.get('phase') or PHASE
        try:
            add_work_photo(
                user,
                source_type=target['source_type'],
                source_id=target['source_id'],
                work_date=timezone.localdate(),
                phase=phase,
                caption=caption,
                uploaded=ContentFile(data, name=filename),
                done_grace_minutes=DONE_GRACE_MINUTES if phase == DONE_PHASE else 0,
            )
        except Exception:
            if index == 0:
                raise
            logger.warning('group photo save failed %s#%s', target['source_type'], target['source_id'], exc_info=True)


def append_note_to_targets(user, session, line, day):
    """Nối một dòng ghi chú ngày cho mọi nơi của phiên. Lỗi ở việc đầu = báo lỗi; việc thêm lỗi thì bỏ qua."""
    from app.models import WorkDailyNote
    from app.services.staff_task_service import StaffTaskError, save_daily_note

    for index, target in enumerate(targets(session)):
        try:
            current = WorkDailyNote.objects.filter(
                source_type=target['source_type'], source_id=target['source_id'], work_date=day,
            ).values_list('body', flat=True).first() or ''
            body = f'{current.rstrip()}\n{line}' if current.strip() else line
            if len(body) > NOTE_MAX:
                raise StaffTaskError(f'Ghi chú ngày đã đủ {NOTE_MAX} ký tự, sửa bớt trên Bảng công việc.')
            save_daily_note(user, source_type=target['source_type'], source_id=target['source_id'],
                            work_date=day, body=body)
        except Exception:
            if index == 0:
                raise
            logger.warning('group note save failed %s#%s', target['source_type'], target['source_id'], exc_info=True)


def handle_photo_message(row, message):
    """Một tin có ảnh. True nếu đã lưu ảnh."""
    from app.services.staff_task_service import StaffTaskError, add_work_photo
    from app.services.telegram_actions import _active_user
    from app.services.telegram_service import _log, bot_token

    token = bot_token(row)
    chat = message.get('chat') or {}
    sender = message.get('from') or {}
    chat_id = chat.get('id')
    if not token or chat.get('type') != 'private' or chat_id != sender.get('id'):
        return False
    user = _active_user(chat_id)
    session = cache.get(_key(chat_id))
    if user is None:
        _notice_once(token, chat_id, 'Telegram này chưa liên kết với nhân viên đang làm việc.')
        return False
    if session and _expired(session):
        _close(token, chat_id, session)
        session = None
    if not session or session.get('user_id') != user.id:
        _notice_once(token, chat_id, NO_SESSION)
        return False
    if session.get('mode') == 'note':
        _notice_once(token, chat_id, 'Đang ghi chú: bấm 📷 Ảnh trên tin việc để gửi ảnh.')
        return False

    saved_now = False
    file_id, size, error = _file_ref(message)
    if error or not file_id:
        session['errors'].append(error or 'Tin không có ảnh.')
        _show(token, chat_id, session)
        _store(chat_id, session)
        return False
    caption = (message.get('caption') or '').strip()
    if session.get('caption_prefix'):
        caption = f'{session["caption_prefix"]}: {caption}' if caption else session['caption_prefix']
    try:
        if size > MAX_BYTES:
            raise StaffTaskError('Ảnh vượt 8 MB.')
        info = _api(token, 'getFile', {'file_id': file_id}).get('result') or {}
        data = download_file(token, info.get('file_path') or '')
        save_to_targets(user, session, data, caption, 'telegram.jpg')
    except StaffTaskError as exc:
        session['errors'].append(exc.message)
    except Exception as exc:
        logger.warning('telegram photo save failed', exc_info=True)
        session['errors'].append(f'Không lưu được ảnh: {str(exc)[:80]}')
    else:
        saved_now = True
        session['saved'] += 1
        # Máy chủ đã lưu ảnh → được phép xóa tin ảnh trong chat khi việc xong.
        _track(chat_id, message.get('message_id'), session, 'photo')
        _log(user, kind=TelegramMessageLog.KIND_ACTION, status=TelegramMessageLog.STATUS_SENT,
             detail=f'Lưu ảnh hiện trường: {session["label"]}',
             source_type=session['source_type'], source_id=session['source_id'], work_date=timezone.localdate())
    # Ảnh vẫn đến thì gia hạn phiên thêm 10 phút.
    session['expires_at'] = _now() + SESSION_TTL
    _show(token, chat_id, session)
    _store(chat_id, session)
    return saved_now


# ---------------------------------------------------------------- nhận ghi chú

def is_note_message(message):
    text = (message.get('text') or '').strip()
    return bool(text) and not text.startswith('/')


def handle_note_message(row, message):
    """Một tin chữ trong phiên ghi chú → nối thêm một dòng vào ghi chú ngày hôm nay. True nếu đã lưu."""
    from app.models import WorkDailyNote
    from app.services.staff_task_service import StaffTaskError, save_daily_note
    from app.services.telegram_actions import _active_user
    from app.services.telegram_service import _log, bot_token

    token = bot_token(row)
    chat = message.get('chat') or {}
    sender = message.get('from') or {}
    chat_id = chat.get('id')
    if not token or chat.get('type') != 'private' or chat_id != sender.get('id'):
        return False
    user = _active_user(chat_id)
    if user is None:
        return False
    session = cache.get(_key(chat_id))
    if session and _expired(session):
        _close(token, chat_id, session)
        session = None
    if not session or session.get('user_id') != user.id:
        _notice_once(token, chat_id, NO_NOTE_SESSION)
        return False
    if session.get('mode') != 'note':
        _notice_once(token, chat_id, 'Đang gửi ảnh: bấm 📝 Ghi chú trên tin việc để ghi chú.')
        return False

    text = ' '.join((message.get('text') or '').split())
    if session.get('caption_prefix'):
        text = f'{session["caption_prefix"]}: {text}'
    today = timezone.localdate()
    line = f'{timezone.localtime().strftime("%H:%M")} {text}'
    saved_now = False
    try:
        append_note_to_targets(user, session, line, today)
    except StaffTaskError as exc:
        session['errors'].append(exc.message)
    except Exception as exc:
        logger.warning('telegram note save failed', exc_info=True)
        session['errors'].append(f'Không lưu được ghi chú: {str(exc)[:80]}')
    else:
        saved_now = True
        session['saved'] += 1
        # Máy chủ đã lưu ghi chú → được phép xóa tin chữ trong chat khi việc xong.
        _track(chat_id, message.get('message_id'), session, 'note')
        session['last'] = text[:150]
        _log(user, kind=TelegramMessageLog.KIND_ACTION, status=TelegramMessageLog.STATUS_SENT,
             detail=f'Lưu ghi chú ngày: {session["label"]}',
             source_type=session['source_type'], source_id=session['source_id'], work_date=today)
    session['expires_at'] = _now() + SESSION_TTL
    _show(token, chat_id, session)
    _store(chat_id, session)
    return saved_now
