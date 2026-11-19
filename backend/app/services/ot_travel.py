"""Phiếu di chuyển: giờ đi tới công trình ở xa / về lại sau khi xong việc (người dùng chốt 2026-11-19).

Ví dụ: công trình ở tỉnh bắt đầu 20/11, đội đi từ 22:00 tối 19/11 tới 06:00 sáng 20/11 → 8 giờ di chuyển × 1.

Luật:
- Là một phiếu OT nguồn T1 (Di chuyển đi) / T2 (Di chuyển về) gắn với việc (Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ,
  Dự án — dự án không bắt buộc chọn Công việc). Cùng vòng đời phiếu OT: Chưa bắt đầu → 🚐 Bắt đầu di chuyển (ảnh)
  → 📍 Đã đến nơi (ảnh) → từng người xác nhận → duyệt. Giờ = lúc máy chủ nhận ảnh.
- Giờ tính (ot_calc.travel_split): ngày làm việc chỉ phần trước giờ vào ca sáng / sau giờ hết ca chiều; ngày nghỉ
  hằng tuần / lễ tính cả khoảng; hệ số 1 mọi loại ngày; không phụ cấp đêm; làm tròn như OT.
- Đi ngay, duyệt sau: người phụ trách tự lập / tự bắt đầu → Duyệt sau. Quản lý (người duyệt OT / Sửa Bảng công việc /
  Sửa module nguồn) lập trước → Đã duyệt trước.
- Có chiều đi mới có chiều về: T2 chỉ lập được khi việc đã có phiếu T1 (không hủy / không bị từ chối).
- Người đi = người có tên trên lưới của việc (mọi ngày) + người phụ trách, còn làm việc, phòng được tính OT.
  Mặc định: chiều đi = người của ngày đầu có lịch, chiều về = người của chiều đi.
- Không ghi OvertimeRecord → không quy đổi nghỉ bù, không cộng điểm KPI Tăng ca; Bảng OT có cột Giờ di chuyển riêng.
"""
from __future__ import annotations

from django.db import transaction
from django.utils import timezone

from app.models import (
    OvertimeSession,
    OvertimeSessionEvent,
    OvertimeSessionMember,
    ProjectTask,
    ProjectTaskDailyStaffing,
    StaffTask,
    User,
)
from app.services import overtime_sessions as ot
from app.services.staff_task_service import executor_rows, task_subject_ids

OUT = OvertimeSession.SOURCE_TRAVEL_OUT
BACK = OvertimeSession.SOURCE_TRAVEL_BACK
DIRECTIONS = {'out': OUT, 'back': BACK, OUT: OUT, BACK: BACK}
DIRECTION_LABELS = {OUT: 'Di chuyển đi', BACK: 'Di chuyển về'}
DIRECTION_TARGET = {OUT: 'đến công trình', BACK: 'về công ty'}
LIVE_EXCLUDE = (OvertimeSession.STATUS_CANCELLED,)


def direction_of(value):
    source = DIRECTIONS.get((value or '').strip())
    if source is None:
        raise ot.OvertimeError('Chọn chiều di chuyển: đi hoặc về.')
    return source


def _project_task(source_type, source_id, project_task_id):
    if source_type != StaffTask.SOURCE_PROJECT or not project_task_id:
        return None
    task = ProjectTask.objects.filter(pk=project_task_id, project_id=source_id).first()
    if task is None:
        raise ot.OvertimeError('Không tìm thấy Công việc của dự án.')
    return task


def _grid_days(source_type, source_id, project_task=None):
    """{ngày: {user_id}} trên lưới phân công của việc (mọi ngày). Dự án không chọn Công việc = mọi Công việc."""
    days = {}
    if source_type == StaffTask.SOURCE_PROJECT:
        rows = ProjectTaskDailyStaffing.objects.filter(task__project_id=source_id)
        if project_task is not None:
            rows = rows.filter(task=project_task)
        pairs = rows.values_list('work_date', 'user_id')
    else:
        pairs = ((day, user_id) for _key, day, user_id in executor_rows({source_type: {source_id}}))
    for day, user_id in pairs:
        days.setdefault(day, set()).add(user_id)
    return days


