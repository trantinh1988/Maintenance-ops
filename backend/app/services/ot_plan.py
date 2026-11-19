"""OT có kế hoạch trên lưới phân công — Luồng A (đặc tả OT v1.0 mục 6, 14.1).

- Ô Tăng ca = OvertimePlanCell (người · ngày · phiếu việc; dự án theo Công việc). Bảng riêng, không đụng 4 bảng lưới.
- Các ô cùng việc cùng ngày = một phiếu OT nguồn A, Đã duyệt trước (`_sync_day`): giờ dự kiến của phiếu = giờ
  sớm nhất đã chốt; xong = muộn nhất khi mọi ô có giờ xong. Sửa / xóa ô khi phiếu chưa bắt đầu → cập nhật / hủy
  phiếu và báo người liên quan. Phiếu đã bắt đầu thì ô của ngày đó khóa.
- Chỉ sửa ô từ hôm nay trở đi. Quyền = Sửa module của lưới (KIND_MODULES) + xem được phiếu.
- «Áp mẫu OT» (`apply_template`): một lần cho nhiều người × khoảng ngày × thứ trong tuần; mặc định chỉ ngày
  người đó có ca trên lưới.
- Nhắc / hỏi giờ qua Telegram ở telegram_overtime (`due_plan_reminders`, `due_unknown_prompts`, `set_start_hour`).
"""
from __future__ import annotations

import logging
import time
from datetime import date, datetime, time as dtime, timedelta

from django.db import connection, transaction
from django.utils import timezone

from app.models import OvertimePlanCell, OvertimeSession, OvertimeSessionEvent, OvertimeSessionMember, StaffTask
from app.permissions import user_has_module_action

logger = logging.getLogger(__name__)

KIND_MODULES = {
    StaffTask.SOURCE_INCIDENT: ('incidents', 'assignments_incidents'),
    StaffTask.SOURCE_REPAIR: ('repairs',),
    StaffTask.SOURCE_MAINTENANCE: ('assignments_maintenance',),
    StaffTask.SOURCE_CONSTRUCTION: ('assignments_construction',),
    StaffTask.SOURCE_PROJECT: ('projects',),
}
MAX_TEMPLATE_DAYS = 120
CANCEL_REASON = 'xóa ô Tăng ca trên lưới phân công'
_table = {'ok': False, 'at': 0.0}


def table_ready():
    """Worker chạy code mới trước khi migrate: coi như chưa có ô nào."""
    now = time.monotonic()
    if _table['ok'] or now - _table['at'] < 60:
        return _table['ok']
    _table['at'] = now
    try:
        _table['ok'] = OvertimePlanCell._meta.db_table in set(connection.introspection.table_names())
    except Exception:
        _table['ok'] = False
    return _table['ok']


def _ot():
    from app.services import overtime_sessions
    return overtime_sessions


def _parse_time(value):
    if value in (None, ''):
        return None
    if isinstance(value, dtime):
        return value.replace(second=0, microsecond=0)
    try:
        hh, mm = str(value).strip()[:5].split(':')
        return dtime(int(hh), int(mm))
    except (ValueError, TypeError):
        raise _ot().OvertimeError(f'Giờ không hợp lệ: {value}')


def _parse_day(value):
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except (ValueError, TypeError):
        raise _ot().OvertimeError(f'Ngày không hợp lệ: {value}')


def _aware(day, clock):
    return timezone.make_aware(datetime.combine(day, clock)) if clock else None


def _hm(clock):
    return clock.strftime('%H:%M') if clock else None


def plan_user_ids(source_type, source_id, day, project_task_id=None):
    if not table_ready():
        return set()
    return set(OvertimePlanCell.objects.filter(
        source_type=source_type, source_id=source_id, project_task_id=project_task_id, work_date=day,
    ).values_list('user_id', flat=True))


def can_edit_plan(user, source_type, source_id):
    from app.services.staff_task_service import user_can_see_source

    modules = KIND_MODULES.get(source_type) or ()
    if not any(user_has_module_action(user, module, 'edit') for module in modules):
        return False
    return user_can_see_source(user, source_type, source_id)


def serialize_cell(cell):
    ticket = cell.ticket
    return {
        'id': cell.id,
        'user_id': cell.user_id,
        'work_date': cell.work_date.isoformat(),
        'planned_start': _hm(cell.planned_start),
        'planned_end': _hm(cell.planned_end),
        'note': cell.note,
        'ticket_id': cell.ticket_id,
        'ticket_status': ticket.status if ticket else None,
        'ticket_status_label': ticket.get_status_display() if ticket else '',
        'locked': bool(ticket and ticket.status != OvertimeSession.STATUS_PLANNED) or cell.work_date < timezone.localdate(),
    }


