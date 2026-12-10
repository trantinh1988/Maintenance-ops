"""API phiên OT cho web / mobile (Bảng công việc → chi tiết việc). Luật nằm ở services.overtime_sessions.

Gắn vào StaffTaskViewSet (staff_task_views.py) qua OvertimeActionsMixin:
    GET  staff-tasks/overtime/?source_type=&source_id=[&project_task_id=]   trạng thái + ứng viên + phiên gần đây
    POST staff-tasks/overtime/start/      multipart: source_type, source_id, member_ids (a,b,c), photo[, project_task_id]
    POST staff-tasks/overtime/<id>/leave/ {user_id}
    POST staff-tasks/overtime/<id>/end/   multipart: photo
    POST staff-tasks/overtime/<id>/cancel/ {reason}
    POST staff-tasks/overtime/members/<id>/confirm/ {agreed, note}
    POST staff-tasks/overtime/travel/     multipart: source_type, source_id, direction (out|back), member_ids,
                                          planned_start, planned_end, note[, project_task_id][, photo = đi ngay]
    POST staff-tasks/overtime/<id>/travel-members/ {member_ids}   sửa người đi (phiếu di chuyển Chưa bắt đầu)
    POST staff-tasks/overtime/start/ kèm ticket_id = bắt đầu đúng phiếu đó (phiếu di chuyển)
Giờ = lúc máy chủ nhận yêu cầu; web không gửi giờ. Bật / tắt ở Cài đặt OT (services.overtime_settings).

OvertimeReviewViewSet (hr/overtime-review/) = quản lý duyệt / từ chối / chỉnh giờ; chạy cả khi công tắc tắt
(phiên đã có vẫn cần duyệt).
"""
import logging
import os
from datetime import timedelta

from django.db.models import Q
from django.http import FileResponse, Http404
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from app.models import (
    OvertimeSession,
    OvertimeSessionEvent,
    OvertimeSessionMember,
    ProjectTask,
    ProjectTaskDailyStaffing,
    StaffTask,
    User,
    WorkPhoto,
)
from app.permissions import user_has_module_action
from app.services import ot_policy, ot_requests, overtime_sessions as ot
from app.services.overtime_settings import get_ot_settings, lead_allowed, start_block_reason
from app.services.staff_task_service import SOURCE_LABELS, StaffTaskError, task_subject_ids, user_can_see_source
from app.services.telegram_overtime import enabled

logger = logging.getLogger(__name__)

RECENT_DAYS = 14
RECENT_LIMIT = 60  # chi tiết việc hiện phiên theo từng ngày (Theo ngày) — đủ cho việc kéo dài nhiều tuần
OVERTIME_ACTIONS = {
    'overtime': 'view',
    'overtime_start': 'view',
    'overtime_request': 'view',
    'overtime_stay': 'view',
    'overtime_leave': 'view',
    'overtime_end': 'view',
    'overtime_cancel': 'view',
    'overtime_confirm': 'view',
    'overtime_travel': 'view',
    'overtime_travel_members': 'view',
}


def _bad(text, code=status.HTTP_400_BAD_REQUEST):
    return Response({'detail': text}, status=code)


def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def serialize_member(member):
    return {
        'id': member.id,
        'user_id': member.user_id,
        'name': (member.user.full_name or member.user.username or '').strip(),
        'started_at': _iso(member.started_at),
        'left_at': _iso(member.left_at),
        'ended_at': _iso(member.left_at or member.session.ended_at),
        'ot_minutes': member.ot_minutes,
        'actual_minutes': member.actual_minutes,
        'bonus_minutes': member.bonus_minutes,
        'night_minutes': member.night_minutes,
        'break_minutes': member.break_minutes,
        'confirm_status': member.confirm_status,
        'review_status': member.review_status,
        'flags': list(member.flags or []),
        'flag_labels': [ot.FLAG_LABELS.get(flag, flag) for flag in member.flags or []],
        'is_travel': ot.is_travel(member.session),
    }


def ticket_fields(session, members=None):
    """Phần phiếu OT dùng chung (đặc tả 10.1): nguồn, duyệt, trạng thái tổng hợp, giờ dự kiến.
    members (đã tải sẵn) → phiếu di chuyển kèm chặng «A → B» + người chưa ghi chặng về (ot_travel.trip_fields)."""
    from app.services import ot_travel

    summary = ot.summary_status(session)
    return {
        'travel_route': '',
        'no_return': [],
        **(ot_travel.trip_fields(session, members) if members is not None else {}),
        'ot_source': session.ot_source,
        'ot_source_label': session.get_ot_source_display(),
        'approval': session.approval,
        'approval_label': session.get_approval_display(),
        'summary': summary,
        'summary_label': ot.SUMMARY_LABELS.get(summary, ''),
        'planned_start': _iso(session.planned_start),
        'planned_end': _iso(session.planned_end),
        'reason': session.reason,
        'must_travel': session.must_travel,
        'cancel_reason': session.cancel_reason,
        'is_travel': ot.is_travel(session),
    }


def serialize_session(session, *, viewer=None):
    members = list(session.members.select_related('user').order_by('id'))
    is_lead = viewer is not None and session.lead_id in task_subject_ids(viewer)
    return {
        'id': session.id,
        'status': session.status,
        'status_label': session.get_status_display(),
        'work_date': session.work_date.isoformat(),
        'started_at': _iso(session.started_at),
        'ended_at': _iso(session.ended_at),
        'lead_id': session.lead_id,
        'lead_name': (session.lead.full_name or session.lead.username or '').strip(),
        'label': ot.source_label(session),
        'project_task_id': session.project_task_id,
        'start_photo_id': session.start_photo_id,
        'end_photo_id': session.end_photo_id,
        'channel': session.channel,
        'is_lead': is_lead,
        'can_cancel': is_lead and session.status == OvertimeSession.STATUS_OPEN
        and timezone.now() - session.started_at <= timedelta(minutes=ot.CANCEL_MINUTES),
        'can_cancel_plan': viewer is not None and ot.can_cancel_planned(viewer, session),
        'members': [serialize_member(member) for member in members],
        # «Có người đến»: người vào giữa phiên được (chỉ khi đang OT và người xem là người phụ trách)
        'join_options': [
            {'id': person.id, 'name': (person.full_name or person.username or '').strip()}
            for person in ot.join_candidates(session)
        ] if is_lead and session.status == OvertimeSession.STATUS_OPEN else [],
        **ticket_fields(session, members),
    }