def lead_task(user, source_type, source_id):
    """StaffTask đang mở của người phụ trách (người xem) trên việc, hoặc None."""
    return StaffTask.objects.filter(
        source_type=source_type, source_id=source_id, assignee_id__in=task_subject_ids(user),
        status__in=StaffTask.OPEN_STATUSES,
    ).order_by('-id').first()


def can_plan(user, source_type, source_id):
    """Quản lý lập phiếu di chuyển trước (Đã duyệt trước): người duyệt OT, Sửa Bảng công việc, hoặc Sửa module nguồn."""
    from app.services import ot_requests
    from app.services.ot_plan import KIND_MODULES
    from app.permissions import user_has_module_action

    if ot_requests.can_request(user):
        return True
    modules = KIND_MODULES.get(source_type) or ()
    if isinstance(modules, str):
        modules = (modules,)
    return any(user_has_module_action(user, module, 'edit') for module in modules)


def trips(source_type, source_id, project_task_id=None):
    qs = OvertimeSession.objects.filter(source_type=source_type, source_id=source_id, ot_source__in=ot.TRAVEL_SOURCES)
    if project_task_id:
        qs = qs.filter(project_task_id=project_task_id)
    return qs


def _outbound(source_type, source_id):
    return trips(source_type, source_id).filter(ot_source=OUT).exclude(status__in=LIVE_EXCLUDE) \
        .exclude(approval=OvertimeSession.APPROVAL_REJECTED).order_by('-id').first()


def has_outbound(source_type, source_id):
    return _outbound(source_type, source_id) is not None


def candidates(source_type, source_id, lead, *, project_task=None):
    """Người được chọn đi: lưới của việc (mọi ngày) + người phụ trách + người của chiều đi, còn làm việc, tính OT."""
    days = _grid_days(source_type, source_id, project_task)
    ids = set().union(*days.values()) if days else set()
    if lead is not None:
        ids.add(ot._person_id(lead))
    outbound = _outbound(source_type, source_id)
    if outbound is not None:
        ids |= set(outbound.members.values_list('user_id', flat=True))
    people = User.objects.filter(pk__in=ids, status='active', is_terminated=False).order_by('full_name', 'id')
    return [person for person in people if ot._ot_eligible(person)]


def default_members(source_type, source_id, direction, lead, *, project_task=None, people=None):
    """Chọn sẵn: chiều đi = người ngày đầu có lịch (từ hôm nay trở đi, không có thì ngày đầu); chiều về = người của
    chiều đi (không có thì người ngày cuối có lịch). Luôn gồm người phụ trách; chỉ trong danh sách ứng viên."""
    allowed = {p.id for p in (people if people is not None else candidates(source_type, source_id, lead,
                                                                          project_task=project_task))}
    days = _grid_days(source_type, source_id, project_task)
    picked = set()
    if direction == BACK:
        outbound = _outbound(source_type, source_id)
        if outbound is not None:
            picked = set(outbound.members.values_list('user_id', flat=True))
        elif days:
            picked = days[max(days)]
    elif days:
        today = timezone.localdate()
        upcoming = [day for day in days if day >= today]
        picked = days[min(upcoming)] if upcoming else days[min(days)]
    if lead is not None:
        picked.add(ot._person_id(lead))
    return [pk for pk in sorted(picked) if pk in allowed]