def cells_for(source_type, source_id, project_task_id=None, date_from=None, date_to=None):
    """Ô Tăng ca của lưới + phiếu OT khác của chính việc này (Quản lý yêu cầu, Xử lý ngay, Cần ở lại) dạng chỉ xem,
    để người lập lưới thấy người đó đã có OT và không lập trùng."""
    if not table_ready():
        return []
    rows = OvertimePlanCell.objects.filter(source_type=source_type, source_id=source_id)
    tickets = OvertimeSession.objects.filter(
        source_type=source_type, source_id=source_id,
        status__in=(OvertimeSession.STATUS_PLANNED, OvertimeSession.STATUS_OPEN),
    ).exclude(ot_source=OvertimeSession.SOURCE_PLANNED).exclude(approval=OvertimeSession.APPROVAL_REJECTED).exclude(
        ot_source__in=(OvertimeSession.SOURCE_TRAVEL_OUT, OvertimeSession.SOURCE_TRAVEL_BACK),
    )
    if source_type == StaffTask.SOURCE_PROJECT and project_task_id:
        rows = rows.filter(project_task_id=project_task_id)
        tickets = tickets.filter(project_task_id=project_task_id)
    if date_from:
        rows = rows.filter(work_date__gte=date_from)
        tickets = tickets.filter(work_date__gte=date_from)
    if date_to:
        rows = rows.filter(work_date__lte=date_to)
        tickets = tickets.filter(work_date__lte=date_to)
    result = [serialize_cell(cell) for cell in rows.select_related('ticket')]
    taken = {(item['user_id'], item['work_date']) for item in result}
    for ticket in tickets.prefetch_related('members'):
        start = timezone.localtime(ticket.planned_start).time() if ticket.planned_start else None
        end = timezone.localtime(ticket.planned_end).time() if ticket.planned_end else None
        for member in ticket.members.all():
            key = (member.user_id, ticket.work_date.isoformat())
            if key in taken:
                continue
            taken.add(key)
            result.append({
                'id': None, 'user_id': member.user_id, 'work_date': ticket.work_date.isoformat(),
                'planned_start': _hm(start), 'planned_end': _hm(end), 'note': ticket.reason,
                'ticket_id': ticket.id, 'ticket_status': ticket.status, 'ticket_status_label': ticket.get_status_display(),
                'ticket_source': ticket.ot_source, 'ticket_source_label': ticket.get_ot_source_display(),
                'locked': True, 'from_ticket': True,
            })
    return result


def _lead(source_type, source_id):
    from app.services.ot_requests import lead_for_source
    from app.services.staff_task_service import sync_source

    lead = lead_for_source(source_type, source_id)
    if lead is None:
        try:
            sync_source(source_type, source_id)
        except Exception:
            logger.warning('sync_source failed %s#%s', source_type, source_id, exc_info=True)
        lead = lead_for_source(source_type, source_id)
    return lead


def _ticket_for(source_type, source_id, project_task_id, day):
    return OvertimeSession.objects.select_for_update().filter(
        source_type=source_type, source_id=source_id, project_task_id=project_task_id, work_date=day,
        ot_source=OvertimeSession.SOURCE_PLANNED,
    ).exclude(status=OvertimeSession.STATUS_CANCELLED).order_by('-id').first()


def _window(cells, day):
    starts = [c.planned_start for c in cells if c.planned_start]
    ends = [c.planned_end for c in cells if c.planned_end]
    start = _aware(day, min(starts)) if starts else None
    end = _aware(day, max(ends)) if ends and len(ends) == len(cells) else None
    if start and end and end <= start:
        end += timedelta(days=1)  # tăng ca qua nửa đêm: giờ xong thuộc hôm sau
    return start, end


def _note(cells):
    return '; '.join(dict.fromkeys(c.note.strip() for c in cells if (c.note or '').strip()))[:500]


