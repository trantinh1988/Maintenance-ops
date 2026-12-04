"""Phiên làm ngoài giờ: người phụ trách mở / đóng cho cả đội, từng người xác nhận, quản lý duyệt.

Luật (người dùng chốt 2026-10-29):
- Giờ bắt đầu / kết thúc = lúc máy chủ nhận ảnh bắt đầu / kết thúc (bắt buộc ảnh, in dấu giờ máy chủ).
  Không ai gõ giờ; chỉ quản lý chỉnh được, bắt buộc lý do, giờ gốc còn trong nhật ký.
- Chỉ mở phiên ngoài giờ hành chính (sau giờ kết thúc HC / trước giờ bắt đầu, ngày nghỉ, ngày lễ).
- Thành viên = người có tên trên lưới phân công của việc hôm đó, còn làm việc, phòng được tính OT
  (cùng luật OTSyncService: phòng Kỹ thuật). Mỗi người chỉ ở một phiên đang mở.
- Người về sớm: «Có người về» ghi giờ về = lúc bấm.
- Đóng phiên → tính phút: OT ngày thường / ngày nghỉ / ngày lễ, phần 22:00–06:00 tách riêng; phút trong
  giờ HC của ngày làm việc (phiên qua đêm sang sáng hôm sau) không tính OT.
- Từng người xác nhận Đúng / Không đúng; sau staff_auto_agree_hours (Cài đặt OT) không phản hồi = Tự đồng ý.
- Phiếu OT (đặc tả OT v1.0, GĐ2): nguồn A / B1 / B2 / B3, trạng thái thực hiện (status: planned → open →
  closed / auto_closed / cancelled), trạng thái duyệt của phiếu (approval), xác nhận của từng người.
  Giờ tính bằng services.ot_calc với bản Cài đặt OT hiệu lực ở ngày bắt đầu (session.policy).
  B2 dưới ngưỡng → hủy phiếu, không hỏi xác nhận. B1 / B3 (+ phải đến công trình khác) → bù tối thiểu gọi ra
  cho cả cụm (các lần gọi cách nhau ≤ khoảng gộp), phần bù ghi ở phiếu cuối cụm.
- Hoàn tất (ghi OvertimeRecord) = phiếu Duyệt trước / Đã duyệt + người đó Đúng / Tự đồng ý + không cờ.
  Còn lại → Quản lý xem lại. KHÔNG tự duyệt sau N ngày: nhắc lại sau review_remind_hours, chuyển người nhận
  cấp trên sau escalate_hours (Cài đặt OT).
- Quên ảnh Xong việc: quá hạn chót (sáng hôm sau) → «Thiếu ảnh Xong việc», không tự tính giờ; quản lý chỉnh giờ.
- Bật / tắt, loại ngày được bắt đầu, người thử và các thông số: services.overtime_settings (Cài đặt OT).
- Đã duyệt → ghi OvertimeRecord (tab Ngoài giờ của Chấm công), manual_override=True để đồng bộ Lịch
  công tác không ghi đè / không xóa. Nhiều phiên cùng người + việc + ngày gộp vào một dòng.

Telegram / giao diện gọi các hàm ở đây; mọi kiểm tra quyền và luật nằm ở đây.
"""
from __future__ import annotations

import logging
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from app.models import (
    LeaveRequest,
    OvertimeRecord,
    OvertimeSession,
    OvertimeSessionEvent,
    OvertimeSessionMember,
    ProjectTask,
    ProjectTaskDailyStaffing,
    PublicHoliday,
    StaffTask,
    User,
    WorkPhoto,
    WorkScheduleSettings,
)
from app.permissions import user_has_module_action
from app.services import ot_calc, ot_policy, overtime_photo
from app.services.overtime_settings import get_ot_settings, lead_allowed, start_block_reason
from app.services.staff_task_service import (
    SOURCE_LABELS,
    StaffTaskError,
    _open_task_for,
    executor_rows,
    linked_staff_user_id,
    task_subject_ids,
)

logger = logging.getLogger(__name__)

NIGHT_START = time(22, 0)
NIGHT_END = time(6, 0)
CANCEL_MINUTES = 30
RECORD_MARK = '[Phiên OT]'

FLAG_DISPUTED = 'disputed'
FLAG_AUTO_CLOSED = 'auto_closed'
FLAG_LONG = 'over_12h'
FLAG_ON_LEAVE = 'on_leave'
FLAG_REUSED_PHOTO = 'reused_photo'
FLAG_SAME_PHOTO = 'same_photo'
FLAG_ADJUSTED = 'adjusted'
FLAG_MISSING_END = 'missing_end'
FLAG_MISSING_START = 'missing_start'
FLAG_SELF_REVIEW = 'self_review'
FLAG_OPEN_END = 'open_end'
FLAG_NO_CONFIRM = 'no_confirm'
FLAG_OFF_PLAN = 'off_plan'
FLAG_REJECTED_STARTED = 'rejected_after_start'
FLAG_RETRO = 'retro'
RETRO_MARK = 'OT ghi sau'
FLAG_LABELS = {
    FLAG_DISPUTED: 'Nhân viên báo không đúng',
    FLAG_AUTO_CLOSED: 'Quên kết thúc — tự đóng',
    FLAG_LONG: 'Phiên quá dài',
    FLAG_ON_LEAVE: 'Trùng ngày nghỉ (đơn nghỉ / bảng công X, vắng)',
    FLAG_REUSED_PHOTO: 'Ảnh giống ảnh phiên OT khác',
    FLAG_SAME_PHOTO: 'Ảnh kết thúc giống ảnh bắt đầu',
    FLAG_ADJUSTED: 'Quản lý đã chỉnh giờ',
    FLAG_MISSING_END: 'Thiếu ảnh Xong việc',
    FLAG_MISSING_START: 'Quên bấm Bắt đầu (không có ảnh)',
    FLAG_SELF_REVIEW: 'Tự lập / tự duyệt phiếu — cần người duyệt khác',
    FLAG_OPEN_END: 'Duyệt trước nhưng không có giờ dự kiến xong — làm dài hơn mức cho phép',
    FLAG_NO_CONFIRM: 'Chưa liên kết Telegram — nhân viên chưa xác nhận giờ',
    FLAG_OFF_PLAN: 'Lệch giờ dự kiến',
    FLAG_REJECTED_STARTED: 'Bị từ chối khi đã bắt đầu',
    FLAG_RETRO: 'OT ghi sau — lập phiếu sau khi đã làm, không có ảnh: xác minh giờ',
}

RECORD_SOURCE = {
    StaffTask.SOURCE_MAINTENANCE: (OvertimeRecord.SourceType.MAINTENANCE, 'PT', 'maintenance'),
    StaffTask.SOURCE_INCIDENT: (OvertimeRecord.SourceType.INCIDENT, 'INC', 'incident'),
    StaffTask.SOURCE_CONSTRUCTION: (OvertimeRecord.SourceType.CONSTRUCTION, 'CW', 'construction'),
    StaffTask.SOURCE_REPAIR: (OvertimeRecord.SourceType.REPAIR, 'SC', 'repair'),
    StaffTask.SOURCE_PROJECT: (OvertimeRecord.SourceType.PROJECT_TASK, 'TASK', 'project'),
}
CLOSED_STATUSES = (OvertimeSession.STATUS_CLOSED, OvertimeSession.STATUS_AUTO_CLOSED)
TRAVEL_SOURCES = (OvertimeSession.SOURCE_TRAVEL_OUT, OvertimeSession.SOURCE_TRAVEL_BACK)
TRAVEL_NONE_REASON = 'Di chuyển trong giờ hành chính — không tính giờ di chuyển'
DONE_APPROVALS = (OvertimeSession.APPROVAL_PRE, OvertimeSession.APPROVAL_APPROVED)
AGREED = (OvertimeSessionMember.CONFIRM_AGREED, OvertimeSessionMember.CONFIRM_AUTO)


class OvertimeError(StaffTaskError):
    pass


def is_travel(session):
    """Phiếu di chuyển (services/ot_travel.py): giờ đi / về công trình, hệ số 1, không phải OT."""
    return getattr(session, 'ot_source', '') in TRAVEL_SOURCES


# ---------------------------------------------------------------- tiện ích

def _local(moment):
    return timezone.localtime(moment).replace(tzinfo=None)


def _aware(naive):
    return timezone.make_aware(naive, timezone.get_current_timezone())


def work_settings():
    """Giờ HC hiện hành. Bản ghi vừa get_or_create còn giữ default dạng chuỗi '08:00:00' → đổi sang time."""
    settings = WorkScheduleSettings.get_singleton()
    for field in ('business_hour_start', 'business_hour_end'):
        value = getattr(settings, field)
        if isinstance(value, str):
            setattr(settings, field, time.fromisoformat(value))
    return settings


def _holidays(start_day, end_day):
    return set(PublicHoliday.objects.filter(date__gte=start_day, date__lte=end_day).values_list('date', flat=True))


def _is_off_day(day, settings):
    if day.weekday() == 6 and settings.sunday_off:
        return True
    return day.weekday() == 5 and settings.saturday_off


def is_outside_business_hours(moment, settings=None, holidays=None):
    settings = settings or work_settings()
    local = _local(moment)
    day = local.date()
    if holidays is None:
        holidays = _holidays(day, day)
    if day in holidays or _is_off_day(day, settings):
        return True
    return local.time() >= settings.business_hour_end or local.time() < settings.business_hour_start


def can_review(user):
    """Quyền duyệt OT: quyền Duyệt OT (ot_review.edit / hr_attendance.edit) VÀ nằm trong danh sách «Người duyệt OT»
    của Cài đặt OT (trống = mọi người có quyền — services/ot_reviewers.py). Hồ sơ nhân viên (nơi liên kết Telegram)
    mượn quyền của tài khoản đăng nhập trỏ tới nó (User.staff_profile)."""
    from app.services import ot_reviewers

    def allowed(person):
        return ot_reviewers.has_review_permission(person) and ot_reviewers.listed(person)

    if allowed(user):
        return True
    accounts = User.objects.filter(staff_profile_id=user.id, status='active', is_terminated=False)
    return any(allowed(account) for account in accounts)


