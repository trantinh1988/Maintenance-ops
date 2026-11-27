"""OT đột xuất (đặc tả OT v1.0 mục 7): B1 Xử lý ngay ngoài giờ, B2 «Cần ở lại», B3 quản lý yêu cầu.

Mọi phiếu tạo qua overtime_sessions.create_ticket (luật thành viên, chồng giờ, trạng thái duyệt theo nguồn).
Telegram / giao diện gọi các hàm ở đây; không gửi tin trong file này (xem telegram_overtime).

- B1: tạo / sửa phiếu Sự cố, Sửa chữa chọn «Xử lý ngay» mà khung giờ thực hiện trên phiếu (từ max(bây giờ,
  giờ bắt đầu) tới giờ kết thúc kế hoạch) có phần ngoài giờ hành chính → phiếu OT nguồn B1, Duyệt sau, giờ dự
  kiến = khung đó. Không theo lúc bấm lưu (2026-11-16: sự cố tạo 06:42 hẹn 08:00–11:30 từng sinh phiếu OT 06:42).
  Sửa giờ → cập nhật / hủy phiếu B1 Chưa bắt đầu; «Lên lịch» → hủy phiếu đó, không tạo gì.
- B1 ghi sau: việc đã làm xong ngoài giờ rồi mới lập / sửa phiếu → phiếu B1 Đã xong, cờ «OT ghi sau», người duyệt
  xác minh rồi duyệt (retro_tickets).
- Khung kéo qua nhiều ngày (2026-11-27, ot_pieces / ot_calc.edge_pieces): đêm / ngày nghỉ kẹp giữa hai đoạn giờ
  hành chính của khung không tính OT — sửa chữa 25/11 09:13 → 26/11 14:04 từng thành phiếu 15 giờ cả đêm.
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
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED).exclude(ot_source__in=ot.TRAVEL_SOURCES).first()


def outside_business(now=None):
    now = now or timezone.now()
    day = timezone.localtime(now).date()
    return not ot_calc.is_business_time(now, ot_policy.policy_for(day), ot_policy.holidays_between(day, day))


# ---------------------------------------------------------------- B1

# Khung giờ thực hiện của phiếu (bắt đầu, kết thúc kế hoạch) — B1 xét theo khung này, không theo lúc lưu phiếu.
URGENT_WINDOW_FIELDS = {
    StaffTask.SOURCE_INCIDENT: ('execution_start', 'execution_end'),
    StaffTask.SOURCE_REPAIR: ('receive_date', 'expected_return_date'),
}
NO_URGENT_OT_REASON = 'giờ thực hiện nằm trong giờ hành chính'
SCHEDULED_REASON = 'chuyển sang «Lên lịch»'


def urgent_window(source_type, obj, now=None):
    """(bắt đầu, kết thúc) dự kiến của phần việc còn lại: bắt đầu = muộn hơn giữa bây giờ và giờ thực hiện trên
    phiếu; kết thúc = giờ kết thúc kế hoạch (None nếu chưa nhập). None nếu khung đã qua."""
    now = now or timezone.now()
    start_f, end_f = URGENT_WINDOW_FIELDS.get(source_type, (None, None))
    start = getattr(obj, start_f, None) if start_f else None
    end = getattr(obj, end_f, None) if end_f else None
    begin = max(now, start) if start else now
    if end is not None and end <= begin:
        if start is not None and end <= now:
            return None  # cả khung thực hiện đã qua — «Xử lý ngay» không còn nghĩa
        end = None
    return begin, end


def ot_pieces(begin, end):
    """Phần có thể là OT của khung (ot_calc.edge_pieces): bỏ đêm / ngày nghỉ kẹp giữa hai đoạn giờ hành chính,
    chỉ giữ khoảng có phút ngoài giờ."""
    first, last = timezone.localtime(begin).date(), timezone.localtime(end).date()
    holidays = ot_policy.holidays_between(first, last)
    pieces = []
    for a, b in ot_calc.edge_pieces(begin, end, ot_policy.policy_for, holidays):
        day = timezone.localtime(a).date()
        if ot_calc.split_minutes(a, b, ot_policy.policy_for(day), holidays).total > 0:
            pieces.append((a, b))
    return pieces


def window_needs_ot(begin, end):
    """Khung có phút nào ngoài giờ hành chính không (chưa có giờ kết thúc → xét giờ bắt đầu). Đêm / ngày nghỉ kẹp
    giữa hai đoạn giờ hành chính của khung không tính (ot_pieces)."""
    if end is None:
        return outside_business(begin)
    return bool(ot_pieces(begin, end))


def urgent_plan(source_type, obj, now=None):
    """Giờ dự kiến của phiếu B1 «Xử lý ngay»: (bắt đầu, kết thúc) hoặc None nếu không cần phiếu.

    Chỉ lượt ngoài giờ bắt đầu NGAY từ đầu khung còn lại (2026-11-27): lưu ngoài giờ → từ bây giờ tới giờ vào ca kế
    tiếp (hoặc giờ kết thúc); lưu trong giờ → chỉ khi việc kéo dài tới sau giờ hết ca CÙNG ngày. Hạn trả nhiều
    ngày sau (sửa chữa tại công ty) → không lập phiếu từ bây giờ; cần ở lại thì luồng B2 «Cần ở lại» hỏi."""
    window = urgent_window(source_type, obj, now)
    if window is None:
        return None
    begin, end = window
    if end is None:
        return window if outside_business(begin) else None
    pieces = ot_pieces(begin, end)
    if pieces and pieces[0][0] == timezone.localtime(begin):
        return pieces[0]
    return None


def _planned_urgent(source_type, source_id, today):
    return OvertimeSession.objects.filter(
        source_type=source_type, source_id=source_id, ot_source=OvertimeSession.SOURCE_URGENT,
        status=OvertimeSession.STATUS_PLANNED, work_date__gte=today,
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED)


def _drop_urgent(ticket, actor, reason, now):
    """Hủy phiếu B1 Chưa bắt đầu do hệ thống (đổi giờ / đổi chế độ) — không cần quyền hủy của người sửa phiếu."""
    from app.models import OvertimeSessionEvent
    ticket.status = OvertimeSession.STATUS_CANCELLED
    ticket.cancel_reason = reason[:120]
    ticket.save(update_fields=['status', 'cancel_reason', 'updated_at'])
    ot._event(ticket, OvertimeSessionEvent.KIND_CANCEL, actor=actor, at=now, reason=reason)
    return ticket


def urgent_ticket(source_type, obj, actor, now=None):
    """Phiếu B1 khi giao «Xử lý ngay» mà khung giờ thực hiện có phần ngoài giờ hành chính.

    Giờ dự kiến = khung thực hiện trên phiếu (không phải lúc bấm lưu): sự cố tạo 06:42 hẹn 08:00–11:30 thứ Hai
    = trong giờ → không có phiếu OT. Phiếu B1 Chưa bắt đầu đã có mà giờ đổi → cập nhật giờ, hoặc hủy nếu nay
    nằm gọn trong giờ hành chính. None nếu không tạo phiếu mới.
    """
    now = now or timezone.now()
    lead = getattr(obj, 'leader', None)
    if not _enabled():
        return None
    window = urgent_plan(source_type, obj, now)
    needed = lead is not None and window is not None
    existing = list(_planned_urgent(source_type, obj.id, timezone.localtime(now).date()))
    if not needed:
        for ticket in existing:
            _drop_urgent(ticket, actor, NO_URGENT_OT_REASON, now)
            _after_commit_notify(ticket.id, 'cancel')
        return None
    begin, end = window
    day = timezone.localtime(begin).date()
    if existing:
        ticket = existing[0]
        if (ticket.planned_start, ticket.planned_end, ticket.work_date) != (begin, end, day):
            ticket.planned_start, ticket.planned_end, ticket.work_date = begin, end, day
            ticket.save(update_fields=['planned_start', 'planned_end', 'work_date', 'updated_at'])
            _after_commit_notify(ticket.id, 'change')
        return None
    if _today_ticket(source_type, obj.id, day) is not None:
        return None
    try:
        return ot.create_ticket(
            actor, source_type=source_type, source_id=obj.id, lead=lead, member_ids=[lead.id],
            ot_source=OvertimeSession.SOURCE_URGENT, work_date=day, planned_start=begin, planned_end=end, now=now,
        )
    except ot.OvertimeError as exc:
        logger.info('B1 ticket skipped %s#%s: %s', source_type, obj.id, exc.message)
        return None


def _after_commit_notify(ticket_id, change):
    def _notify():
        try:
            from app.services.telegram_overtime import notify_plan_change
            notify_plan_change(ticket_id, change)
        except Exception:
            logger.warning('notify urgent ticket change failed', exc_info=True)

    transaction.on_commit(_notify)


def queue_urgent_ticket(source_type, source_id, actor, mode):
    """Gọi trong luồng tạo / sửa phiếu Sự cố, Sửa chữa: chạy sau commit để người phụ trách, giờ và lưới đã lưu.

    - Khung thực hiện đã qua và có phần ngoài giờ HC → phiếu «OT ghi sau» (retro_ticket), mọi chế độ.
    - «Xử lý ngay» → phiếu B1 Chưa bắt đầu theo khung còn lại (urgent_ticket).
    - «Lên lịch» → hủy phiếu B1 Chưa bắt đầu (nếu có). Không gửi chế độ → không đụng phiếu B1.
    """

    def _run():
        from app.models import Incident, Repair
        model = Incident if source_type == StaffTask.SOURCE_INCIDENT else Repair
        obj = model.objects.select_related('leader').filter(pk=source_id).first()
        if obj is None:
            return
        try:
            tickets = retro_tickets(source_type, obj, actor)
            if tickets:
                from app.services.telegram_overtime import notify_retro_ticket
                for ticket in tickets:
                    notify_retro_ticket(ticket)
        except Exception:
            logger.exception('retro OT ticket failed %s#%s', source_type, source_id)
        if mode == MODE_SCHEDULED:
            now = timezone.now()
            try:
                for ticket in _planned_urgent(source_type, source_id, timezone.localtime(now).date()):
                    _drop_urgent(ticket, actor, SCHEDULED_REASON, now)
                    _after_commit_notify(ticket.id, 'cancel')
            except Exception:
                logger.exception('B1 urgent ticket cancel failed %s#%s', source_type, source_id)
        elif mode == MODE_URGENT:
            try:
                ticket = urgent_ticket(source_type, obj, actor)
                if ticket is not None:
                    from app.services.telegram_overtime import notify_ticket
                    notify_ticket(ticket)
            except Exception:
                logger.exception('B1 urgent ticket failed %s#%s', source_type, source_id)

    transaction.on_commit(_run)


# ---------------------------------------------------------------- B1 ghi sau (việc đã làm xong mới lập phiếu)
#
# Người dùng chốt 2026-11-16: nhân viên đi xử lý sự cố / sửa chữa xong ngoài giờ rồi mới lập phiếu → không có phiếu
# OT, không ảnh → giờ OT mất. Lưu phiếu mà khung thực hiện đã qua (bắt đầu trong RETRO_DAYS ngày) và có phút ngoài
# giờ HC → tự tạo phiếu B1 Đã xong, Duyệt sau, giờ = khung trên phiếu, mỗi người cờ «OT ghi sau» → không bao giờ tự
# hoàn tất; người duyệt xác minh (Ghi giờ cả phiếu nếu cần) rồi Duyệt phiếu → Bảng OT. Sửa giờ khi chưa ai được
# duyệt → phiếu cập nhật theo; nay trong giờ HC / quá hạn → hủy. Tháng đã chốt OT → không tạo, không sửa.

RETRO_DAYS = 3
# Giờ xong thật (khi đã hoàn thành) ưu tiên hơn giờ kết thúc kế hoạch
RETRO_ACTUAL_END = {StaffTask.SOURCE_REPAIR: 'actual_return_date'}
RETRO_MARK = 'OT ghi sau'
RETRO_CANCEL_REASON = 'giờ thực hiện không còn ngoài giờ hành chính'


def retro_window(source_type, obj, now=None):
    """(bắt đầu, kết thúc) thực hiện trên phiếu khi cả khung đã qua và bắt đầu trong RETRO_DAYS ngày gần nhất."""
    now = now or timezone.now()
    start_f, end_f = URGENT_WINDOW_FIELDS.get(source_type, (None, None))
    start = getattr(obj, start_f, None) if start_f else None
    end = getattr(obj, end_f, None) if end_f else None
    actual_f = RETRO_ACTUAL_END.get(source_type)
    if actual_f and getattr(obj, actual_f, None):
        end = getattr(obj, actual_f)  # đã hoàn thành: giờ xong thật thay giờ hẹn
    if not start or not end or end <= start or end > now:
        return None
    if timezone.localtime(start).date() < timezone.localtime(now).date() - timedelta(days=RETRO_DAYS):
        return None
    return start, end


def is_retro(session):
    return session.ot_source == OvertimeSession.SOURCE_URGENT and (session.reason or '').startswith(RETRO_MARK)


def _retro_tickets(source_type, source_id):
    return OvertimeSession.objects.filter(
        source_type=source_type, source_id=source_id, ot_source=OvertimeSession.SOURCE_URGENT,
        status__in=ot.CLOSED_STATUSES, reason__startswith=RETRO_MARK,
    )


def _untouched(ticket):
    """Phiếu ghi sau chưa duyệt / từ chối phiếu và chưa ai được duyệt → hệ thống còn được sửa / hủy."""
    from app.models import OvertimeSessionMember
    if ticket.approval in (OvertimeSession.APPROVAL_APPROVED, OvertimeSession.APPROVAL_REJECTED):
        return False
    return not ticket.members.exclude(review_status=OvertimeSessionMember.REVIEW_PENDING).exists()


def _window_of(member):
    session = member.session
    start = member.started_at or session.started_at or session.planned_start
    end = member.left_at or session.ended_at or session.planned_end
    if start and not end:
        end = start + timedelta(hours=4)
    return start, end


def _busy_elsewhere(user_ids, start, end, source):
    """Người đã có phiếu OT khác (chưa hủy / từ chối) chồng khung này → không ghi trùng giờ."""
    from app.models import OvertimeSessionMember
    rows = OvertimeSessionMember.objects.filter(user_id__in=user_ids).exclude(
        session__status=OvertimeSession.STATUS_CANCELLED,
    ).exclude(session__approval=OvertimeSession.APPROVAL_REJECTED).select_related('session')
    busy = set()
    for member in rows:
        other = member.session
        if other.source_type == source[0] and other.source_id == source[1] and is_retro(other):
            continue
        other_start, other_end = _window_of(member)
        if other_start and other_end and other_start < end and start < other_end:
            busy.add(member.user_id)
    return busy


def _retro_members(ticket, start):
    """Giờ từng người = cả khung; tính phút, cờ nghỉ, phần bù gọi ra theo cụm."""
    members = list(ticket.members.select_for_update())
    ot.refresh_leave_flags(members, ticket.work_date)
    for member in members:
        member.started_at = start
        member.left_at = None
        ot._add_flag(member, ot.FLAG_RETRO)
        ot.compute_member(member)
        member.save()
    for member in members:
        ot._apply_callout_clusters(member.user_id)


def _cancel_retro(ticket, actor, reason, now):
    from app.models import OvertimeSessionEvent
    ticket.status = OvertimeSession.STATUS_CANCELLED
    ticket.cancel_reason = reason[:120]
    ticket.save(update_fields=['status', 'cancel_reason', 'updated_at'])
    ot._event(ticket, OvertimeSessionEvent.KIND_CANCEL, actor=actor, at=now, reason=reason)
    for user_id in ticket.members.values_list('user_id', flat=True):
        ot._apply_callout_clusters(user_id)


def retro_tickets(source_type, obj, actor, now=None):
    """Phiếu «OT ghi sau» cho việc đã làm xong (xem khối chú thích trên). Mỗi khoảng ngoài giờ của khung
    (ot_pieces: đầu khung / cuối khung; đêm, ngày nghỉ kẹp giữa không tính — 2026-11-27) = một phiếu, khớp phiếu cũ
    theo ngày. Trả danh sách phiếu MỚI tạo (để báo Telegram); phiếu cũ chỉ cập nhật / hủy."""
    from app.services import ot_lock

    now = now or timezone.now()
    if not _enabled():
        return []
    lead = getattr(obj, 'leader', None)
    window = retro_window(source_type, obj, now)
    pieces = ot_pieces(*window) if (lead is not None and window is not None) else []
    wanted = {}
    for start, end in pieces:
        day = timezone.localtime(start).date()
        if not ot_lock.is_day_locked(day):
            wanted[day] = (start, end)
    created = []
    with transaction.atomic():
        existing = list(_retro_tickets(source_type, obj.id).select_for_update().order_by('id'))
        by_day, reviewed = {}, False
        for ticket in existing:
            if ticket.work_date in wanted and ticket.work_date not in by_day:
                by_day[ticket.work_date] = ticket
            elif _untouched(ticket) and not ot_lock.is_day_locked(ticket.work_date):
                _cancel_retro(ticket, actor, RETRO_CANCEL_REASON, now)
            else:
                reviewed = True  # phiếu ngày khác đã duyệt / từ chối → không lập thêm, tránh ghi trùng giờ
        for day, (start, end) in sorted(wanted.items()):
            if day in by_day:
                _replan_retro(by_day[day], start, end, actor, now)
                continue
            if reviewed:
                continue
            ticket = _create_retro(source_type, obj, lead, day, start, end, actor, now)
            if ticket is not None:
                created.append(ticket)
    return created


def retro_ticket(source_type, obj, actor, now=None):
    """Như retro_tickets nhưng trả phiếu mới đầu tiên hoặc None (giữ cho chỗ gọi / test cũ)."""
    tickets = retro_tickets(source_type, obj, actor, now)
    return tickets[0] if tickets else None


def _replan_retro(ticket, start, end, actor, now):
    from app.models import OvertimeSessionEvent
    from app.services import ot_lock

    if not _untouched(ticket) or (ticket.started_at, ticket.ended_at) == (start, end) \
            or ot_lock.is_day_locked(ticket.work_date):
        return
    before = {
        'started_at': timezone.localtime(ticket.started_at).isoformat() if ticket.started_at else None,
        'ended_at': timezone.localtime(ticket.ended_at).isoformat() if ticket.ended_at else None,
    }
    ticket.planned_start = ticket.started_at = start
    ticket.planned_end = ticket.ended_at = end
    ticket.last_activity_at = now
    ticket.save(update_fields=['planned_start', 'started_at', 'planned_end', 'ended_at',
                               'last_activity_at', 'updated_at'])
    _retro_members(ticket, start)
    ot._event(ticket, OvertimeSessionEvent.KIND_REPLAN, actor=actor, at=now, before=before,
              after={'started_at': timezone.localtime(start).isoformat(),
                     'ended_at': timezone.localtime(end).isoformat()},
              reason='Sửa giờ thực hiện trên phiếu')


def _create_retro(source_type, obj, lead, day, start, end, actor, now):
    from app.models import OvertimeSessionEvent, OvertimeSessionMember, User

    # Đã có phiếu OT thật (bấm Bắt đầu / Xong việc) chồng khoảng này → không ghi sau
    live = OvertimeSession.objects.filter(source_type=source_type, source_id=obj.id).exclude(
        status__in=(OvertimeSession.STATUS_CANCELLED, OvertimeSession.STATUS_PLANNED),
    ).exclude(reason__startswith=RETRO_MARK, ot_source=OvertimeSession.SOURCE_URGENT)
    if any(s.started_at and s.started_at < end and start < (s.ended_at or now) for s in live):
        return None
    wanted = ot._grid_user_ids(source_type, obj.id, day) | {ot._person_id(lead)}
    people = [p for p in User.objects.filter(pk__in=wanted, status='active', is_terminated=False)
              if ot._ot_eligible(p)]
    busy = _busy_elsewhere([p.id for p in people], start, end, (source_type, obj.id))
    picked = sorted(p.id for p in people if p.id not in busy)
    if not picked:
        return None
    task = StaffTask.objects.filter(
        source_type=source_type, source_id=obj.id, assignee_id__in=ot.task_subject_ids(lead),
    ).order_by('-id').first()
    policy = ot_policy.policy_for(day)
    ticket = OvertimeSession.objects.create(
        source_type=source_type, source_id=obj.id, staff_task=task, lead=lead, work_date=day,
        status=OvertimeSession.STATUS_CLOSED, ot_source=OvertimeSession.SOURCE_URGENT,
        approval=OvertimeSession.APPROVAL_POST, channel=OvertimeSession.CHANNEL_WEB,
        planned_start=start, planned_end=end, started_at=start, ended_at=end,
        reason=f'{RETRO_MARK}: lập phiếu sau khi đã làm — giờ theo thời gian thực hiện trên phiếu',
        last_activity_at=now, policy=policy if getattr(policy, 'pk', None) else None,
    )
    for pk in picked:
        OvertimeSessionMember.objects.create(session=ticket, user_id=pk)
    _retro_members(ticket, start)
    ot._event(ticket, OvertimeSessionEvent.KIND_PLAN, actor=actor, at=now, members=picked,
              source=OvertimeSession.SOURCE_URGENT, retro=True,
              planned_start=timezone.localtime(start).isoformat())
    return ticket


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
    ).exclude(approval=OvertimeSession.APPROVAL_REJECTED).exclude(ot_source__in=ot.TRAVEL_SOURCES).order_by('id').first()


__all__ = [
    'MODE_SCHEDULED', 'MODE_URGENT', 'STAY_REASONS', 'b2_candidates', 'b2_window', 'can_request',
    'lead_for_source', 'outside_business', 'planned_for', 'queue_urgent_ticket', 'request_ticket',
    'stay_ticket', 'urgent_ticket',
]