def _sync_day(actor, source_type, source_id, project_task_id, day, now, notices):
    """Đưa phiếu A của (việc, ngày) về đúng các ô hiện có. Ghi vào `notices` phiếu cần báo (đổi / hủy)."""
    ot = _ot()
    cells = list(OvertimePlanCell.objects.select_for_update().filter(
        source_type=source_type, source_id=source_id, project_task_id=project_task_id, work_date=day,
    ))
    ticket = _ticket_for(source_type, source_id, project_task_id, day)
    if ticket is not None and ticket.status != OvertimeSession.STATUS_PLANNED:
        raise ot.OvertimeError(f'Phiếu OT ngày {day:%d/%m} đã bắt đầu — không sửa ô Tăng ca được nữa.')
    if not cells:
        if ticket is not None:
            ticket.status = OvertimeSession.STATUS_CANCELLED
            ticket.cancel_reason = CANCEL_REASON
            ticket.save(update_fields=['status', 'cancel_reason'])
            ot._event(ticket, OvertimeSessionEvent.KIND_CANCEL, actor=actor, at=now, reason=CANCEL_REASON)
            notices.append((ticket.id, 'cancel'))
        return None
    member_ids = [c.user_id for c in cells]
    start, end = _window(cells, day)
    reason = _note(cells)
    if ticket is None:
        lead = _lead(source_type, source_id)
        if lead is None:
            raise ot.OvertimeError('Việc chưa có người phụ trách đang mở — chưa lập OT được.')
        # Ô Tăng ca do người duyệt OT lập = Duyệt trước; người khác (chỉ có quyền Sửa lưới) lập = Chờ duyệt
        ticket = ot.create_ticket(
            actor, source_type=source_type, source_id=source_id, lead=lead, member_ids=member_ids,
            ot_source=OvertimeSession.SOURCE_PLANNED, work_date=day, project_task_id=project_task_id,
            planned_start=start, planned_end=end, reason=reason, now=now,
            approval=OvertimeSession.APPROVAL_PRE if ot.can_review(actor) else OvertimeSession.APPROVAL_PENDING,
        )
        if day >= timezone.localdate(now):
            notices.append((ticket.id, 'create'))
    else:
        ot._check_planned_overlap(member_ids, day, start, end, exclude_id=ticket.id)
        before = (ticket.planned_start, ticket.planned_end, ticket.reason,
                  sorted(ticket.members.values_list('user_id', flat=True)))
        ticket.planned_start, ticket.planned_end, ticket.reason = start, end, reason
        ticket.save(update_fields=['planned_start', 'planned_end', 'reason'])
        ticket.members.exclude(user_id__in=member_ids).delete()
        have = set(ticket.members.values_list('user_id', flat=True))
        for pk in member_ids:
            if pk not in have:
                OvertimeSessionMember.objects.create(session=ticket, user_id=pk)
        after = (start, end, reason, sorted(member_ids))
        if after != before:
            ot._event(ticket, OvertimeSessionEvent.KIND_REPLAN, actor=actor, at=now, members=member_ids,
                      planned_start=start.isoformat() if start else None)
            notices.append((ticket.id, 'change'))
    OvertimePlanCell.objects.filter(pk__in=[c.pk for c in cells]).update(ticket=ticket)
    return ticket


def _queue_notices(notices):
    if not notices:
        return

    def _send():
        from app.services import telegram_overtime
        for ticket_id, kind in notices:
            try:
                telegram_overtime.notify_plan_change(ticket_id, kind)
            except Exception:
                logger.warning('notify plan change failed #%s', ticket_id, exc_info=True)

    transaction.on_commit(_send)


def save_cells(actor, *, source_type, source_id, project_task_id=None, changes, now=None):
    """changes: [{user_id, work_date, planned_start 'HH:MM'|None, planned_end, note, remove}] → các ô sau khi lưu."""
    ot = _ot()
    now = now or timezone.now()
    today = timezone.localdate(now)
    if not table_ready():
        raise ot.OvertimeError('Máy chủ chưa cập nhật bảng ô Tăng ca (chạy migrate).')
    if not can_edit_plan(actor, source_type, source_id):
        raise ot.OvertimeError('Cần quyền Sửa trên lưới phân công của việc này để lập Tăng ca.')
    if source_type == StaffTask.SOURCE_PROJECT and not project_task_id:
        raise ot.OvertimeError('Dự án: chọn Công việc để lập Tăng ca.')
    days = set()
    with transaction.atomic():
        for change in changes or []:
            day = _parse_day(change.get('work_date'))
            user_id = int(change.get('user_id') or 0)
            if not user_id:
                raise ot.OvertimeError('Thiếu nhân viên.')
            if day < today:
                raise ot.OvertimeError(f'Ngày {day:%d/%m} đã qua — không lập / sửa Tăng ca được.')
            cell = OvertimePlanCell.objects.select_for_update().filter(
                source_type=source_type, source_id=source_id, project_task_id=project_task_id,
                user_id=user_id, work_date=day,
            ).first()
            if change.get('remove'):
                if cell is not None:
                    cell.delete()
                days.add(day)
                continue
            start, end = _parse_time(change.get('planned_start')), _parse_time(change.get('planned_end'))
            if start and end and start == end:
                raise ot.OvertimeError('Giờ dự kiến xong phải khác giờ bắt đầu.')
            values = {'planned_start': start, 'planned_end': end, 'note': (change.get('note') or '').strip()[:255],
                      'updated_by': actor}
            if cell is None:
                OvertimePlanCell.objects.create(
                    source_type=source_type, source_id=source_id, project_task_id=project_task_id, user_id=user_id,
                    work_date=day, created_by=actor, **values,
                )
            else:
                for field, value in values.items():
                    setattr(cell, field, value)
                cell.save()
            days.add(day)
        notices = []
        for day in sorted(days):
            _sync_day(actor, source_type, source_id, project_task_id, day, now, notices)
        _queue_notices(notices)
    if not days:
        return []
    return cells_for(source_type, source_id, project_task_id, min(days), max(days))


