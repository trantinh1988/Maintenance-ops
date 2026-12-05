"""Phiếu di chuyển qua Telegram (services/ot_travel.py): 🚐 Bắt đầu di chuyển → 📍 Đã đến nơi.

- Lệnh /dichuyen (người phụ trách): chọn việc (đang mở, hoặc đã xong hôm nay — chỉ chặng về) → chọn chiều (Đi tới /
  Đi tiếp từ công trình đang ở · Về công ty — chỉ khi có người đang ở ngoài) → chọn người → gửi ảnh lúc khởi hành
  = bắt đầu ngay (Duyệt sau; đã có phiếu lập trước cùng chiều thì bắt đầu phiếu đó). Giờ = lúc máy chủ nhận ảnh.
- Xác nhận hoàn thành một việc mà đội còn ở công trình đó (`prompt_after_done`, signals_ot_travel) → tin «Tiếp
  theo?» [🏠 Về công ty] [🚐 Đi tiếp công trình khác] [Để sau].
- Phiếu lập trước (quản lý / web): tin báo + tin nhắc trước giờ khởi hành kèm nút 🚐 (tv:s:<phiếu>) → gửi ảnh.
- Kết thúc dùng chung bảng phiên của telegram_overtime (nút «📍 Đã đến nơi – gửi ảnh» = ot:e), xác nhận giờ và
  duyệt như phiếu OT.

Callback `tv:<thao tác>:<id>:0`: j = chọn việc (StaffTask) · o / v = chiều đi / về (StaffTask) · n = đi tiếp: danh
sách việc khác (id = StaffTask vừa xong) · t = bật / tắt người
· a = sang bước gửi ảnh · s = bắt đầu phiếu đã lập (id = phiếu) · x = hủy. Không dùng chữ p / g (telegram_actions
chuyển hai chữ đó sang luồng ảnh / ghi chú). Trạng thái nằm chung cache tg:ot:<chat> với luồng OT (mode travel_*),
nên ảnh gửi tới được telegram_overtime.handle_photo_message nhận.
"""
from __future__ import annotations

import logging

from django.core.cache import cache
from django.utils import timezone

from app.models import OvertimeSession, StaffTask
from app.services import ot_travel
from app.services import overtime_sessions as ot
from app.services import telegram_overtime as tgo

logger = logging.getLogger(__name__)

COMMANDS = ('/dichuyen', '/di_chuyen', '/dc')
BOT_COMMANDS = [
    {'command': 'dichuyen', 'description': 'Ghi giờ di chuyển đi / về công trình'},
    {'command': 'tailieu', 'description': 'Hỏi tài liệu kỹ thuật (cách vận hành, mã lỗi, đấu nối…)'},
]
STALE = 'Danh sách đã hết hạn. Gõ /dichuyen để làm lại.'


def is_command(text):
    head = (text or '').strip().split(maxsplit=1)[0].split('@')[0].lower() if (text or '').strip() else ''
    return head in COMMANDS


def _job_label(task):
    return ot.source_label(task)


def _trip_head(direction, label):
    return f'🚐 {ot_travel.DIRECTION_LABELS[direction]} — {label}'


def _picker(state):
    chosen = set(state['selected'])
    lines = [_trip_head(state['direction'], state['label'])]
    if state.get('origin'):
        lines.append(f'📍 Xuất phát: {state["origin"]}')
    lines += [
        'Chọn người đi cùng (bấm tên để bỏ chọn), rồi bấm 📷 Gửi ảnh khởi hành.',
        'Giờ bắt đầu di chuyển = lúc hệ thống nhận ảnh. Chỉ tính phần ngoài giờ hành chính, hệ số 1.',
    ]
    rows, row = [], []
    for user_id, name in state['candidates']:
        row.append({'text': f'{"✅" if user_id in chosen else "⬜"} {name}'[:60], 'callback_data': f'tv:t:{user_id}:0'})
        if len(row) == 2:
            rows.append(row)
            row = []
    if row:
        rows.append(row)
    rows.append([
        {'text': f'📷 Gửi ảnh khởi hành ({len(chosen)} người)', 'callback_data': 'tv:a:0:0'},
        {'text': '✖️ Hủy', 'callback_data': 'tv:x:0:0'},
    ])
    return '\n'.join(lines), {'inline_keyboard': rows}