def _source(request):
    data = request.query_params if request.method.lower() == 'get' else request.data
    source_type = (data.get('source_type') or '').strip()
    source_id = _int(data.get('source_id'))
    if source_type not in SOURCE_LABELS or not source_id:
        return None, None, _bad('Thiếu phiếu nguồn.')
    if not user_can_see_source(request.user, source_type, source_id):
        return None, None, _bad('Bạn không có việc trên phiếu này.', status.HTTP_404_NOT_FOUND)
    return source_type, source_id, None


def _project_tasks_today(project_id):
    today = timezone.localdate()
    ids = ProjectTaskDailyStaffing.objects.filter(task__project_id=project_id, work_date=today).values_list('task_id', flat=True)
    tasks = ProjectTask.objects.filter(pk__in=set(ids)).exclude(status='completed').order_by('name')
    return [{'id': task.id, 'name': task.name} for task in tasks if int(task.progress_percent or 0) < 100]


class OvertimeActionsMixin:
    """Các action OT trên StaffTaskViewSet (quyền module tasks.view; luật người phụ trách ở service)."""

    @action(detail=False, methods=['get'], url_path='overtime')
    def overtime(self, request):
        if not enabled():
            return Response({'enabled': False})
        source_type, source_id, error = _source(request)
        if error:
            return error
        user = request.user
        settings = ot.work_settings()
        now = timezone.now()
        subjects = task_subject_ids(user)
        lead_task = StaffTask.objects.filter(
            source_type=source_type, source_id=source_id, assignee_id__in=subjects, status__in=StaffTask.OPEN_STATUSES,
        ).first()
        sessions = OvertimeSession.objects.filter(
            source_type=source_type, source_id=source_id, work_date__gte=timezone.localdate() - timedelta(days=RECENT_DAYS),
        ).select_related('lead', 'staff_task', 'project_task').order_by('-started_at')[:RECENT_LIMIT]
        open_sessions = [s for s in sessions if s.status == OvertimeSession.STATUS_OPEN]
        planned = [s for s in sessions if s.status == OvertimeSession.STATUS_PLANNED
                   and s.approval != OvertimeSession.APPROVAL_REJECTED and s.work_date >= timezone.localdate()]
        mine_today = [s for s in planned if s.lead_id in subjects and s.work_date == timezone.localdate()]
        start_block = start_block_reason(now)
        if mine_today:
            # Phiếu đã tạo trước (B1 / B2 / B3) cho hôm nay: được bắt đầu cả trong giờ hành chính.
            start_block = ot.start_block_for_ticket(mine_today[0], now)
        pending = OvertimeSessionMember.objects.filter(
            user_id__in=subjects, confirm_status=OvertimeSessionMember.CONFIRM_PENDING,
            session__source_type=source_type, session__source_id=source_id, session__status__in=ot.CLOSED_STATUSES,
        ).select_related('user', 'session')
        payload = {
            'enabled': True,
            'is_lead': lead_task is not None and lead_allowed(user),
            'start_block': start_block,
            # Yêu cầu tăng ca = xin OT cho giờ sắp tới → chỉ khi việc còn mở (request_ticket cũng chặn việc đã xong;
            # OT đã làm trước khi hoàn thành ghi qua «OT ghi sau» / Ghi giờ cả phiếu / Bảng OT)
            'can_request': ot_requests.can_request(user)
            and ot_requests.lead_for_source(source_type, source_id) is not None,
            # Người phụ trách (không có quyền yêu cầu) tự «Xin tăng ca» trước → Chờ duyệt
            'can_ask': lead_task is not None and lead_allowed(user) and not ot_requests.can_request(user),
            'business_end': settings.business_hour_end.strftime('%H:%M'),
            'open_sessions': [serialize_session(s, viewer=user) for s in open_sessions],
            'planned': [serialize_session(s, viewer=user) for s in planned],
            'recent': [serialize_session(s, viewer=user) for s in sessions
                       if s.status not in (OvertimeSession.STATUS_OPEN, OvertimeSession.STATUS_PLANNED)],
            'my_pending': [serialize_member(m) for m in pending],
            'project_tasks': [],
            'candidates': [],
            'next_step': _next_step_payload(user, source_type, source_id, request, now),
            'stay_reasons': ot_requests.STAY_REASONS,
            'quick_hours': ot_policy.policy_for(timezone.localdate()).quick_hours or [],
            'travel': self._travel_payload(user, source_type, source_id, lead_task),
        }
        if not payload['is_lead'] and not payload['can_request']:
            return Response(payload)
        project_task_id = None
        if source_type == StaffTask.SOURCE_PROJECT:
            payload['project_tasks'] = _project_tasks_today(source_id)
            project_task_id = _int(request.query_params.get('project_task_id'))
            if not project_task_id:
                return Response(payload)
        try:
            lead = user if payload['is_lead'] else ot_requests.lead_for_source(source_type, source_id)
            people = ot.candidates(lead, source_type, source_id, project_task_id=project_task_id, now=now) if lead else []
        except StaffTaskError:
            people = []
        payload['candidates'] = [{'id': p.id, 'name': (p.full_name or p.username or '').strip()} for p in people]
        return Response(payload)

    def _travel_payload(self, user, source_type, source_id, lead_task):
        """Khối «Di chuyển» của chi tiết việc (ot_travel.panel_state): ai lập / đi được, chiều nào được (đi = việc
        đang mở; về = người đang ở ngoài, việc đang mở hoặc xong hôm nay), nơi xuất phát, người chọn sẵn mỗi chiều."""
        from app.services import ot_travel

        return ot_travel.panel_state(user, source_type, source_id)

    @action(detail=False, methods=['post'], url_path='overtime/travel')
    def overtime_travel(self, request):
        """Lập phiếu di chuyển (services/ot_travel.py). Có ảnh = người phụ trách bắt đầu đi ngay."""
        from app.services import ot_travel

        if not enabled():
            return _bad('Ghi nhận OT chưa bật.')
        source_type, source_id, error = _source(request)
        if error:
            return error
        data = request.data
        raw = data.get('member_ids') or []
        if isinstance(raw, str):
            raw = raw.split(',')
        photo = request.FILES.get('photo')
        try:
            ticket = ot_travel.create_trip(
                request.user, source_type=source_type, source_id=source_id, direction=data.get('direction'),
                member_ids=[_int(part) for part in raw if _int(part)],
                planned_start=_parse_moment(data.get('planned_start')),
                planned_end=_parse_moment(data.get('planned_end')),
                note=(data.get('note') or '').strip()[:500], project_task_id=_int(data.get('project_task_id')),
                start_now=photo is not None, photo=photo, channel=OvertimeSession.CHANNEL_WEB,
            )
        except StaffTaskError as exc:
            return _bad(exc.message)
        if ticket.status == OvertimeSession.STATUS_OPEN:
            _telegram_after(ticket, started=True)
        else:
            try:
                from app.services.telegram_travel import notify_trip
                notify_trip(ticket)
            except Exception:
                logger.warning('notify travel ticket failed', exc_info=True)
        return Response(serialize_session(ticket, viewer=request.user), status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'], url_path='overtime/travel-next')
    def overtime_travel_next(self, request):
        """Sau Xác nhận hoàn thành (web): đội còn ở công trình → gợi ý Về công ty / Đi tiếp (ot_travel.next_options)."""
        from app.services import ot_travel

        if not enabled():
            return Response({'here': [], 'can_back': False, 'next_jobs': []})
        source_type, source_id, error = _source(request)
        if error:
            return error
        return Response(ot_travel.next_options(request.user, source_type, source_id))

    @action(detail=False, methods=['post'], url_path=r'overtime/(?P<session_id>[0-9]+)/travel-members')
    def overtime_travel_members(self, request, session_id=None):
        from app.services import ot_travel

        raw = request.data.get('member_ids') or []
        if isinstance(raw, str):
            raw = raw.split(',')
        try:
            ticket = ot_travel.set_members(request.user, int(session_id), [_int(part) for part in raw if _int(part)])
        except StaffTaskError as exc:
            return _bad(exc.message)
        return Response(serialize_session(ticket, viewer=request.user))

    @action(detail=False, methods=['post'], url_path='overtime/start')
    def overtime_start(self, request):
        if not enabled():
            return _bad('Ghi nhận OT chưa bật.')
        source_type, source_id, error = _source(request)
        if error:
            return error
        photo = request.FILES.get('photo')
        if photo is None:
            return _bad('Chụp ảnh tại hiện trường để bắt đầu OT.')
        raw = request.data.get('member_ids') or ''
        member_ids = [_int(part) for part in str(raw).split(',') if _int(part)]
        try:
            session = ot.open_session(
                request.user, source_type=source_type, source_id=source_id, member_ids=member_ids, photo=photo,
                project_task_id=_int(request.data.get('project_task_id')), channel=OvertimeSession.CHANNEL_WEB,
                ticket_id=_int(request.data.get('ticket_id')),
            )
        except StaffTaskError as exc:
            return _bad(exc.message)
        _telegram_after(session, started=True)
        return Response(serialize_session(session, viewer=request.user), status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], url_path='overtime/stay')
    def overtime_stay(self, request):
        """B2 «Cần ở lại» trên web (đặc tả 7.3): cùng luật với bot — phiếu bắt đầu dự kiến từ giờ kết thúc hành chính."""
        if not enabled():
            return _bad('Ghi nhận OT chưa bật.')
        source_type, source_id, error = _source(request)
        if error:
            return error
        task = StaffTask.objects.filter(
            source_type=source_type, source_id=source_id, assignee_id__in=task_subject_ids(request.user),
            status=StaffTask.STATUS_IN_PROGRESS,
        ).select_related('assignee').order_by('-id').first()
        if task is None:
            return _bad('Chỉ người phụ trách việc đang làm mới xin ở lại.')
        raw = request.data.get('member_ids') or []
        if isinstance(raw, str):
            raw = raw.split(',')
        try:
            ticket = ot_requests.stay_ticket(
                request.user, task, member_ids=[_int(part) for part in raw if _int(part)],
                planned_end=_parse_moment(request.data.get('planned_end')),
                reason=(request.data.get('reason') or '').strip()[:500] or 'Khác',
            )
        except StaffTaskError as exc:
            return _bad(exc.message)
        try:
            from app.services.telegram_overtime import notify_ticket
            notify_ticket(ticket)
        except Exception:
            logger.warning('notify B2 ticket failed', exc_info=True)
        return Response(serialize_session(ticket, viewer=request.user), status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], url_path='overtime/request')
    def overtime_request(self, request):
        """B3 (đặc tả OT 7.4): quản lý yêu cầu tăng ca — phiếu Đã duyệt trước, báo người phụ trách qua Telegram."""
        if not enabled():
            return _bad('Ghi nhận OT chưa bật.')
        source_type, source_id, error = _source(request)
        if error:
            return error
        data = request.data
        raw = data.get('member_ids') or []
        if isinstance(raw, str):
            raw = raw.split(',')
        member_ids = [_int(part) for part in raw if _int(part)]
        start = _parse_moment(data.get('planned_start'))
        end = _parse_moment(data.get('planned_end'))
        if start is None:
            return _bad('Chọn giờ bắt đầu dự kiến.')
        if end is not None and end <= start:
            return _bad('Giờ dự kiến xong phải sau giờ bắt đầu.')
        try:
            if ot_requests.can_request(request.user):
                ticket = ot_requests.request_ticket(
                    request.user, source_type=source_type, source_id=source_id,
                    work_date=timezone.localtime(start).date(), member_ids=member_ids, planned_start=start,
                    planned_end=end, must_travel=str(data.get('must_travel')).lower() in ('1', 'true', 'yes'),
                    note=(data.get('note') or '').strip()[:500], project_task_id=_int(data.get('project_task_id')),
                )
            else:
                ticket = ot_requests.lead_request_ticket(
                    request.user, source_type=source_type, source_id=source_id,
                    work_date=timezone.localtime(start).date(), member_ids=member_ids, planned_start=start,
                    planned_end=end, reason=(data.get('note') or '').strip()[:500],
                    project_task_id=_int(data.get('project_task_id')),
                )
        except StaffTaskError as exc:
            return _bad(exc.message)
        try:
            from app.services.telegram_overtime import notify_ticket
            notify_ticket(ticket)
        except Exception:
            logger.warning('notify B3 ticket failed', exc_info=True)
        return Response(serialize_session(ticket, viewer=request.user), status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], url_path=r'overtime/(?P<session_id>[0-9]+)/leave')
    def overtime_leave(self, request, session_id=None):
        if not enabled():
            return _bad('Ghi nhận OT chưa bật.')
        try:
            member = ot.member_leave(request.user, int(session_id), _int(request.data.get('user_id')))
        except StaffTaskError as exc:
            return _bad(exc.message)
        _telegram_after(member.session)
        return Response(serialize_session(member.session, viewer=request.user))

    @action(detail=False, methods=['post'], url_path=r'overtime/(?P<session_id>[0-9]+)/join')
    def overtime_join(self, request, session_id=None):
        """«Có người đến»: thêm người vào phiên đang OT, giờ vào = lúc bấm."""
        if not enabled():
            return _bad('Ghi nhận OT chưa bật.')
        try:
            member = ot.member_join(request.user, int(session_id), _int(request.data.get('user_id')))
        except StaffTaskError as exc:
            return _bad(exc.message)
        _telegram_after(member.session)
        return Response(serialize_session(member.session, viewer=request.user))

    @action(detail=False, methods=['post'], url_path=r'overtime/(?P<session_id>[0-9]+)/end')
    def overtime_end(self, request, session_id=None):
        if not enabled():
            return _bad('Ghi nhận OT chưa bật.')
        photo = request.FILES.get('photo')
        if photo is None:
            return _bad('Chụp ảnh tại hiện trường để kết thúc OT.')
        try:
            session = ot.close_session(request.user, int(session_id), photo=photo)
        except StaffTaskError as exc:
            return _bad(exc.message)
        _send_confirmations(session)
        _telegram_after(session, ended=True)
        return Response(serialize_session(session, viewer=request.user))

    @action(detail=False, methods=['post'], url_path=r'overtime/(?P<session_id>[0-9]+)/cancel')
    def overtime_cancel(self, request, session_id=None):
        if not enabled():
            return _bad('Ghi nhận OT chưa bật.')
        try:
            session = ot.cancel_session(request.user, int(session_id), reason=request.data.get('reason') or '')
        except StaffTaskError as exc:
            return _bad(exc.message)
        _telegram_after(session)
        return Response(serialize_session(session, viewer=request.user))

    @action(detail=False, methods=['post'], url_path=r'overtime/members/(?P<member_id>[0-9]+)/confirm')
    def overtime_confirm(self, request, member_id=None):
        agreed = str(request.data.get('agreed')).lower() in ('1', 'true', 'yes')
        try:
            member = ot.confirm(request.user, int(member_id), agreed=agreed, note=request.data.get('note') or '')
        except StaffTaskError as exc:
            return _bad(exc.message)
        return Response(serialize_member(member))


