"""OT đột xuất (đặc tả OT v1.0 mục 7): B1 Xử lý ngay ngoài giờ, B2 «Cần ở lại», B3 quản lý yêu cầu.

Mọi phiếu tạo qua overtime_sessions.create_ticket (luật thành viên, chồng giờ, trạng thái duyệt theo nguồn).
Telegram / giao diện gọi các hàm ở đây; không gửi tin trong file này (xem telegram_overtime).

- B1: tạo / sửa phiếu Sự cố, Sửa chữa chọn «Xử lý ngay» mà lúc giao đang ngoài giờ hành chính → phiếu OT
  nguồn B1, Duyệt sau. «Lên lịch» → không tạo gì (đi theo lưới phân công). Quyết định theo thời điểm làm việc,
  không theo thời điểm tạo phiếu: chỉ xét lúc giao.
- B2: trước giờ kết thúc hành chính b2_remind_minutes, người phụ trách có việc Đang làm, loại việc trong
  b2_kinds, đã gửi ảnh / cập nhật việc hôm nay, chưa có phiếu OT hôm nay → một tin nhắc gộp các việc.
  «Cần ở lại» → phiếu B2: Sự cố = Duyệt sau (làm ngay), loại khác = Chờ duyệt.
- B3: người có quyền duyệt OT (Sửa Chấm công) hoặc Sửa Bảng công việc chọn người, giờ dự kiến, «phải đến
  công trình khác» → phiếu B3 Đã duyệt trước.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from app.models import OvertimeSession, StaffTask, WorkDailyNote, WorkPhoto
from app.services import ot_calc, ot_policy
from app.services import overtime_sessions as ot

logger = logging.getLogger(__name__)

MODE_URGENT = 'urgent'
MODE_SCHEDULED = 'scheduled'
STAY_REASONS = ['Chưa xong hạng mục', 'Khách yêu cầu', 'Chờ vật tư']
LIVE = (OvertimeSession.STATUS_PLANNED, OvertimeSession.STATUS_OPEN)


def _enabled():
    from app.services.overtime_settings import get_ot_settings
    return bool(get_ot_settings().enabled)


def _today_ticket(source_type, source_id, day):
    return OvertimeSession.objects.filter(
        source_type=source_type, source_id=source_id, work_date=day, status__in=LIVE,
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED).first()


def outside_business(now=None):
    now = now or timezone.now()
    day = timezone.localtime(now).date()
    return not ot_calc.is_business_time(now, ot_policy.policy_for(day), ot_policy.holidays_between(day, day))


# ---------------------------------------------------------------- B1

def urgent_ticket(source_type, obj, actor, now=None):
    """Phiếu B1 khi giao «Xử lý ngay» lúc ngoài giờ. None nếu trong giờ / chưa bật / chưa có người phụ trách."""
    now = now or timezone.now()
    lead = getattr(obj, 'leader', None)
    if not _enabled() or lead is None or not outside_business(now):
        return None
    day = timezone.localtime(now).date()
    if _today_ticket(source_type, obj.id, day) is not None:
        return None
    try:
        return ot.create_ticket(
            actor, source_type=source_type, source_id=obj.id, lead=lead, member_ids=[lead.id],
            ot_source=OvertimeSession.SOURCE_URGENT, work_date=day, planned_start=now, now=now,
        )
    except ot.OvertimeError as exc:
        logger.info('B1 ticket skipped %s#%s: %s', source_type, obj.id, exc.message)
        return None


def queue_urgent_ticket(source_type, source_id, actor, mode):
    """Gọi trong luồng tạo / sửa phiếu: chạy sau commit để người phụ trách và lưới đã lưu."""
    if mode != MODE_URGENT:
        return

    def _run():
        from app.models import Incident, Repair
        model = Incident if source_type == StaffTask.SOURCE_INCIDENT else Repair
        obj = model.objects.select_related('leader').filter(pk=source_id).first()
        if obj is None:
            return
        try:
            ticket = urgent_ticket(source_type, obj, actor)
            if ticket is not None:
                from app.services.telegram_overtime import notify_ticket
                notify_ticket(ticket)
        except Exception:
            logger.exception('B1 urgent ticket failed %s#%s', source_type, source_id)

    transaction.on_commit(_run)


# ---------------------------------------------------------------- B2

def _active_today(task, subjects, day):
    if task.updated_at and timezone.localtime(task.updated_at).date() == day:
        return True
    if WorkPhoto.objects.filter(
        source_type=task.source_type, source_id=task.source_id, work_date=day,
        uploaded_by_id__in=subjects, deleted_at__isnull=True,
    ).exists():
        return True
    return WorkDailyNote.objects.filter(source_type=task.source_type, source_id=task.source_id, work_date=day).filter(
        Q(updated_by_id__in=subjects) | Q(done_by_id__in=subjects),
    ).exists()


def b2_window(now=None):
    """(bắt đầu khung nhắc, giờ kết thúc hành chính) của hôm nay; None nếu ngày nghỉ / lễ."""
    now = now or timezone.now()
    day = timezone.localtime(now).date()
    policy = ot_policy.policy_for(day)
    end = ot_calc.business_end(day, policy, ot_policy.holidays_between(day, day))
    if end is None:
        return None
    end_at = timezone.make_aware(datetime.combine(day, end))
    return end_at - timedelta(minutes=policy.b2_remind_minutes), end_at


def b2_task_eligible(task, now=None):
    """Một việc đang trong khung nhắc «Cần ở lại?» (cùng 3 điều kiện với b2_candidates) — cho nút trên thẻ việc."""
    from app.services.overtime_settings import lead_allowed
    from app.services.staff_task_service import task_subject_ids

    now = now or timezone.now()
    window = b2_window(now)
    if window is None or not (window[0] <= now < window[1]) or not _enabled():
        return False
    day = timezone.localtime(now).date()
    lead = task.assignee
    if task.status != StaffTask.STATUS_IN_PROGRESS or task.source_type not in (ot_policy.policy_for(day).b2_kinds or []):
        return False
    if lead is None or not lead_allowed(lead) or _today_ticket(task.source_type, task.source_id, day):
        return False
    return _active_today(task, task_subject_ids(lead), day)


def b2_candidates(now=None):
    """{người phụ trách: [StaffTask]} cần nhắc «Cần ở lại?» lúc này (đủ 3 điều kiện của đặc tả 7.3)."""
    from app.services.overtime_settings import lead_allowed
    from app.services.staff_task_service import task_subject_ids

    now = now or timezone.now()
    window = b2_window(now)
    if window is None or not (window[0] <= now < window[1]) or not _enabled():
        return {}
    day = timezone.localtime(now).date()
    kinds = ot_policy.policy_for(day).b2_kinds or []
    result = {}
    tasks = StaffTask.objects.filter(status=StaffTask.STATUS_IN_PROGRESS, source_type__in=kinds).select_related('assignee')
    for task in tasks:
        lead = task.assignee
        if lead is None or not lead_allowed(lead) or _today_ticket(task.source_type, task.source_id, day):
            continue
        if not _active_today(task, task_subject_ids(lead), day):
            continue
        result.setdefault(lead, []).append(task)
    return result


def stay_ticket(lead, task, *, member_ids, planned_end=None, reason='', now=None):
    """«Cần ở lại»: phiếu B2 bắt đầu dự kiến từ giờ kết thúc hành chính."""
    from app.services.staff_task_service import task_subject_ids

    now = now or timezone.now()
    if task.assignee_id not in task_subject_ids(lead) or task.status != StaffTask.STATUS_IN_PROGRESS:
        raise ot.OvertimeError('Chỉ người phụ trách việc đang làm mới xin ở lại.')
    day = timezone.localtime(now).date()
    if _today_ticket(task.source_type, task.source_id, day):
        raise ot.OvertimeError('Việc này đã có phiếu OT hôm nay.')
    window = b2_window(now)
    start = max(now, window[1]) if window else now
    if planned_end is None:
        raise ot.OvertimeError('Chọn giờ dự kiến xong.')
    if planned_end <= start:
        raise ot.OvertimeError('Giờ dự kiến xong phải sau giờ kết thúc hành chính.')
    return ot.create_ticket(
        lead, source_type=task.source_type, source_id=task.source_id, lead=lead, member_ids=member_ids,
        ot_source=OvertimeSession.SOURCE_OVERRUN, work_date=day, planned_start=start, planned_end=planned_end,
        reason=reason, now=now,
    )


# ---------------------------------------------------------------- B3

def can_request(user):
    from app.services.staff_task_service import user_manages_tasks
    return ot.can_review(user) or user_manages_tasks(user)


def lead_for_source(source_type, source_id):
    task = StaffTask.objects.filter(
        source_type=source_type, source_id=source_id, status__in=StaffTask.OPEN_STATUSES,
    ).select_related('assignee').order_by('-id').first()
    return task.assignee if task else None


def request_ticket(actor, *, source_type, source_id, work_date, member_ids, planned_start, planned_end=None,
                   must_travel=False, note='', project_task_id=None, now=None):
    if not can_request(actor):
        raise ot.OvertimeError('Cần quyền duyệt OT hoặc Sửa Bảng công việc để yêu cầu OT.')
    if not _enabled():
        raise ot.OvertimeError('Ghi nhận OT chưa bật (Nhân sự → Cài đặt OT).')
    lead = lead_for_source(source_type, source_id)
    if lead is None:
        raise ot.OvertimeError('Việc chưa có người phụ trách đang mở.')
    if planned_start is None or planned_end is None:
        raise ot.OvertimeError('Yêu cầu OT phải có giờ bắt đầu và giờ kết thúc dự kiến.')
    if planned_end <= planned_start:
        raise ot.OvertimeError('Giờ kết thúc dự kiến phải sau giờ bắt đầu.')
    # Quản lý có quyền duyệt OT → Đã duyệt trước; người chỉ có quyền Sửa Bảng công việc → Chờ duyệt (gửi người duyệt)
    approval = OvertimeSession.APPROVAL_PRE if ot.can_review(actor) else OvertimeSession.APPROVAL_PENDING
    return ot.create_ticket(
        actor, source_type=source_type, source_id=source_id, lead=lead, member_ids=member_ids,
        ot_source=OvertimeSession.SOURCE_REQUESTED, work_date=work_date, project_task_id=project_task_id,
        planned_start=planned_start, planned_end=planned_end, must_travel=must_travel, reason=note, now=now,
        approval=approval,
    )


def lead_request_ticket(lead, *, source_type, source_id, work_date, member_ids, planned_start, planned_end=None,
                        reason='', project_task_id=None, now=None):
    """Người phụ trách «Xin tăng ca» trước (chưa được lập trên lưới, ngoài khung «Cần ở lại»): phiếu nguồn B2 —
    cùng luật tính giờ / duyệt với «Cần ở lại» (Sự cố duyệt sau, loại khác Chờ duyệt → gửi người duyệt)."""
    from app.services.overtime_settings import lead_allowed
    from app.services.staff_task_service import task_subject_ids

    now = now or timezone.now()
    if not _enabled():
        raise ot.OvertimeError('Ghi nhận OT chưa bật (Nhân sự → Cài đặt OT).')
    if not StaffTask.objects.filter(
        source_type=source_type, source_id=source_id, assignee_id__in=task_subject_ids(lead),
        status__in=StaffTask.OPEN_STATUSES,
    ).exists():
        raise ot.OvertimeError('Chỉ người phụ trách việc đang mở mới xin tăng ca.')
    if not lead_allowed(lead):
        raise ot.OvertimeError('Bạn chưa thuộc danh sách người phụ trách được ghi OT (Cài đặt OT).')
    if planned_start is None or planned_end is None:
        raise ot.OvertimeError('Yêu cầu OT phải có giờ bắt đầu và giờ kết thúc dự kiến.')
    if planned_end <= planned_start:
        raise ot.OvertimeError('Giờ kết thúc dự kiến phải sau giờ bắt đầu.')
    if work_date < timezone.localtime(now).date():
        raise ot.OvertimeError('Không xin tăng ca cho ngày đã qua.')
    if not (reason or '').strip():
        raise ot.OvertimeError('Nhập lý do xin tăng ca.')
    return ot.create_ticket(
        lead, source_type=source_type, source_id=source_id, lead=lead, member_ids=member_ids,
        ot_source=OvertimeSession.SOURCE_OVERRUN, work_date=work_date, project_task_id=project_task_id,
        planned_start=planned_start, planned_end=planned_end, reason=reason, now=now,
    )


def planned_for(user, source_type, source_id, day):
    """Phiếu chưa bắt đầu (không bị từ chối) của người phụ trách cho việc hôm đó."""
    from app.services.staff_task_service import task_subject_ids

    return OvertimeSession.objects.filter(
        source_type=source_type, source_id=source_id, work_date=day, status=OvertimeSession.STATUS_PLANNED,
        lead_id__in=task_subject_ids(user),
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED).order_by('id').first()


__all__ = [
    'MODE_SCHEDULED', 'MODE_URGENT', 'STAY_REASONS', 'b2_candidates', 'b2_window', 'can_request',
    'lead_for_source', 'outside_business', 'planned_for', 'queue_urgent_ticket', 'request_ticket',
    'stay_ticket', 'urgent_ticket',
]