def _awaiting_photo(state):
    names = ', '.join(name for user_id, name in state['candidates'] if user_id in set(state['selected']))
    text = (
        f'{_trip_head(state["direction"], state["label"])}\n'
        f'👥 {names}\n\n'
        f'📷 Gửi 1 ảnh lúc khởi hành trong {tgo.PICK_TTL // 60} phút để bắt đầu tính giờ di chuyển.\n'
        'Tới nơi bấm 📍 Đã đến nơi và gửi ảnh tại công trình.'
    )
    rows = [[{'text': '✖️ Hủy', 'callback_data': 'tv:x:0:0'}]]
    if not state.get('ticket_id'):
        rows[0].insert(0, {'text': '↩️ Chọn lại', 'callback_data': f'tv:{"o" if state["direction"] == ot_travel.OUT else "v"}:{state["task_id"]}:0'})
    return text, {'inline_keyboard': rows}


# ---------------------------------------------------------------- lệnh /dichuyen

def _job_button(n, task):
    done = '' if task.status in StaffTask.OPEN_STATUSES else ' (đã xong)'
    return [{'text': f'{n}. {_job_label(task)}{done}'[:60], 'callback_data': f'tv:j:{task.id}:0'}]


def handle_command(row, message):
    """/dichuyen: việc đang phụ trách (+ việc đã xong hôm nay — chỉ chặng về). True = đã xử lý."""
    from app.services.telegram_actions import _active_user

    chat = message.get('chat') or {}
    chat_id = chat.get('id')
    token = tgo._token_for(row, chat_id)
    if not token or chat.get('type') != 'private' or chat_id != (message.get('from') or {}).get('id'):
        return False
    user = _active_user(chat_id)
    if user is None:
        tgo._send(token, chat_id, 'Tài khoản nhắn tin này chưa liên kết với nhân viên đang làm việc.')
        return True
    if not tgo.enabled():
        tgo._send(token, chat_id, tgo.DISABLED)
        return True
    jobs = ot_travel.open_jobs(user)
    if not jobs:
        tgo._send(token, chat_id, 'Bạn không phụ trách việc nào đang mở — không lập được phiếu di chuyển.')
        return True
    rows = [_job_button(n, task) for n, task in enumerate(jobs, 1)]
    rows.append([{'text': '✖️ Hủy', 'callback_data': 'tv:x:0:0'}])
    head = '🚐 Ghi giờ di chuyển — chọn việc:'
    origin = ot_travel.origin_of(user)
    if origin != ot_travel.OFFICE:
        head += f'\n📍 Bạn đang ở: {origin}'
    tgo._send(token, chat_id, head, {'inline_keyboard': rows}, reply_to=message.get('message_id'))
    return True


def _own_task(user, task_id):
    task = StaffTask.objects.filter(pk=task_id).select_related('assignee').first()
    if task is None or task.assignee_id not in ot.task_subject_ids(user):
        return None
    return task


def _choose_job(token, user, chat_id, message, task_id):
    task = _own_task(user, task_id)
    if task is None or not ot_travel.usable_task(task, ot_travel.BACK):
        return 'Bạn không phụ trách việc này (hoặc việc đã đóng).', True
    row = []
    if ot_travel.usable_task(task, ot_travel.OUT):
        origin = ot_travel.origin_of(task.assignee)
        go = '🚐 Đi tới công trình' if origin == ot_travel.OFFICE else f'🚐 Đi tiếp từ {origin}'
        row.append({'text': go[:60], 'callback_data': f'tv:o:{task.id}:0'})
    if ot_travel.candidates(task.source_type, task.source_id, task.assignee, direction=ot_travel.BACK):
        row.append({'text': '🏠 Về công ty', 'callback_data': f'tv:v:{task.id}:0'})
    if not row:
        return 'Việc đã xong và không còn ai ở ngoài — không có chặng nào để ghi.', True
    text = f'🚐 {_job_label(task)}\nChọn chiều di chuyển:'
    if len(row) == 1 and row[0]['callback_data'].startswith('tv:o:'):
        text += '\n(Chặng về chỉ ghi cho người đang ở ngoài — đã có chặng đi.)'
    tgo._edit(token, chat_id, message.get('message_id'), text,
              {'inline_keyboard': [row, [{'text': '✖️ Hủy', 'callback_data': 'tv:x:0:0'}]]})
    return 'Chọn chiều.', False