def _next_step_payload(user, source_type, source_id, request, now):
    from app.services.ot_flow import next_step

    try:
        step = next_step(user, source_type, source_id, project_task_id=_int(request.query_params.get('project_task_id')),
                         now=now)
    except Exception:
        logger.warning('ot next_step failed', exc_info=True)
        return None
    if step is None:
        return None
    return {
        'step': step['step'],
        'label': step['label'],
        'block': step.get('block') or '',
        'session_id': (step.get('session') or step.get('ticket')).id if (step.get('session') or step.get('ticket')) else None,
        'member_id': step['member'].id if step.get('member') else None,
    }


def _telegram_after(session, *, started=False, ended=False):
    """Thao tác trên web → sửa tin bảng điều khiển trên Telegram (đặc tả 8.2); bắt đầu thì báo thành viên 👍 Có mặt;
    bắt đầu / kết thúc (kèm ảnh) thì báo giờ cho người duyệt OT."""
    from app.services import telegram_overtime
    try:
        telegram_overtime.sync_panel(session.id)
        if (started or ended) and telegram_overtime.enabled():
            token = telegram_overtime._bot()
            if token:
                if started:
                    telegram_overtime.notify_started(token, session)
                telegram_overtime.notify_reviewers_photo(token, session, ended=ended)
    except Exception:
        logger.warning('telegram ot sync after web action failed', exc_info=True)