def create_trip(actor, *, source_type, source_id, direction, member_ids, planned_start=None, planned_end=None,
                note='', project_task_id=None, start_now=False, photo=None, channel=OvertimeSession.CHANNEL_WEB,
                now=None):
    """Lập phiếu di chuyển. start_now (người phụ trách, kèm ảnh) = bắt đầu ngay; không thì cần giờ khởi hành dự kiến.
    Trả phiếu (đã bắt đầu nếu start_now)."""
    from app.services import ot_requests
    from app.services.overtime_settings import get_ot_settings

    now = now or timezone.now()
    if not get_ot_settings().enabled:
        raise ot.OvertimeError('Ghi nhận OT chưa bật (Nhân sự → Cài đặt OT).')
    source = direction_of(direction)
    ptask = _project_task(source_type, source_id, project_task_id)
    own = lead_task(actor, source_type, source_id)
    manager = can_plan(actor, source_type, source_id)
    if own is None and not manager:
        raise ot.OvertimeError('Chỉ người phụ trách việc hoặc quản lý mới lập phiếu di chuyển.')
    if start_now and own is None:
        raise ot.OvertimeError('Chỉ người phụ trách đang đi mới bắt đầu di chuyển (gửi ảnh lúc khởi hành).')
    if start_now and photo is None:
        raise ot.OvertimeError('Chụp ảnh lúc khởi hành để bắt đầu di chuyển.')
    lead = own.assignee if own is not None else ot_requests.lead_for_source(source_type, source_id)
    if lead is None:
        raise ot.OvertimeError('Việc chưa có người phụ trách đang mở.')
    if source == BACK and not has_outbound(source_type, source_id):
        raise ot.OvertimeError('Việc này chưa có phiếu di chuyển đi — chỉ tính chiều về khi đã có chiều đi.')
    if not start_now:
        if planned_start is None:
            raise ot.OvertimeError('Chọn giờ khởi hành dự kiến.')
        if planned_end is not None and planned_end <= planned_start:
            raise ot.OvertimeError('Giờ đến dự kiến phải sau giờ khởi hành.')
    people = candidates(source_type, source_id, lead, project_task=ptask)
    allowed = {p.id for p in people}
    picked = [int(pk) for pk in dict.fromkeys(member_ids or [])] or \
        default_members(source_type, source_id, source, lead, project_task=ptask, people=people)
    if not picked:
        raise ot.OvertimeError('Chọn ít nhất một người đi.')
    if any(pk not in allowed for pk in picked):
        raise ot.OvertimeError('Có người không có tên trên lưới phân công của việc hoặc không được tính OT.')
    work_date = timezone.localtime(now if start_now else planned_start).date()
    ot._check_planned_overlap(picked, work_date, None if start_now else planned_start, planned_end)
    # Người duyệt lập trước = đã duyệt; người phụ trách tự lập / tự đi = duyệt sau
    approval = OvertimeSession.APPROVAL_PRE if manager and not start_now else OvertimeSession.APPROVAL_POST
    with transaction.atomic():
        ticket = OvertimeSession.objects.create(
            source_type=source_type, source_id=source_id, staff_task=own or StaffTask.objects.filter(
                source_type=source_type, source_id=source_id, assignee_id__in=task_subject_ids(lead),
            ).order_by('-id').first(),
            project_task=ptask, lead=lead, work_date=work_date, status=OvertimeSession.STATUS_PLANNED,
            ot_source=source, approval=approval, channel=channel,
            planned_start=None if start_now else planned_start, planned_end=planned_end,
            reason=(note or '').strip()[:500], last_activity_at=now,
        )
        for pk in picked:
            OvertimeSessionMember.objects.create(session=ticket, user_id=pk)
        ot._event(ticket, OvertimeSessionEvent.KIND_PLAN, actor=actor, at=now, members=picked, source=source,
                  planned_start=timezone.localtime(planned_start).isoformat() if planned_start and not start_now else None)
        if start_now:
            ticket = ot._start_ticket(actor, ticket.id, photo=photo, channel=channel, now=now)
    return ticket