def _choose_direction(token, user, chat_id, message, task_id, direction):
    task = _own_task(user, task_id)
    if task is None or not ot_travel.usable_task(task, direction):
        if task is not None and direction == ot_travel.OUT and ot_travel.done_today(task):
            return 'Việc đã hoàn thành — chỉ ghi được chặng Về công ty.', True
        return 'Bạn không phụ trách việc này (hoặc việc đã đóng).', True
    if not tgo.lead_allowed(user):
        return 'Bạn chưa thuộc danh sách người phụ trách được ghi OT (Cài đặt OT).', True
    people = ot_travel.candidates(task.source_type, task.source_id, task.assignee, direction=direction)
    if not people:
        if direction == ot_travel.BACK:
            return 'Không ai đang ở ngoài — chặng về chỉ ghi cho người đã có chặng đi.', True
        return 'Không có ai trên lưới phân công của việc được tính giờ.', True
    selected = ot_travel.default_members(task.source_type, task.source_id, direction, task.assignee, people=people)
    state = {
        'mode': 'travel_pick', 'user_id': user.id, 'task_id': task.id, 'direction': direction,
        'source_type': task.source_type, 'source_id': task.source_id, 'label': _job_label(task),
        'origin': ot_travel.origin_of(task.assignee) if direction == ot_travel.OUT else '',
        'candidates': [[p.id, tgo._name(p)] for p in people],
        'selected': selected or [p.id for p in people],
        'message_id': message.get('message_id'),
    }
    tgo._save_state(chat_id, state)
    tgo._edit(token, chat_id, state['message_id'], *_picker(state))
    return 'Chọn người đi.', False


def _next_jobs(token, user, chat_id, message, task_id):
    """🚐 Đi tiếp: việc khác đang mở người này phụ trách (bỏ việc vừa xong)."""
    task = _own_task(user, task_id)
    if task is None:
        return 'Bạn không phụ trách việc này.', True
    jobs = [job for job in ot_travel.open_jobs(user, exclude=(task.source_type, task.source_id))
            if job.status in StaffTask.OPEN_STATUSES]
    if not jobs:
        return 'Bạn không phụ trách việc nào khác đang mở. Người phụ trách việc kế tiếp bấm /dichuyen.', True
    rows = [[{'text': f'{n}. {_job_label(job)}'[:60], 'callback_data': f'tv:o:{job.id}:0'}]
            for n, job in enumerate(jobs, 1)]
    rows.append([{'text': '✖️ Hủy', 'callback_data': 'tv:x:0:0'}])
    tgo._edit(token, chat_id, message.get('message_id'),
              f'🚐 Đi tiếp từ {ot_travel.origin_of(task.assignee)} — chọn việc kế tiếp:', {'inline_keyboard': rows})
    return 'Chọn việc kế tiếp.', False


def _picker_action(token, user, chat_id, message, action, obj_id):
    state = tgo._state(chat_id)
    if not state or state.get('user_id') != user.id or state.get('message_id') != message.get('message_id') \
            or state.get('mode') not in ('travel_pick', 'travel_photo'):
        tgo._edit(token, chat_id, message.get('message_id'), STALE)
        return STALE, False
    if action == 't' and state['mode'] == 'travel_pick':
        if obj_id in {pk for pk, _name in state['candidates']}:
            chosen = state['selected']
            state['selected'] = [pk for pk in chosen if pk != obj_id] if obj_id in chosen else [*chosen, obj_id]
        tgo._save_state(chat_id, state)
        tgo._edit(token, chat_id, state['message_id'], *_picker(state))
        return 'Đã cập nhật.', False
    if action == 'a' and state['mode'] == 'travel_pick':
        if not state['selected']:
            return 'Chọn ít nhất một người.', True
        state['mode'] = 'travel_photo'
        tgo._save_state(chat_id, state)
        tgo._edit(token, chat_id, state['message_id'], *_awaiting_photo(state))
        return 'Gửi ảnh khởi hành vào khung chat.', False
    return 'Nút không hợp lệ.', True