def _send_confirmations(session):
    """Kết thúc trên web vẫn gửi tin xác nhận Telegram cho từng người (lỗi gửi không ảnh hưởng phiên)."""
    from app.services.telegram_overtime import _bot, send_confirmations
    try:
        token = _bot()
        if token:
            send_confirmations(token, session)
    except Exception:
        logger.warning('overtime web confirmations failed', exc_info=True)


# ---------------------------------------------------------------- duyệt OT (Chấm công → Ngoài giờ)

REVIEW_FILTERS = ('flagged', 'pending', 'awaiting', 'all')


def _name(user):
    return (user.full_name or user.username or '').strip() if user else ''


def _review_row(member, events):
    session = member.session
    row = serialize_member(member)
    row.update({
        'session_id': session.id,
        'session_status': session.status,
        'session_status_label': session.get_status_display(),
        'work_date': session.work_date.isoformat(),
        'label': ot.source_label(session),
        'source_type': session.source_type,
        'source_id': session.source_id,
        'lead_name': _name(session.lead),
        'channel': session.channel,
        'start_photo_id': session.start_photo_id,
        'end_photo_id': session.end_photo_id,
        'session_started_at': _iso(session.started_at),
        'session_ended_at': _iso(session.ended_at),
        'dispute_note': member.dispute_note,
        'review_note': member.review_note,
        'reviewed_by_name': _name(member.reviewed_by) if member.reviewed_by_id else '',
        'reviewed_at': _iso(member.reviewed_at),
        'weekday_minutes': member.ot_weekday_minutes,
        'rest_day_minutes': member.ot_rest_day_minutes,
        'holiday_minutes': member.ot_holiday_minutes,
        'gross_minutes': member.gross_minutes,
        **ticket_fields(session),
        'member_summary': ot.summary_status(session, member),
        'member_summary_label': ot.SUMMARY_LABELS.get(ot.summary_status(session, member), ''),
        'events': [
            {
                'kind': event.kind,
                'kind_label': event.get_kind_display(),
                'at': _iso(event.at),
                'actor_name': _name(event.actor) if event.actor_id else 'Hệ thống',
                'data': event.data or {},
            }
            for event in events
            if event.member_id in (None, member.id)
        ],
    })
    return row


def _needs_look(member):
    """Quản lý xem lại (đặc tả 10.1): đã xong mà còn cờ, báo sai, thiếu ảnh xong hoặc phiếu chưa được duyệt."""
    return member.review_status == OvertimeSessionMember.REVIEW_PENDING and (
        ot.summary_status(member.session, member) == 'manager_review'
    )


# ---------------------------------------------------------------- Duyệt OT: mỗi phiếu đúng một nhóm (trang làm lại 2026-11-19)

# Thứ tự = thứ tự thẻ trên trang. decide / review / ready = việc người duyệt phải làm; confirm / active = theo dõi.
QUEUE_BUCKETS = ('decide', 'review', 'ready', 'confirm', 'active', 'upcoming', 'done')
CARRY_OVER_DAYS = 92  # phiếu chưa xong của tháng trước (tháng chưa chốt) hiện kèm, tối đa ~3 tháng