def set_members(actor, ticket_id, member_ids):
    """Sửa người đi của phiếu Chưa bắt đầu (người phụ trách hoặc người lập / quản lý)."""
    with transaction.atomic():
        ticket = OvertimeSession.objects.select_for_update().filter(pk=ticket_id, ot_source__in=ot.TRAVEL_SOURCES).first()
        if ticket is None:
            raise ot.OvertimeError('Không tìm thấy phiếu di chuyển.')
        if ticket.status != OvertimeSession.STATUS_PLANNED:
            raise ot.OvertimeError('Phiếu đã bắt đầu — không đổi người được nữa.')
        if not (ticket.lead_id in task_subject_ids(actor) or can_plan(actor, ticket.source_type, ticket.source_id)):
            raise ot.OvertimeError('Không có quyền sửa phiếu di chuyển này.')
        allowed = {p.id for p in candidates(ticket.source_type, ticket.source_id, ticket.lead,
                                            project_task=ticket.project_task)}
        picked = [int(pk) for pk in dict.fromkeys(member_ids or [])]
        if not picked:
            raise ot.OvertimeError('Chọn ít nhất một người đi.')
        if any(pk not in allowed for pk in picked):
            raise ot.OvertimeError('Có người không có tên trên lưới phân công của việc hoặc không được tính OT.')
        ticket.members.exclude(user_id__in=picked).delete()
        have = set(ticket.members.values_list('user_id', flat=True))
        for pk in picked:
            if pk not in have:
                OvertimeSessionMember.objects.create(session=ticket, user_id=pk)
        ot._event(ticket, OvertimeSessionEvent.KIND_REPLAN, actor=actor, members=picked)
    return ticket


def due_reminders(now=None, *, last_call=False):
    """Phiếu di chuyển Chưa bắt đầu sắp tới giờ khởi hành: lần 1 trước remind_planned_minutes (Cài đặt OT),
    lần 2 trước 10 phút. Cửa sổ tới 2 giờ sau giờ dự kiến."""
    from datetime import timedelta

    from app.services import ot_policy
    from app.services.ot_plan import LAST_CALL_MINUTES

    now = now or timezone.now()
    tickets = OvertimeSession.objects.filter(
        ot_source__in=ot.TRAVEL_SOURCES, status=OvertimeSession.STATUS_PLANNED, planned_start__isnull=False,
        planned_start__gt=now - timedelta(hours=2), planned_start__lte=now + timedelta(hours=6),
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED).select_related('lead', 'staff_task', 'project_task')
    out = []
    for ticket in tickets:
        minutes = LAST_CALL_MINUTES if last_call else ot_policy.policy_for(ticket.work_date).remind_planned_minutes
        mark = ticket.planned_start - timedelta(minutes=minutes)
        if mark > now or (ticket.created_at and ticket.created_at >= mark):
            continue
        if not last_call and minutes > LAST_CALL_MINUTES and ticket.planned_start - timedelta(minutes=LAST_CALL_MINUTES) <= now:
            continue
        out.append(ticket)
    return out


def open_jobs(user, limit=8):
    """Việc đang mở mà người này phụ trách, gần hôm nay trước — danh sách chọn của lệnh /dichuyen."""
    today = timezone.localdate()
    tasks = list(StaffTask.objects.filter(assignee_id__in=task_subject_ids(user), status__in=StaffTask.OPEN_STATUSES)
                 .order_by('-id')[:60])

    def distance(task):
        start = ot._local(task.start_at).date() if task.start_at else None
        due = ot._local(task.due_at).date() if task.due_at else None
        if start and due and start <= today <= due:
            return 0
        anchor = start or due
        return abs((anchor - today).days) if anchor else 999

    seen, out = set(), []
    for task in sorted(tasks, key=distance):
        key = (task.source_type, task.source_id)
        if key in seen:
            continue
        seen.add(key)
        out.append(task)
        if len(out) >= limit:
            break
    return out


__all__ = [
    'BACK', 'DIRECTION_LABELS', 'DIRECTION_TARGET', 'OUT', 'can_plan', 'candidates', 'create_trip', 'default_members',
    'direction_of', 'due_reminders', 'has_outbound', 'lead_task', 'open_jobs', 'set_members', 'trips',
]