def _start_ticket(token, user, chat_id, message, ticket_id):
    """Nút 🚐 trên tin báo / tin nhắc của phiếu đã lập: chờ ảnh khởi hành (người đi theo phiếu)."""
    ticket = OvertimeSession.objects.filter(pk=ticket_id, ot_source__in=ot.TRAVEL_SOURCES) \
        .select_related('staff_task', 'project_task').first()
    if ticket is None or ticket.lead_id not in ot.task_subject_ids(user):
        return 'Không tìm thấy phiếu di chuyển của bạn.', True
    if ticket.status == OvertimeSession.STATUS_OPEN:
        text, markup = tgo._panel(ticket)
        tgo.remember_panel(ticket.id, chat_id, tgo._send(token, chat_id, text, markup, reply_to=message.get('message_id')))
        return 'Phiếu đang di chuyển.', False
    if ticket.status != OvertimeSession.STATUS_PLANNED:
        return 'Phiếu di chuyển đã kết thúc hoặc đã hủy.', True
    blocked = ot.start_block_for_ticket(ticket, timezone.now())
    if blocked:
        return blocked, True
    members = list(ticket.members.select_related('user'))
    state = {
        'mode': 'travel_photo', 'user_id': user.id, 'ticket_id': ticket.id, 'direction': ticket.ot_source,
        'task_id': ticket.staff_task_id or 0, 'label': ot.source_label(ticket),
        'candidates': [[m.user_id, tgo._name(m.user)] for m in members],
        'selected': [m.user_id for m in members],
    }
    previous = tgo._state(chat_id)
    if previous and previous.get('message_id'):
        tgo._edit(token, chat_id, previous['message_id'], 'Đã đóng danh sách cũ.')
    state['message_id'] = tgo._send(token, chat_id, *_awaiting_photo(state), reply_to=message.get('message_id'))
    tgo._save_state(chat_id, state)
    return 'Gửi ảnh khởi hành vào khung chat.', False


def handle_callback(token, callback_id, user, chat, message, action, obj_id):
    from app.services.telegram_actions import _answer

    chat_id = chat.get('id')
    if not tgo.enabled():
        _answer(token, callback_id, tgo.DISABLED, True)
        return
    from app.services.telegram_cleanup import forget, schedule_junk
    if action == 'x':
        # Để sau / Hủy: tin tạm, xóa sau 1 phút.
        schedule_junk(chat_id, message.get('message_id'), user=user)
    else:
        # Tin «Tiếp theo?» trở thành bảng chọn chuyến đi: không tự xóa nữa.
        forget(chat_id, message.get('message_id'))
    try:
        if action == 'j':
            text, alert = _choose_job(token, user, chat_id, message, obj_id)
        elif action in ('o', 'v'):
            direction = ot_travel.OUT if action == 'o' else ot_travel.BACK
            text, alert = _choose_direction(token, user, chat_id, message, obj_id, direction)
        elif action == 'n':
            text, alert = _next_jobs(token, user, chat_id, message, obj_id)
        elif action in ('t', 'a'):
            text, alert = _picker_action(token, user, chat_id, message, action, obj_id)
        elif action == 's':
            text, alert = _start_ticket(token, user, chat_id, message, obj_id)
        elif action == 'x':
            state = tgo._state(chat_id)
            if state and str(state.get('mode', '')).startswith('travel') and state.get('user_id') == user.id:
                cache.delete(tgo._key(chat_id))
            tgo._edit(token, chat_id, message.get('message_id'), '✖️ Đã hủy ghi giờ di chuyển.')
            text, alert = 'Đã hủy.', False
        else:
            text, alert = 'Nút không hợp lệ.', True
    except Exception:
        logger.exception('telegram travel callback failed %s#%s', action, obj_id)
        text, alert = 'Không xử lý được. Thử lại.', True
    _answer(token, callback_id, text, alert, chat_id=chat_id if alert else None, fallback_key=f'tv{action}{obj_id}')