def ticket_bucket(session, members):
    """
    decide   = xin OT trước khi làm, chờ đồng ý (Chưa bắt đầu + Chờ duyệt)
    upcoming = đã được đồng ý, chưa bắt đầu
    active   = đang OT
    review   = đã xong, còn người chưa duyệt mà có cờ / NV báo sai / phiếu tự đóng (thiếu ảnh) → phải xem từng phiếu
    confirm  = đã xong, không cờ, còn người chưa xác nhận giờ
    ready    = đã xong, không cờ, mọi người đã xác nhận → duyệt nhanh được (kể cả hàng loạt)
    done     = không còn ai chờ duyệt
    """
    if session.status == OvertimeSession.STATUS_PLANNED:
        return 'decide' if session.approval == OvertimeSession.APPROVAL_PENDING else 'upcoming'
    if session.status == OvertimeSession.STATUS_OPEN:
        return 'active'
    pending = [m for m in members if m.review_status == OvertimeSessionMember.REVIEW_PENDING]
    if not pending:
        return 'done'
    if session.status == OvertimeSession.STATUS_AUTO_CLOSED or any(
        m.flags or m.confirm_status == OvertimeSessionMember.CONFIRM_DISPUTED for m in pending
    ):
        return 'review'
    if any(m.confirm_status == OvertimeSessionMember.CONFIRM_PENDING for m in pending):
        return 'confirm'
    return 'ready'


def _queue_timing(session, bucket):
    """Phiếu chờ từ lúc nào + mốc nhắc lại / chuyển cấp trên (cùng luật due_review_reminders / due_escalations)."""
    if bucket == 'decide':
        return {'waiting_since': _iso(session.created_at), 'remind_at': None, 'escalate_at': None}
    if bucket not in ('review', 'ready', 'confirm'):
        return {'waiting_since': None, 'remind_at': None, 'escalate_at': None}
    since = session.ended_at or session.updated_at
    policy = ot._policy_of(session)
    return {
        'waiting_since': _iso(since),
        'remind_at': _iso(since + timedelta(hours=policy.review_remind_hours)) if since else None,
        'escalate_at': _iso(since + timedelta(hours=policy.escalate_hours)) if since else None,
    }


def _queue_member(member, own_ids):
    row = serialize_member(member)
    row.update({
        'dispute_note': member.dispute_note,
        'review_note': member.review_note,
        'reviewed_by_name': _name(member.reviewed_by) if member.reviewed_by_id else '',
        'weekday_minutes': member.ot_weekday_minutes,
        'rest_day_minutes': member.ot_rest_day_minutes,
        'holiday_minutes': member.ot_holiday_minutes,
        'is_own': member.user_id in own_ids,
    })
    return row


def _queue_ticket(session, members, events, own_ids, *, year, month):
    bucket = ticket_bucket(session, members)
    names = {m.id: _name(m.user) for m in members}
    pending = [m for m in members if m.review_status == OvertimeSessionMember.REVIEW_PENDING]
    flag_labels = []
    for m in pending:
        for label in [ot.FLAG_LABELS.get(flag, flag) for flag in m.flags or []]:
            if label not in flag_labels:
                flag_labels.append(label)
    return {
        'id': session.id,
        'work_date': session.work_date.isoformat(),
        'carry_over': (session.work_date.year, session.work_date.month) != (year, month),
        'label': ot.source_label(session),
        'source_type': session.source_type,
        'source_id': session.source_id,
        'lead_id': session.lead_id,
        'lead_name': _name(session.lead),
        'channel': session.channel,
        'status': session.status,
        'status_label': session.get_status_display(),
        'started_at': _iso(session.started_at),
        'ended_at': _iso(session.ended_at),
        'start_photo_id': session.start_photo_id,
        'end_photo_id': session.end_photo_id,
        'escalated': session.escalated_at is not None,
        **ticket_fields(session, members),
        **_queue_timing(session, bucket),
        'bucket': bucket,
        'ot_minutes': sum(m.ot_minutes or 0 for m in members),
        'pending_minutes': sum(m.ot_minutes or 0 for m in pending),
        'pending_count': len(pending),
        'flag_labels': flag_labels,
        'disputed': any(m.confirm_status == OvertimeSessionMember.CONFIRM_DISPUTED for m in pending),
        'members': [_queue_member(m, own_ids) for m in members],
        'events': [
            {
                'kind': event.kind,
                'kind_label': event.get_kind_display(),
                'at': _iso(event.at),
                'actor_name': _name(event.actor) if event.actor_id else 'Hệ thống',
                'member_name': names.get(event.member_id, '') if len(members) > 1 else '',
                'data': event.data or {},
            }
            for event in events
        ],
    }


def _parse_moment(value):
    moment = parse_datetime(str(value or ''))
    if moment is None:
        return None
    if timezone.is_naive(moment):
        moment = timezone.make_aware(moment, timezone.get_current_timezone())
    return moment


REVIEW_RELATED = ('user', 'reviewed_by', 'session', 'session__lead', 'session__staff_task', 'session__project_task')