def is_own_member(user, member):
    """Dòng OT của chính người thao tác (tài khoản ↔ hồ sơ). Không ai tự duyệt / chỉnh giờ OT của mình, kể cả admin."""
    return member.user_id in task_subject_ids(user)


OWN_REVIEW_ERROR = 'Không tự duyệt / chỉnh giờ OT của chính mình — cần người duyệt OT khác.'


def ensure_month_open(session):
    """Tháng của phiếu đã chốt OT (services/ot_lock.py) → không đổi gì nữa."""
    from app.services import ot_lock

    if ot_lock.is_day_locked(session.work_date):
        raise OvertimeError(ot_lock.error_for(session.work_date))


def _check_adjust_window(member, started_at, ended_at):
    """Chỉnh giờ: tối đa 24 giờ, bắt đầu trong ngày công hoặc rạng sáng hôm sau, không chồng giờ phiếu OT khác
    của cùng người (không tính phiếu hủy / giờ bị từ chối)."""
    session = member.session
    if ended_at - started_at > timedelta(hours=24):
        raise OvertimeError('Một lượt OT tối đa 24 giờ — kiểm tra lại ngày kết thúc.')
    if _local(started_at).date() not in (session.work_date, session.work_date + timedelta(days=1)):
        raise OvertimeError(f'Giờ bắt đầu phải thuộc ngày công {session.work_date:%d/%m} (hoặc rạng sáng hôm sau).')
    others = (OvertimeSessionMember.objects.filter(user_id=member.user_id, started_at__isnull=False)
              .exclude(pk=member.pk).exclude(session__status=OvertimeSession.STATUS_CANCELLED)
              .exclude(review_status=OvertimeSessionMember.REVIEW_REJECTED)
              .filter(started_at__lt=ended_at).select_related('session'))
    for other in others:
        other_end = other.left_at or other.session.ended_at or timezone.now()
        if other_end > started_at:
            raise OvertimeError(
                f'Trùng giờ với phiếu OT khác của người này: {source_label(other.session)} '
                f'{_local(other.started_at):%d/%m %H:%M} → {_local(other_end):%H:%M}.'
            )


def plan_creator_id(session):
    event = session.events.filter(kind=OvertimeSessionEvent.KIND_PLAN).order_by('at', 'id').first()
    return event.actor_id if event else None


def can_cancel_planned(user, session):
    """Phiếu Chưa bắt đầu: người tạo, người phụ trách hoặc người duyệt OT hủy được (tạo nhầm → hủy rồi tạo lại)."""
    if session.status != OvertimeSession.STATUS_PLANNED:
        return False
    subjects = task_subject_ids(user)
    return session.lead_id in subjects or plan_creator_id(session) in subjects | {user.id} or can_review(user)


def _person_id(user):
    """Tài khoản đăng nhập → hồ sơ nhân viên đã liên kết (OT ghi cho hồ sơ)."""
    return linked_staff_user_id(user) or user.id


def _ot_eligible(user):
    from app.services.hr_services import OTSyncService
    return OTSyncService._is_ot_eligible_department(user.department)


def _event(session, kind, *, actor=None, member=None, at=None, **data):
    OvertimeSessionEvent.objects.create(
        session=session, member=member, actor=actor, kind=kind, at=at or timezone.now(), data=data,
    )


def _add_flag(member, flag):
    if flag not in (member.flags or []):
        member.flags = [*(member.flags or []), flag]


def refresh_leave_flags(members, day):
    """Tính lại cờ «Trùng ngày nghỉ» theo bảng công / đơn nghỉ HIỆN TẠI (ô có thể đổi sau lúc bắt đầu, vd. đánh
    nghỉ bù B). Trả danh sách người đã đổi cờ (chưa save)."""
    members = list(members)
    on_leave = _on_leave_ids([m.user_id for m in members], day) if members else set()
    changed = []
    for member in members:
        flags = list(member.flags or [])
        has = FLAG_ON_LEAVE in flags
        if member.user_id in on_leave and not has:
            member.flags = [*flags, FLAG_ON_LEAVE]
        elif member.user_id not in on_leave and has:
            member.flags = [flag for flag in flags if flag != FLAG_ON_LEAVE]
        else:
            continue
        changed.append(member)
    return changed


def source_label(session_or_task, project_task=None):
    task = session_or_task
    if isinstance(session_or_task, OvertimeSession):
        task = session_or_task.staff_task
        project_task = project_task or session_or_task.project_task
    kind = SOURCE_LABELS.get(getattr(task, 'source_type', ''), 'Việc')
    place = (getattr(task, 'site_name', '') or getattr(task, 'title', '') or '').strip()
    label = f'{kind} — {place}' if place else kind
    if project_task is not None:
        label = f'{label} · {project_task.name}'
    return label


def photo_label(session):
    label = source_label(session)
    if is_travel(session):
        return f'{session.get_ot_source_display()} · {label}'
    return label


# ---------------------------------------------------------------- mở phiên

def _lead_task(user, source_type, source_id):
    task = _open_task_for(user, source_type, source_id)
    if task is None:
        raise OvertimeError('Chỉ người phụ trách việc đang mở mới bắt đầu / kết thúc OT được.')
    return task


def _project_task(source_type, source_id, project_task_id):
    if source_type != StaffTask.SOURCE_PROJECT:
        return None
    task = ProjectTask.objects.filter(pk=project_task_id, project_id=source_id).first() if project_task_id else None
    if task is None:
        raise OvertimeError('Dự án: chọn Công việc để ghi OT.')
    return task


def _grid_user_ids(source_type, source_id, day, project_task=None):
    """Người có tên trên lưới ngày đó + người có ô Tăng ca (ô «chỉ làm OT» không có ca ngày)."""
    from app.services.ot_plan import plan_user_ids

    if project_task is not None:
        ids = set(ProjectTaskDailyStaffing.objects.filter(task=project_task, work_date=day).values_list('user_id', flat=True))
    else:
        ids = {user_id for _key, _day, user_id in executor_rows({source_type: {source_id}}, work_date=day)}
    return ids | plan_user_ids(source_type, source_id, day, project_task.id if project_task else None)


def candidates(user, source_type, source_id, *, project_task_id=None, now=None):
    """Người có thể vào phiên OT hôm nay (lưới phân công + chính người phụ trách). Trả list User."""
    now = now or timezone.now()
    _lead_task(user, source_type, source_id)
    ptask = _project_task(source_type, source_id, project_task_id)
    ids = _grid_user_ids(source_type, source_id, _local(now).date(), ptask)
    ids.add(_person_id(user))
    people = User.objects.filter(pk__in=ids, status='active', is_terminated=False).order_by('full_name', 'id')
    return [person for person in people if _ot_eligible(person)]


def _on_leave_ids(user_ids, day):
    """Người nghỉ cả ngày hôm đó: đơn nghỉ đã duyệt, hoặc ô bảng công X (nghỉ phép) / vắng — ghi OT vẫn được nhưng
    gắn cờ để quản lý xem lại. Nghỉ bù B / BS / BC KHÔNG tính (2026-11-11): đó chỉ là nghỉ giờ hành chính đổi từ OT
    hôm trước, tối hôm đó làm OT vẫn tính OT bình thường."""
    from app.models import Timesheet

    on_leave = set(LeaveRequest.objects.filter(
        employee_id__in=user_ids, status=LeaveRequest.Status.APPROVED,
        start_date__lte=day, end_date__gte=day,
    ).values_list('employee_id', flat=True))
    on_leave |= set(Timesheet.objects.filter(
        employee_id__in=user_ids, year=day.year, month=day.month, day=day.day,
        status__in=['LEAVE', 'ABSENT'],
    ).values_list('employee_id', flat=True))
    return on_leave


def default_approval(source_type, ot_source):
    """Trạng thái duyệt ban đầu theo nguồn (đặc tả mục 5): A / B3 duyệt trước; B1 và B2 Sự cố duyệt sau;
    B2 loại khác chờ duyệt."""
    if ot_source in (OvertimeSession.SOURCE_PLANNED, OvertimeSession.SOURCE_REQUESTED):
        return OvertimeSession.APPROVAL_PRE
    if ot_source in TRAVEL_SOURCES:
        return OvertimeSession.APPROVAL_POST  # đi ngay, duyệt sau (người dùng chốt 2026-11-19)
    if ot_source == OvertimeSession.SOURCE_URGENT or source_type == StaffTask.SOURCE_INCIDENT:
        return OvertimeSession.APPROVAL_POST
    return OvertimeSession.APPROVAL_PENDING


def early_start_at(ticket):
    """Phiếu có giờ dự kiến chỉ bắt đầu được từ giờ dự kiến − dung sai (Cài đặt OT). None = không giới hạn."""
    if not ticket.planned_start:
        return None
    tolerance = ot_policy.policy_for(ticket.work_date).planned_tolerance_minutes
    return ticket.planned_start - timedelta(minutes=tolerance)