def start_from_photo(user, state, photo, received):
    """Ảnh khởi hành (gọi từ telegram_overtime.handle_photo_message, mode travel_photo) → phiếu đang di chuyển."""
    if state.get('ticket_id'):
        return ot.open_session(user, source_type='', source_id=0, member_ids=[], photo=photo,
                               ticket_id=state['ticket_id'], channel=OvertimeSession.CHANNEL_TELEGRAM, now=received)
    return ot_travel.create_trip(
        user, source_type=state['source_type'], source_id=state['source_id'], direction=state['direction'],
        member_ids=state['selected'], start_now=True, photo=photo, channel=OvertimeSession.CHANNEL_TELEGRAM,
        now=received,
    )


# ---------------------------------------------------------------- tin báo / nhắc

def trip_text(ticket, head=None):
    members = [m.user for m in ticket.members.select_related('user')]
    lead_ids = ot.task_subject_ids(ticket.lead)
    others = [tgo._name(p) for p in members if p.id not in lead_ids]
    lines = [head or _trip_head(ticket.ot_source, ot.source_label(ticket))]
    when = tgo._hm(ticket.planned_start) if ticket.planned_start else 'chưa rõ'
    day = f' {timezone.localtime(ticket.planned_start):%d/%m}' if ticket.planned_start else ''
    lines.append(f'🕐 Khởi hành dự kiến: {when}{day}' + (f' · đến: {tgo._hm(ticket.planned_end)}' if ticket.planned_end else ''))
    lines.append(f'👤 Phụ trách: {tgo._name(ticket.lead)}')
    if others:
        lines.append(f'👥 Đi cùng: {", ".join(others)}')
    if ticket.reason:
        lines.append(f'📝 {ticket.reason}')
    lines.append('Giờ di chuyển hệ số 1, chỉ phần ngoài giờ hành chính. Lúc khởi hành bấm 🚐 và gửi ảnh.')
    return '\n'.join(lines)


def _start_markup(ticket):
    return {'inline_keyboard': [[{'text': '🚐 Bắt đầu di chuyển – gửi ảnh', 'callback_data': f'tv:s:{ticket.id}:0'}]]}


def notify_trip(ticket):
    """Phiếu di chuyển vừa lập (chưa bắt đầu): người phụ trách kèm nút 🚐, người đi cùng nhận tin."""
    if not tgo.enabled():
        return 0
    token = tgo._bot()
    if not token:
        return 0
    text = trip_text(ticket)
    sent = 0
    target, chat_id = tgo._chat_of(ticket.lead)
    if chat_id:
        try:
            tgo._send(token, chat_id, text, _start_markup(ticket))
            sent += 1
            tgo._log(target, f'báo phiếu di chuyển #{ticket.id}', session=ticket)
        except Exception:
            logger.warning('telegram travel notice failed', exc_info=True)
    lead_ids = ot.task_subject_ids(ticket.lead)
    for member in ticket.members.select_related('user'):
        if member.user_id in lead_ids:
            continue
        _person, member_chat = tgo._chat_of(member.user)
        if member_chat:
            try:
                tgo._send(token, member_chat, text.rsplit('\n', 1)[0])
                sent += 1
            except Exception:
                logger.warning('telegram travel member notice failed', exc_info=True)
    return sent


def ensure_commands(token):
    """Đăng menu lệnh của bot (một lần / ngày) để người dùng thấy /dichuyen khi gõ «/»."""
    if not cache.add('tg:travel:commands:v2', 1, 24 * 3600):
        return False
    try:
        tgo._api(token, 'setMyCommands', {'commands': BOT_COMMANDS})
        return True
    except Exception:
        cache.delete('tg:travel:commands:v2')
        logger.warning('telegram setMyCommands failed', exc_info=True)
        return False