def _grid_days(source_type, source_id, project_task_id, user_ids, date_from, date_to):
    """{user_id: {ngày có ca}} theo lưới phân công."""
    from app.models import ProjectTaskDailyStaffing
    from app.services.staff_task_service import executor_rows

    result = {pk: set() for pk in user_ids}
    if source_type == StaffTask.SOURCE_PROJECT:
        rows = ProjectTaskDailyStaffing.objects.filter(
            task_id=project_task_id, user_id__in=user_ids, work_date__range=(date_from, date_to),
        ).values_list('user_id', 'work_date')
        for user_id, day in rows:
            result.setdefault(user_id, set()).add(day)
        return result
    day = date_from
    while day <= date_to:
        for _key, _day, user_id in executor_rows({source_type: {source_id}}, work_date=day):
            if user_id in result:
                result[user_id].add(day)
        day += timedelta(days=1)
    return result


def apply_template(actor, *, source_type, source_id, project_task_id=None, user_ids, date_from, date_to, weekdays,
                   planned_start=None, planned_end=None, note='', only_assigned=True, now=None):
    """«Áp mẫu OT»: weekdays 0 = Thứ Hai … 6 = Chủ nhật. Trả (số ô đã áp, các ô)."""
    ot = _ot()
    now = now or timezone.now()
    start_day = max(_parse_day(date_from), timezone.localdate(now))
    end_day = _parse_day(date_to)
    if end_day < start_day:
        raise ot.OvertimeError('Khoảng ngày không hợp lệ (chỉ áp từ hôm nay trở đi).')
    if (end_day - start_day).days >= MAX_TEMPLATE_DAYS:
        raise ot.OvertimeError(f'Mỗi lần áp tối đa {MAX_TEMPLATE_DAYS} ngày.')
    picked = sorted({int(pk) for pk in user_ids or [] if int(pk or 0)})
    wanted = {int(w) for w in weekdays or []}
    if not picked or not wanted:
        raise ot.OvertimeError('Chọn nhân viên và các thứ trong tuần.')
    grid = _grid_days(source_type, source_id, project_task_id, picked, start_day, end_day) if only_assigned else None
    changes = []
    day = start_day
    while day <= end_day:
        if day.weekday() in wanted:
            for user_id in picked:
                if grid is None or day in grid.get(user_id, ()):
                    changes.append({'user_id': user_id, 'work_date': day, 'planned_start': planned_start,
                                    'planned_end': planned_end, 'note': note})
        day += timedelta(days=1)
    if not changes:
        return 0, []
    cells = save_cells(actor, source_type=source_type, source_id=source_id, project_task_id=project_task_id,
                       changes=changes, now=now)
    return len(changes), cells


