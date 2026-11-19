"""Bước OT kế tiếp của một việc (đặc tả OT v1.0 mục 8.1, 13.3 #3): mỗi thời điểm đúng một nút.

Bot (nút trên thẻ việc) và web (khối OT trong chi tiết việc, thẻ việc) cùng đọc next_step → hai nơi luôn khớp:

  stay    ⏱ Cần ở lại          — việc đang trong khung nhắc B2, chưa có phiếu
  start   📍 Bắt đầu – gửi ảnh  — có phiếu Chưa bắt đầu hôm nay (A / B1 / B2 / B3), bắt đầu được
  wait    ⏳ Chờ duyệt OT        — phiếu B2 chờ duyệt, chưa hết thời gian chờ
  early   🌙 Tăng ca HH:MM       — chưa hết giờ hành chính / chưa tới giờ dự kiến − dung sai (bấm = báo giờ bắt đầu được)
  end     🏁 Xong việc – gửi ảnh — phiếu đang OT của người phụ trách
  confirm ✅ Xác nhận giờ OT     — phiếu đã xong, người xem còn chưa xác nhận giờ của mình
  None    không hiện nút OT

Không có phiếu và không trong khung B2 → không hiện nút (bỏ nút «Làm ngoài giờ» tự phát trên mọi việc).
"""
from __future__ import annotations

from datetime import timedelta

from django.utils import timezone

from app.models import OvertimeSession, OvertimeSessionMember, StaffTask

STEP_LABELS = {
    'stay': '⏱ Cần ở lại',
    'start': '📍 Bắt đầu – gửi ảnh',
    'wait': '⏳ Chờ duyệt OT',
    'end': '🏁 Xong việc – gửi ảnh',
    'confirm': '✅ Xác nhận giờ OT',
    # Phiếu di chuyển Chưa bắt đầu hôm nay (services/ot_travel.py)
    'travel': '🚐 Bắt đầu di chuyển',
}
# Phiếu di chuyển đang chạy / đã xong dùng chung bước end / confirm, chỉ khác nhãn
TRAVEL_LABELS = {
    'end': '📍 Đã đến nơi – gửi ảnh',
    'confirm': '✅ Xác nhận giờ di chuyển',
}
CONFIRM_DAYS = 3


def _label(step, session):
    if session is not None and _ot().is_travel(session) and step in TRAVEL_LABELS:
        return TRAVEL_LABELS[step]
    return STEP_LABELS[step]


def _ot():
    from app.services import overtime_sessions
    return overtime_sessions


def next_step(user, source_type, source_id, *, project_task_id=None, task=None, now=None):
    """dict {step, label, session?, member?, ticket?, task?, block?} hoặc None."""
    from app.services import ot_requests
    from app.services.overtime_settings import get_ot_settings
    from app.services.staff_task_service import task_subject_ids

    if not get_ot_settings().enabled:
        return None
    ot = _ot()
    now = now or timezone.now()
    day = timezone.localtime(now).date()
    subjects = task_subject_ids(user)
    live = OvertimeSession.objects.filter(source_type=source_type, source_id=source_id)
    if source_type == StaffTask.SOURCE_PROJECT:
        live = live.filter(project_task_id=project_task_id)

    running = live.filter(status=OvertimeSession.STATUS_OPEN).order_by('-id').first()
    if running is not None:
        if running.lead_id in subjects:
            return {'step': 'end', 'label': _label('end', running), 'session': running}
        return None

    member = OvertimeSessionMember.objects.filter(
        user_id__in=subjects, confirm_status=OvertimeSessionMember.CONFIRM_PENDING,
        session__in=live.filter(status=OvertimeSession.STATUS_CLOSED, work_date__gte=day - timedelta(days=CONFIRM_DAYS)),
    ).select_related('session').order_by('-session__work_date', '-id').first()
    if member is not None:
        return {'step': 'confirm', 'label': _label('confirm', member.session), 'member': member,
                'session': member.session}

    planned_today = live.filter(status=OvertimeSession.STATUS_PLANNED, work_date=day, lead_id__in=subjects) \
        .exclude(approval=OvertimeSession.APPROVAL_REJECTED).order_by('planned_start', 'id')
    ticket = planned_today.exclude(ot_source__in=ot.TRAVEL_SOURCES).first()
    if ticket is None:
        trip = planned_today.filter(ot_source__in=ot.TRAVEL_SOURCES).first()
        if trip is not None:
            return {'step': 'travel', 'label': STEP_LABELS['travel'], 'ticket': trip, 'block': ''}
    if ticket is not None:
        block = ot.start_block_for_ticket(ticket, now)
        earliest = ot.earliest_start(ticket, now)
        if block and earliest is not None and now < earliest:
            shown = ticket.planned_start if ticket.planned_start and ticket.planned_start >= earliest else earliest
            label = f'🌙 Tăng ca {timezone.localtime(shown):%H:%M}'
            return {'step': 'early', 'label': label, 'ticket': ticket, 'block': block}
        step = 'wait' if block else 'start'
        return {'step': step, 'label': STEP_LABELS[step], 'ticket': ticket, 'block': block}

    if task is None and source_type != StaffTask.SOURCE_PROJECT:
        task = StaffTask.objects.filter(
            source_type=source_type, source_id=source_id, assignee_id__in=subjects, status=StaffTask.STATUS_IN_PROGRESS,
        ).select_related('assignee').order_by('-id').first()
    if task is not None and task.assignee_id in subjects and ot_requests.b2_task_eligible(task, now):
        return {'step': 'stay', 'label': STEP_LABELS['stay'], 'task': task}
    return None