def run_reminders(token, now=None):
    """Gọi trong telegram_overtime.run_due_and_notify: nhắc phiếu di chuyển sắp khởi hành (lần 1 + lần 2 10 phút)."""
    now = now or timezone.now()
    ensure_commands(token)
    sent = 0
    for last_call in (False, True):
        key = 'tg:travel:rem10' if last_call else 'tg:travel:rem'
        for ticket in ot_travel.due_reminders(now, last_call=last_call):
            if not cache.add(f'{key}:{ticket.id}:{ticket.planned_start.isoformat()}', 1, 2 * 24 * 3600):
                continue
            if last_call:
                cache.add(f'tg:travel:rem:{ticket.id}:{ticket.planned_start.isoformat()}', 1, 2 * 24 * 3600)
            target, chat_id = tgo._chat_of(ticket.lead)
            if not chat_id:
                continue
            left = max(0, int((ticket.planned_start - now).total_seconds() // 60))
            head = f'⏰ Sắp khởi hành ({f"còn {left} phút" if left else "đã tới giờ"}) — ' \
                f'{ot_travel.DIRECTION_LABELS[ticket.ot_source]} · {ot.source_label(ticket)}'
            try:
                tgo._send(token, chat_id, trip_text(ticket, head), _start_markup(ticket))
                sent += 1
                tgo._log(target, f'nhắc khởi hành phiếu di chuyển #{ticket.id}', session=ticket)
            except Exception:
                logger.warning('telegram travel reminder failed', exc_info=True)
    return sent


def prompt_after_done(task_id):
    """Việc vừa Hoàn thành mà đội còn ở công trình đó (chặng cuối đi tới việc này) → hỏi người phụ trách bước tiếp:
    [🏠 Về công ty] [🚐 Đi tiếp công trình khác] [Để sau]. Một lần / việc. Lỗi không bao giờ chặn luồng hoàn thành."""
    task = StaffTask.objects.filter(pk=task_id).select_related('assignee').first()
    if task is None or task.status != StaffTask.STATUS_DONE or not tgo.enabled():
        return False
    here = ot_travel._people_at_job(task.source_type, task.source_id)
    if not here:
        return False
    token = tgo._bot()
    target, chat_id = tgo._chat_of(task.assignee)
    if not token or not chat_id or not cache.add(f'tg:travel:after:{task.id}', 1, 2 * 24 * 3600):
        return False
    from app.models import User

    names = ', '.join(sorted(tgo._name(p) for p in User.objects.filter(pk__in=here)))
    rows = [[{'text': '🏠 Về công ty', 'callback_data': f'tv:v:{task.id}:0'}]]
    others = [job for job in ot_travel.open_jobs(task.assignee, exclude=(task.source_type, task.source_id))
              if job.status in StaffTask.OPEN_STATUSES]
    if others:
        rows[0].append({'text': '🚐 Đi tiếp công trình khác', 'callback_data': f'tv:n:{task.id}:0'})
    rows.append([{'text': '↩️ Để sau', 'callback_data': 'tv:x:0:0'}])
    text = (f'✅ Đã xong {_job_label(task)}.\n👥 Đang ở công trình: {names}\n'
            'Tiếp theo đội đi đâu? Bấm nút rồi gửi ảnh lúc khởi hành (chặng về ghi được trong hôm nay).')
    try:
        message_id = tgo._send(token, chat_id, text, {'inline_keyboard': rows})
        tgo._log(target, f'hỏi chặng tiếp sau khi xong việc #{task.id}')
        # Không ai bấm thì tin tạm này tự xóa cuối ngày (chặng về chỉ ghi được trong hôm nay).
        from app.services.telegram_cleanup import end_of_today_seconds, schedule_junk
        if isinstance(message_id, int):
            schedule_junk(chat_id, message_id, user=target, seconds=end_of_today_seconds())
        return True
    except Exception:
        logger.warning('telegram travel after-done prompt failed', exc_info=True)
        return False


__all__ = ['handle_callback', 'handle_command', 'is_command', 'notify_trip', 'prompt_after_done', 'run_reminders',
           'start_from_photo', 'trip_text']