def business_block_until(now):
    """Đang trong giờ hành chính của ngày làm việc (từ đầu ca sáng tới hết ca chiều) → giờ hết hành chính; không thì None.
    OT chỉ bắt đầu được ngoài giờ hành chính (đặc tả 9.1: trong giờ hành chính không tính OT)."""
    local = _local(now)
    day = local.date()
    policy = ot_policy.policy_for(day)
    if ot_calc.day_type(day, policy, ot_policy.holidays_between(day, day)) != ot_calc.NORMAL:
        return None
    windows = ot_calc.business_windows(day, policy)
    if not windows:
        return None
    minutes = local.hour * 60 + local.minute
    if windows[0][0] <= minutes < windows[-1][1]:
        end = windows[-1][1]
        return _aware(datetime.combine(day, time(end // 60, end % 60)))
    return None


def earliest_start(ticket, now):
    """Mốc sớm nhất bắt đầu được phiếu lúc `now`: hết giờ hành chính và không sớm hơn giờ dự kiến − dung sai."""
    marks = [mark for mark in (early_start_at(ticket), business_block_until(now)) if mark is not None]
    return max(marks) if marks else None


def start_block_for_ticket(ticket, now):
    """Phiếu chờ duyệt chỉ được bắt đầu khi đã duyệt hoặc chờ quá pending_start_after_minutes;
    không bắt đầu trong giờ hành chính, không sớm hơn giờ dự kiến − dung sai."""
    if ticket.approval == OvertimeSession.APPROVAL_REJECTED:
        return 'Quản lý đã từ chối phiếu OT này.'
    if is_travel(ticket):
        # Khởi hành lúc nào cũng được (kể cả trong giờ hành chính — phần đó không tính); lệch giờ dự kiến = cờ off_plan
        return ''
    earliest = earliest_start(ticket, now)
    if earliest is not None and now < earliest:
        if earliest == early_start_at(ticket):
            return (f'Tăng ca dự kiến bắt đầu {_local(ticket.planned_start):%H:%M} — '
                    f'bắt đầu được từ {_local(earliest):%H:%M}.')
        return f'Đang trong giờ hành chính (đến {_local(earliest):%H:%M}) — OT bắt đầu được từ {_local(earliest):%H:%M}.'
    if ticket.approval == OvertimeSession.APPROVAL_PENDING:
        wait = ot_policy.policy_for(_local(now).date()).pending_start_after_minutes
        if now - ticket.created_at < timedelta(minutes=wait):
            return f'Phiếu đang chờ quản lý duyệt (sau {wait} phút không trả lời thì được bắt đầu).'
    return ''


def open_session(user, *, source_type, source_id, member_ids, photo, project_task_id=None,
                 channel=OvertimeSession.CHANNEL_TELEGRAM, now=None, ticket_id=None,
                 ot_source=OvertimeSession.SOURCE_OVERRUN, reason=''):
    """Bắt đầu OT khi đã có ảnh. Giờ bắt đầu = now (lúc máy chủ nhận ảnh).

    ticket_id: bắt đầu một phiếu đã tạo trước (A / B1 / B3 / B2 đã xin). Không có: phiếu tự phát nguồn ot_source.
    """
    now = now or timezone.now()
    if ticket_id:
        return _start_ticket(user, ticket_id, photo=photo, channel=channel, now=now)
    planned = _planned_ticket(user, source_type, source_id, project_task_id, _local(now).date())
    if planned is not None:
        # Đã có phiếu tạo sẵn (B1 / B2 / B3 / lưới): bắt đầu đúng phiếu đó với những người vừa chọn.
        _set_ticket_members(user, planned, member_ids, now)
        return _start_ticket(user, planned.id, photo=photo, channel=channel, now=now)
    blocked = start_block_reason(now)
    if blocked:
        raise OvertimeError(blocked)
    if not lead_allowed(user):
        raise OvertimeError('Bạn chưa thuộc danh sách người phụ trách được ghi OT (Cài đặt OT).')
    task = _lead_task(user, source_type, source_id)
    ptask = _project_task(source_type, source_id, project_task_id)
    allowed = {person.id: person for person in candidates(user, source_type, source_id,
                                                         project_task_id=project_task_id, now=now)}
    picked = [int(pk) for pk in dict.fromkeys(member_ids or [])]
    if not picked:
        raise OvertimeError('Chọn ít nhất một người làm OT.')
    outside = [pk for pk in picked if pk not in allowed]
    if outside:
        raise OvertimeError('Có người không có tên trên lưới phân công hôm nay hoặc không được tính OT.')
    day = _local(now).date()

    with transaction.atomic():
        busy = (
            OvertimeSessionMember.objects.select_for_update()
            .filter(user_id__in=picked, session__status=OvertimeSession.STATUS_OPEN, left_at__isnull=True)
            .select_related('user', 'session')
        )
        if busy:
            names = ', '.join(sorted({m.user.full_name or m.user.username for m in busy}))
            raise OvertimeError(f'Đang trong phiên OT khác: {names}.')
        if OvertimeSession.objects.filter(
            source_type=source_type, source_id=source_id, project_task=ptask, status=OvertimeSession.STATUS_OPEN,
        ).exists():
            raise OvertimeError('Việc này đang có phiên OT mở, bấm Kết thúc trước.')

        label = source_label(task, ptask)
        saved, phash = overtime_photo.save_ot_photo(
            user, source_type=source_type, source_id=source_id, staff_task=task, work_date=day,
            phase=WorkPhoto.PHASE_OT_START, uploaded=photo, label=label, at=now,
        )
        session = OvertimeSession.objects.create(
            source_type=source_type, source_id=source_id, staff_task=task, project_task=ptask,
            lead=user, work_date=day, started_at=now, start_photo=saved, start_photo_hash=phash,
            channel=channel, last_activity_at=now, ot_source=ot_source, reason=(reason or '')[:500],
            approval=default_approval(source_type, ot_source),
        )
        reused = overtime_photo.find_similar_session(phash, exclude_session_id=session.id)
        on_leave = _on_leave_ids(picked, day)
        for pk in picked:
            member = OvertimeSessionMember(session=session, user_id=pk, started_at=now)
            if reused is not None:
                _add_flag(member, FLAG_REUSED_PHOTO)
            if pk in on_leave:
                _add_flag(member, FLAG_ON_LEAVE)
            member.save()
        _event(session, OvertimeSessionEvent.KIND_OPEN, actor=user, at=now, members=picked,
               reused_session=reused.id if reused else None)
    return session


def _planned_ticket(user, source_type, source_id, project_task_id, day):
    return OvertimeSession.objects.filter(
        source_type=source_type, source_id=source_id, project_task_id=project_task_id, work_date=day,
        status=OvertimeSession.STATUS_PLANNED, lead_id__in=task_subject_ids(user),
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED).exclude(ot_source__in=TRAVEL_SOURCES).order_by('id').first()


def _set_ticket_members(user, ticket, member_ids, now):
    picked = [int(pk) for pk in dict.fromkeys(member_ids or [])]
    if not picked:
        return
    allowed = {person.id for person in candidates(user, ticket.source_type, ticket.source_id,
                                                  project_task_id=ticket.project_task_id, now=now)}
    if any(pk not in allowed for pk in picked):
        raise OvertimeError('Có người không có tên trên lưới phân công hôm nay hoặc không được tính OT.')
    with transaction.atomic():
        ticket.members.exclude(user_id__in=picked).delete()
        have = set(ticket.members.values_list('user_id', flat=True))
        for pk in picked:
            if pk not in have:
                OvertimeSessionMember.objects.create(session=ticket, user_id=pk)


def create_ticket(actor, *, source_type, source_id, lead, member_ids, ot_source, work_date,
                  project_task_id=None, planned_start=None, planned_end=None, reason='', must_travel=False,
                  approval=None, now=None):
    """Phiếu OT chưa bắt đầu (A trên lưới, B1 Xử lý ngay, B2 «Cần ở lại», B3 quản lý yêu cầu).

    Thành viên = người có tên trên lưới ngày đó (+ người phụ trách), phòng được tính OT. Một người không có
    hai phiếu chưa xong trùng giờ dự kiến.
    """
    now = now or timezone.now()
    ptask = _project_task(source_type, source_id, project_task_id)
    allowed = _grid_user_ids(source_type, source_id, work_date, ptask) | {_person_id(lead)}
    picked = [int(pk) for pk in dict.fromkeys(member_ids or [])] or [_person_id(lead)]
    people = {p.id: p for p in User.objects.filter(pk__in=picked, status='active', is_terminated=False)}
    if any(pk not in allowed or pk not in people or not _ot_eligible(people[pk]) for pk in picked):
        raise OvertimeError('Có người không có tên trên lưới phân công ngày đó hoặc không được tính OT.')
    if planned_start and planned_end and planned_end <= planned_start:
        raise OvertimeError('Giờ dự kiến xong phải sau giờ bắt đầu.')
    _check_planned_overlap(picked, work_date, planned_start, planned_end)
    task = StaffTask.objects.filter(
        source_type=source_type, source_id=source_id, assignee_id__in=task_subject_ids(lead),
    ).order_by('-id').first()
    with transaction.atomic():
        ticket = OvertimeSession.objects.create(
            source_type=source_type, source_id=source_id, staff_task=task, project_task=ptask, lead=lead,
            work_date=work_date, status=OvertimeSession.STATUS_PLANNED, ot_source=ot_source,
            approval=approval or default_approval(source_type, ot_source),
            planned_start=planned_start, planned_end=planned_end, reason=(reason or '')[:500],
            must_travel=bool(must_travel), last_activity_at=now,
        )
        for pk in picked:
            OvertimeSessionMember.objects.create(session=ticket, user_id=pk)
        _event(ticket, OvertimeSessionEvent.KIND_PLAN, actor=actor, at=now, members=picked, source=ot_source,
               planned_start=_local(planned_start).isoformat() if planned_start else None)
    return ticket


def _check_planned_overlap(user_ids, day, start, end, exclude_id=None):
    """Không chồng giờ: người đã có phiếu chưa xong cùng ngày mà khung dự kiến giao nhau (hoặc đang OT)."""
    busy = OvertimeSessionMember.objects.filter(
        user_id__in=user_ids, session__work_date=day,
        session__status__in=(OvertimeSession.STATUS_PLANNED, OvertimeSession.STATUS_OPEN),
    ).exclude(session__approval=OvertimeSession.APPROVAL_REJECTED).exclude(session_id=exclude_id).select_related('session', 'user')
    for member in busy:
        other = member.session
        if other.status == OvertimeSession.STATUS_OPEN and member.left_at is None:
            raise OvertimeError(f'{member.user.full_name or member.user.username} đang trong phiên OT khác.')
        if not (start and other.planned_start):
            continue
        a_end = end or start + timedelta(hours=4)
        b_end = other.planned_end or other.planned_start + timedelta(hours=4)
        if start < b_end and other.planned_start < a_end:
            window = f'{_local(other.planned_start):%H:%M}' + (f' → {_local(other.planned_end):%H:%M}' if other.planned_end else '')
            raise OvertimeError(
                f'{member.user.full_name or member.user.username} đã có phiếu OT trùng giờ: '
                f'{other.get_ot_source_display()} — {source_label(other)}, {other.work_date:%d/%m} {window}. '
                'Hủy phiếu đó (chi tiết việc → Ngoài giờ → Hủy phiếu) hoặc chọn giờ khác.'
            )


def _start_ticket(user, ticket_id, *, photo, channel, now):
    with transaction.atomic():
        ticket = OvertimeSession.objects.select_for_update().filter(pk=ticket_id).first()
        if ticket is None or ticket.lead_id not in task_subject_ids(user):
            raise OvertimeError('Không tìm thấy phiếu OT của bạn.')
        if ticket.status != OvertimeSession.STATUS_PLANNED:
            raise OvertimeError('Phiếu OT đã bắt đầu hoặc đã kết thúc.')
        blocked = start_block_for_ticket(ticket, now)
        if blocked:
            raise OvertimeError(blocked)
        members = list(ticket.members.select_for_update())
        busy = OvertimeSessionMember.objects.filter(
            user_id__in=[m.user_id for m in members], session__status=OvertimeSession.STATUS_OPEN, left_at__isnull=True,
        ).exclude(session=ticket).select_related('user')
        if busy:
            names = ', '.join(sorted({m.user.full_name or m.user.username for m in busy}))
            raise OvertimeError(f'Đang trong phiên OT khác: {names}.')
        saved, phash = overtime_photo.save_ot_photo(
            user, source_type=ticket.source_type, source_id=ticket.source_id, staff_task=ticket.staff_task,
            work_date=ticket.work_date, phase=WorkPhoto.PHASE_OT_START, uploaded=photo,
            label=photo_label(ticket), at=now,
        )
        ticket.status = OvertimeSession.STATUS_OPEN
        ticket.started_at = now
        ticket.start_photo = saved
        ticket.start_photo_hash = phash
        ticket.channel = channel
        ticket.last_activity_at = now
        ticket.save()
        on_leave = _on_leave_ids([m.user_id for m in members], ticket.work_date)
        for member in members:
            member.started_at = now
            if member.user_id in on_leave:
                _add_flag(member, FLAG_ON_LEAVE)
            member.save()
        _event(ticket, OvertimeSessionEvent.KIND_OPEN, actor=user, at=now, members=[m.user_id for m in members])
    return ticket


# ---------------------------------------------------------------- trong phiên

def _lead_session(user, session_id, *, lock=True):
    qs = OvertimeSession.objects.select_for_update() if lock else OvertimeSession.objects
    session = qs.filter(pk=session_id).first()
    if session is None or session.lead_id not in task_subject_ids(user):
        raise OvertimeError('Không tìm thấy phiên OT của bạn.')
    return session


def touch(session_id, now=None):
    """Có ảnh / ghi chú trong phiên → cập nhật mốc hoạt động cuối (dùng khi tự đóng)."""
    OvertimeSession.objects.filter(pk=session_id, status=OvertimeSession.STATUS_OPEN).update(
        last_activity_at=now or timezone.now(),
    )


def touch_source(source_type, source_id, now=None):
    """Ảnh / ghi chú mới của phiếu (web hoặc Telegram) → phiên OT đang mở của phiếu đó còn hoạt động."""
    OvertimeSession.objects.filter(
        source_type=source_type, source_id=source_id, status=OvertimeSession.STATUS_OPEN,
    ).update(last_activity_at=now or timezone.now())


def member_leave(user, session_id, member_user_id, now=None):
    """«Có người về»: giờ về của người đó = lúc bấm."""
    now = now or timezone.now()
    with transaction.atomic():
        session = _lead_session(user, session_id)
        if session.status != OvertimeSession.STATUS_OPEN:
            raise OvertimeError('Phiên OT đã kết thúc.')
        member = session.members.select_for_update().filter(user_id=member_user_id).first()
        if member is None:
            raise OvertimeError('Người này không có trong phiên OT.')
        if member.left_at is not None:
            raise OvertimeError('Người này đã về trước đó.')
        if session.members.filter(left_at__isnull=True).exclude(pk=member.pk).count() == 0:
            raise OvertimeError('Người cuối cùng: bấm Kết thúc OT (kèm ảnh) thay vì Có người về.')
        member.left_at = now
        member.save(update_fields=['left_at', 'updated_at'])
        session.last_activity_at = now
        session.save(update_fields=['last_activity_at', 'updated_at'])
        _event(session, OvertimeSessionEvent.KIND_MEMBER_LEFT, actor=user, member=member, at=now)
    return member


def join_candidates(session):
    """Người vào giữa phiên được: có tên trên lưới ngày công (hoặc ô Tăng ca) + người phụ trách, còn làm việc,
    phòng được tính OT, chưa có trong phiên."""
    ids = _grid_user_ids(session.source_type, session.source_id, session.work_date, session.project_task)
    ids.add(_person_id(session.lead))
    ids -= set(session.members.values_list('user_id', flat=True))
    people = User.objects.filter(pk__in=ids, status='active', is_terminated=False).order_by('full_name', 'id')
    return [person for person in people if _ot_eligible(person)]


def member_join(user, session_id, member_user_id, now=None):
    """«Có người đến»: người vào giữa phiên, giờ vào = lúc bấm (không lấy giờ bắt đầu của cả phiếu)."""
    now = now or timezone.now()
    with transaction.atomic():
        session = _lead_session(user, session_id)
        if session.status != OvertimeSession.STATUS_OPEN:
            raise OvertimeError('Phiên OT đã kết thúc.')
        if session.members.filter(user_id=member_user_id).exists():
            raise OvertimeError('Người này đã có trong phiên OT.')
        allowed = {person.id: person for person in join_candidates(session)}
        if member_user_id not in allowed:
            raise OvertimeError('Người này không có tên trên lưới phân công ngày đó hoặc không được tính OT.')
        busy = OvertimeSessionMember.objects.filter(
            user_id=member_user_id, session__status=OvertimeSession.STATUS_OPEN, left_at__isnull=True,
        ).exists()
        if busy:
            raise OvertimeError(f'{allowed[member_user_id].full_name} đang trong phiên OT khác.')
        member = OvertimeSessionMember(session=session, user_id=member_user_id, started_at=now)
        if member_user_id in _on_leave_ids([member_user_id], session.work_date):
            _add_flag(member, FLAG_ON_LEAVE)
        member.save()
        session.last_activity_at = now
        session.save(update_fields=['last_activity_at', 'updated_at'])
        _event(session, OvertimeSessionEvent.KIND_MEMBER_JOIN, actor=user, member=member, at=now)
    return member


def close_session(user, session_id, *, photo, now=None):
    """Kết thúc khi có ảnh kết thúc. Giờ kết thúc = now."""
    now = now or timezone.now()
    with transaction.atomic():
        session = _lead_session(user, session_id)
        if session.status != OvertimeSession.STATUS_OPEN:
            raise OvertimeError('Phiên OT đã kết thúc.')
        saved, phash = overtime_photo.save_ot_photo(
            user, source_type=session.source_type, source_id=session.source_id,
            staff_task=session.staff_task, work_date=session.work_date,
            phase=WorkPhoto.PHASE_OT_END, uploaded=photo, label=photo_label(session), at=now,
        )
        session.end_photo = saved
        session.end_photo_hash = phash
        session.ended_at = now
        session.last_activity_at = now
        session.status = OvertimeSession.STATUS_CLOSED
        session.closed_by = user
        session.policy = _saved_policy(session)
        session.save()
        reason = ''
        if _no_overtime_minutes(session):
            reason = TRAVEL_NONE_REASON if is_travel(session) else NO_OT_REASON
        elif _below_b2_threshold(session):
            reason = 'Dưới ngưỡng tối thiểu (làm ngoài giờ)'
        if reason:
            # Đặc tả 13.1: không giữ phiếu 0 giờ và không hỏi xác nhận phiếu đó
            session.status = OvertimeSession.STATUS_CANCELLED
            session.cancel_reason = reason
            session.save(update_fields=['status', 'cancel_reason', 'updated_at'])
            _event(session, OvertimeSessionEvent.KIND_CANCEL, actor=user, at=now, reason=session.cancel_reason)
            return session
        flags = _plan_flags(session)
        if overtime_photo.find_similar_session(phash, exclude_session_id=session.id) is not None:
            flags.append(FLAG_REUSED_PHOTO)
        if overtime_photo._usable(phash) and overtime_photo._usable(session.start_photo_hash) and \
                overtime_photo.hash_distance(phash, session.start_photo_hash) <= overtime_photo.MAX_DISTANCE:
            flags.append(FLAG_SAME_PHOTO)
        _finish_members(session, flags)
        _event(session, OvertimeSessionEvent.KIND_CLOSE, actor=user, at=now)
    return session


def cancel_session(user, session_id, *, reason, now=None):
    """Hủy phiên bấm nhầm: người phụ trách trong CANCEL_MINUTES phút đầu, quản lý bất kỳ lúc nào."""
    now = now or timezone.now()
    reason = (reason or '').strip()
    if not reason:
        raise OvertimeError('Nhập lý do hủy.')
    with transaction.atomic():
        session = OvertimeSession.objects.select_for_update().filter(pk=session_id).first()
        if session is None:
            raise OvertimeError('Không tìm thấy phiên OT.')
        ensure_month_open(session)
        if session.status == OvertimeSession.STATUS_PLANNED:
            return _cancel_planned(user, session, reason, now)
        manager = can_review(user)
        if not manager:
            if session.lead_id not in task_subject_ids(user):
                raise OvertimeError('Không tìm thấy phiên OT của bạn.')
            if session.status != OvertimeSession.STATUS_OPEN or now - session.started_at > timedelta(minutes=CANCEL_MINUTES):
                raise OvertimeError(f'Chỉ hủy được trong {CANCEL_MINUTES} phút đầu khi phiên còn mở; sau đó báo quản lý.')
        if session.status == OvertimeSession.STATUS_CANCELLED:
            return session
        session.status = OvertimeSession.STATUS_CANCELLED
        session.ended_at = session.ended_at or now
        session.cancel_reason = reason[:120]
        session.save(update_fields=['status', 'ended_at', 'cancel_reason', 'updated_at'])
        members = list(session.members.all())
        for member in members:
            _sync_record(member)
        # Phiếu gọi ra bị hủy → phần bù tối thiểu của cụm chuyển về lần gọi khác (nếu còn)
        if _callout_applies(session):
            for user_id in {member.user_id for member in members}:
                _apply_callout_clusters(user_id)
        _event(session, OvertimeSessionEvent.KIND_CANCEL, actor=user, at=now, reason=reason)
    return session


def prune_planned_members(kind, source_id, actor=None, now=None, reason=''):
    """Sau khi lưu lưới phân công: người không còn trên lưới ngày đó (và không có ô Tăng ca) bị bỏ khỏi phiếu OT
    Chưa bắt đầu của việc; phiếu không còn ai → hủy. Báo Telegram người liên quan. kind/source_id như queue_staffing_delta
    (dự án: source_id = id Công việc)."""
    now = now or timezone.now()
    tickets = OvertimeSession.objects.filter(status=OvertimeSession.STATUS_PLANNED, work_date__gte=_local(now).date())
    if kind == StaffTask.SOURCE_PROJECT:
        ptask = ProjectTask.objects.filter(pk=source_id).only('id', 'project_id').first()
        if ptask is None:
            return []
        tickets = tickets.filter(source_type=kind, source_id=ptask.project_id, project_task=ptask)
    else:
        tickets = tickets.filter(source_type=kind, source_id=source_id)
    changed = []
    for ticket in tickets.select_related('project_task'):
        # Cùng luật với create_ticket: người phụ trách luôn được vào phiếu dù không có ca ngày đó
        allowed = _grid_user_ids(ticket.source_type, ticket.source_id, ticket.work_date, ticket.project_task)             | {_person_id(ticket.lead)}
        gone = list(ticket.members.exclude(user_id__in=allowed).values_list('user_id', flat=True))
        if not gone:
            continue
        ticket.members.filter(user_id__in=gone).delete()
        if ticket.members.exists():
            _event(ticket, OvertimeSessionEvent.KIND_REPLAN, actor=actor, at=now, removed=gone,
                   reason='Rút khỏi lưới phân công' + (f': {reason}' if reason else ''))
            changed.append((ticket.id, 'change'))
        else:
            ticket.status = OvertimeSession.STATUS_CANCELLED
            ticket.cancel_reason = ('không còn ai trên lưới phân công' + (f' — {reason}' if reason else ''))[:120]
            ticket.save(update_fields=['status', 'cancel_reason', 'updated_at'])
            _event(ticket, OvertimeSessionEvent.KIND_CANCEL, actor=actor, at=now, reason=ticket.cancel_reason)
            changed.append((ticket.id, 'cancel'))
    if changed:
        def _notify():
            from app.services import telegram_overtime
            for ticket_id, change in changed:
                try:
                    telegram_overtime.notify_plan_change(ticket_id, change)
                except Exception:
                    logger.warning('notify pruned ticket failed', exc_info=True)

        transaction.on_commit(_notify)
    return changed


def _cancel_planned(user, session, reason, now):
    if not can_cancel_planned(user, session):
        raise OvertimeError('Chỉ người tạo, người phụ trách hoặc người duyệt OT hủy được phiếu này.')
    from app.models import OvertimePlanCell

    session.status = OvertimeSession.STATUS_CANCELLED
    session.cancel_reason = reason[:120]
    session.save(update_fields=['status', 'cancel_reason', 'updated_at'])
    # Phiếu A: bỏ luôn ô Tăng ca trên lưới (không thì lưu lưới lần sau lại tạo phiếu mới)
    OvertimePlanCell.objects.filter(ticket=session).delete()
    _event(session, OvertimeSessionEvent.KIND_CANCEL, actor=user, at=now, reason=reason)

    def _notify():
        from app.services import telegram_overtime
        try:
            telegram_overtime.notify_plan_change(session.id, 'cancel')
        except Exception:
            logger.warning('notify cancelled ticket failed', exc_info=True)

    transaction.on_commit(_notify)
    return session


# ---------------------------------------------------------------- tính giờ

def _policy_of(session):
    """Bản Cài đặt OT dùng để tính: bản đã lưu trên phiếu, không có thì bản hiệu lực ở ngày bắt đầu."""
    if session.policy_id:
        # Không dùng session.policy: nạp FK lấy mọi cột, cột chưa migrate (0197) làm worker lỗi
        return ot_policy.policy_by_id(session.policy_id)
    start = session.started_at or session.planned_start
    return ot_policy.policy_for(_local(start).date() if start else session.work_date)


def _saved_policy(session):
    policy = ot_policy.policy_for(_local(session.started_at).date())
    return policy if policy.pk else None


NO_OT_REASON = 'Không có phút nào ngoài giờ hành chính'


def _no_overtime_minutes(session):
    """Cả phiếu nằm trong giờ hành chính / nghỉ trưa → 0 phút OT (mọi nguồn)."""
    if not (session.started_at and session.ended_at):
        return False
    policy = _policy_of(session)
    holidays = ot_policy.holidays_between(_local(session.started_at).date(), _local(session.ended_at).date())
    split = ot_calc.travel_split if is_travel(session) else ot_calc.split_minutes
    return split(session.started_at, session.ended_at, policy, holidays).total <= 0


def _below_b2_threshold(session):
    if session.ot_source != OvertimeSession.SOURCE_OVERRUN or not (session.started_at and session.ended_at):
        return False
    policy = _policy_of(session)
    holidays = ot_policy.holidays_between(_local(session.started_at).date(), _local(session.ended_at).date())
    return ot_calc.split_minutes(session.started_at, session.ended_at, policy, holidays).total < policy.b2_threshold_minutes


def _plan_flags(session):
    """Giờ thực tế lệch giờ dự kiến quá dung sai → gắn cờ (không chặn)."""
    policy = _policy_of(session)
    tolerance = timedelta(minutes=policy.planned_tolerance_minutes)
    pairs = ((session.planned_start, session.started_at), (session.planned_end, session.ended_at))
    flags = []
    if any(plan and actual and abs(actual - plan) > tolerance for plan, actual in pairs):
        flags.append(FLAG_OFF_PLAN)
    # Duyệt trước mà không có giờ dự kiến xong: không có mốc so → làm quá trần (Cài đặt OT) thì quản lý xem lại
    cap = ot_policy.field_value(policy, 'open_end_flag_minutes')
    if cap and session.approval in DONE_APPROVALS and not session.planned_end and session.started_at \
            and session.ended_at and session.ended_at - session.started_at > timedelta(minutes=cap):
        flags.append(FLAG_OPEN_END)
    return flags


def shift_break(split, policy):
    """Trừ nghỉ giữa ca (Cài đặt OT → Cách tính giờ OT): lượt OT ngày thường (gồm làm đêm) đủ «làm từ» phút thì trừ
    «phút nghỉ» ngày thường; phần ngày nghỉ / lễ tương tự với thông số riêng (cộng thêm nghỉ trưa đã trừ sẵn).
    Phút đêm giảm theo cùng tỉ lệ. Thông số 0 = không trừ."""
    before = split.total
    taken = 0
    minutes = ot_policy.field_value(policy, 'weekday_break_minutes')
    if minutes and split.normal and split.normal >= ot_policy.field_value(policy, 'weekday_break_after_minutes'):
        cut = min(minutes, split.normal)
        split.normal -= cut
        taken += cut
    minutes = ot_policy.field_value(policy, 'offday_break_minutes')
    off = split.rest + split.holiday
    if minutes and off and off >= ot_policy.field_value(policy, 'offday_break_after_minutes'):
        cut = min(minutes, off)
        for name in sorted(('rest', 'holiday'), key=lambda n: -getattr(split, n)):
            take = min(cut, getattr(split, name))
            setattr(split, name, getattr(split, name) - take)
            cut -= take
            taken += take
    if taken and before:
        split.night = max(0, min(split.total, split.night - round(taken * split.night / before)))
    return split


def compute_member(member, settings=None, *, rounding=True):
    """Phút OT một người theo ot_calc. Phần bù tối thiểu gọi ra tính theo cụm (_apply_callout_clusters);
    làm tròn xuống áp sau ngưỡng và mức tối thiểu (rounding=False khi cụm còn cộng phần bù)."""
    session = member.session
    end = member.left_at or session.ended_at
    if not member.started_at or not end:
        return member
    policy = _policy_of(session)
    holidays = ot_policy.holidays_between(_local(member.started_at).date(), _local(end).date())
    if is_travel(session):
        # Di chuyển: chỉ phần ngoài giờ hành chính, không nghỉ giữa ca, không phút đêm (hệ số 1 mọi loại ngày)
        split = ot_calc.travel_split(member.started_at, end, policy, holidays)
    else:
        split = shift_break(ot_calc.split_minutes(member.started_at, end, policy, holidays), policy)
    member.gross_minutes = max(0, int((end - member.started_at).total_seconds() // 60))
    member.break_minutes = max(0, member.gross_minutes - split.total)
    member.ot_weekday_minutes = split.normal
    member.ot_rest_day_minutes = split.rest
    member.ot_holiday_minutes = split.holiday
    member.night_minutes = split.night
    member.bonus_minutes = 0
    if rounding:
        _round_member(member, policy)
    if member.gross_minutes > get_ot_settings().long_session_hours * 60:
        _add_flag(member, FLAG_LONG)
    return member


def _trim_member(member, excess):
    """Bớt `excess` phút ở loại nhiều phút nhất trước, phần bù sau cùng (làm tròn xuống tổng cụm)."""
    for name in sorted(('ot_weekday_minutes', 'ot_rest_day_minutes', 'ot_holiday_minutes'), key=lambda n: -getattr(member, n)):
        take = min(excess, getattr(member, name))
        setattr(member, name, getattr(member, name) - take)
        excess -= take
    if excess:
        member.bonus_minutes -= min(excess, member.bonus_minutes)
    member.night_minutes = min(member.night_minutes, member.actual_minutes)
    return member


def _round_member(member, policy):
    """Làm tròn xuống tổng (thực tế + bù) theo bước của Cài đặt OT — cùng luật ot_calc._round_down."""
    result = ot_calc.Result(normal=member.ot_weekday_minutes, rest=member.ot_rest_day_minutes,
                            holiday=member.ot_holiday_minutes, night=member.night_minutes, bonus=member.bonus_minutes)
    ot_calc._round_down(result, policy.rounding_minutes)
    member.ot_weekday_minutes, member.ot_rest_day_minutes = result.normal, result.rest
    member.ot_holiday_minutes, member.night_minutes, member.bonus_minutes = result.holiday, result.night, result.bonus
    return member


def _callout_applies(session):
    return ot_calc.applies_callout_minimum(session.ot_source, session.must_travel)


def _apply_callout_clusters(user_id):
    """Mức tối thiểu gọi ra theo cụm của một người: các lần gọi (B1 / B3 phải đến công trình khác) bắt đầu
    trong khoảng gộp sau khi lần trước kết thúc là một cụm; phần bù ghi ở lần cuối cụm.
    Giờ bị từ chối không vào cụm (không thì phần bù có thể nằm ở dòng bị từ chối và mất luôn)."""
    members = sorted(
        (m for m in OvertimeSessionMember.objects.filter(
            user_id=user_id, session__status__in=CLOSED_STATUSES,
            session__ot_source__in=(OvertimeSession.SOURCE_URGENT, OvertimeSession.SOURCE_REQUESTED),
        ).exclude(review_status=OvertimeSessionMember.REVIEW_REJECTED)
         .select_related('session')
         # Phiếu tự đóng (thiếu ảnh) chỉ vào cụm khi quản lý đã ghi giờ (có giờ về)
         if _callout_applies(m.session) and m.started_at
         and (m.session.status == OvertimeSession.STATUS_CLOSED or m.left_at)),
        key=lambda m: m.started_at,
    )
    clusters, current, last_end = [], [], None
    for member in members:
        end = member.left_at or member.session.ended_at
        merge = timedelta(minutes=_policy_of(member.session).callout_merge_minutes)
        if current and last_end and member.started_at - last_end <= merge:
            current.append(member)
        else:
            if current:
                clusters.append(current)
            current = [member]
        last_end = end
    if current:
        clusters.append(current)
    changed = []
    fields = ['ot_weekday_minutes', 'ot_rest_day_minutes', 'ot_holiday_minutes', 'night_minutes', 'bonus_minutes']
    from app.services import ot_lock

    for cluster in clusters:
        if any(ot_lock.is_day_locked(m.session.work_date) for m in cluster):
            continue  # cụm có lượt thuộc tháng đã chốt: giữ nguyên số đã chốt
        policy = _policy_of(cluster[0].session)
        before = {m.pk: tuple(getattr(m, f) for f in fields) for m in cluster}
        for member in cluster:
            compute_member(member, rounding=False)
        bonus = ot_calc.cluster_bonus([m.actual_minutes for m in cluster], policy.callout_minimum_minutes)
        last = cluster[-1]
        last.bonus_minutes = bonus
        step = int(policy.rounding_minutes or 0)
        if step:
            excess = (sum(m.actual_minutes for m in cluster) + bonus) % step
            _trim_member(last, excess)
        for member in cluster:
            if tuple(getattr(member, f) for f in fields) != before[member.pk]:
                member.save(update_fields=fields + ['updated_at'])
                changed.append(member)
    for member in changed:
        if member.review_status in APPROVED:
            _sync_record(member)
    return changed


def _finish_members(session, flags):
    members = list(session.members.select_for_update())
    refresh_leave_flags(members, session.work_date)
    for member in members:
        for flag in flags:
            _add_flag(member, flag)
        compute_member(member)
        member.save()
    if _callout_applies(session):
        for member in members:
            _apply_callout_clusters(member.user_id)


# ---------------------------------------------------------------- xác nhận / duyệt

def confirm(user, member_id, *, agreed, note='', now=None):
    """Người được ghi OT tự xác nhận Đúng / Không đúng (một lần; báo sai thì quản lý xem)."""
    now = now or timezone.now()
    with transaction.atomic():
        member = OvertimeSessionMember.objects.select_for_update().select_related('session').filter(pk=member_id).first()
        if member is None or member.user_id not in task_subject_ids(user):
            raise OvertimeError('Không tìm thấy giờ OT của bạn.')
        if member.session.status not in CLOSED_STATUSES:
            raise OvertimeError('Phiên OT chưa kết thúc.')
        if member.confirm_status != OvertimeSessionMember.CONFIRM_PENDING:
            raise OvertimeError('Bạn đã xác nhận giờ OT này.')
        member.confirm_status = OvertimeSessionMember.CONFIRM_AGREED if agreed else OvertimeSessionMember.CONFIRM_DISPUTED
        member.confirmed_at = now
        if not agreed:
            member.dispute_note = (note or '').strip()[:500]
            _add_flag(member, FLAG_DISPUTED)
        member.save()
        _event(member.session, OvertimeSessionEvent.KIND_CONFIRM if agreed else OvertimeSessionEvent.KIND_DISPUTE,
               actor=user, member=member, at=now, note=member.dispute_note)
        _settle_member(member, now)
    return member


def _self_reviewed(session, member):
    """Phiếu được chính người làm OT duyệt (approved_by), hoặc tự lập phiếu Duyệt trước (A / B3) cho mình."""
    if session.approved_by_id and member.user_id in task_subject_ids(session.approved_by):
        return True
    if session.approval == OvertimeSession.APPROVAL_PRE:
        creator = User.objects.filter(pk=plan_creator_id(session)).first() if plan_creator_id(session) else None
        if creator is not None and member.user_id in task_subject_ids(creator):
            return True
    return False


def refresh_leave_flags_for(user_ids, days):
    """Ô bảng công / đơn nghỉ vừa đổi → tính lại cờ «Trùng ngày nghỉ» của các phiếu đã bắt đầu ngày đó; gỡ hết cờ
    thì thử hoàn tất lại (_settle_member). Không chạy với phiếu Chưa bắt đầu (cờ gắn lúc bắt đầu)."""
    from app.services import ot_lock

    user_ids, days = set(user_ids), set(days)
    if not user_ids or not days:
        return 0
    members = OvertimeSessionMember.objects.select_related('session').filter(
        user_id__in=user_ids, session__work_date__in=days,
    ).exclude(session__status__in=[OvertimeSession.STATUS_PLANNED, OvertimeSession.STATUS_CANCELLED])
    count = 0
    for day in days:
        group = [m for m in members if m.session.work_date == day and not ot_lock.is_day_locked(day)]
        for member in refresh_leave_flags(group, day):
            member.save(update_fields=['flags', 'updated_at'])
            _settle_member(member)
            count += 1
    return count


def _settle_member(member, now=None):
    """Hoàn tất (đặc tả 10.1): phiếu Duyệt trước / Đã duyệt (hoặc bật Tự duyệt) + người đó Đúng / Tự đồng ý
    + không cờ → ghi nhận (OvertimeRecord). Không đủ thì để Quản lý xem lại."""
    session = member.session
    if session.status != OvertimeSession.STATUS_CLOSED or member.review_status != OvertimeSessionMember.REVIEW_PENDING:
        return False
    from app.services import ot_lock
    if ot_lock.is_day_locked(session.work_date):
        return False
    approved = session.approval in DONE_APPROVALS or (
        _policy_of(session).auto_approve and session.approval != OvertimeSession.APPROVAL_REJECTED
    )
    if not approved or member.confirm_status not in AGREED or member.flags:
        return False
    if _self_reviewed(session, member):
        _add_flag(member, FLAG_SELF_REVIEW)
        member.save(update_fields=['flags', 'updated_at'])
        return False
    member.review_status = OvertimeSessionMember.REVIEW_AUTO_APPROVED
    member.reviewed_at = now or timezone.now()
    member.save(update_fields=['review_status', 'reviewed_at', 'updated_at'])
    _event(session, OvertimeSessionEvent.KIND_REVIEW, member=member, at=member.reviewed_at, approve=True,
           auto=True, rule='complete')
    _sync_record(member)
    return True


def approve_ticket(user, session_id, *, approve, note='', now=None):
    """Duyệt / từ chối cả phiếu (một lần).
    Từ chối khi chưa bắt đầu → phiếu Hủy (bỏ ô Tăng ca) — không còn phiếu «Chưa bắt đầu + Từ chối» treo.
    Từ chối khi đã kết thúc → từ chối giờ của mọi người còn chờ duyệt (người đã duyệt giữ nguyên).
    Từ chối khi đang OT → chỉ gắn cờ, xử lý từng người sau khi kết thúc."""
    if not can_review(user):
        raise OvertimeError('Cần quyền Sửa Chấm công để duyệt OT.')
    now = now or timezone.now()
    note = (note or '').strip()
    if not approve and not note:
        raise OvertimeError('Nhập lý do từ chối.')
    with transaction.atomic():
        session = OvertimeSession.objects.select_for_update().filter(pk=session_id).first()
        if session is None or session.status == OvertimeSession.STATUS_CANCELLED:
            raise OvertimeError('Không tìm thấy phiếu OT.')
        ensure_month_open(session)
        if session.approval in (OvertimeSession.APPROVAL_APPROVED, OvertimeSession.APPROVAL_PRE) and approve:
            raise OvertimeError('Phiếu đã được duyệt.')
        session.approval = OvertimeSession.APPROVAL_APPROVED if approve else OvertimeSession.APPROVAL_REJECTED
        session.approved_by = user
        session.approved_at = now
        session.save(update_fields=['approval', 'approved_by', 'approved_at', 'updated_at'])
        _event(session, OvertimeSessionEvent.KIND_APPROVE, actor=user, at=now, approve=bool(approve), note=note[:500])
        members = list(session.members.select_for_update())
        if not approve and session.status == OvertimeSession.STATUS_PLANNED:
            from app.models import OvertimePlanCell

            session.status = OvertimeSession.STATUS_CANCELLED
            session.cancel_reason = f'Từ chối: {note}'[:120]
            session.save(update_fields=['status', 'cancel_reason', 'updated_at'])
            OvertimePlanCell.objects.filter(ticket=session).delete()
        elif not approve and session.status in CLOSED_STATUSES:
            for member in members:
                if member.review_status == OvertimeSessionMember.REVIEW_PENDING:
                    review(user, member.id, approve=False, note=note, now=now)
        elif not approve:
            for member in members:
                _add_flag(member, FLAG_REJECTED_STARTED)
                member.save(update_fields=['flags', 'updated_at'])
        if approve:
            for member in members:
                _settle_member(member, now)
            if session.status == OvertimeSession.STATUS_CLOSED and (session.reason or '').startswith(RETRO_MARK):
                # Phiếu ghi sau: người duyệt bấm Duyệt phiếu = đã xác minh → duyệt luôn giờ từng người (cờ «OT ghi sau»
                # chỉ để chặn tự hoàn tất). Dòng của chính người duyệt để người duyệt khác xử lý.
                for member in members:
                    member.refresh_from_db()
                    if member.review_status == OvertimeSessionMember.REVIEW_PENDING and member.ot_minutes \
                            and not is_own_member(user, member):
                        review(user, member.id, approve=True, note='Duyệt phiếu ghi sau', now=now)
    return session


def bulk_approve(user, member_ids, now=None):
    """Duyệt hàng loạt (đặc tả 13.3 #6). Mỗi dòng: phiếu chưa duyệt (Chờ duyệt / Duyệt sau) → duyệt phiếu một lần;
    giờ của người còn chờ → duyệt. Dòng không duyệt được (đang OT, thiếu ảnh Xong việc chưa chỉnh giờ…) bỏ qua kèm lý do.
    Trả {'approved': [id], 'skipped': [{'id', 'reason'}]}."""
    if not can_review(user):
        raise OvertimeError('Cần quyền Duyệt OT.')
    now = now or timezone.now()
    approved, skipped, tickets_done = [], [], set()
    members = OvertimeSessionMember.objects.filter(pk__in=[int(pk) for pk in member_ids or []]).select_related('session')
    for member in members:
        session = member.session
        try:
            # Một dòng = một giao dịch: bước duyệt người lỗi thì bước duyệt phiếu cũng không lưu
            with transaction.atomic():
                ticket_now = session.approval in (OvertimeSession.APPROVAL_PENDING, OvertimeSession.APPROVAL_POST) \
                    and session.id not in tickets_done
                if ticket_now:
                    approve_ticket(user, session.id, approve=True, now=now)
                member.refresh_from_db()
                if session.status in CLOSED_STATUSES and member.review_status == OvertimeSessionMember.REVIEW_PENDING:
                    review(user, member.id, approve=True, now=now)
            if ticket_now:
                tickets_done.add(session.id)
            approved.append(member.id)
        except OvertimeError as exc:
            skipped.append({'id': member.id, 'reason': exc.message})
    return {'approved': approved, 'skipped': skipped}


def review(user, member_id, *, approve, note='', now=None):
    if not can_review(user):
        raise OvertimeError('Cần quyền Sửa Chấm công để duyệt OT.')
    now = now or timezone.now()
    note = (note or '').strip()
    if not approve and not note:
        raise OvertimeError('Nhập lý do từ chối.')
    with transaction.atomic():
        member = OvertimeSessionMember.objects.select_for_update().select_related('session').filter(pk=member_id).first()
        if member is None:
            raise OvertimeError('Không tìm thấy giờ OT.')
        if member.session.status not in CLOSED_STATUSES:
            raise OvertimeError('Phiên OT chưa kết thúc.')
        ensure_month_open(member.session)
        if approve and is_own_member(user, member):
            raise OvertimeError(OWN_REVIEW_ERROR)
        if member.session.status == OvertimeSession.STATUS_AUTO_CLOSED and approve and not member.ot_minutes:
            raise OvertimeError('Chưa có giờ (thiếu ảnh Bắt đầu / Xong việc): bấm Chỉnh giờ trước khi duyệt.')
        member.review_status = OvertimeSessionMember.REVIEW_APPROVED if approve else OvertimeSessionMember.REVIEW_REJECTED
        member.reviewed_by = user
        member.reviewed_at = now
        member.review_note = note[:500]
        if not approve and _callout_applies(member.session):
            compute_member(member)  # bỏ phần bù tối thiểu khỏi dòng bị từ chối
        member.save()
        if _callout_applies(member.session):
            # Từ chối / duyệt lại một lần gọi ra làm đổi cụm → tính lại phần bù cho các lần còn lại
            _apply_callout_clusters(member.user_id)
            member.refresh_from_db()
        _event(member.session, OvertimeSessionEvent.KIND_REVIEW, actor=user, member=member, at=now,
               approve=bool(approve), note=member.review_note)
        _sync_record(member)
    return member


def adjust(user, member_id, *, started_at, ended_at, reason, now=None):
    """Quản lý chỉnh giờ một người (bắt buộc lý do). Giờ gốc lưu trong nhật ký; về Chờ duyệt."""
    if not can_review(user):
        raise OvertimeError('Cần quyền Sửa Chấm công để chỉnh giờ OT.')
    reason = (reason or '').strip()
    if not reason:
        raise OvertimeError('Nhập lý do chỉnh giờ.')
    if not started_at or not ended_at or ended_at <= started_at:
        raise OvertimeError('Giờ kết thúc phải sau giờ bắt đầu.')
    with transaction.atomic():
        member = OvertimeSessionMember.objects.select_for_update().select_related('session').filter(pk=member_id).first()
        if member is None:
            raise OvertimeError('Không tìm thấy giờ OT.')
        if is_own_member(user, member):
            raise OvertimeError(OWN_REVIEW_ERROR)
        session = member.session
        if session.status not in CLOSED_STATUSES:
            raise OvertimeError('Phiên OT chưa kết thúc.')
        ensure_month_open(session)
        _check_adjust_window(member, started_at, ended_at)
        old_end = member.left_at or session.ended_at
        before = {
            'started_at': timezone.localtime(member.started_at).isoformat() if member.started_at else None,
            'ended_at': timezone.localtime(old_end).isoformat() if old_end else None,
        }
        member.started_at = started_at
        member.left_at = ended_at
        _add_flag(member, FLAG_ADJUSTED)
        member.review_status = OvertimeSessionMember.REVIEW_PENDING
        compute_member(member)
        member.save()
        if _callout_applies(session):
            _apply_callout_clusters(member.user_id)
            member.refresh_from_db()
        _event(session, OvertimeSessionEvent.KIND_ADJUST, actor=user, member=member, at=now or timezone.now(),
               before=before, after={'started_at': timezone.localtime(started_at).isoformat(),
                      'ended_at': timezone.localtime(ended_at).isoformat()},
               reason=reason)
        _sync_record(member)
    return member


def adjust_ticket(user, session_id, *, started_at, ended_at, reason, now=None):
    """Ghi giờ cho mọi người trong phiếu một lần — dùng khi quên bấm Bắt đầu / Xong việc (phiếu tự đóng).
    Từng người vẫn qua adjust (giờ gốc trong nhật ký, cờ «Quản lý đã chỉnh giờ», về Chờ duyệt)."""
    if not can_review(user):
        raise OvertimeError('Cần quyền Duyệt OT để chỉnh giờ.')
    with transaction.atomic():
        session = OvertimeSession.objects.select_for_update().filter(pk=session_id).first()
        if session is None or session.status not in CLOSED_STATUSES:
            raise OvertimeError('Chỉ ghi giờ được cho phiếu đã kết thúc / tự đóng.')
        ensure_month_open(session)
        members = [m for m in session.members.all() if m.review_status not in APPROVED]
        if not members:
            raise OvertimeError('Mọi người trong phiếu đã được duyệt.')
        # Dòng của chính người ghi giờ để người duyệt khác xử lý
        members = [m for m in members if not is_own_member(user, m)]
        if not members:
            raise OvertimeError(OWN_REVIEW_ERROR)
        for member in members:
            adjust(user, member.id, started_at=started_at, ended_at=ended_at, reason=reason, now=now)
        if session.started_at is None:
            # Quên Bắt đầu: phiếu chưa có giờ → lấy giờ quản lý ghi để hiển thị
            session.started_at, session.ended_at = started_at, ended_at
            session.save(update_fields=['started_at', 'ended_at', 'updated_at'])
    return session


# ---------------------------------------------------------------- ghi sang tab Ngoài giờ

APPROVED = (OvertimeSessionMember.REVIEW_APPROVED, OvertimeSessionMember.REVIEW_AUTO_APPROVED)


def _record_key(member):
    session = member.session
    record_type, prefix, work_type = RECORD_SOURCE[session.source_type]
    source_id = session.project_task_id if session.source_type == StaffTask.SOURCE_PROJECT else session.source_id
    return record_type, prefix, work_type, source_id


def _sync_record(member):
    """Gộp mọi phiên đã duyệt của cùng người + việc + ngày thành một dòng OvertimeRecord.
    Phiếu di chuyển không ghi OvertimeRecord (không phải OT: không quy đổi nghỉ bù, không tính KPI) — Bảng OT đọc
    thẳng từ phiếu (overtime_board)."""
    session = member.session
    if is_travel(session):
        return None
    record_type, prefix, work_type, source_id = _record_key(member)
    lookup = {
        'employee_id': member.user_id, 'source_type': record_type,
        'source_id': source_id, 'work_date': session.work_date,
    }
    same = OvertimeSessionMember.objects.filter(
        user_id=member.user_id, review_status__in=APPROVED,
        session__source_type=session.source_type, session__source_id=session.source_id,
        session__project_task_id=session.project_task_id, session__work_date=session.work_date,
        session__status__in=CLOSED_STATUSES,
    ).exclude(session__ot_source__in=TRAVEL_SOURCES).select_related('session')
    rows = [row for row in same if row.ot_minutes > 0]
    if not rows:
        OvertimeRecord.objects.filter(**lookup, note__startswith=RECORD_MARK).delete()
        return None
    start = min(row.started_at for row in rows)
    end = max(row.left_at or row.session.ended_at for row in rows)
    ot = sum(row.ot_minutes for row in rows)
    gross = sum(row.gross_minutes - row.break_minutes for row in rows)
    pause = sum(row.break_minutes for row in rows)
    night = sum(row.night_minutes for row in rows)
    rest = sum(row.ot_rest_day_minutes + row.ot_holiday_minutes for row in rows)
    note = f'{RECORD_MARK} #' + ', #'.join(str(row.session_id) for row in rows)
    if night:
        note += f' · đêm {night / 60:.2f} giờ'
    task = session.staff_task
    record, _created = OvertimeRecord.objects.update_or_create(
        **lookup,
        defaults={
            'source_code': (getattr(session.project_task, 'code', '') or f'{prefix}-{source_id}')[:100],
            'building_name': ((getattr(task, 'site_name', '') or '') if task else '')[:255],
            'work_type': work_type,
            'ot_start_time': _local(start).time().replace(second=0, microsecond=0),
            'ot_end_time': _local(end).time().replace(second=0, microsecond=0),
            'gross_hours': Decimal(str(round((gross + pause) / 60, 2))),
            'break_minutes': pause,
            'ot_hours': Decimal(str(round(ot / 60, 2))),
            'is_sunday': rest > 0,
            'is_after_hours': ot - rest > 0,
            'note': note,
            'manual_override': True,
        },
    )
    return record


# ---------------------------------------------------------------- việc định kỳ

def due_reminders(now=None):
    """Phiên mở quá remind_idle_hours không có hoạt động và chưa nhắc trong khoảng đó (Telegram gửi)."""
    now = now or timezone.now()
    idle = now - timedelta(hours=get_ot_settings().remind_idle_hours)
    sessions = OvertimeSession.objects.filter(status=OvertimeSession.STATUS_OPEN, last_activity_at__lte=idle)
    return [s for s in sessions if s.reminded_at is None or s.reminded_at <= idle]


def mark_reminded(session, now=None):
    now = now or timezone.now()
    OvertimeSession.objects.filter(pk=session.pk).update(reminded_at=now)
    _event(session, OvertimeSessionEvent.KIND_REMIND, at=now)


TRAVEL_END_GRACE_HOURS = 12  # phiếu di chuyển có giờ đến dự kiến: hạn ảnh đến nơi = giờ đó + 12 giờ
TRAVEL_MAX_HOURS = 24        # không có giờ đến dự kiến: giờ khởi hành + 24 giờ


def end_deadline(session):
    """Hạn chót ảnh kết thúc. OT: sáng hôm sau ngày công (Cài đặt OT). Di chuyển (2026-11-25): không dùng mốc sáng
    hôm sau — chuyến đi đêm 22:00 → 06:30 từng bị tự đóng lúc 06:00 — mà theo giờ đến dự kiến / giờ khởi hành."""
    if is_travel(session):
        if session.planned_end:
            return session.planned_end + timedelta(hours=TRAVEL_END_GRACE_HOURS)
        return (session.started_at or timezone.now()) + timedelta(hours=TRAVEL_MAX_HOURS)
    policy = _policy_of(session)
    return _aware(datetime.combine(session.work_date + timedelta(days=1), _as_time(policy.end_photo_deadline)))


def _missing_end(now):
    """Quá hạn chót ảnh Xong việc (end_deadline) → «Thiếu ảnh Xong việc», không tự tính giờ."""
    closed = []
    for session in OvertimeSession.objects.filter(status=OvertimeSession.STATUS_OPEN):
        deadline = end_deadline(session)
        if now < deadline:
            continue
        with transaction.atomic():
            locked = OvertimeSession.objects.select_for_update().get(pk=session.pk)
            if locked.status != OvertimeSession.STATUS_OPEN:
                continue
            locked.status = OvertimeSession.STATUS_AUTO_CLOSED
            locked.save(update_fields=['status', 'updated_at'])
            for member in locked.members.select_for_update():
                if member.left_at is None:
                    _add_flag(member, FLAG_MISSING_END)
                else:
                    compute_member(member)
                member.save()
            _event(locked, OvertimeSessionEvent.KIND_AUTO_CLOSE, at=now)
        closed.append(locked.pk)
    return closed


def _missing_start(now):
    """Phiếu «Chưa bắt đầu» qua hạn chót sáng hôm sau mà không ai bấm Bắt đầu:
    - đã được đồng ý (Duyệt trước / Đã duyệt / Duyệt sau) → tự đóng, cờ «Quên bấm Bắt đầu», 0 phút → Quản lý xem lại
      (ghi giờ theo xác minh rồi duyệt, hoặc Hủy phiếu nếu không làm);
    - còn Chờ duyệt (chưa ai cho phép) → hủy, không tính giờ."""
    closed = []
    today = _local(now).date()
    for session in OvertimeSession.objects.filter(status=OvertimeSession.STATUS_PLANNED, work_date__lt=today):
        deadline = _aware(datetime.combine(session.work_date + timedelta(days=1),
                                           _as_time(_policy_of(session).end_photo_deadline)))
        if now < deadline:
            continue
        with transaction.atomic():
            locked = OvertimeSession.objects.select_for_update().get(pk=session.pk)
            if locked.status != OvertimeSession.STATUS_PLANNED:
                continue
            if locked.approval in (OvertimeSession.APPROVAL_PENDING, OvertimeSession.APPROVAL_REJECTED):
                locked.status = OvertimeSession.STATUS_CANCELLED
                locked.cancel_reason = 'Hết ngày, phiếu chưa được duyệt và không bắt đầu'
                locked.save(update_fields=['status', 'cancel_reason', 'updated_at'])
                _event(locked, OvertimeSessionEvent.KIND_CANCEL, at=now, reason=locked.cancel_reason)
                continue
            locked.status = OvertimeSession.STATUS_AUTO_CLOSED
            locked.save(update_fields=['status', 'updated_at'])
            for member in locked.members.select_for_update():
                _add_flag(member, FLAG_MISSING_START)
                member.save()
            _event(locked, OvertimeSessionEvent.KIND_AUTO_CLOSE, at=now, reason='missing_start')
        closed.append(locked.pk)
    return closed


def _as_time(value):
    if isinstance(value, time):
        return value
    hours, minutes = str(value).split(':')[:2]
    return time(int(hours), int(minutes))


def _telegram_reachable(person):
    """Người này (hồ sơ hoặc tài khoản đăng nhập liên kết với hồ sơ) nhận được tin bot (Telegram hoặc Zalo —
    xác nhận giờ OT bằng mã trả lời trên Zalo, services/zalo_bridge.py)."""
    from app.services.messaging import is_linked, reachable_q
    if is_linked(person):
        return True
    return User.objects.filter(reachable_q(), staff_profile_id=person.id).exists()


def _auto_confirm(now):
    count = 0
    members = OvertimeSessionMember.objects.filter(
        confirm_status=OvertimeSessionMember.CONFIRM_PENDING,
        session__status=OvertimeSession.STATUS_CLOSED,
    ).select_related('session', 'user')
    for member in members:
        hours = _policy_of(member.session).staff_auto_agree_hours
        if member.session.ended_at > now - timedelta(hours=hours):
            continue
        if not _telegram_reachable(member.user):
            # Không nhận được tin xác nhận → không coi là đồng ý; quản lý xem lại (hoặc nhân viên xác nhận trên web)
            if FLAG_NO_CONFIRM not in (member.flags or []):
                _add_flag(member, FLAG_NO_CONFIRM)
                member.save(update_fields=['flags', 'updated_at'])
            continue
        member.confirm_status = OvertimeSessionMember.CONFIRM_AUTO
        member.confirmed_at = now
        member.save(update_fields=['confirm_status', 'confirmed_at', 'updated_at'])
        _event(member.session, OvertimeSessionEvent.KIND_CONFIRM, member=member, at=now, auto=True)
        _settle_member(member, now)
        count += 1
    return count


def _awaiting_review():
    """Phiếu đã xong còn người chưa được duyệt (Duyệt sau / Chờ duyệt / có cờ / thiếu ảnh xong)."""
    return OvertimeSession.objects.filter(
        status__in=CLOSED_STATUSES, members__review_status=OvertimeSessionMember.REVIEW_PENDING,
    ).distinct().select_related('lead')


def due_review_reminders(now=None):
    """Nhắc lại người duyệt mỗi review_remind_hours (đặc tả 11.5) — thay cho tự duyệt sau N ngày."""
    now = now or timezone.now()
    due = []
    for session in _awaiting_review():
        every = timedelta(hours=_policy_of(session).review_remind_hours)
        since = session.ended_at or session.updated_at
        if since and now - since >= every and (session.review_reminded_at is None or now - session.review_reminded_at >= every):
            due.append(session)
    return due


def due_escalations(now=None):
    now = now or timezone.now()
    due = []
    for session in _awaiting_review():
        if session.escalated_at is not None:
            continue
        since = session.ended_at or session.updated_at
        if since and now - since >= timedelta(hours=_policy_of(session).escalate_hours):
            due.append(session)
    return due


def mark_review_reminded(session, now=None, *, escalated=False):
    now = now or timezone.now()
    field = 'escalated_at' if escalated else 'review_reminded_at'
    OvertimeSession.objects.filter(pk=session.pk).update(**{field: now})
    _event(session, OvertimeSessionEvent.KIND_ESCALATE if escalated else OvertimeSessionEvent.KIND_REVIEW_REMIND, at=now)


def escalate_user_ids(session):
    return list(_policy_of(session).escalate_user_ids or [])


# ---------------------------------------------------------------- trạng thái tổng hợp (đặc tả 10.1)

SUMMARY_LABELS = {
    'pending_approval': 'Chờ duyệt',
    'ready': 'Sẵn sàng',
    'active': 'Đang OT',
    'awaiting_confirm': 'Chờ xác nhận',
    'manager_review': 'Quản lý xem lại',
    'complete': 'Hoàn tất',
    'cancelled': 'Đã hủy / Từ chối',
}


def summary_status(session, member=None):
    members = [member] if member is not None else list(session.members.all())
    if session.status == OvertimeSession.STATUS_CANCELLED:
        return 'cancelled'
    if session.status == OvertimeSession.STATUS_PLANNED:
        if session.approval == OvertimeSession.APPROVAL_REJECTED:
            return 'cancelled'
        if session.approval == OvertimeSession.APPROVAL_PENDING:
            return 'pending_approval'
        return 'ready'
    if session.status == OvertimeSession.STATUS_OPEN:
        return 'active'
    if session.status == OvertimeSession.STATUS_AUTO_CLOSED:
        return 'manager_review'
    if members and all(m.review_status in APPROVED for m in members):
        return 'complete'
    if any(m.review_status == OvertimeSessionMember.REVIEW_REJECTED for m in members) and \
            all(m.review_status != OvertimeSessionMember.REVIEW_PENDING for m in members):
        return 'cancelled'
    if any(m.confirm_status == OvertimeSessionMember.CONFIRM_PENDING for m in members) and \
            not any(m.flags for m in members):
        return 'awaiting_confirm'
    return 'manager_review'


def run_due(now=None):
    """Chạy mỗi phút trong telegram_tick: thiếu ảnh Xong việc quá hạn chót, tự đồng ý sau N giờ.

    auto_closed = id các phiếu vừa chuyển «Thiếu ảnh Xong việc» (Telegram báo người phụ trách + quản lý).
    Không còn tự duyệt: nhắc / chuyển cấp trên qua due_review_reminders / due_escalations.
    """
    now = now or timezone.now()
    return {
        'auto_closed': _missing_end(now),
        'missing_start': _missing_start(now),
        'auto_confirmed': _auto_confirm(now),
    }