class OvertimeSettingsMixin:
    """Cài đặt OT: GET (hr_attendance.view) / PUT (hr_attendance.edit) tại hr/overtime-review/settings/."""

    @action(detail=False, methods=['get', 'put'], url_path='settings')
    def ot_settings(self, request):
        from app.services import overtime_settings as ots

        if not (user_has_module_action(request.user, 'hr_attendance', 'view')
                or user_has_module_action(request.user, 'ot_settings', 'view')):
            return _bad('Không có quyền.', status.HTTP_403_FORBIDDEN)
        # Sửa Cài đặt OT, hoặc người duyệt OT (Sửa Chấm công) như trước khi gộp về trang Cài đặt OT
        can_edit = user_has_module_action(request.user, 'ot_settings', 'edit') or ot.can_review(request.user)
        if request.method.lower() == 'put':
            if not can_edit:
                return _bad('Cần quyền Sửa Cài đặt OT (hoặc Sửa Chấm công).', status.HTTP_403_FORBIDDEN)
            from app.services import ot_reviewers

            data = dict(request.data)
            if 'reviewer_ids' in data or 'escalate_user_ids' in data:
                if getattr(request.user, 'role', None) != 'admin':
                    return _bad('Chỉ quản trị viên sửa Người duyệt OT / Người nhận chuyển cấp trên.',
                                status.HTTP_403_FORBIDDEN)
                reviewer_ids = data.pop('reviewer_ids', None)
                escalate_ids = data.pop('escalate_user_ids', None)
                new_reviewers = reviewer_ids if reviewer_ids is not None else ot_reviewers.serialize()['reviewer_ids']
                new_escalate = escalate_ids if escalate_ids is not None else ot_reviewers.current_escalate_ids()
                if not isinstance(new_reviewers, list) or not isinstance(new_escalate, list):
                    return _bad('Danh sách không hợp lệ.')
                error = ot_reviewers.check_escalation(
                    [int(pk) for pk in new_escalate if str(pk).isdigit()],
                    [int(pk) for pk in new_reviewers if str(pk).isdigit()],
                )
                if not error and reviewer_ids is not None:
                    error = ot_reviewers.save(request.user, reviewer_ids)
                if not error and escalate_ids is not None:
                    error = ot_reviewers.save_escalation(request.user, escalate_ids)
                if error:
                    return _bad(error)
            if data:
                _saved, error = ots.save(request.user, data)
                if error:
                    return _bad(error)
        values = ots.get_ot_settings()
        work = ot.work_settings()
        # Người phụ trách = ai từng có việc trên Bảng công việc (+ người đang trong danh sách thử).
        assignees = StaffTask.objects.values_list('assignee_id', flat=True).distinct()
        leads = User.objects.filter(
            Q(pk__in=assignees, status='active', is_terminated=False) | Q(pk__in=values.pilot_lead_ids),
        )
        # Một người có cả tài khoản đăng nhập lẫn hồ sơ nhân viên → chỉ hiện hồ sơ (User.staff_profile), không trùng tên.
        # lead_allowed so qua task_subject_ids nên chọn hồ sơ vẫn khớp cả khi người đó bấm bằng tài khoản.
        to_profile = dict(leads.filter(staff_profile__isnull=False).values_list('id', 'staff_profile_id'))
        keys = {to_profile.get(pk, pk) for pk in leads.values_list('id', flat=True)}
        leads = User.objects.filter(pk__in=keys).order_by('full_name', 'id')
        settings_data = ots.serialize(values)
        settings_data['pilot_lead_ids'] = sorted({to_profile.get(pk, pk) for pk in settings_data['pilot_lead_ids']})
        from app.services import ot_reviewers

        return Response({
            'settings': settings_data,
            'can_edit': can_edit,
            # Danh sách Người duyệt OT: chỉ admin sửa (ai sửa được thì tự thêm mình vào để duyệt)
            **ot_reviewers.serialize(),
            'can_edit_reviewers': getattr(request.user, 'role', None) == 'admin',
            'work_hours': {
                'start': work.business_hour_start.strftime('%H:%M'),
                'end': work.business_hour_end.strftime('%H:%M'),
                'saturday_off': bool(work.saturday_off),
                'sunday_off': bool(work.sunday_off),
            },
            'lead_options': [
                {'id': person.id, 'name': (person.full_name or person.username or '').strip(),
                 'department': person.department or '', 'employee_code': person.employee_code or ''}
                for person in leads
            ],
        })