def set_start_hour(user, ticket_id, hour, now=None):
    """Bot hỏi ô «Chưa rõ»: người phụ trách chọn giờ → chốt giờ cho các ô chưa có giờ và cho phiếu."""
    ot = _ot()
    from app.services.staff_task_service import task_subject_ids

    now = now or timezone.now()
    with transaction.atomic():
        ticket = OvertimeSession.objects.select_for_update().filter(pk=ticket_id).first()
        if ticket is None or ticket.lead_id not in task_subject_ids(user):
            raise ot.OvertimeError('Không tìm thấy phiếu OT của bạn.')
        if ticket.status != OvertimeSession.STATUS_PLANNED:
            raise ot.OvertimeError('Phiếu OT đã bắt đầu hoặc đã kết thúc.')
        if not 0 <= int(hour) <= 23:
            raise ot.OvertimeError('Giờ không hợp lệ.')
        OvertimePlanCell.objects.filter(ticket=ticket, planned_start__isnull=True).update(
            planned_start=dtime(int(hour), 0), updated_by=user,
        )
        notices = []
        ticket = _sync_day(user, ticket.source_type, ticket.source_id, ticket.project_task_id, ticket.work_date, now, notices) \
            or ticket
        if ticket.planned_start is None:
            ticket.planned_start = _aware(ticket.work_date, dtime(int(hour), 0))
            ticket.save(update_fields=['planned_start'])
    return ticket


LAST_CALL_MINUTES = 10   # nhắc lần 2 cho người phụ trách (2026-11-11: nhiều người quên sau tin nhắc 30 phút)
REMIND_APPROVALS = (OvertimeSession.APPROVAL_PRE, OvertimeSession.APPROVAL_APPROVED, OvertimeSession.APPROVAL_POST)


def due_plan_reminders(now=None, *, last_call=False):
    """Phiếu Chưa bắt đầu sắp tới giờ dự kiến, chưa bắt đầu.
    - Lần 1 (`last_call=False`): trước remind_planned_minutes (Cài đặt OT, mặc định 30 phút).
    - Lần 2 (`last_call=True`): trước LAST_CALL_MINUTES = 10 phút, chỉ người phụ trách.
    Phiếu A (ô Tăng ca) nhắc như cũ; phiếu yêu cầu / xin tăng ca (B2, B3) chỉ nhắc khi đã được đồng ý và không
    nhắc lần nào mà phiếu được tạo sau mốc đó (tin tạo phiếu đã có nút Bắt đầu)."""
    from app.services import ot_policy

    now = now or timezone.now()
    day = timezone.localtime(now).date()
    tickets = OvertimeSession.objects.filter(
        status=OvertimeSession.STATUS_PLANNED,
        work_date__in=(day, day - timedelta(days=1)), planned_start__isnull=False,
        planned_start__gt=now - timedelta(hours=2), planned_start__lte=now + timedelta(hours=3),
    ).exclude(ot_source=OvertimeSession.SOURCE_URGENT).exclude(
        # Phiếu di chuyển nhắc riêng (ot_travel.due_reminders)
        ot_source__in=(OvertimeSession.SOURCE_TRAVEL_OUT, OvertimeSession.SOURCE_TRAVEL_BACK),
    ).select_related('lead', 'staff_task', 'project_task')
    result = []
    for ticket in tickets:
        planned = ticket.ot_source == OvertimeSession.SOURCE_PLANNED
        if not planned and ticket.approval not in REMIND_APPROVALS:
            continue
        minutes = LAST_CALL_MINUTES if last_call else ot_policy.policy_for(ticket.work_date).remind_planned_minutes
        mark = ticket.planned_start - timedelta(minutes=minutes)
        if mark > now:
            continue
        if not planned and ticket.created_at and ticket.created_at >= mark:
            continue
        if not last_call and ticket.planned_start - timedelta(minutes=LAST_CALL_MINUTES) <= now                 and minutes > LAST_CALL_MINUTES:
            continue   # đã vào khung 10 phút → để lần 2 nhắc, không gửi hai tin cùng lúc
        result.append(ticket)
    return result


def due_unknown_prompts(now=None):
    """Phiếu A hôm nay còn «Chưa rõ giờ», đã tới giờ hỏi (Cài đặt OT; trống = giờ kết thúc hành chính)."""
    from app.services import ot_calc, ot_policy

    now = now or timezone.now()
    local = timezone.localtime(now)
    day = local.date()
    policy = ot_policy.policy_for(day)
    ask = policy.unknown_time_prompt or ot_calc.business_end(day, policy, ot_policy.holidays_between(day, day)) \
        or dtime(8, 0)
    if local.time() < ask:
        return []
    return list(OvertimeSession.objects.filter(
        ot_source=OvertimeSession.SOURCE_PLANNED, status=OvertimeSession.STATUS_PLANNED, work_date=day,
        planned_start__isnull=True,
    ).select_related('lead', 'staff_task', 'project_task'))


__all__ = [
    'apply_template', 'can_edit_plan', 'cells_for', 'due_plan_reminders', 'due_unknown_prompts', 'plan_user_ids',
    'save_cells', 'serialize_cell', 'set_start_hour', 'table_ready',
]