def progress_line(session):
    """Dòng tiến trình nhỏ trên thẻ việc (đặc tả 8.2): «OT · 19:42 → —»."""
    if session is None:
        return ''

    def hm(moment):
        return timezone.localtime(moment).strftime('%H:%M') if moment else '—'

    word = '🚐 Di chuyển' if _ot().is_travel(session) else 'OT'
    if session.status == OvertimeSession.STATUS_PLANNED:
        return f'{word} · dự kiến {hm(session.planned_start)}' if session.planned_start else f'{word} · chưa rõ giờ'
    return f'{word} · {hm(session.started_at)} → {hm(session.ended_at)}'


def card_badges(source_keys, now=None):
    """{(source_type, source_id): {summary, summary_label, line}} của phiếu OT hiện hành — cho danh sách thẻ việc.

    Hiện hành = đang OT, hoặc chưa bắt đầu hôm nay / ngày mai, hoặc đã xong trong CONFIRM_DAYS ngày còn chờ xác nhận /
    xem lại. Một truy vấn cho cả danh sách.
    """
    ot = _ot()
    if not source_keys:
        return {}
    now = now or timezone.now()
    day = timezone.localtime(now).date()
    by_type = {}
    for source_type, source_id in source_keys:
        by_type.setdefault(source_type, set()).add(source_id)
    from django.db.models import Q

    query = Q()
    for source_type, ids in by_type.items():
        query |= Q(source_type=source_type, source_id__in=ids)
    rows = OvertimeSession.objects.filter(query, work_date__gte=day - timedelta(days=CONFIRM_DAYS),
                                          work_date__lte=day + timedelta(days=1)) \
        .exclude(status=OvertimeSession.STATUS_CANCELLED).prefetch_related('members').order_by('work_date', 'id')
    rank = {'active': 5, 'pending_approval': 4, 'ready': 3, 'awaiting_confirm': 2, 'manager_review': 1}
    result = {}
    for session in rows:
        summary = ot.summary_status(session)
        if summary not in rank:
            continue
        if session.status == OvertimeSession.STATUS_PLANNED and session.work_date < day:
            continue
        key = (session.source_type, session.source_id)
        current = result.get(key)
        if current is None or rank[summary] >= rank[current['summary']]:
            result[key] = {
                'session_id': session.id,
                'summary': summary,
                'summary_label': ot.SUMMARY_LABELS.get(summary, ''),
                'line': progress_line(session),
            }
    return result


__all__ = ['STEP_LABELS', 'card_badges', 'next_step', 'progress_line']