class OvertimeReviewViewSet(OvertimeSettingsMixin, viewsets.ViewSet):
    """
    Trang Nhân sự → Duyệt OT (module ot_review; quyền Chấm công cũ vẫn dùng được).
    GET  hr/overtime-review/?year=&month=&filter=flagged|awaiting|pending|all   (ot_review.view / hr_attendance.view)
    POST hr/overtime-review/<member>/approve|reject|adjust/            (ot_review.edit / hr_attendance.edit, ở service)
    POST hr/overtime-review/bulk-approve/ {ids}                        duyệt hàng loạt
    POST hr/overtime-review/tickets/<id>/approve|reject|cancel/        duyệt / từ chối / hủy cả phiếu
    GET / POST hr/overtime-review/tickets/<id>/leg/                    sửa chặng chọn nhầm (phiếu di chuyển)
    GET  hr/overtime-review/photos/<photo>/?variant=thumb|full         chỉ ảnh Bắt đầu / Kết thúc OT
    GET / PUT hr/overtime-review/settings/                              Cài đặt OT (OvertimeSettingsMixin)
    """
    permission_classes = [IsAuthenticated]

    @staticmethod
    def _can_view(request):
        return user_has_module_action(request.user, 'ot_review', 'view') \
            or user_has_module_action(request.user, 'hr_attendance', 'view')

    def list(self, request):
        if not self._can_view(request):
            return _bad('Không có quyền.', status.HTTP_403_FORBIDDEN)
        today = timezone.localdate()
        year = _int(request.query_params.get('year')) or today.year
        month = _int(request.query_params.get('month')) or today.month
        mode = request.query_params.get('filter') or 'flagged'
        if mode not in REVIEW_FILTERS:
            mode = 'flagged'
        members = list(
            OvertimeSessionMember.objects.filter(session__work_date__year=year, session__work_date__month=month)
            .exclude(session__status=OvertimeSession.STATUS_CANCELLED)
            # Phiếu «Chưa bắt đầu + Từ chối» đời cũ (trước khi từ chối = hủy) coi như đã hủy
            .exclude(session__status=OvertimeSession.STATUS_PLANNED, session__approval=OvertimeSession.APPROVAL_REJECTED)
            .select_related(*REVIEW_RELATED)
            .order_by('-session__work_date', '-session__started_at', 'user__full_name')
        )
        closed = [m for m in members if m.session.status in ot.CLOSED_STATUSES]
        pending = [m for m in closed if m.review_status == OvertimeSessionMember.REVIEW_PENDING]
        flagged = [m for m in pending if _needs_look(m)]
        awaiting = [m for m in members if ot.summary_status(m.session, m) == 'pending_approval']
        picked = {'flagged': flagged, 'pending': pending, 'awaiting': awaiting, 'all': members}[mode]
        own_ids = task_subject_ids(request.user)  # dòng của chính mình: không tự duyệt / chỉnh giờ
        events = {}
        for event in OvertimeSessionEvent.objects.filter(
            session_id__in={m.session_id for m in picked},
        ).select_related('actor').order_by('at', 'id'):
            events.setdefault(event.session_id, []).append(event)
        return Response({
            'counts': {
                'flagged': len(flagged),
                'pending': len(pending),
                'open': sum(1 for m in members if m.session.status == OvertimeSession.STATUS_OPEN),
                'awaiting': len({m.session_id for m in awaiting}),
                'all': len(members),
            },
            'can_review': ot.can_review(request.user),
            # Không còn tự duyệt sau N ngày (đặc tả OT 13.1): nhắc lại / chuyển cấp trên theo Cài đặt OT.
            'review_remind_hours': ot_policy.policy_for().review_remind_hours,
            'escalate_hours': ot_policy.policy_for().escalate_hours,
            'results': [{**_review_row(m, events.get(m.session_id, [])), 'is_own': m.user_id in own_ids} for m in picked],
        })

    @action(detail=False, methods=['get'], url_path='queue')
    def queue(self, request):
        """
        Trang Duyệt OT: mỗi phiếu một dòng, kèm nhóm (`bucket`), thời gian chờ, người, nhật ký.
        ?year=&month= · carry_over=0 để bỏ phiếu chưa xong của tháng trước (tháng chưa chốt, ≤ 92 ngày).
        Lọc tìm / loại / phụ trách làm ở trình duyệt (dữ liệu một tháng nhỏ); nhóm chỉ tính ở đây.
        """
        from app.services import ot_lock

        if not self._can_view(request):
            return _bad('Không có quyền.', status.HTTP_403_FORBIDDEN)
        today = timezone.localdate()
        year = _int(request.query_params.get('year')) or today.year
        month = _int(request.query_params.get('month')) or today.month
        if not 1 <= month <= 12:
            return _bad('Tháng không hợp lệ.')
        first = today.replace(year=year, month=month, day=1)
        scope = Q(work_date__year=year, work_date__month=month)
        carry = request.query_params.get('carry_over') != '0'
        if carry:
            scope |= Q(work_date__lt=first, work_date__gte=first - timedelta(days=CARRY_OVER_DAYS))
        sessions = list(
            OvertimeSession.objects.filter(scope)
            .exclude(status=OvertimeSession.STATUS_CANCELLED)
            .exclude(status=OvertimeSession.STATUS_PLANNED, approval=OvertimeSession.APPROVAL_REJECTED)
            .select_related('lead', 'staff_task', 'project_task')
            .order_by('-work_date', '-started_at', '-id')
        )
        members = {}
        for member in OvertimeSessionMember.objects.filter(session__in=sessions).select_related(
            'user', 'reviewed_by', 'session',
        ).order_by('user__full_name', 'id'):
            members.setdefault(member.session_id, []).append(member)
        events = {}
        for event in OvertimeSessionEvent.objects.filter(session__in=sessions).select_related('actor').order_by('at', 'id'):
            events.setdefault(event.session_id, []).append(event)
        own_ids = task_subject_ids(request.user)  # dòng của chính mình: không tự duyệt / chỉnh giờ
        locked = ot_lock.locked_months()
        tickets = []
        for session in sessions:
            rows = members.get(session.id, [])
            if not rows:
                continue
            ticket = _queue_ticket(session, rows, events.get(session.id, []), own_ids, year=year, month=month)
            # Tháng trước: chỉ phiếu còn việc (chưa xong) và tháng chưa chốt
            if ticket['carry_over'] and (
                ticket['bucket'] in ('done', 'upcoming') or (session.work_date.year, session.work_date.month) in locked
            ):
                continue
            tickets.append(ticket)
        counts = {key: 0 for key in QUEUE_BUCKETS}
        for ticket in tickets:
            counts[ticket['bucket']] += 1
        return Response({
            'year': year,
            'month': month,
            'carry_over': carry,
            'locked': (year, month) in locked,
            'counts': counts,
            'can_review': ot.can_review(request.user),
            'review_remind_hours': ot_policy.policy_for().review_remind_hours,
            'escalate_hours': ot_policy.policy_for().escalate_hours,
            'tickets': tickets,
        })

    @staticmethod
    def _result(member):
        member = OvertimeSessionMember.objects.select_related(*REVIEW_RELATED).get(pk=member.pk)
        events = OvertimeSessionEvent.objects.filter(session_id=member.session_id).select_related('actor').order_by('at', 'id')
        return Response(_review_row(member, list(events)))

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        try:
            member = ot.review(request.user, _int(pk), approve=True, note=request.data.get('note') or '')
        except StaffTaskError as exc:
            return _bad(exc.message)
        return self._result(member)

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        try:
            member = ot.review(request.user, _int(pk), approve=False, note=request.data.get('note') or '')
        except StaffTaskError as exc:
            return _bad(exc.message)
        return self._result(member)

    @action(detail=False, methods=['post'], url_path='bulk-approve')
    def bulk_approve(self, request):
        """Duyệt các dòng đã chọn trên trang Duyệt OT."""
        ids = request.data.get('ids') or []
        if not isinstance(ids, list) or not ids:
            return _bad('Chọn ít nhất một dòng.')
        try:
            result = ot.bulk_approve(request.user, ids)
        except StaffTaskError as exc:
            return _bad(exc.message, status.HTTP_403_FORBIDDEN)
        return Response(result)

    @action(detail=False, methods=['post'], url_path=r'tickets/(?P<session_id>[0-9]+)/(?P<decision>approve|reject)')
    def ticket_decision(self, request, session_id=None, decision=None):
        """Duyệt / từ chối cả phiếu OT (một lần cho mọi người trong phiếu)."""
        try:
            session = ot.approve_ticket(request.user, _int(session_id), approve=decision == 'approve',
                                        note=request.data.get('note') or '')
        except StaffTaskError as exc:
            return _bad(exc.message)
        session = OvertimeSession.objects.select_related('lead').get(pk=session.pk)
        return Response(serialize_session(session, viewer=request.user))

    @action(detail=False, methods=['post'], url_path=r'tickets/(?P<session_id>[0-9]+)/cancel')
    def ticket_cancel(self, request, session_id=None):
        """Hủy cả phiếu OT (xin nhầm, trùng, không làm…) — chỉ người duyệt OT, bắt buộc lý do.
        Phiếu chưa bắt đầu: bỏ cả ô Tăng ca, báo Telegram. Phiếu đã làm: giờ đã ghi nhận bị gỡ khỏi Bảng OT.
        Không xóa cứng: phiếu + nhật ký giữ lại để tra soát."""
        if not ot.can_review(request.user):
            return _bad('Cần quyền Duyệt OT để hủy phiếu.', status.HTTP_403_FORBIDDEN)
        try:
            was_planned = OvertimeSession.objects.filter(pk=_int(session_id), status=OvertimeSession.STATUS_PLANNED).exists()
            session = ot.cancel_session(request.user, _int(session_id), reason=request.data.get('reason') or '')
        except StaffTaskError as exc:
            return _bad(exc.message)
        _telegram_after(session)
        if not was_planned:  # phiếu chưa bắt đầu đã có tin hủy riêng (_cancel_planned)
            try:
                from app.services import telegram_overtime
                telegram_overtime.notify_cancelled(session.id, request.user)
            except Exception:
                logger.warning('telegram ot cancel notice failed', exc_info=True)
        session = OvertimeSession.objects.select_related('lead').get(pk=session.pk)
        return Response(serialize_session(session, viewer=request.user))

    @action(detail=False, methods=['get', 'post'], url_path=r'tickets/(?P<session_id>[0-9]+)/leg')
    def ticket_leg(self, request, session_id=None):
        """Sửa chặng chọn nhầm của phiếu di chuyển (ot_travel.fix_leg) — chỉ người duyệt OT.
        GET = chiều hiện tại + việc chọn được (ot_travel.leg_jobs); POST {direction: out|back, source_type, source_id,
        reason} = đổi chiều và / hoặc việc (công trình đến), không đổi giờ / người / duyệt."""
        from app.services import ot_travel

        if not ot.can_review(request.user):
            return _bad('Cần quyền Duyệt OT để sửa chặng.', status.HTTP_403_FORBIDDEN)
        if request.method.lower() == 'get':
            session = OvertimeSession.objects.select_related('lead', 'staff_task', 'project_task').filter(
                pk=_int(session_id), ot_source__in=ot.TRAVEL_SOURCES).first()
            if session is None:
                return _bad('Không tìm thấy phiếu di chuyển.', status.HTTP_404_NOT_FOUND)
            return Response({
                'direction': 'out' if session.ot_source == ot_travel.OUT else 'back',
                'current': f'{session.source_type}:{session.source_id}',
                'route': ot_travel.trip_fields(session).get('travel_route') or '',
                'jobs': ot_travel.leg_jobs(session),
            })
        try:
            ot_travel.fix_leg(
                request.user, _int(session_id),
                direction=request.data.get('direction'),
                source_type=request.data.get('source_type'),
                source_id=request.data.get('source_id'),
                reason=request.data.get('reason') or '',
            )
        except StaffTaskError as exc:
            return _bad(exc.message)
        session = OvertimeSession.objects.select_related('lead').get(pk=_int(session_id))
        return Response(serialize_session(session, viewer=request.user))

    @action(detail=False, methods=['post'], url_path=r'tickets/(?P<session_id>[0-9]+)/adjust')
    def ticket_adjust(self, request, session_id=None):
        """Ghi giờ cả phiếu (quên bấm Bắt đầu / Xong việc): mọi người chưa duyệt cùng giờ, bắt buộc lý do."""
        try:
            ot.adjust_ticket(
                request.user, _int(session_id),
                started_at=_parse_moment(request.data.get('started_at')),
                ended_at=_parse_moment(request.data.get('ended_at')),
                reason=request.data.get('reason') or '',
            )
        except StaffTaskError as exc:
            return _bad(exc.message)
        session = OvertimeSession.objects.select_related('lead').get(pk=_int(session_id))
        return Response(serialize_session(session, viewer=request.user))

    @action(detail=True, methods=['post'])
    def adjust(self, request, pk=None):
        try:
            member = ot.adjust(
                request.user, _int(pk),
                started_at=_parse_moment(request.data.get('started_at')),
                ended_at=_parse_moment(request.data.get('ended_at')),
                reason=request.data.get('reason') or '',
            )
        except StaffTaskError as exc:
            return _bad(exc.message)
        return self._result(member)

    @action(detail=False, methods=['get'], url_path='schedule')
    def schedule(self, request):
        """
        GET hr/overtime-review/schedule/?from=YYYY-MM-DD&to=YYYY-MM-DD — giờ OT thực tế của phiên cho Lịch công tác.
        Khóa khớp dòng lịch: kind (maintenance | incident | construction | repair | project_task) + id + work_date.
        Quyền: hr_schedule.view hoặc hr_attendance.view. Không trả phiên đã hủy.
        """
        user = request.user
        if not (user_has_module_action(user, 'hr_schedule', 'view') or self._can_view(request)):
            return _bad('Không có quyền.', status.HTTP_403_FORBIDDEN)
        start = parse_date(request.query_params.get('from') or '')
        end = parse_date(request.query_params.get('to') or '')
        if not start or not end or end < start or (end - start).days > 400:
            return _bad('Khoảng ngày không hợp lệ.')
        sessions = (
            OvertimeSession.objects.filter(work_date__gte=start, work_date__lte=end)
            .exclude(status=OvertimeSession.STATUS_CANCELLED)
            .select_related('lead', 'staff_task', 'project_task')
            .prefetch_related('members__user')
            .order_by('work_date', 'started_at')
        )
        items = []
        for session in sessions:
            kind = 'project_task' if session.source_type == StaffTask.SOURCE_PROJECT else session.source_type
            items.append({
                'kind': kind,
                'id': session.project_task_id if kind == 'project_task' else session.source_id,
                'work_date': session.work_date.isoformat(),
                'session_id': session.id,
                'status': session.status,
                'status_label': session.get_status_display(),
                # approval: pre_approved / approved = phiếu đã được đồng ý; pending / post = còn chờ duyệt phiếu
                'approval': session.approval,
                'is_travel': ot.is_travel(session),
                'planned_start': _iso(session.planned_start),
                'planned_end': _iso(session.planned_end),
                'started_at': _iso(session.started_at),
                'ended_at': _iso(session.ended_at),
                'lead_name': _name(session.lead),
                'members': [
                    {
                        'user_id': m.user_id,
                        'name': _name(m.user),
                        'started_at': _iso(m.started_at),
                        'ended_at': _iso(m.left_at or session.ended_at),
                        'ot_minutes': m.ot_minutes,
                        'night_minutes': m.night_minutes,
                        'review_status': m.review_status,
                        'review_label': m.get_review_status_display(),
                        'confirm_status': m.confirm_status,
                        'flags': list(m.flags or []),
                    }
                    for m in session.members.all()
                ],
            })
        return Response(items)

    @action(detail=False, methods=['get'], url_path=r'photos/(?P<photo_id>[0-9]+)')
    def photo(self, request, photo_id=None):
        if not self._can_view(request):
            raise Http404('Không có ảnh')
        photo = WorkPhoto.objects.filter(pk=photo_id, phase__in=WorkPhoto.OT_PHASES, deleted_at__isnull=True).first()
        image = None
        if photo is not None:
            image = photo.thumb if request.query_params.get('variant') == 'thumb' and photo.thumb else photo.file
        try:
            path = image.path if image else ''
        except Exception:
            path = ''
        if not path or not os.path.isfile(path):
            raise Http404('Không có ảnh')
        response = FileResponse(open(path, 'rb'), content_type='image/jpeg')
        response['Cache-Control'] = 'private, max-age=3600'
        return response
