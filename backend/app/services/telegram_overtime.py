"""Phiên OT qua Telegram: nút ⏱ OT trên tin việc → chọn người → ảnh bắt đầu → Có người về → ảnh kết thúc.

Luật nằm ở services.overtime_sessions; file này chỉ dựng tin / nút và nhận ảnh.

- Callback `ot:<thao tác>:<id>:<số thứ tự>`:
    o = mở danh sách chọn người (id = StaffTask) · q = như o cho Công việc dự án (id = ProjectTask)
    t = bật / tắt một người (id = user) · a = sang bước gửi ảnh bắt đầu · k = chọn lại · x = hủy chọn
    l = danh sách «Có người về» (id = phiên) · m = người về (id = thành viên) · r = hiện lại phiên
    e = chờ ảnh kết thúc (id = phiên) · c = hủy phiên bấm nhầm (id = phiên)
    y / n = thành viên xác nhận Đúng / Không đúng (id = thành viên)
- Trạng thái chọn người / chờ ảnh nằm trong cache theo chat, hết hạn sau PICK_TTL. Ảnh đến khi đang chờ ảnh
  OT thì thuộc về OT (không lưu thành ảnh hiện trường thường).
- Bật / tắt, người thử, hỏi cuối ngày: Cài đặt OT (services.overtime_settings). Tắt: không hiện nút, không nhắc.
  Việc định kỳ (tự đóng / tự xác nhận / tự duyệt) vẫn chạy cho phiên đã có.
- Lỗi Telegram không làm hỏng dữ liệu phiên: phiên lưu trước, gửi tin sau, lỗi gửi chỉ ghi log.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.utils import timezone

from app.models import (
    OvertimeSession,
    OvertimeSessionEvent,
    OvertimeSessionMember,
    ProjectTask,
    StaffTask,
    TelegramMessageLog,
    User,
)
from app.services import ot_policy
from app.services import overtime_sessions as ot
from app.services.overtime_settings import get_ot_settings, lead_allowed, start_block_reason

logger = logging.getLogger(__name__)

PICK_TTL = 600
STALE = 'Danh sách đã hết hạn. Bấm ⏱ OT trên tin việc để làm lại.'
DISABLED = 'Ghi nhận OT qua Telegram chưa bật.'


def enabled():
    return bool(get_ot_settings().enabled)


# ---------------------------------------------------------------- tiện ích

def _key(chat_id):
    return f'tg:ot:{chat_id}'


def _state(chat_id):
    state = cache.get(_key(chat_id))
    if state and state.get('expires_at', 0) < timezone.now().timestamp():
        cache.delete(_key(chat_id))
        return None
    return state


def _save_state(chat_id, state):
    state['expires_at'] = timezone.now().timestamp() + PICK_TTL
    cache.set(_key(chat_id), state, PICK_TTL + 60)


def _hm(moment):
    return timezone.localtime(moment).strftime('%H:%M') if moment else '—'


def _hours(minutes):
    text = f'{(minutes or 0) / 60:.1f}'.replace('.', ',')
    return text[:-2] if text.endswith(',0') else text


def _name(user):
    return (getattr(user, 'full_name', '') or getattr(user, 'username', '') or '').strip()


def _api(token, method, payload):
    from app.services.telegram_service import telegram_api
    return telegram_api(token, method, payload, timeout=10)


def _edit(token, chat_id, message_id, text, markup=None):
    if not message_id:
        return _send(token, chat_id, text, markup)
    try:
        _api(token, 'editMessageText', {
            'chat_id': chat_id, 'message_id': message_id, 'text': text[:4000],
            'reply_markup': markup or {'inline_keyboard': []},
        })
    except RuntimeError as exc:
        if 'not modified' not in str(exc):
            logger.warning('telegram ot edit failed: %s', exc)
    except Exception:
        logger.warning('telegram ot edit failed', exc_info=True)
    return message_id


def _send(token, chat_id, text, markup=None, reply_to=None):
    payload = {'chat_id': chat_id, 'text': text[:4000], 'disable_web_page_preview': True}
    if markup:
        payload['reply_markup'] = markup
    if reply_to:
        payload['reply_parameters'] = {'message_id': reply_to, 'allow_sending_without_reply': True}
    body = _api(token, 'sendMessage', payload)
    return ((body or {}).get('result') or {}).get('message_id')


def _log(user, detail, *, status=TelegramMessageLog.STATUS_SENT, session=None):
    from app.services.telegram_service import _log as write_log
    try:
        write_log(
            user, kind=TelegramMessageLog.KIND_ACTION, status=status, detail=f'OT: {detail}',
            source_type=getattr(session, 'source_type', '') or '', source_id=getattr(session, 'source_id', None),
            work_date=getattr(session, 'work_date', None),
        )
    except Exception:
        logger.warning('telegram ot log failed', exc_info=True)


def _chat_of(user):
    """Nơi nhận tin của người (hồ sơ nhân viên hoặc tài khoản đăng nhập đã liên kết): chat Telegram, hoặc chat ảo
    Zalo `zl:<id>` khi kênh của người đó là Zalo (services/zalo_bridge.py)."""
    from app.services.messaging import chat_ref
    from app.services.telegram_service import _resolve_lead_recipient
    recipient = _resolve_lead_recipient(user)
    if not recipient:
        return None, None
    target = User.objects.filter(pk=recipient).first()
    return (target, chat_ref(target)) if target else (None, None)


def _bot():
    """Token cho tin OT gửi nhiều người: Telegram thật, hoặc token giả của cầu nối Zalo khi chỉ có bot Zalo."""
    from app.services.messaging import bridge_token
    from app.services.telegram_service import get_settings
    row = get_settings()
    if not row.is_active:
        return ''
    return bridge_token()


def _token_for(row, chat_id):
    """Token cho tin trả lời vào đúng chat này (chat ảo Zalo → token giả của cầu nối)."""
    from app.services.messaging import bot_token_for
    return bot_token_for(chat_id, row)


# ---------------------------------------------------------------- nút trên tin việc

def _step_button(step, n, *, start_data):
    if step is None:
        return None
    kind = step['step']
    if kind == 'end':
        data = f'ot:E:{step["session"].id}:{n}'
    elif kind == 'confirm':
        data = f'ot:C:{step["member"].id}:{n}'
    elif kind == 'stay':
        data = f'ot:s:{step["task"].id}:{n}'
    elif kind == 'travel':
        data = f'tv:s:{step["ticket"].id}:{n}'
    else:  # start / wait: danh sách chọn người (phiếu chờ duyệt thì trả lời lý do chờ)
        data = start_data
    return {'text': step['label'], 'callback_data': data}


def task_button(task, n):
    """Nút OT trên thẻ việc (đặc tả 8.1): chỉ khi có phiếu hiệu lực / trong khung B2, nhãn theo bước kế tiếp."""
    from app.services.ot_flow import next_step

    if not enabled() or task.status not in StaffTask.OPEN_STATUSES or not lead_allowed(task.assignee):
        return None
    step = next_step(task.assignee, task.source_type, task.source_id, task=task)
    return _step_button(step, n, start_data=f'ot:o:{task.id}:{n}')


def project_task_button(ptask, n, user):
    from app.services.ot_flow import next_step

    if not enabled() or not lead_allowed(user):
        return None
    step = next_step(user, StaffTask.SOURCE_PROJECT, ptask.project_id, project_task_id=ptask.id)
    return _step_button(step, n, start_data=f'ot:q:{ptask.id}:{n}')


# ---------------------------------------------------------------- chọn người

def _picker(state):
    chosen = set(state['selected'])
    lines = [
        f'⏱ Làm ngoài giờ — {state["label"]}',
        'Chọn người ở lại làm OT (bấm tên để bỏ chọn), rồi bấm 📷 Gửi ảnh bắt đầu.',
        'Giờ bắt đầu = lúc hệ thống nhận ảnh.',
    ]
    rows, row = [], []
    for user_id, name in state['candidates']:
        mark = '✅' if user_id in chosen else '⬜'
        row.append({'text': f'{mark} {name}'[:60], 'callback_data': f'ot:t:{user_id}:0'})
        if len(row) == 2:
            rows.append(row)
            row = []
    if row:
        rows.append(row)
    rows.append([
        {'text': f'📷 Gửi ảnh bắt đầu ({len(chosen)} người)', 'callback_data': 'ot:a:0:0'},
        {'text': '✖️ Hủy', 'callback_data': 'ot:x:0:0'},
    ])
    return '\n'.join(lines), {'inline_keyboard': rows}


def _awaiting_start(state):
    names = ', '.join(name for user_id, name in state['candidates'] if user_id in set(state['selected']))
    text = (
        f'⏱ Làm ngoài giờ — {state["label"]}\n'
        f'👥 {names}\n\n'
        f'📷 Gửi 1 ảnh tại hiện trường trong {PICK_TTL // 60} phút để bắt đầu OT.\n'
        'Giờ bắt đầu = lúc hệ thống nhận ảnh (in lên ảnh).'
    )
    markup = {'inline_keyboard': [[
        {'text': '↩️ Chọn lại', 'callback_data': 'ot:k:0:0'},
        {'text': '✖️ Hủy', 'callback_data': 'ot:x:0:0'},
    ]]}
    return text, markup


def _open_picker(token, user, chat_id, message, *, task=None, ptask=None):
    if task is not None:
        if task.assignee_id not in ot.task_subject_ids(user):
            return 'Bạn không được giao việc này.', True
        source_type, source_id, label = task.source_type, task.source_id, ot.source_label(task)
        project_task_id = None
    else:
        staff = StaffTask.objects.filter(
            source_type=StaffTask.SOURCE_PROJECT, source_id=ptask.project_id,
            assignee_id__in=ot.task_subject_ids(user), status__in=StaffTask.OPEN_STATUSES,
        ).first()
        if staff is None:
            return 'Chỉ người phụ trách dự án mới bắt đầu OT cho Công việc.', True
        source_type, source_id, label = StaffTask.SOURCE_PROJECT, ptask.project_id, ot.source_label(staff, ptask)
        project_task_id = ptask.id
    open_session = OvertimeSession.objects.filter(
        source_type=source_type, source_id=source_id, project_task_id=project_task_id,
        status=OvertimeSession.STATUS_OPEN,
    ).first()
    if open_session is not None:
        text, markup = _panel(open_session)
        _send(token, chat_id, text, markup, reply_to=message.get('message_id'))
        return 'Việc này đang có phiên OT.', False
    ticket = ot._planned_ticket(user, source_type, source_id, project_task_id, timezone.localdate())
    blocked = ot.start_block_for_ticket(ticket, timezone.now()) if ticket is not None else start_block_reason()
    if blocked:
        return blocked, True
    if not lead_allowed(user):
        return 'Bạn chưa thuộc danh sách người phụ trách được ghi OT (Cài đặt OT).', True
    try:
        people = ot.candidates(user, source_type, source_id, project_task_id=project_task_id)
    except ot.OvertimeError as exc:
        return exc.message, True
    if not people:
        return 'Không có ai trên lưới phân công hôm nay được tính OT.', True
    state = {
        'mode': 'pick', 'user_id': user.id, 'source_type': source_type, 'source_id': source_id,
        'project_task_id': project_task_id, 'label': label,
        'candidates': [[person.id, _name(person)] for person in people],
        'selected': [person.id for person in people],
    }
    if ticket is not None:
        planned_ids = set(ticket.members.values_list('user_id', flat=True))
        state['selected'] = [pk for pk in state['selected'] if pk in planned_ids] or state['selected']
    text, markup = _picker(state)
    previous = _state(chat_id)
    if previous and previous.get('message_id'):
        _edit(token, chat_id, previous['message_id'], 'Đã đóng danh sách OT cũ.')
    state['message_id'] = _send(token, chat_id, text, markup, reply_to=message.get('message_id'))
    _save_state(chat_id, state)
    return 'Chọn người làm OT.', False


def _picker_action(token, user, chat_id, message, action, obj_id):
    state = _state(chat_id)
    if not state or state.get('user_id') != user.id or state.get('message_id') != message.get('message_id') \
            or state.get('mode') not in ('pick', 'start_photo'):
        _edit(token, chat_id, message.get('message_id'), STALE)
        return STALE, False
    if action == 'x':
        cache.delete(_key(chat_id))
        _edit(token, chat_id, state['message_id'], f'✖️ Đã hủy — {state["label"]}')
        return 'Đã hủy.', False
    if action == 't' and state['mode'] == 'pick':
        valid = {user_id for user_id, _name_ in state['candidates']}
        if obj_id in valid:
            chosen = state['selected']
            state['selected'] = [pk for pk in chosen if pk != obj_id] if obj_id in chosen else [*chosen, obj_id]
    elif action == 'k':
        state['mode'] = 'pick'
    elif action == 'a':
        if not state['selected']:
            return 'Chọn ít nhất một người.', True
        state['mode'] = 'start_photo'
        _save_state(chat_id, state)
        _edit(token, chat_id, state['message_id'], *_awaiting_start(state))
        return 'Gửi ảnh bắt đầu vào khung chat.', False
    _save_state(chat_id, state)
    if state['mode'] == 'pick':
        _edit(token, chat_id, state['message_id'], *_picker(state))
    return 'Đã cập nhật.', False


# ---------------------------------------------------------------- phiên đang chạy

def _member_line(member, *, closed):
    name = _name(member.user)
    if closed and ot.is_travel(member.session):
        return f'• {name}: {_hours(member.ot_minutes)} giờ di chuyển (×1)'
    if closed:
        night = f', đêm {_hours(member.night_minutes)}' if member.night_minutes else ''
        return f'• {name}: {_hours(member.ot_minutes)} giờ OT{night}'
    if member.left_at:
        return f'• {name} — về {_hm(member.left_at)}'
    return f'• {name}'


def _panel(session, *, leaving=False, joining=False):
    members = list(session.members.select_related('user').order_by('id'))
    label = ot.source_label(session)
    if ot.is_travel(session):
        return _travel_panel(session, members, label)
    if session.status == OvertimeSession.STATUS_CANCELLED:
        return f'✖️ Đã hủy phiên OT — {label}', {'inline_keyboard': []}
    if session.status in ot.CLOSED_STATUSES:
        auto = ' (tự đóng — quên kết thúc)' if session.status == OvertimeSession.STATUS_AUTO_CLOSED else ''
        lines = [
            f'✅ OT đã kết thúc{auto} — {label}',
            f'{_hm(session.started_at)} → {_hm(session.ended_at)} · ngày {session.work_date:%d/%m}',
            *[_member_line(m, closed=True) for m in members],
            '',
            f'Mỗi người nhận tin xác nhận; sau {ot._policy_of(session).staff_auto_agree_hours} giờ không trả lời = đồng ý.',
        ]
        return '\n'.join(lines), {'inline_keyboard': []}
    present = [m for m in members if m.left_at is None]
    lines = [
        f'⏱ OT đang chạy — {label}',
        f'Bắt đầu {_hm(session.started_at)} · {len(present)}/{len(members)} người còn làm',
        *[_member_line(m, closed=False) for m in members],
    ]
    if joining:
        options = ot.join_candidates(session)
        lines.append('\n🙋 Chọn người vừa đến (giờ vào = lúc bấm):' if options else '\nKhông còn ai trên lưới để thêm.')
        rows = [[{'text': f'🙋 {_name(p)}'[:60], 'callback_data': f'ot:N:{p.id}:0'}] for p in options[:12]]
        rows.append([{'text': '↩️ Quay lại', 'callback_data': f'ot:r:{session.id}:0'}])
        return '\n'.join(lines), {'inline_keyboard': rows}
    if leaving:
        lines.append('\n🚶 Chọn người về (giờ về = lúc bấm):')
        rows = [[{'text': f'🚶 {_name(m.user)}'[:60], 'callback_data': f'ot:m:{m.id}:0'}] for m in present] \
            if len(present) > 1 else []
        rows.append([{'text': '↩️ Quay lại', 'callback_data': f'ot:r:{session.id}:0'}])
        return '\n'.join(lines), {'inline_keyboard': rows}
    rows = [[
        {'text': '🚶 Có người về', 'callback_data': f'ot:l:{session.id}:0'},
        {'text': '🙋 Có người đến', 'callback_data': f'ot:J:{session.id}:0'},
    ], [
        {'text': '⏹ Kết thúc OT', 'callback_data': f'ot:e:{session.id}:0'},
    ]]
    if timezone.now() - session.started_at <= timedelta(minutes=ot.CANCEL_MINUTES):
        rows.append([{'text': '✖️ Hủy phiên (bấm nhầm)', 'callback_data': f'ot:c:{session.id}:0'}])
    return '\n'.join(lines), {'inline_keyboard': rows}


def _travel_panel(session, members, label):
    """Bảng phiên của phiếu di chuyển: không có Có người về / đến; một nút 📍 Đã đến nơi."""
    head = f'🚐 {session.get_ot_source_display()} — {label}'
    if session.status == OvertimeSession.STATUS_CANCELLED:
        why = f' ({session.cancel_reason})' if session.cancel_reason else ''
        return f'✖️ Đã hủy phiếu di chuyển{why} — {label}', {'inline_keyboard': []}
    if session.status in ot.CLOSED_STATUSES:
        auto = ' (tự đóng — thiếu ảnh đến nơi)' if session.status == OvertimeSession.STATUS_AUTO_CLOSED else ''
        lines = [
            f'✅ Đã đến nơi{auto} — {head}',
            f'{_hm(session.started_at)} → {_hm(session.ended_at)} · ngày {session.work_date:%d/%m}',
            *[_member_line(m, closed=True) for m in members],
            '',
            'Chỉ tính phần ngoài giờ hành chính, hệ số 1. Mỗi người nhận tin xác nhận giờ.',
        ]
        return '\n'.join(lines), {'inline_keyboard': []}
    lines = [
        head,
        f'Khởi hành {_hm(session.started_at)} · {len(members)} người',
        *[f'• {_name(m.user)}' for m in members],
        '',
        'Tới nơi bấm 📍 Đã đến nơi và gửi ảnh tại nơi đến.',
    ]
    rows = [[{'text': '📍 Đã đến nơi – gửi ảnh', 'callback_data': f'ot:e:{session.id}:0'}]]
    if session.started_at and timezone.now() - session.started_at <= timedelta(minutes=ot.CANCEL_MINUTES):
        rows.append([{'text': '✖️ Hủy (bấm nhầm)', 'callback_data': f'ot:c:{session.id}:0'}])
    return '\n'.join(lines), {'inline_keyboard': rows}


def _awaiting_end(session):
    text, _markup = _panel(session)
    if ot.is_travel(session):
        text += (f'\n\n📷 Gửi 1 ảnh tại nơi đến trong {PICK_TTL // 60} phút để kết thúc di chuyển.\n'
                 'Giờ đến = lúc hệ thống nhận ảnh.')
        return text, {'inline_keyboard': [[{'text': '↩️ Chưa tới nơi', 'callback_data': f'ot:r:{session.id}:0'}]]}
    text += (
        f'\n\n📷 Gửi 1 ảnh tại hiện trường trong {PICK_TTL // 60} phút để kết thúc OT.\n'
        'Giờ kết thúc = lúc hệ thống nhận ảnh.'
    )
    return text, {'inline_keyboard': [[{'text': '↩️ Chưa kết thúc', 'callback_data': f'ot:r:{session.id}:0'}]]}


def _session_action(token, user, chat_id, message, action, session_id):
    session = OvertimeSession.objects.filter(pk=session_id).first()
    if session is None or session.lead_id not in ot.task_subject_ids(user):
        return 'Không tìm thấy phiên OT của bạn.', True
    message_id = message.get('message_id')
    if action == 'r':
        state = _state(chat_id)
        if state and state.get('mode') == 'end_photo' and state.get('session_id') == session.id:
            cache.delete(_key(chat_id))
        _edit(token, chat_id, message_id, *_panel(session))
        return 'Đã cập nhật.', False
    if session.status != OvertimeSession.STATUS_OPEN:
        _edit(token, chat_id, message_id, *_panel(session))
        return 'Phiên OT đã kết thúc.', True
    if action in ('l', 'J') and ot.is_travel(session):
        return 'Phiếu di chuyển không có Có người về / đến.', True
    if action == 'l':
        _edit(token, chat_id, message_id, *_panel(session, leaving=True))
        return 'Chọn người về.', False
    if action == 'J':
        cache.set(f'tg:ot:join:{chat_id}', session.id, PICK_TTL)
        _edit(token, chat_id, message_id, *_panel(session, joining=True))
        return 'Chọn người vừa đến.', False
    if action == 'e':
        _save_state(chat_id, {'mode': 'end_photo', 'user_id': user.id, 'session_id': session.id,
                              'message_id': message_id})
        _edit(token, chat_id, message_id, *_awaiting_end(session))
        return 'Gửi ảnh kết thúc vào khung chat.', False
    if action == 'c':
        try:
            ot.cancel_session(user, session.id, reason='Người phụ trách hủy qua Telegram (bấm nhầm)')
        except ot.OvertimeError as exc:
            return exc.message, True
        session.refresh_from_db()
        _edit(token, chat_id, message_id, *_panel(session))
        _log(user, f'hủy phiên #{session.id}', session=session)
        return 'Đã hủy phiên OT.', False
    return 'Nút không hợp lệ.', True


def _join_action(token, user, chat_id, message, member_user_id):
    session_id = cache.get(f'tg:ot:join:{chat_id}')
    if not session_id:
        return 'Hết thời gian chọn — bấm «Có người đến» lại.', True
    try:
        member = ot.member_join(user, session_id, member_user_id)
    except ot.OvertimeError as exc:
        return exc.message, True
    cache.delete(f'tg:ot:join:{chat_id}')
    session = OvertimeSession.objects.get(pk=session_id)
    _edit(token, chat_id, message.get('message_id'), *_panel(session))
    _log(user, f'{_name(member.user)} đến lúc {_hm(timezone.now())} (phiên #{session.id})', session=session)
    return f'Đã ghi {_name(member.user)} vào lúc {_hm(timezone.now())}.', False


def _leave_action(token, user, chat_id, message, member_id):
    member = OvertimeSessionMember.objects.select_related('session').filter(pk=member_id).first()
    if member is None:
        return 'Không tìm thấy người này trong phiên.', True
    try:
        ot.member_leave(user, member.session_id, member.user_id)
    except ot.OvertimeError as exc:
        return exc.message, True
    session = OvertimeSession.objects.get(pk=member.session_id)
    _edit(token, chat_id, message.get('message_id'), *_panel(session))
    _log(user, f'{_name(member.user)} về lúc {_hm(timezone.now())} (phiên #{session.id})', session=session)
    return f'Đã ghi {_name(member.user)} về lúc {_hm(timezone.now())}.', False


# ---------------------------------------------------------------- xác nhận của từng người

def _confirm_text(member):
    from app.services.ot_calc import hours_text

    session = member.session
    end = member.left_at or session.ended_at
    if ot.is_travel(session):
        return (
            f'🚐 {session.get_ot_source_display()} — {ot.source_label(session)} · {session.work_date:%d/%m}\n'
            f'🕐 {_hm(member.started_at)} → {_hm(end)}\n'
            f'⏱ Ghi nhận: {hours_text(member.ot_minutes)} di chuyển (hệ số 1, phần ngoài giờ hành chính)\n\n'
            f'Đúng thì bấm 👍. Sai thì bấm ✋ để quản lý kiểm tra.\n'
            f'Không trả lời trong {ot._policy_of(session).staff_auto_agree_hours} giờ = đồng ý.'
        )
    night = f', trong đó đêm {hours_text(member.night_minutes)}' if member.night_minutes else ''
    bonus = ' (áp dụng mức tối thiểu gọi ra)' if member.bonus_minutes else ''
    return (
        f'✅ Xong — {ot.source_label(session)} · {session.work_date:%d/%m}\n'
        f'🔧 {_hm(member.started_at)} → {_hm(end)}\n'
        f'⏱ Ghi nhận: {hours_text(member.ot_minutes)}{bonus}{night}\n\n'
        f'Đúng thì bấm 👍. Sai thì bấm ✋ để quản lý kiểm tra.\n'
        f'Không trả lời trong {ot._policy_of(session).staff_auto_agree_hours} giờ = đồng ý.'
    )


def send_confirmations(token, session):
    """Tin xác nhận cho từng người — chỉ phiếu đã xong và đã tính giờ (không gửi khi hủy / thiếu ảnh xong)."""
    if session.status != OvertimeSession.STATUS_CLOSED:
        return 0
    sent = 0
    for member in session.members.select_related('user', 'session', 'session__staff_task', 'session__project_task'):
        target, chat_id = _chat_of(member.user)
        if not chat_id:
            continue
        markup = {'inline_keyboard': [[
            {'text': '👍 Đúng', 'callback_data': f'ot:y:{member.id}:0'},
            {'text': '✋ Không đúng', 'callback_data': f'ot:n:{member.id}:0'},
        ]]}
        try:
            _send(token, chat_id, _confirm_text(member), markup)
            sent += 1
            _log(target, f'gửi xác nhận phiên #{session.id}', session=session)
        except Exception as exc:
            logger.warning('telegram ot confirmation failed', exc_info=True)
            _log(target, f'không gửi được xác nhận phiên #{session.id}: {exc}',
                 status=TelegramMessageLog.STATUS_FAILED, session=session)
    return sent


def _confirm_action(token, user, chat_id, message, action, member_id):
    agreed = action == 'y'
    try:
        member = ot.confirm(user, member_id, agreed=agreed, note='' if agreed else 'Báo không đúng qua Telegram')
    except ot.OvertimeError as exc:
        _edit(token, chat_id, message.get('message_id'), (message.get('text') or '').strip() or exc.message)
        return exc.message, True
    member = OvertimeSessionMember.objects.select_related('session').get(pk=member.pk)
    result = '👍 Bạn đã xác nhận ĐÚNG.' if agreed else '✋ Bạn đã báo KHÔNG ĐÚNG. Quản lý sẽ kiểm tra; hãy báo trực tiếp giờ đúng.'
    _edit(token, chat_id, message.get('message_id'), f'{_confirm_text(member)}\n\n{result}')
    _log(user, f'{"xác nhận đúng" if agreed else "báo không đúng"} phiên #{member.session_id}', session=member.session)
    return 'Đã ghi nhận.', False


# ---------------------------------------------------------------- GĐ3: B1 / B2 / B3 (đặc tả OT mục 7, 8.3)

def _start_button(ticket, n=0):
    """Nút bắt đầu cho người phụ trách: mở danh sách chọn người → ảnh bắt đầu (dùng đúng phiếu đã tạo)."""
    if ticket.project_task_id:
        return {'text': '📍 Bắt đầu – gửi ảnh', 'callback_data': f'ot:q:{ticket.project_task_id}:{n}'}
    task = StaffTask.objects.filter(
        source_type=ticket.source_type, source_id=ticket.source_id, assignee_id__in=ot.task_subject_ids(ticket.lead),
        status__in=StaffTask.OPEN_STATUSES,
    ).order_by('-id').first()
    if task is None:
        return None
    return {'text': '📍 Bắt đầu – gửi ảnh', 'callback_data': f'ot:o:{task.id}:{n}'}


def _ticket_text(ticket):
    members = [m.user for m in ticket.members.select_related('user')]
    others = [_name(person) for person in members if person.id not in ot.task_subject_ids(ticket.lead)]
    start = _hm(ticket.planned_start) if ticket.planned_start else 'chưa rõ'
    head = {
        OvertimeSession.SOURCE_URGENT: '⚡ Xử lý ngay ngoài giờ',
        OvertimeSession.SOURCE_OVERRUN: '⏱ Ở lại làm ngoài giờ',
        OvertimeSession.SOURCE_REQUESTED: '🌙 Tăng ca',
        OvertimeSession.SOURCE_PLANNED: '🌙 Tăng ca',
    }.get(ticket.ot_source, '⏱ OT')
    lines = [head, f'📌 {ot.source_label(ticket)}', '']
    lines.append(f'🕐 Dự kiến bắt đầu: {start}' + (f' · xong: {_hm(ticket.planned_end)}' if ticket.planned_end else ''))
    lines.append(f'👤 Phụ trách: {_name(ticket.lead)}')
    if others:
        lines.append(f'👥 Cùng làm: {", ".join(others)}')
    if ticket.reason:
        lines.append(f'📝 Lý do / ghi chú: {ticket.reason}')
    if ticket.must_travel:
        lines.append('🚗 Phải đến công trình khác: tính tối thiểu gọi ra.')
    lines.append(APPROVAL_LINE.get(ticket.approval) or f'Duyệt: {ticket.get_approval_display()}')
    return '\n'.join(lines)


APPROVAL_LINE = {
    OvertimeSession.APPROVAL_PRE: '✅ Đã duyệt trước',
    OvertimeSession.APPROVAL_APPROVED: '✅ Đã duyệt',
    OvertimeSession.APPROVAL_POST: '✅ Duyệt sau: bắt đầu được ngay',
    OvertimeSession.APPROVAL_PENDING: '⏳ Chờ duyệt',
    OvertimeSession.APPROVAL_REJECTED: '✖️ Đã từ chối',
}


def _reviewer_markup(ticket):
    return {'inline_keyboard': [[
        {'text': '✅ Duyệt', 'callback_data': f'ot:v:{ticket.id}:0'},
        {'text': '✖️ Từ chối', 'callback_data': f'ot:j:{ticket.id}:0'},
    ]]}


def notify_ticket(ticket):
    """Báo phiếu vừa tạo: người phụ trách (kèm nút bắt đầu), người cùng làm, người duyệt khi phiếu Chờ duyệt."""
    if not enabled():
        return 0
    token = _bot()
    if not token:
        return 0
    text = _ticket_text(ticket)
    sent = 0
    target, chat_id = _chat_of(ticket.lead)
    if chat_id:
        button = _start_button(ticket) if ticket.approval != OvertimeSession.APPROVAL_PENDING else None
        try:
            _send(token, chat_id, text, {'inline_keyboard': [[button]]} if button else None)
            sent += 1
            _log(target, f'báo phiếu OT #{ticket.id} ({ticket.get_ot_source_display()})', session=ticket)
        except Exception:
            logger.warning('telegram ot ticket notice failed', exc_info=True)
    lead_ids = ot.task_subject_ids(ticket.lead)
    for member in ticket.members.select_related('user'):
        if member.user_id in lead_ids:
            continue
        person, member_chat = _chat_of(member.user)
        if member_chat:
            try:
                _send(token, member_chat, text)
                sent += 1
            except Exception:
                logger.warning('telegram ot member notice failed', exc_info=True)
    if ticket.approval == OvertimeSession.APPROVAL_PENDING:
        sent += _send_review_request(token, ticket, text)
    return sent


def _send_review_request(token, ticket, text):
    """Tin «⏱ Xin OT» kèm [Duyệt] [Từ chối] cho người duyệt (trừ người nằm trong chính phiếu)."""
    sent = 0
    if True:
        member_ids = set(ticket.members.values_list('user_id', flat=True)) | {ticket.lead_id}
        for reviewer in _reviewer_chats():
            # Người duyệt nằm trong chính phiếu này không nhận nút Duyệt (không tự duyệt)
            if ot.task_subject_ids(reviewer) & member_ids:
                continue
            try:
                lines = text.split('\n')
                head = f'⏱ Xin OT — {ot.source_label(ticket)}'
                creator = ot.plan_creator_id(ticket)
                asked_by = User.objects.filter(pk=creator).first() if creator else None
                extra = [f'Người yêu cầu: {_name(asked_by)}'] if asked_by and asked_by.id != ticket.lead_id else []
                _send(token, _reviewer_chat(reviewer), '\n'.join([head, *lines[1:], *extra]), _reviewer_markup(ticket))
                sent += 1
            except Exception:
                logger.warning('telegram ot review request failed', exc_info=True)
    return sent


def _decision_action(token, user, chat_id, message, action, ticket_id):
    approve = action == 'v'
    try:
        ticket = ot.approve_ticket(user, ticket_id, approve=approve, note='' if approve else 'Từ chối qua Telegram')
    except ot.OvertimeError as exc:
        return exc.message, True
    result = '✅ Đã duyệt' if approve else '✖️ Đã từ chối'
    _edit(token, chat_id, message.get('message_id'), f'{(message.get("text") or "").strip()}\n\n{result} — {_name(user)}')
    try:
        _notify_decision(token, ticket, approve)
    except Exception:
        # Phiếu đã duyệt / từ chối xong: tin báo người phụ trách lỗi không được làm người duyệt tưởng chưa duyệt.
        logger.warning('telegram ot decision notify failed #%s', ticket.id, exc_info=True)
    _log(user, f'{"duyệt" if approve else "từ chối"} phiếu OT #{ticket.id}', session=ticket)
    return 'Đã ghi nhận.', False


def _notify_decision(token, ticket, approve):
    target, lead_chat = _chat_of(ticket.lead)
    if lead_chat:
        if approve:
            button = _start_button(ticket) if ticket.status == OvertimeSession.STATUS_PLANNED else None
            text = f'✅ Quản lý đã duyệt OT — {ot.source_label(ticket)}.'
            _send(token, lead_chat, text, {'inline_keyboard': [[button]]} if button else None)
        else:
            started = ticket.status != OvertimeSession.STATUS_PLANNED
            if ticket.status == OvertimeSession.STATUS_OPEN:
                tail = ' Phiếu đang OT: kết thúc như bình thường, quản lý xem lại giờ từng người.'
            elif started:
                tail = ' Giờ OT chưa duyệt của phiếu bị từ chối, không tính vào Bảng OT.'
            else:
                tail = ' Phiếu đã hủy, không ở lại làm ngoài giờ.'
            text = f'✖️ Quản lý từ chối OT — {ot.source_label(ticket)}.' + tail
            _send(token, lead_chat, text)


def _b2_markup(tasks):
    rows = []
    for n, task in enumerate(tasks, 1):
        rows.append([
            {'text': f'{n}. ✅ Xong trước giờ', 'callback_data': f'ot:f:{task.id}:{n}'},
            {'text': '⏱ Cần ở lại', 'callback_data': f'ot:s:{task.id}:{n}'},
        ])
    return {'inline_keyboard': rows}


def _b2_reminders(token, now):
    """Mỗi người một tin gộp các việc đang làm (đặc tả 7.3); không gửi lặp trong ngày."""
    from app.services import ot_requests

    sent = 0
    day = timezone.localtime(now).date().isoformat()
    for lead, tasks in ot_requests.b2_candidates(now).items():
        target, chat_id = _chat_of(lead)
        if not chat_id or not cache.add(f'tg:ot:b2:{lead.id}:{day}', 1, 2 * 24 * 3600):
            continue
        lines = ['⏳ Sắp hết giờ hành chính. Các việc bạn đang làm:', '']
        for n, task in enumerate(tasks, 1):
            lines.append(f'{n}. {ot.source_label(task)}')
        try:
            _send(token, chat_id, '\n'.join(lines), _b2_markup(tasks))
            sent += 1
            _log(target, f'nhắc «Cần ở lại?» ({len(tasks)} việc)')
        except Exception:
            logger.warning('telegram ot b2 reminder failed', exc_info=True)
    return sent


def _drop_task_row(token, chat_id, message, task_id, note):
    rows = (message.get('reply_markup') or {}).get('inline_keyboard') or []
    kept = [row for row in rows if not any(f':{task_id}:' in (b.get('callback_data') or '') for b in row)]
    text = (message.get('text') or '').strip()
    _edit(token, chat_id, message.get('message_id'), f'{text}\n{note}' if note else text, {'inline_keyboard': kept})


def _stay_text(state):
    step = state['mode']
    lines = [f'⏱ Cần ở lại — {state["label"]}']
    names = ', '.join(name for user_id, name in state['candidates'] if user_id in set(state['selected']))
    if step == 'stay_pick':
        lines.append('(1/3) Ai ở lại? Bấm tên để bỏ chọn, rồi bấm Tiếp.')
        return '\n'.join(lines)
    lines.append(f'👥 {names}')
    if step in ('stay_time', 'stay_time_text'):
        lines.append('(2/3) Dự kiến xong lúc mấy giờ?' if step == 'stay_time' else '(2/3) Gõ giờ dự kiến xong, ví dụ 19:30.')
        return '\n'.join(lines)
    lines.append(f'🕑 Dự kiến xong: {state.get("end_label") or "chưa rõ"}')
    lines.append('(3/3) Lý do ở lại?' if step == 'stay_reason' else '(3/3) Gõ lý do ở lại.')
    return '\n'.join(lines)


def _stay_markup(state):
    step = state['mode']
    cancel = {'text': '✖️ Hủy', 'callback_data': 'ot:z:0:0'}
    if step == 'stay_pick':
        chosen = set(state['selected'])
        rows, row = [], []
        for user_id, name in state['candidates']:
            row.append({'text': f'{"✅" if user_id in chosen else "⬜"} {name}'[:60], 'callback_data': f'ot:b:{user_id}:0'})
            if len(row) == 2:
                rows.append(row)
                row = []
        if row:
            rows.append(row)
        rows.append([{'text': f'Tiếp ({len(chosen)} người)', 'callback_data': 'ot:u:0:0'}, cancel])
        return {'inline_keyboard': rows}
    if step == 'stay_time':
        now_hour = timezone.localtime(timezone.now()).hour
        hours = [h for h in (ot_policy.policy_for().quick_hours or []) if h > now_hour][:5]
        row = [{'text': f'{h}h', 'callback_data': f'ot:h:{h}:0'} for h in hours]
        return {'inline_keyboard': [row, [
            {'text': 'Khác…', 'callback_data': 'ot:h:99:0'},
            cancel,
        ]]}
    if step == 'stay_reason':
        from app.services.ot_requests import STAY_REASONS
        rows = [[{'text': reason, 'callback_data': f'ot:w:{i}:0'}] for i, reason in enumerate(STAY_REASONS)]
        rows.append([{'text': 'Khác (gõ chữ)', 'callback_data': 'ot:w:9:0'}, cancel])
        return {'inline_keyboard': rows}
    return {'inline_keyboard': [[cancel]]}


def _stay_begin(token, user, chat_id, message, task_id):
    task = StaffTask.objects.filter(pk=task_id).first()
    if task is None or task.assignee_id not in ot.task_subject_ids(user):
        return 'Bạn không được giao việc này.', True
    try:
        people = ot.candidates(user, task.source_type, task.source_id)
    except ot.OvertimeError as exc:
        return exc.message, True
    if not people:
        return 'Không có ai trên lưới phân công hôm nay được tính OT.', True
    state = {
        'mode': 'stay_pick', 'user_id': user.id, 'task_id': task.id, 'label': ot.source_label(task),
        'candidates': [[person.id, _name(person)] for person in people],
        'selected': [person.id for person in people], 'end': None, 'end_label': '',
    }
    state['message_id'] = _send(token, chat_id, _stay_text(state), _stay_markup(state), reply_to=message.get('message_id'))
    _save_state(chat_id, state)
    return 'Chọn người ở lại.', False


def _stay_finish(token, user, chat_id, state, reason):
    from app.services import ot_requests

    task = StaffTask.objects.filter(pk=state['task_id']).first()
    end = timezone.datetime.fromisoformat(state['end']) if state.get('end') else None
    try:
        ticket = ot_requests.stay_ticket(user, task, member_ids=state['selected'], planned_end=end, reason=reason)
    except ot.OvertimeError as exc:
        _edit(token, chat_id, state['message_id'], f'{_stay_text(state)}\n\n⚠️ {exc.message}')
        cache.delete(_key(chat_id))
        return exc.message, True
    cache.delete(_key(chat_id))
    if ticket.approval == OvertimeSession.APPROVAL_PENDING:
        wait = ot_policy.policy_for().pending_start_after_minutes
        done = f'📨 Đã gửi xin OT, chờ quản lý duyệt. Sau {wait} phút không trả lời vẫn được bắt đầu.'
    else:
        done = '✅ Đã tạo phiếu OT. Khi bắt đầu làm ngoài giờ, bấm 📍 Bắt đầu – gửi ảnh.'
    _edit(token, chat_id, state['message_id'], f'{_ticket_text(ticket)}\n\n{done}')
    notify_ticket(ticket)
    _log(user, f'xin ở lại, phiếu OT #{ticket.id}', session=ticket)
    return 'Đã ghi nhận.', False


def _stay_action(token, user, chat_id, message, action, obj_id):
    from app.services.ot_requests import STAY_REASONS

    state = _state(chat_id)
    if not state or state.get('user_id') != user.id or state.get('message_id') != message.get('message_id') \
            or not str(state.get('mode', '')).startswith('stay'):
        _edit(token, chat_id, message.get('message_id'), STALE)
        return STALE, False
    if action == 'z':
        cache.delete(_key(chat_id))
        _edit(token, chat_id, state['message_id'], f'✖️ Đã hủy — {state["label"]}')
        return 'Đã hủy.', False
    if action == 'b' and state['mode'] == 'stay_pick':
        chosen = state['selected']
        if obj_id in {user_id for user_id, _n in state['candidates']}:
            state['selected'] = [pk for pk in chosen if pk != obj_id] if obj_id in chosen else [*chosen, obj_id]
    elif action == 'u' and state['mode'] == 'stay_pick':
        if not state['selected']:
            return 'Chọn ít nhất một người.', True
        state['mode'] = 'stay_time'
    elif action == 'h' and state['mode'] == 'stay_time':
        if obj_id == 99:
            state['mode'] = 'stay_time_text'
        elif 0 < obj_id <= 24:
            # Giờ dự kiến xong bắt buộc (2026-11-11) — không còn lựa chọn «Chưa rõ»
            day = timezone.localdate()
            end = timezone.make_aware(timezone.datetime.combine(day, timezone.datetime.min.time())) + timedelta(hours=obj_id)
            state['end'], state['end_label'] = end.isoformat(), f'{obj_id}:00'
            state['mode'] = 'stay_reason'
    elif action == 'w' and state['mode'] == 'stay_reason':
        if obj_id == 9:
            state['mode'] = 'stay_reason_text'
        elif 0 <= obj_id < len(STAY_REASONS):
            return _stay_finish(token, user, chat_id, state, STAY_REASONS[obj_id])
    _save_state(chat_id, state)
    _edit(token, chat_id, state['message_id'], _stay_text(state), _stay_markup(state))
    return 'Đã cập nhật.', False


def _parse_clock(text):
    raw = (text or '').strip().lower().replace('h', ':').replace('.', ':').rstrip(':')
    parts = raw.split(':')
    try:
        hour = int(parts[0])
        minute = int(parts[1]) if len(parts) > 1 and parts[1] else 0
    except ValueError:
        return None
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        return None
    return hour, minute


def handle_text_message(row, message):
    """Chữ khi đang ở bước gõ giờ / lý do của «Cần ở lại». None = không phải (để luồng ghi chú xử lý)."""
    from app.services.telegram_actions import _active_user

    chat = message.get('chat') or {}
    chat_id = chat.get('id')
    if chat.get('type') != 'private' or chat_id != (message.get('from') or {}).get('id'):
        return None
    state = _state(chat_id)
    if not state or state.get('mode') not in ('stay_time_text', 'stay_reason_text'):
        return None
    user = _active_user(chat_id)
    token = _token_for(row, chat_id)
    if not token or user is None or user.id != state.get('user_id'):
        return None
    text = (message.get('text') or '').strip()
    if state['mode'] == 'stay_time_text':
        clock = _parse_clock(text)
        if clock is None:
            _send(token, chat_id, '⚠️ Gõ giờ dạng 19:30.', reply_to=message.get('message_id'))
            return True
        day = timezone.localdate()
        end = timezone.make_aware(timezone.datetime.combine(day, timezone.datetime.min.time())) + \
            timedelta(hours=clock[0], minutes=clock[1])
        state['end'], state['end_label'] = end.isoformat(), f'{clock[0]}:{clock[1]:02d}'
        state['mode'] = 'stay_reason'
        _save_state(chat_id, state)
        _edit(token, chat_id, state['message_id'], _stay_text(state), _stay_markup(state))
        return True
    _stay_finish(token, user, chat_id, state, text[:500] or 'Khác')
    return True


# ---------------------------------------------------------------- GĐ4: OT có kế hoạch trên lưới (đặc tả 6.4, 8.3)

def _plan_people(ticket):
    """(người phụ trách, [thành viên khác người phụ trách]) của phiếu."""
    lead_ids = ot.task_subject_ids(ticket.lead)
    return ticket.lead, [m.user for m in ticket.members.select_related('user') if m.user_id not in lead_ids]


def _plan_text(ticket, head):
    lead, others = _plan_people(ticket)
    start = _hm(ticket.planned_start) if ticket.planned_start else 'chưa rõ'
    lines = [f'{head} — {ot.source_label(ticket)}', f'Dự kiến bắt đầu: {start}'
             + (f' · xong: {_hm(ticket.planned_end)}' if ticket.planned_end else '')]
    lines.append(f'Người phụ trách: {_name(lead)}' + (f' · Cùng làm: {", ".join(_name(p) for p in others)}' if others else ''))
    if ticket.reason:
        lines.append(f'Ghi chú: {ticket.reason}')
    return '\n'.join(lines)


def _plan_head(ticket):
    day = timezone.localdate()
    if ticket.work_date == day:
        return '🌙 Tăng ca tối nay'
    return f'🌙 Tăng ca {ticket.work_date:%d/%m}'


def _send_plan(token, ticket, text, *, with_button):
    """Chỉ người phụ trách + người có ô Tăng ca (tiêu chí 2: người khác không nhận)."""
    lead, others = _plan_people(ticket)
    sent = 0
    target, chat_id = _chat_of(lead)
    if chat_id:
        button = _start_button(ticket) if with_button else None
        try:
            _send(token, chat_id, text, {'inline_keyboard': [[button]]} if button else None)
            sent += 1
        except Exception:
            logger.warning('telegram ot plan notice failed', exc_info=True)
    for person in others:
        person, member_chat = _chat_of(person)
        if member_chat:
            try:
                _send(token, member_chat, text)
                sent += 1
            except Exception:
                logger.warning('telegram ot plan member notice failed', exc_info=True)
    return sent


def notify_plan_change(ticket_id, kind):
    """Báo khi ô Tăng ca của ngày hôm nay / ngày mai đổi hoặc bị xóa (ngày xa hơn chờ tin nhắc trước giờ)."""
    if not enabled():
        return 0
    token = _bot()
    ticket = OvertimeSession.objects.select_related('lead', 'staff_task', 'project_task').filter(pk=ticket_id).first()
    if not token or ticket is None or ticket.work_date > timezone.localdate() + timedelta(days=1):
        return 0
    if kind == 'cancel':
        why = ticket.cancel_reason or 'xóa trên lưới phân công'
        text = f'✖️ Đã hủy tăng ca {ticket.work_date:%d/%m} — {ot.source_label(ticket)} ({why}).'
        sent = _send_plan(token, ticket, text, with_button=False)
    else:
        head = '🌙 Tăng ca đã đổi' if kind == 'change' else _plan_head(ticket)
        sent = _send_plan(token, ticket, _plan_text(ticket, head), with_button=False)
    if kind == 'create' and ticket.approval == OvertimeSession.APPROVAL_PENDING:
        # Ô Tăng ca do người không có quyền duyệt lập → xin duyệt
        sent += _send_review_request(token, ticket, _ticket_text(ticket))
    action = {'create': 'lập', 'change': 'đổi', 'cancel': 'hủy'}.get(kind, 'cập nhật')
    _log(ticket.lead, f'báo {action} kế hoạch OT #{ticket.id}', session=ticket)
    return sent


def _plan_reminders(token, now):
    """Nhắc phiếu OT sắp tới giờ: lần 1 (remind_planned_minutes) cho người phụ trách + người có ô Tăng ca;
    lần 2 (10 phút trước, chỉ khi chưa bắt đầu) chỉ người phụ trách."""
    from app.services import ot_plan

    sent = 0
    for ticket in ot_plan.due_plan_reminders(now):
        if not cache.add(f'tg:ot:plan:{ticket.id}:{ticket.planned_start.isoformat()}', 1, 2 * 24 * 3600):
            continue
        sent += _send_plan(token, ticket, _plan_text(ticket, _plan_head(ticket)), with_button=True)
        _log(ticket.lead, f'nhắc OT có kế hoạch #{ticket.id}', session=ticket)
    for ticket in ot_plan.due_plan_reminders(now, last_call=True):
        if not cache.add(f'tg:ot:plan10:{ticket.id}:{ticket.planned_start.isoformat()}', 1, 2 * 24 * 3600):
            continue
        cache.add(f'tg:ot:plan:{ticket.id}:{ticket.planned_start.isoformat()}', 1, 2 * 24 * 3600)
        target, chat_id = _chat_of(ticket.lead)
        if not chat_id:
            continue
        left = max(0, int((ticket.planned_start - now).total_seconds() // 60))
        when = f'còn {left} phút' if left else 'đã tới giờ'
        text = (f'⏰ Sắp tới giờ tăng ca ({when}) — {ot.source_label(ticket)}\n'
                f'Dự kiến bắt đầu: {_hm(ticket.planned_start)}'
                + (f' · xong: {_hm(ticket.planned_end)}' if ticket.planned_end else '')
                + '\nTới giờ nhớ bấm 📍 Bắt đầu – gửi ảnh để tính OT.')
        button = _start_button(ticket)
        try:
            _send(token, chat_id, text, {'inline_keyboard': [[button]]} if button else None)
            sent += 1
            _log(target, f'nhắc lần 2 (10 phút) OT #{ticket.id}', session=ticket)
        except Exception:
            logger.warning('telegram ot last-call reminder failed', exc_info=True)
    return sent


def _hour_markup(ticket):
    hours = ot_policy.policy_for(ticket.work_date).quick_hours or []
    row = [{'text': f'{h}h', 'callback_data': f'ot:d:{ticket.id}:{h}'} for h in hours[:6]]
    return {'inline_keyboard': [row]} if row else None


def _unknown_prompts(token, now):
    from app.services import ot_plan

    sent = 0
    for ticket in ot_plan.due_unknown_prompts(now):
        target, chat_id = _chat_of(ticket.lead)
        if not chat_id or not cache.add(f'tg:ot:ask:{ticket.id}', 1, 2 * 24 * 3600):
            continue
        text = f'{_plan_text(ticket, _plan_head(ticket))}\n\nChưa chốt giờ bắt đầu. Mấy giờ bắt đầu?'
        try:
            _send(token, chat_id, text, _hour_markup(ticket))
            sent += 1
            _log(target, f'hỏi giờ OT chưa rõ #{ticket.id}', session=ticket)
        except Exception:
            logger.warning('telegram ot unknown prompt failed', exc_info=True)
    return sent


def _hour_action(token, user, chat_id, message, ticket_id, hour):
    from app.services import ot_plan

    try:
        ticket = ot_plan.set_start_hour(user, ticket_id, hour)
    except ot.OvertimeError as exc:
        return exc.message, True
    ticket = OvertimeSession.objects.select_related('lead', 'staff_task', 'project_task').get(pk=ticket.pk)
    button = _start_button(ticket)
    _edit(token, chat_id, message.get('message_id'),
          f'{_plan_text(ticket, _plan_head(ticket))}\n\n✅ Đã chốt giờ. Tới giờ bấm 📍 Bắt đầu – gửi ảnh.',
          {'inline_keyboard': [[button]]} if button else None)
    _log(user, f'chốt giờ OT {hour}:00 #{ticket.id}', session=ticket)
    return f'Đã chốt {hour}:00.', False


# ---------------------------------------------------------------- GĐ5: thực hiện trên Bot + Web (đặc tả 8, 12)

PANEL_TTL = 2 * 24 * 3600
MORNING_SUMMARY_AT = (7, 30)


def _panel_key(session_id):
    return f'tg:ot:panel:{session_id}'


def remember_panel(session_id, chat_id, message_id):
    """Tin bảng điều khiển phiên trên Telegram — web thao tác thì sửa đúng tin này (đặc tả 8.2)."""
    if chat_id and message_id:
        cache.set(_panel_key(session_id), [chat_id, message_id], PANEL_TTL)


def sync_panel(session_id):
    """Gọi sau thao tác trên web: sửa tin bảng điều khiển; chưa có tin (bắt đầu trên web) thì gửi mới cho người phụ trách."""
    if not enabled():
        return False
    token = _bot()
    session = OvertimeSession.objects.select_related('lead', 'staff_task', 'project_task').filter(pk=session_id).first()
    if not token or session is None:
        return False
    text, markup = _panel(session)
    stored = cache.get(_panel_key(session.id))
    try:
        if stored:
            _edit(token, stored[0], stored[1], text, markup)
            return True
        target, chat_id = _chat_of(session.lead)
        if chat_id and session.status == OvertimeSession.STATUS_OPEN:
            remember_panel(session.id, chat_id, _send(token, chat_id, f'{text}\n\n(bắt đầu trên web)', markup))
            return True
    except Exception:
        logger.warning('telegram ot panel sync failed', exc_info=True)
    return False


def _photo_refusal(message):
    """Đặc tả 12: ảnh phải chụp mới — từ chối tin chuyển tiếp và ảnh gửi lại dạng file."""
    if any(message.get(key) for key in ('forward_origin', 'forward_from', 'forward_from_chat', 'forward_date')):
        return 'Không nhận ảnh chuyển tiếp. Chụp ảnh mới tại hiện trường rồi gửi.'
    if message.get('document') and not ot_policy.policy_for(timezone.localdate()).allow_gallery:
        return 'Không nhận ảnh gửi dạng file. Bấm 📎 → Camera (hoặc biểu tượng máy ảnh) để chụp và gửi ảnh mới.'
    return ''


def notify_started(token, session):
    """Người phụ trách gửi ảnh cho cả nhóm; các thành viên khác nhận tin và bấm 👍 Có mặt (đặc tả 8.1)."""
    lead_ids = ot.task_subject_ids(session.lead)
    sent = 0
    for member in session.members.select_related('user'):
        if member.user_id in lead_ids or member.left_at:
            continue
        target, chat_id = _chat_of(member.user)
        if not chat_id:
            continue
        if ot.is_travel(session):
            text = (
                f'🚐 Bắt đầu {session.get_ot_source_display().lower()} — {ot.source_label(session)}\n'
                f'Khởi hành {_hm(session.started_at)} (ảnh của {_name(session.lead)}).\n'
                'Bấm 👍 Có mặt để xác nhận bạn đi cùng đoàn.'
            )
        else:
            text = (
                f'🌙 Bắt đầu OT — {ot.source_label(session)}\n'
                f'Bắt đầu {_hm(session.started_at)} (ảnh của {_name(session.lead)}).\n'
                'Bấm 👍 Có mặt để xác nhận bạn đang làm tại công trình.'
            )
        try:
            _send(token, chat_id, text, {'inline_keyboard': [[
                {'text': '👍 Có mặt', 'callback_data': f'ot:i:{member.id}:0'},
            ]]})
            sent += 1
        except Exception:
            logger.warning('telegram ot presence notice failed', exc_info=True)
    return sent


def notify_reviewers_photo(token, session, *, ended=False):
    """Người duyệt OT (danh sách Người duyệt của Cài đặt OT) nhận giờ bắt đầu / kết thúc phiếu = lúc gửi ảnh
    (2026-11-11), để biết nhân viên bắt đầu / xong lúc nào. Bỏ người duyệt đang là người phụ trách / thành viên
    của chính phiếu (họ đã có bảng phiên). Lỗi gửi không ảnh hưởng phiên."""
    members = list(session.members.select_related('user').order_by('id'))
    inside = set(ot.task_subject_ids(session.lead)) | {m.user_id for m in members}
    people = [person for person in _reviewer_chats() if not set(ot.task_subject_ids(person)) & inside]
    if not people:
        return 0
    head = f'{ot.source_label(session)} · {session.work_date:%d/%m}'
    lead = f'Phụ trách: {_name(session.lead)}'
    travel = ot.is_travel(session)
    word = session.get_ot_source_display() if travel else 'OT'
    if not ended:
        names = ', '.join(_name(m.user) for m in members if not m.left_at)
        text = (f'{"🚐" if travel else "🟢"} Bắt đầu {word} — {head}\n'
                f'Giờ bắt đầu (ảnh): {_hm(session.started_at)} · {lead}\n'
                f'Người làm ({len(members)}): {names or "—"}')
        detail = f'báo người duyệt bắt đầu phiếu #{session.id}'
    else:
        title = f'📍 Đã đến nơi — {word} · {head}' if travel else f'🏁 Kết thúc OT — {head}'
        photo = 'ảnh đến nơi' if travel else 'ảnh xong việc'
        lines = [title, f'{_hm(session.started_at)} → {_hm(session.ended_at)} ({photo}) · {lead}']
        if session.status == OvertimeSession.STATUS_CANCELLED:
            lines.append(f'Phiếu hủy: {session.cancel_reason or "không có giờ OT"}.')
        else:
            lines += [_member_line(m, closed=True) for m in members]
            lines.append('Duyệt ở Nhân sự → Duyệt OT sau khi nhân viên xác nhận giờ.')
        text = '\n'.join(lines)
        detail = f'báo người duyệt kết thúc phiếu #{session.id}'
    return _notify_people(token, people, text, session, detail)


def _presence_action(token, user, chat_id, message, member_id):
    member = OvertimeSessionMember.objects.select_related('session').filter(pk=member_id).first()
    if member is None or member.user_id not in ot.task_subject_ids(user):
        return 'Không tìm thấy tên bạn trong phiếu OT này.', True
    if not member.presence_confirmed:
        OvertimeSessionMember.objects.filter(pk=member.pk).update(presence_confirmed=True)
        ot._event(member.session, OvertimeSessionEvent.KIND_CONFIRM, actor=user, member=member, presence=True)
    _edit(token, chat_id, message.get('message_id'), f'{(message.get("text") or "").strip()}\n\n👍 Đã xác nhận có mặt.')
    # Tin «👍 Có mặt» đã bấm: tin tạm, xóa sau 1 phút.
    from app.services.telegram_cleanup import schedule_junk
    schedule_junk(chat_id, message.get('message_id'), user=user)
    return 'Đã ghi nhận có mặt.', False


def _end_from_card(token, user, chat_id, message, session_id):
    """Từ thẻ việc: mở bảng phiên ở tin mới, chờ ảnh Xong việc (không sửa đè thẻ việc)."""
    session = OvertimeSession.objects.filter(pk=session_id).first()
    if session is None or session.lead_id not in ot.task_subject_ids(user):
        return 'Không tìm thấy phiên OT của bạn.', True
    if session.status != OvertimeSession.STATUS_OPEN:
        return 'Phiên OT đã kết thúc.', True
    text, markup = _awaiting_end(session)
    message_id = _send(token, chat_id, text, markup, reply_to=message.get('message_id'))
    _save_state(chat_id, {'mode': 'end_photo', 'user_id': user.id, 'session_id': session.id, 'message_id': message_id})
    remember_panel(session.id, chat_id, message_id)
    return 'Gửi ảnh Xong việc vào khung chat.', False


def _resend_confirm(token, user, chat_id, message, member_id):
    member = OvertimeSessionMember.objects.select_related('session', 'session__staff_task', 'session__project_task') \
        .filter(pk=member_id).first()
    if member is None or member.user_id not in ot.task_subject_ids(user):
        return 'Không tìm thấy giờ OT của bạn.', True
    if member.confirm_status != OvertimeSessionMember.CONFIRM_PENDING:
        return 'Bạn đã xác nhận giờ OT này.', True
    _send(token, chat_id, _confirm_text(member), {'inline_keyboard': [[
        {'text': '👍 Đúng', 'callback_data': f'ot:y:{member.id}:0'},
        {'text': '✋ Không đúng', 'callback_data': f'ot:n:{member.id}:0'},
    ]]}, reply_to=message.get('message_id'))
    return 'Xác nhận giờ ở tin bên dưới.', False


def _end_photo_reminders(token, now):
    """Đặc tả 8.3 «Nhắc thiếu ảnh Xong việc»: quá giờ dự kiến xong + missing_end_photo_minutes, mỗi phiếu một lần."""
    sent = 0
    for session in OvertimeSession.objects.filter(status=OvertimeSession.STATUS_OPEN, planned_end__isnull=False) \
            .select_related('lead', 'staff_task', 'project_task'):
        wait = ot._policy_of(session).missing_end_photo_minutes
        if now < session.planned_end + timedelta(minutes=wait):
            continue
        target, chat_id = _chat_of(session.lead)
        if not chat_id or not cache.add(f'tg:ot:endrem:{session.id}', 1, PANEL_TTL):
            continue
        if ot.is_travel(session):
            text = f'⏰ Đã quá giờ đến dự kiến ({_hm(session.planned_end)}) — {ot.source_label(session)}. Tới nơi chưa?'
            button = '📍 Đã đến nơi – gửi ảnh'
        else:
            text = f'⏰ Việc {ot.source_label(session)} chưa có ảnh Xong việc (dự kiến xong {_hm(session.planned_end)}).'
            button = '🏁 Xong việc – gửi ảnh'
        try:
            _send(token, chat_id, text, {'inline_keyboard': [[
                {'text': button, 'callback_data': f'ot:E:{session.id}:0'},
            ]]})
            sent += 1
            _log(target, f'nhắc thiếu ảnh Xong việc #{session.id}', session=session)
        except Exception:
            logger.warning('telegram ot end-photo reminder failed', exc_info=True)
    return sent


def _member_issue(member):
    labels = [ot.FLAG_LABELS.get(flag, flag) for flag in member.flags or []]
    if member.confirm_status == OvertimeSessionMember.CONFIRM_DISPUTED and ot.FLAG_DISPUTED not in (member.flags or []):
        labels.append('Nhân viên báo không đúng')
    return ', '.join(labels)


def summary_for_day(day):
    """Tóm tắt phiếu OT của một ngày cho quản lý (tính bằng code, không dùng AI) → (dòng chữ, id phiếu duyệt được)."""
    sessions = list(OvertimeSession.objects.filter(work_date=day, status__in=ot.CLOSED_STATUSES)
                    .select_related('lead', 'staff_task', 'project_task').prefetch_related('members__user'))
    ready, issues = [], []
    for session in sessions:
        members = list(session.members.all())
        problems = [(m, _member_issue(m)) for m in members if _member_issue(m)]
        if session.status == OvertimeSession.STATUS_AUTO_CLOSED or problems:
            for member, issue in problems or [(None, 'Thiếu ảnh Xong việc')]:
                who = _name(member.user) if member else _name(session.lead)
                issues.append(f'{who} — {ot.source_label(session)}: {issue}')
        elif session.approval in (OvertimeSession.APPROVAL_POST, OvertimeSession.APPROVAL_PENDING):
            ready.append(session.id)
    return sessions, ready, issues


def _morning_summary(token, now):
    from app.services.telegram_service import app_base_url, get_settings

    local = timezone.localtime(now)
    if (local.hour, local.minute) < MORNING_SUMMARY_AT:
        return 0
    day = local.date() - timedelta(days=1)
    sessions, ready, issues = summary_for_day(day)
    if not sessions or not (ready or issues):
        return 0
    lines = [f'📋 OT ngày {day:%d/%m}: {len(sessions)} phiếu']
    if ready:
        lines.append(f'• {len(ready)} phiếu hợp lệ, chờ duyệt')
    if issues:
        lines.append(f'• {len(issues)} mục cần xem lại:')
        lines.extend(f'   – {issue}' for issue in issues[:8])
        if len(issues) > 8:
            lines.append(f'   … và {len(issues) - 8} mục khác')
    row = []
    if ready:
        row.append({'text': f'✅ Duyệt tất cả ({len(ready)})', 'callback_data': f'ot:A:{day:%Y%m%d}:0'})
    base = app_base_url(get_settings())
    if base.startswith('https://'):
        # Trang Duyệt OT: mở đúng tháng + nhóm (có mục cần xem lại → Cần xem lại, không thì Sẵn sàng duyệt)
        group = 'review' if issues else 'ready'
        row.append({'text': 'Xem', 'url': f'{base}/hr/ot-review?year={day.year}&month={day.month}&filter={group}'})
    sent = 0
    for reviewer in _reviewer_chats():
        if not cache.add(f'tg:ot:morning:{reviewer.id}:{day.isoformat()}', 1, PANEL_TTL):
            continue
        try:
            _send(token, _reviewer_chat(reviewer), '\n'.join(lines), {'inline_keyboard': [row]} if row else None)
            sent += 1
            _log(reviewer, f'tóm tắt OT ngày {day:%d/%m}')
        except Exception:
            logger.warning('telegram ot morning summary failed', exc_info=True)
    return sent


def _approve_all_action(token, user, chat_id, message, day_code):
    from datetime import date

    if not ot.can_review(user):
        return 'Cần quyền Sửa Chấm công để duyệt OT.', True
    try:
        text = str(day_code)
        day = date(int(text[:4]), int(text[4:6]), int(text[6:8]))
    except (ValueError, IndexError):
        return 'Nút không hợp lệ.', True
    _sessions, ready, _issues = summary_for_day(day)
    done = 0
    for session_id in ready:
        try:
            ot.approve_ticket(user, session_id, approve=True)
            done += 1
        except ot.OvertimeError:
            continue
    rows = (message.get('reply_markup') or {}).get('inline_keyboard') or []
    kept = [[b for b in row if not str(b.get('callback_data') or '').startswith('ot:A:')] for row in rows]
    _edit(token, chat_id, message.get('message_id'),
          f'{(message.get("text") or "").strip()}\n\n✅ {_name(user)} đã duyệt {done} phiếu.',
          {'inline_keyboard': [row for row in kept if row]})
    _log(user, f'duyệt tất cả OT ngày {day:%d/%m}: {done} phiếu')
    return f'Đã duyệt {done} phiếu.', False


# ---------------------------------------------------------------- callback

def handle_callback(token, callback_id, user, chat, message, action, obj_id, n=0):
    from app.services.telegram_actions import _answer

    chat_id = chat.get('id')
    if not enabled() and action not in ('y', 'n', 'v', 'j', 'A'):
        _answer(token, callback_id, DISABLED, True)
        return
    try:
        if action == 'o':
            task = StaffTask.objects.filter(pk=obj_id).first()
            text, alert = ('Bạn không được giao việc này.', True) if task is None else \
                _open_picker(token, user, chat_id, message, task=task)
        elif action == 'q':
            ptask = ProjectTask.objects.filter(pk=obj_id).first()
            text, alert = ('Không tìm thấy Công việc.', True) if ptask is None else \
                _open_picker(token, user, chat_id, message, ptask=ptask)
        elif action in ('t', 'a', 'k', 'x'):
            text, alert = _picker_action(token, user, chat_id, message, action, obj_id)
        elif action in ('l', 'r', 'e', 'c', 'J'):
            text, alert = _session_action(token, user, chat_id, message, action, obj_id)
        elif action == 'N':
            text, alert = _join_action(token, user, chat_id, message, obj_id)
        elif action == 'm':
            text, alert = _leave_action(token, user, chat_id, message, obj_id)
        elif action in ('y', 'n'):
            text, alert = _confirm_action(token, user, chat_id, message, action, obj_id)
        elif action == 'f':
            _drop_task_row(token, chat_id, message, obj_id, '')
            text, alert = 'Đã ghi nhận: xong trước giờ, không tạo OT.', False
        elif action == 's':
            text, alert = _stay_begin(token, user, chat_id, message, obj_id)
        elif action in ('b', 'u', 'h', 'w', 'z'):
            text, alert = _stay_action(token, user, chat_id, message, action, obj_id)
        elif action in ('v', 'j'):
            text, alert = _decision_action(token, user, chat_id, message, action, obj_id)
        elif action == 'd':
            text, alert = _hour_action(token, user, chat_id, message, obj_id, n)
        elif action == 'E':
            text, alert = _end_from_card(token, user, chat_id, message, obj_id)
        elif action == 'C':
            text, alert = _resend_confirm(token, user, chat_id, message, obj_id)
        elif action == 'i':
            text, alert = _presence_action(token, user, chat_id, message, obj_id)
        elif action == 'A':
            text, alert = _approve_all_action(token, user, chat_id, message, obj_id)
        else:
            text, alert = 'Nút không hợp lệ.', True
    except Exception:
        logger.exception('telegram ot callback failed %s#%s', action, obj_id)
        text, alert = 'Không xử lý được. Thử lại.', True
    _answer(token, callback_id, text, alert, chat_id=chat_id if alert else None, fallback_key=f'ot{action}{obj_id}')


# ---------------------------------------------------------------- nhận ảnh

def handle_photo_message(row, message):
    """Ảnh khi chat đang chờ ảnh OT → mở / đóng phiên. None = không phải ảnh OT (để phiên ảnh thường xử lý)."""
    from app.services.staff_task_service import StaffTaskError
    from app.services.telegram_actions import _active_user
    from app.services.telegram_photos import MAX_BYTES, _file_ref, download_file

    chat = message.get('chat') or {}
    chat_id = chat.get('id')
    if chat.get('type') != 'private' or chat_id != (message.get('from') or {}).get('id'):
        return None
    state = _state(chat_id)
    if not state or state.get('mode') not in ('start_photo', 'end_photo', 'travel_photo'):
        return None
    token = _token_for(row, chat_id)
    user = _active_user(chat_id)
    if not token or user is None or user.id != state.get('user_id'):
        return None
    received = timezone.now()
    fetch = message.get('_fetch')  # ảnh Zalo (zalo_actions._ot_photo): tải từ máy chủ ảnh Zalo
    try:
        refused = _photo_refusal(message)
        if refused:
            raise StaffTaskError(refused)
        if callable(fetch):
            try:
                photo = ContentFile(fetch(), name='zalo.jpg')
            except (ValueError, OSError) as exc:
                raise StaffTaskError(f'Không tải được ảnh từ Zalo: {str(exc)[:80]}') from None
        else:
            file_id, size, error = _file_ref(message)
            if error or not file_id:
                raise StaffTaskError(error or 'Tin không có ảnh.')
            if size > MAX_BYTES:
                raise StaffTaskError('Ảnh vượt 8 MB.')
            info = _api(token, 'getFile', {'file_id': file_id}).get('result') or {}
            photo = ContentFile(download_file(token, info.get('file_path') or ''), name='telegram.jpg')
        if state['mode'] == 'travel_photo':
            from app.services.telegram_travel import start_from_photo
            session = start_from_photo(user, state, photo, received)
            _log(user, f'bắt đầu di chuyển phiếu #{session.id} lúc {_hm(received)}', session=session)
        elif state['mode'] == 'start_photo':
            session = ot.open_session(
                user, source_type=state['source_type'], source_id=state['source_id'],
                member_ids=state['selected'], photo=photo, project_task_id=state.get('project_task_id'),
                channel=OvertimeSession.CHANNEL_TELEGRAM, now=received,
            )
            _log(user, f'bắt đầu phiên #{session.id} lúc {_hm(received)}, {len(state["selected"])} người', session=session)
        else:
            session = ot.close_session(user, state['session_id'], photo=photo, now=received)
            _log(user, f'kết thúc phiên #{session.id} lúc {_hm(received)}', session=session)
    except StaffTaskError as exc:
        _send(token, chat_id, f'⚠️ {exc.message}', reply_to=message.get('message_id'))
        _save_state(chat_id, state)
        return False
    except Exception:
        logger.exception('telegram ot photo failed')
        _send(token, chat_id, '⚠️ Không lưu được ảnh OT. Gửi lại ảnh.', reply_to=message.get('message_id'))
        return False
    cache.delete(_key(chat_id))
    session.refresh_from_db()
    _edit(token, chat_id, state.get('message_id'), *_panel(session))
    remember_panel(session.id, chat_id, state.get('message_id'))
    if state['mode'] in ('start_photo', 'travel_photo'):
        notify_started(token, session)
    try:
        notify_reviewers_photo(token, session, ended=state['mode'] == 'end_photo')
    except Exception:
        logger.warning('telegram ot reviewer notice failed', exc_info=True)
    if session.status == OvertimeSession.STATUS_CANCELLED and session.cancel_reason:
        _send(token, chat_id, f'ℹ️ {session.cancel_reason}: phiếu OT hủy, không cần xác nhận.')
    send_confirmations(token, session)
    return True


# ---------------------------------------------------------------- việc định kỳ (telegram_tick)

def _remind(token, session):
    target, chat_id = _chat_of(session.lead)
    if not chat_id:
        ot.mark_reminded(session)
        return 0
    text, markup = _panel(session)
    if ot.is_travel(session):
        text = (
            f'⏰ Đang di chuyển từ {_hm(session.started_at)}. Tới nơi bấm 📍 Đã đến nơi và gửi ảnh. '
            f'Không có ảnh đến nơi trước {timezone.localtime(ot.end_deadline(session)):%H:%M %d/%m} thì phiếu '
            f'chuyển quản lý xem lại, không tự tính giờ.\n\n{text}'
        )
    else:
        text = (
            f'⏰ Phiên OT mở từ {_hm(session.started_at)} đã {get_ot_settings().remind_idle_hours} giờ không có ảnh / ghi chú.\n'
            f'Đội đã nghỉ thì bấm ⏹ Kết thúc OT (kèm ảnh). Không có ảnh Xong việc trước '
            f'{ot._as_time(ot._policy_of(session).end_photo_deadline):%H:%M} sáng mai thì phiếu chuyển quản lý xem lại, '
            f'không tự tính giờ.\n\n{text}'
        )
    try:
        _send(token, chat_id, text, markup)
        _log(target, f'nhắc kết thúc phiên #{session.id}', session=session)
    except Exception as exc:
        logger.warning('telegram ot reminder failed', exc_info=True)
        _log(target, f'không gửi được nhắc phiên #{session.id}: {exc}', status=TelegramMessageLog.STATUS_FAILED,
             session=session)
    ot.mark_reminded(session)
    return 1


def _reviewer_chats(user_ids=None):
    """Người duyệt OT (quyền Duyệt OT + danh sách Người duyệt của Cài đặt OT) đã liên kết Telegram,
    hoặc đúng danh sách user_ids (chuyển cấp trên)."""
    from app.models import User
    from app.services.messaging import reachable_q

    people = User.objects.filter(reachable_q(), status='active', is_terminated=False).distinct()
    if user_ids is not None:
        # Tài khoản đăng nhập không liên kết Telegram → gửi qua hồ sơ nhân viên của nó
        ids = set(user_ids) | set(User.objects.filter(pk__in=user_ids, staff_profile__isnull=False)
                                  .values_list('staff_profile_id', flat=True))
        people = people.filter(pk__in=ids)
    return [person for person in people if user_ids is not None or ot.can_review(person)]


def _reviewer_chat(person):
    """Chat của người nhận theo kênh (Telegram / Zalo). None = kênh đang tắt."""
    from app.services.messaging import chat_ref
    return chat_ref(person)


def _notify_people(token, people, text, session, detail):
    sent = 0
    for person in people:
        try:
            _send(token, _reviewer_chat(person), text)
            sent += 1
            _log(person, detail, session=session)
        except Exception:
            logger.warning('telegram ot notice failed', exc_info=True)
    return sent


def _auto_closed_notice(token, session, *, missing_start=False):
    """Thiếu ảnh Xong việc (hoặc quên bấm Bắt đầu) quá hạn chót: báo người phụ trách và người duyệt;
    không gửi xác nhận, không tính giờ."""
    if missing_start:
        text = (
            f'⚠️ {ot.source_label(session)} · {session.work_date:%d/%m}: phiếu OT đã duyệt nhưng không ai bấm Bắt đầu.\n'
            f'Phiếu chuyển Quản lý xem lại, chưa tính giờ. Có làm thì báo quản lý giờ thực tế để ghi giờ rồi duyệt; '
            f'không làm thì quản lý hủy phiếu.'
        )
    else:
        text = (
            f'⚠️ {ot.source_label(session)} · {session.work_date:%d/%m}: chưa có ảnh Xong việc trước hạn chót.\n'
            f'Phiếu chuyển Quản lý xem lại, chưa tính giờ. Quản lý chỉnh giờ kết thúc rồi duyệt.'
        )
    target, chat_id = _chat_of(session.lead)
    if chat_id:
        _notify_people(token, [target], text, session, f'thiếu ảnh xong phiếu #{session.id}')
    _notify_people(token, _reviewer_chats(), text, session, f'báo quản lý thiếu ảnh xong phiếu #{session.id}')


def notify_retro_ticket(session):
    """Phiếu «OT ghi sau» (lập phiếu sau khi đã làm ngoài giờ): báo người duyệt xác minh + duyệt, báo người phụ trách."""
    if not enabled():
        return 0
    token = _bot()
    if not token:
        return 0
    from app.services.ot_calc import hours_text

    members = list(session.members.select_related('user'))
    people = ', '.join(f'{_name(m.user)} ({hours_text(m.ot_minutes)})' for m in members)
    text = (
        f'🕘 OT ghi sau — {ot.source_label(session)} · {session.work_date:%d/%m}\n'
        f'Phiếu lập sau khi đã làm, giờ theo thời gian thực hiện trên phiếu: '
        f'{_hm(session.started_at)} → {_hm(session.ended_at)}\n'
        f'👥 {people}\n'
        f'Không có ảnh Bắt đầu / Xong việc — xác minh giờ thực tế rồi duyệt ở Duyệt OT '
        f'(sai giờ thì «Ghi giờ cả phiếu»).'
    )
    member_ids = {m.user_id for m in members} | {session.lead_id}
    reviewers = [r for r in _reviewer_chats() if not (ot.task_subject_ids(r) & member_ids)]
    sent = _notify_people(token, reviewers, text, session, f'báo OT ghi sau phiếu #{session.id}')
    target, chat_id = _chat_of(session.lead)
    if chat_id:
        sent += _notify_people(token, [target], text.replace(
            'xác minh giờ thực tế rồi duyệt ở Duyệt OT (sai giờ thì «Ghi giờ cả phiếu»).',
            'đã chuyển người duyệt OT xác minh.'), session, f'báo phụ trách OT ghi sau phiếu #{session.id}')
    return sent


def notify_cancelled(session_id, actor=None):
    """Phiếu đã bắt đầu / đã làm bị người duyệt hủy → báo người phụ trách và thành viên (giờ không tính)."""
    if not enabled():
        return 0
    token = _bot()
    session = OvertimeSession.objects.select_related('lead', 'staff_task', 'project_task').filter(pk=session_id).first()
    if not token or session is None:
        return 0
    why = session.cancel_reason or 'quản lý hủy'
    text = (f'✖️ Phiếu OT {session.work_date:%d/%m} — {ot.source_label(session)} đã bị hủy ({why}).\n'
            f'Giờ OT của phiếu không tính vào Bảng OT.' + (f' Người hủy: {_name(actor)}.' if actor else ''))
    people = {session.lead_id: session.lead}
    for member in session.members.select_related('user'):
        people.setdefault(member.user_id, member.user)
    targets = [_chat_of(person)[0] for person in people.values() if _chat_of(person)[1]]
    return _notify_people(token, targets, text, session, f'báo hủy phiếu OT #{session.id}')


def _review_notice(token, session, *, escalated):
    pending = session.members.filter(review_status='pending').count()
    head = '🔺 Chuyển cấp trên' if escalated else '⏳ Nhắc duyệt OT'
    text = (
        f'{head} — {ot.source_label(session)} · {session.work_date:%d/%m}\n'
        f'{pending} người chưa được duyệt ({ot.SUMMARY_LABELS.get(ot.summary_status(session), "")}). '
        f'Duyệt ở Nhân sự → Duyệt OT.'
    )
    people = _reviewer_chats(ot.escalate_user_ids(session)) if escalated else _reviewer_chats()
    sent = _notify_people(token, people, text, session, f'{"chuyển cấp trên" if escalated else "nhắc duyệt"} phiếu #{session.id}')
    ot.mark_review_reminded(session, escalated=escalated)
    return sent


def run_due_and_notify(now=None):
    """Gọi trong telegram_tick: việc định kỳ của phiên OT, rồi các tin Telegram nếu tính năng bật."""
    now = now or timezone.now()
    due = ot.run_due(now)
    result = {**due, 'auto_closed': len(due['auto_closed']), 'missing_start': len(due.get('missing_start') or []),
              'reminded': 0, 'review_reminded': 0, 'escalated': 0}
    if not enabled():
        return result
    token = _bot()
    if not token:
        return result
    for session in OvertimeSession.objects.filter(pk__in=due['auto_closed']):
        _auto_closed_notice(token, session)
    for session in OvertimeSession.objects.filter(pk__in=due.get('missing_start') or []):
        _auto_closed_notice(token, session, missing_start=True)
    for session in ot.due_reminders(now):
        result['reminded'] += _remind(token, session)
    # Không còn tin hỏi «làm tiếp ngoài giờ?» lúc hết giờ cho mọi người (đặc tả OT mục 13.1).
    for session in ot.due_escalations(now):
        result['escalated'] += _review_notice(token, session, escalated=True)
    for session in ot.due_review_reminders(now):
        result['review_reminded'] += _review_notice(token, session, escalated=False)
    result['b2_reminded'] = _b2_reminders(token, now)
    result['plan_reminded'] = _plan_reminders(token, now)
    result['plan_asked'] = _unknown_prompts(token, now)
    result['end_photo_reminded'] = _end_photo_reminders(token, now)
    try:
        from app.services.telegram_travel import run_reminders
        result['travel_reminded'] = run_reminders(token, now)
    except Exception:
        logger.warning('telegram travel reminders failed', exc_info=True)
    result['morning_summary'] = _morning_summary(token, now)
    return result
