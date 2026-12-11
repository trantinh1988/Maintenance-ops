"""API Task nhân viên: timeline, trạng thái, bàn giao, nhật ký ảnh."""
import logging
import os
from datetime import datetime, timedelta

from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.db.models.functions import Coalesce
from django.http import FileResponse, Http404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from app.models import Project, StaffTask, WorkDailyNote, WorkPhoto
from app.overtime_views import OVERTIME_ACTIONS, OvertimeActionsMixin
from app.permissions import HasModulePermission
from app.services.staff_task_service import (
    PROJECT_STATUS_LABELS,
    SOURCE_LABELS,
    StaffTaskError,
    add_work_photo,
    delete_work_photo,
    list_daily_notes,
    mark_work_day,
    save_daily_note,
    handover_task,
    set_task_status,
    status_options as task_status_options,
    set_project_workflow_status,
    source_path,
    assignment_staff,
    executors_for_tasks,
    project_task_names_for_tasks,
    system_names_for_tasks,
    sync_open_sources,
    task_subject_ids,
    tasks_as_executor,
    executor_dates_for_user,
    user_oversees_tasks,
    user_can_see_source,
    work_dates_for_tasks,
)

OPEN = StaffTask.OPEN_STATUSES
VALID_STATUSES = {choice[0] for choice in StaffTask.STATUS_CHOICES}
CLOSED_LIMIT = 300
CLOSED_LIMIT_MAX = 1000
# Tải lại nền sau mỗi thao tác (light=1) bỏ qua đồng bộ toàn bộ phiếu nguồn
# nếu vừa đồng bộ trong khoảng này. Mở trang và nút Làm mới luôn đồng bộ.
SYNC_INTERVAL_SECONDS = 30
SYNC_CACHE_KEY = 'mo:staff_tasks:synced'



logger = logging.getLogger(__name__)

SYNC_LOCK_KEY = 'mo:staff_tasks:sync_lock'
SYNC_LOCK_SECONDS = 120


def _sync_sources(light=False):
    try:
        if light and cache.get(SYNC_CACHE_KEY):
            return
    except Exception:
        pass
    # Một lượt đồng bộ một lúc (2026-11-28): hai request cùng lúc đều thấy «chưa có» → tạo StaffTask trùng
    # (bảng không có ràng buộc unique — có dòng lịch sử trùng khóa). Request không lấy được khóa bỏ qua đồng bộ
    # và trả danh sách hiện có. Cache không ghi được (`add` trả None vì IGNORE_EXCEPTIONS) → đồng bộ như cũ.
    try:
        locked = cache.add(SYNC_LOCK_KEY, 1, SYNC_LOCK_SECONDS)
    except Exception:
        locked = None
    if locked is False:
        return
    try:
        sync_open_sources()
    except Exception:
        # Danh sách vẫn trả task đã có nếu đồng bộ gặp lỗi dữ liệu lẻ.
        import logging
        logging.getLogger(__name__).exception('staff task sync failed')
        return
    finally:
        if locked:
            try:
                cache.delete(SYNC_LOCK_KEY)
            except Exception:
                pass
    try:
        cache.set(SYNC_CACHE_KEY, 1, timeout=SYNC_INTERVAL_SECONDS)
    except Exception:
        pass


def _error(exc):
    return Response({'detail': exc.message}, status=status.HTTP_400_BAD_REQUEST)


def _serialize_task(task, *, photo_count=0, photo_previews=None, photo_dates=None, done_dates=None, note_dates=None, last_note=None, source_open_count=0, work_dates=None, executors_by_date=None, source_status='', system_name='', viewer_role='lead', ot_dates=None, project_task_names=None):
    assignee = task.assignee
    recipient = task.handed_over_to
    return {
        'id': task.id,
        'source_type': task.source_type,
        'source_label': SOURCE_LABELS.get(task.source_type, task.source_type),
        'source_id': task.source_id,
        'source_path': source_path(task.source_type, task.source_id),
        'source_status': source_status or '',
        'source_status_label': PROJECT_STATUS_LABELS.get(source_status, '') if task.source_type == StaffTask.SOURCE_PROJECT else '',
        'assignee_id': task.assignee_id,
        'assignee_name': getattr(assignee, 'full_name', '') or '',
        'executor_names': [],
        'executors_by_date': executors_by_date or {},
        'role': task.role,
        'viewer_role': viewer_role or 'lead',
        'status': task.status,
        'title': task.title,
        'site_name': task.site_name,
        'system_name': system_name or '',
        # Dự án: Công việc trên lưới ngày gần nhất — hiện dưới công trình thay tên hệ thống
        'project_task_names': project_task_names or [],
        'summary': task.summary,
        'start_at': task.start_at.isoformat() if task.start_at else None,
        'due_at': task.due_at.isoformat() if task.due_at else None,
        'work_dates': work_dates or [],
        # Ngày có ô Tăng ca (OT kế hoạch); ngày không nằm trong work_dates = «Chỉ OT»
        'ot_dates': ot_dates or [],
        'progress_note': task.progress_note,
        'handed_over_to_id': task.handed_over_to_id,
        'handed_over_to_name': getattr(recipient, 'full_name', '') or '',
        'handover_reason': task.handover_reason,
        'handover_note': task.handover_note,
        'handed_over_at': task.handed_over_at.isoformat() if task.handed_over_at else None,
        'parent_task_id': task.parent_task_id,
        'completed_at': task.completed_at.isoformat() if task.completed_at else None,
        'photo_count': photo_count,
        'photo_previews': photo_previews or [],
        'photo_dates': photo_dates or [],
        'done_dates': done_dates or [],
        'note_dates': note_dates or [],
        'last_note': last_note,
        'source_open_count': source_open_count,
        'updated_at': task.updated_at.isoformat() if task.updated_at else None,
    }


def _local_iso(value):
    if not value:
        return None
    if timezone.is_aware(value):
        value = timezone.localtime(value)
    return value.isoformat()


def _serialize_photo(photo):
    uploader = photo.uploaded_by
    return {
        'id': photo.id,
        'source_type': photo.source_type,
        'source_id': photo.source_id,
        'work_date': photo.work_date.isoformat(),
        'phase': photo.phase,
        'caption': photo.caption,
        'taken_at': _local_iso(photo.taken_at),
        'uploaded_by_id': photo.uploaded_by_id,
        'uploaded_by_name': getattr(uploader, 'full_name', '') or '',
        'width': photo.width,
        'height': photo.height,
        'file_size': photo.file_size,
        'created_at': _local_iso(photo.created_at),
    }


def _serialize_note(note):
    author = note.updated_by
    return {
        'id': note.id,
        'source_type': note.source_type,
        'source_id': note.source_id,
        'work_date': note.work_date.isoformat(),
        'body': note.body,
        'done': note.done_at is not None,
        'done_at': _local_iso(note.done_at),
        'updated_by_name': getattr(author, 'full_name', '') or '',
        'updated_at': _local_iso(note.updated_at),
    }


def _ot_plan_dates(pairs):
    """{(loại, id phiếu): {ngày ISO: {user_id}}} — ô Tăng ca trên lưới (OvertimePlanCell) quanh hôm nay.

    Bảng công việc hiện cả ngày chỉ có ô Tăng ca (không có ca trên lưới) với nhãn «Chỉ OT» (2026-11-12).
    """
    from .models import OvertimePlanCell

    if not pairs:
        return {}
    today = timezone.localdate()
    q = Q()
    for source_type, source_id in pairs:
        q |= Q(source_type=source_type, source_id=source_id)
    out = {}
    for source_type, source_id, work_date, user_id in OvertimePlanCell.objects.filter(
        q, work_date__gte=today - timedelta(days=OT_DATES_PAST), work_date__lte=today + timedelta(days=OT_DATES_AHEAD),
    ).values_list('source_type', 'source_id', 'work_date', 'user_id'):
        out.setdefault((source_type, source_id), {}).setdefault(work_date.isoformat(), set()).add(user_id)
    return out


OT_DATES_PAST = 14
OT_DATES_AHEAD = 45


def _attach_photo_meta(tasks, executor_dates=None, viewer_ids=None):
    if not tasks:
        return []
    pairs = {(task.source_type, task.source_id) for task in tasks}
    photo_q = Q()
    open_q = Q()
    for source_type, source_id in pairs:
        photo_q |= Q(source_type=source_type, source_id=source_id)
        open_q |= Q(source_type=source_type, source_id=source_id, status__in=OPEN)
    grouped = {}
    photo_dates = {}
    done_dates = {}
    note_dates = {}
    last_notes = {}
    if photo_q:
        for photo in WorkPhoto.objects.filter(photo_q, deleted_at__isnull=True).order_by('-created_at'):
            key = (photo.source_type, photo.source_id)
            bucket = grouped.setdefault(key, [])
            bucket.append(photo.id)
            if photo.work_date:
                days = photo_dates.setdefault(key, [])
                iso = photo.work_date.isoformat()
                if iso not in days:
                    days.append(iso)
        for note in WorkDailyNote.objects.filter(photo_q).order_by('work_date'):
            key = (note.source_type, note.source_id)
            iso = note.work_date.isoformat()
            if note.done_at is not None:
                days = done_dates.setdefault(key, [])
                if iso not in days:
                    days.append(iso)
            body = (note.body or '').strip()
            if body:
                days = note_dates.setdefault(key, [])
                if iso not in days:
                    days.append(iso)
                last_notes[key] = {'work_date': iso, 'body': body[:200]}
    open_counts = {}
    if open_q:
        for row in StaffTask.objects.filter(open_q).values_list('source_type', 'source_id'):
            open_counts[row] = open_counts.get(row, 0) + 1
    scheduled = work_dates_for_tasks(tasks)
    executors = executors_for_tasks(tasks)
    project_ids = [task.source_id for task in tasks if task.source_type == StaffTask.SOURCE_PROJECT]
    project_status = dict(
        Project.objects.filter(pk__in=project_ids).values_list('id', 'status')
    ) if project_ids else {}
    systems = system_names_for_tasks(tasks)
    project_task_names = project_task_names_for_tasks(tasks, viewer_ids)
    ot_plan = _ot_plan_dates(pairs)
    viewer_ids = set(viewer_ids or ())
    payload = []
    for task in tasks:
        key = (task.source_type, task.source_id)
        ids = grouped.get(key) or []
        viewer_role = getattr(task, 'viewer_role', None) or 'lead'
        dates = scheduled.get(key, [])
        ot_days = ot_plan.get(key, {})
        if viewer_role == 'executor':
            allowed = set((executor_dates or {}).get(key, []))
            dates = [day for day in dates if day in allowed]
            ot_dates = sorted(day for day, users in ot_days.items() if users & viewer_ids)
            if not dates and not ot_dates:
                continue
        else:
            ot_dates = sorted(ot_days)
        payload.append(_serialize_task(
            task,
            photo_count=len(ids),
            photo_previews=[{'id': photo_id} for photo_id in ids[:3]],
            source_open_count=open_counts.get(key, 0),
            work_dates=dates,
            executors_by_date=executors.get(key, {}),
            source_status=project_status.get(task.source_id, '') if task.source_type == StaffTask.SOURCE_PROJECT else '',
            system_name=systems.get(key, ''),
            photo_dates=sorted(photo_dates.get(key, [])),
            done_dates=done_dates.get(key, []),
            note_dates=note_dates.get(key, []),
            last_note=last_notes.get(key),
            viewer_role=viewer_role,
            ot_dates=ot_dates,
            project_task_names=project_task_names.get((task.source_type, task.source_id, viewer_role)),
        ))
    _attach_ot_badges(payload, pairs)
    _attach_field_extras(payload, tasks)
    return payload


def _attach_field_extras(payload, tasks):
    """Khu vực + mức độ (sự cố) trên thẻ việc — chỉ đọc, lỗi thì bỏ qua."""
    from app.services.task_field_context import list_extras

    try:
        extras = list_extras(tasks)
    except Exception:
        logger.warning('task field extras failed', exc_info=True)
        extras = {}
    for item in payload:
        extra = extras.get((item.get('source_type'), item.get('source_id'))) or {}
        item['zone_name'] = extra.get('zone_name') or ''
        item['priority'] = extra.get('priority') or ''


def _attach_ot_badges(payload, pairs):
    """Badge + dòng tiến trình OT trên thẻ việc (đặc tả OT 8.2) — lỗi / chưa bật thì bỏ qua."""
    from app.services.ot_flow import card_badges
    from app.services.overtime_settings import get_ot_settings

    try:
        badges = card_badges(pairs) if get_ot_settings().enabled else {}
    except Exception:
        logger.warning('ot card badges failed', exc_info=True)
        badges = {}
    for item in payload:
        item['ot'] = badges.get((item.get('source_type'), item.get('source_id')))


class StaffTaskViewSet(OvertimeActionsMixin, viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated, HasModulePermission]
    module_key = 'tasks'
    pagination_class = None
    parser_classes = [JSONParser, FormParser, MultiPartParser]
    module_action_map = {
        'list': 'view',
        'retrieve': 'view',
        'assignees': 'view',
        'source_summary': 'view',
        'photos': 'view',
        'notes': 'view',
        'day_done': 'view',
        'photo_file': 'view',
        'set_status': 'view',
        'status_options': 'view',
        'handover': 'view',
        'upload_photo': 'view',
        'delete_photo': 'view',
        'context': 'view',
        'project_log': 'view',
        'construction_progress': 'view',
        **OVERTIME_ACTIONS,
    }

    def get_queryset(self):
        qs = StaffTask.objects.select_related('assignee', 'handed_over_to')
        user = self.request.user
        if not user_oversees_tasks(user):
            qs = qs.filter(assignee_id__in=task_subject_ids(user))
        return qs

    def list(self, request):
        _sync_sources(light=request.query_params.get('light') in ('1', 'true'))

        qs = self.get_queryset()
        source_type = (request.query_params.get('source_type') or '').strip()
        if source_type:
            qs = qs.filter(source_type=source_type)
        source_id = request.query_params.get('source_id')
        if source_id:
            try:
                source_id = int(source_id)
            except (TypeError, ValueError):
                return Response({'detail': 'Phiếu nguồn không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
            qs = qs.filter(source_id=source_id)
        status_param = (request.query_params.get('status') or '').strip()
        statuses = [
            part.strip() for part in status_param.split(',')
            if part.strip() in VALID_STATUSES
        ] if status_param else []
        if not statuses:
            statuses = list(OPEN)
        qs = qs.filter(status__in=statuses)
        if user_oversees_tasks(request.user):
            assignee_id = request.query_params.get('assignee_id')
            if assignee_id:
                qs = qs.filter(assignee_id=assignee_id)
        date_from = parse_date(request.query_params.get('date_from') or '')
        date_to = parse_date(request.query_params.get('date_to') or '')
        if date_from and date_to:
            start = timezone.make_aware(datetime.combine(date_from, datetime.min.time()))
            end = timezone.make_aware(datetime.combine(date_to, datetime.max.time()))
            qs = qs.filter(
                Q(start_at__isnull=True) | Q(start_at__lte=end),
                Q(due_at__isnull=True) | Q(due_at__gte=start),
            )
        open_statuses = [item for item in statuses if item in OPEN]
        closed_statuses = [item for item in statuses if item not in OPEN]
        closed_from = parse_date(request.query_params.get('closed_from') or '')
        closed_start = timezone.make_aware(
            datetime.combine(closed_from, datetime.min.time()),
        ) if closed_from else None
        tasks = []
        if open_statuses:
            tasks.extend(qs.filter(status__in=open_statuses).order_by('due_at', 'start_at', '-id')[:500])
        if closed_statuses:
            # Việc đã kết thúc: mới nhất trước, để danh sách dài không đẩy việc vừa xong ra khỏi giới hạn.
            closed = qs.filter(status__in=closed_statuses).annotate(
                closed_at=Coalesce('completed_at', 'handed_over_at', 'updated_at'),
            )
            if closed_start:
                closed = closed.filter(closed_at__gte=closed_start)
            try:
                limit = int(request.query_params.get('closed_limit') or CLOSED_LIMIT)
            except (TypeError, ValueError):
                limit = CLOSED_LIMIT
            limit = max(1, min(limit, CLOSED_LIMIT_MAX))
            tasks.extend(closed.order_by('-closed_at', '-id')[:limit])
        executor_dates = {}
        if not user_oversees_tasks(request.user):
            owned = {(task.source_type, task.source_id) for task in tasks}
            for task in tasks_as_executor(
                request.user,
                statuses=statuses,
                source_type=source_type,
                source_id=source_id,
            ):
                if (task.source_type, task.source_id) in owned:
                    continue
                if date_from and date_to:
                    if task.start_at and task.start_at > end:
                        continue
                    if task.due_at and task.due_at < start:
                        continue
                if closed_start and task.status not in OPEN:
                    stamp = task.completed_at or task.handed_over_at or task.updated_at
                    if stamp and stamp < closed_start:
                        continue
                owned.add((task.source_type, task.source_id))
                tasks.append(task)
            executor_dates = executor_dates_for_user(request.user)
            subjects = task_subject_ids(request.user)
            for task in tasks:
                if getattr(task, 'viewer_role', None) == 'executor':
                    continue
                task.viewer_role = 'lead' if task.assignee_id in subjects else 'executor'
        return Response({'results': _attach_photo_meta(tasks, executor_dates, viewer_ids=task_subject_ids(request.user))})

    def retrieve(self, request, pk=None):
        task = self.get_object()
        payload = _attach_photo_meta([task])
        return Response(payload[0] if payload else _serialize_task(task))

    @action(detail=False, methods=['get'])
    def assignees(self, request):
        query = (request.query_params.get('q') or '').strip().casefold()
        data = []
        for user in assignment_staff():
            name = user.full_name or ''
            code = user.employee_code or ''
            if query and query not in name.casefold() and query not in code.casefold():
                continue
            data.append({
                'id': user.id,
                'full_name': name,
                'employee_code': code,
                'department': user.department or '',
            })
            if len(data) >= 300:
                break
        return Response(data)

    @action(detail=False, methods=['get'])
    def context(self, request):
        """Bối cảnh hiện trường của một việc (chỉ đọc): ?source_type=&source_id=&part=overview|equipment|previous.

        Quyền = được thấy việc trên Bảng công việc (`user_can_see_source`), không cần quyền
        Xem module nguồn. Không gọi đồng bộ phiếu nguồn, không ghi gì.
        """
        from app.services import task_field_context

        source_type = (request.query_params.get('source_type') or '').strip()
        part = (request.query_params.get('part') or 'overview').strip()
        try:
            source_id = int(request.query_params.get('source_id'))
        except (TypeError, ValueError):
            return Response({'detail': 'Phiếu nguồn không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if source_type not in SOURCE_LABELS:
            return Response({'detail': 'Loại việc không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if part not in ('overview', 'equipment', 'previous'):
            return Response({'detail': 'Phần thông tin không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if not user_can_see_source(request.user, source_type, source_id):
            return Response({'detail': 'Không tìm thấy việc.'}, status=status.HTTP_404_NOT_FOUND)
        if part == 'previous':
            data = task_field_context.previous(source_type, source_id, request.user)
        elif part == 'equipment':
            data = task_field_context.equipment(source_type, source_id)
        else:
            data = task_field_context.overview(source_type, source_id)
        if data is None:
            return Response({'detail': 'Phiếu nguồn không còn.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(data)

    @action(detail=False, methods=['get'], url_path='source-summary')
    def source_summary(self, request):
        source_type = (request.query_params.get('source_type') or '').strip()
        source_id = request.query_params.get('source_id')
        if source_type not in SOURCE_LABELS or not source_id:
            return Response({'detail': 'Thiếu phiếu nguồn.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            source_id = int(source_id)
        except (TypeError, ValueError):
            return Response({'detail': 'Phiếu nguồn không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if not user_can_see_source(request.user, source_type, source_id):
            return Response({'detail': 'Bạn không có việc trên phiếu này.'}, status=status.HTTP_404_NOT_FOUND)
        rows = list(
            StaffTask.objects.filter(source_type=source_type, source_id=source_id)
            .select_related('assignee')
            .order_by('status', 'assignee__full_name')
        )
        open_count = sum(1 for row in rows if row.status in OPEN)
        done_count = sum(1 for row in rows if row.status == StaffTask.STATUS_DONE)
        photo_count = WorkPhoto.objects.filter(
            source_type=source_type,
            source_id=source_id,
            deleted_at__isnull=True,
        ).count()
        return Response({
            'source_type': source_type,
            'source_label': SOURCE_LABELS.get(source_type, source_type),
            'source_id': source_id,
            'source_path': source_path(source_type, source_id),
            'open_count': open_count,
            'done_count': done_count,
            'photo_count': photo_count,
            'all_parts_done': open_count == 0 and done_count > 0,
            'assignees': [
                {
                    'task_id': row.id,
                    'user_id': row.assignee_id,
                    'name': row.assignee.full_name if row.assignee_id else '',
                    'role': row.role,
                    'status': row.status,
                }
                for row in rows if row.status in OPEN or row.status == StaffTask.STATUS_DONE
            ],
        })

    @action(detail=True, methods=['post'], url_path='status')
    def set_status(self, request, pk=None):
        task = self.get_object()
        status_value = (request.data.get('status') or '').strip()
        try:
            if task.source_type == StaffTask.SOURCE_PROJECT:
                task = set_project_workflow_status(
                    task,
                    status_value,
                    actor=request.user,
                    progress_note=request.data.get('progress_note'),
                )
            else:
                task = set_task_status(
                    task,
                    status_value,
                    actor=request.user,
                    progress_note=request.data.get('progress_note'),
                    completed_at=request.data.get('completed_at') or None,
                    reason=request.data.get('reason') or None,
                )
        except StaffTaskError as exc:
            return _error(exc)
        payload = _attach_photo_meta([task])
        return Response(payload[0] if payload else _serialize_task(task))

    @action(detail=True, methods=['get'], url_path='status-options')
    def status_options(self, request, pk=None):
        """Lùi về Chờ thực hiện / Mở lại việc đã hoàn thành có được không, kèm lý do (staff_task_service.status_options)."""
        task = self.get_object()
        if task.source_type == StaffTask.SOURCE_PROJECT:
            return Response({'back': {'allowed': False}, 'reopen': {'allowed': False}})
        return Response(task_status_options(task, request.user))

    @action(detail=True, methods=['post'])
    def handover(self, request, pk=None):
        task = self.get_object()
        try:
            task, child = handover_task(
                task,
                request.data.get('to_user_id'),
                actor=request.user,
                reason=request.data.get('reason') or '',
                note=request.data.get('note') or '',
            )
        except StaffTaskError as exc:
            return _error(exc)
        handed = _attach_photo_meta([task])
        return Response({
            'task': handed[0] if handed else _serialize_task(task),
            'next_task_id': child.id if child else None,
        })

    @action(detail=False, methods=['get', 'post'])
    def photos(self, request):
        source_type = (request.query_params.get('source_type') or request.data.get('source_type') or '').strip()
        raw_id = request.query_params.get('source_id') or request.data.get('source_id')
        if source_type not in SOURCE_LABELS or not raw_id:
            return Response({'detail': 'Thiếu phiếu nguồn.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            source_id = int(raw_id)
        except (TypeError, ValueError):
            return Response({'detail': 'Phiếu nguồn không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if not user_can_see_source(request.user, source_type, source_id):
            return Response({'detail': 'Bạn không có việc trên phiếu này.'}, status=status.HTTP_404_NOT_FOUND)

        if request.method.lower() == 'get':
            photos = WorkPhoto.objects.filter(
                source_type=source_type,
                source_id=source_id,
                deleted_at__isnull=True,
            ).select_related('uploaded_by')
            work_date = parse_date(request.query_params.get('work_date') or '')
            if work_date:
                photos = photos.filter(work_date=work_date)
            return Response([_serialize_photo(photo) for photo in photos])

        work_date = parse_date(str(request.data.get('work_date') or ''))
        uploaded = request.FILES.get('file')
        if uploaded is None:
            return Response({'detail': 'Chọn một ảnh.'}, status=status.HTTP_400_BAD_REQUEST)
        # Nhật ký công trình: ảnh gửi từ một Công việc dự án → gắn thẳng vào Công việc đó.
        project_task = None
        raw_task = request.data.get('project_task_id')
        if raw_task not in (None, ''):
            from app.models import ProjectTask
            try:
                project_task = ProjectTask.objects.filter(
                    id=int(raw_task), project_id=source_id,
                ).first() if source_type == 'project' else None
            except (TypeError, ValueError):
                project_task = None
            if project_task is None:
                return Response({'detail': 'Công việc không thuộc dự án này.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            with transaction.atomic():
                photo = add_work_photo(
                    request.user,
                    source_type=source_type,
                    source_id=source_id,
                    work_date=work_date,
                    phase=(request.data.get('phase') or WorkPhoto.PHASE_DURING).strip(),
                    caption=request.data.get('caption') or '',
                    uploaded=uploaded,
                )
                if project_task is not None:
                    from app.services.project_daily_log import link_photo
                    link_photo(photo, project_task)
        except StaffTaskError as exc:
            return _error(exc)
        return Response(_serialize_photo(photo), status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get', 'post'], url_path='project-log')
    def project_log(self, request):
        """Khối «Công việc ngày dd/mm» của việc Dự án (nhật ký công trình).
        GET ?project_id=&work_date= · POST {project_id, task_id, work_date, body?, done?, progress?}."""
        from app.models import Project
        from app.services.project_daily_log import DailyLogError, day_entries, save_entry, set_progress

        data = request.query_params if request.method.lower() == 'get' else request.data
        try:
            project_id = int(data.get('project_id'))
        except (TypeError, ValueError):
            return Response({'detail': 'Thiếu dự án.'}, status=status.HTTP_400_BAD_REQUEST)
        if not user_can_see_source(request.user, 'project', project_id):
            return Response({'detail': 'Bạn không có việc trên dự án này.'}, status=status.HTTP_404_NOT_FOUND)
        project = Project.objects.filter(id=project_id).first()
        if project is None:
            return Response({'detail': 'Không tìm thấy dự án.'}, status=status.HTTP_404_NOT_FOUND)
        work_date = parse_date(str(data.get('work_date') or '')) or timezone.localdate()
        if request.method.lower() == 'post':
            body = data.get('body') if 'body' in data else None
            done = None
            if 'done' in data:
                raw = data.get('done')
                done = raw if isinstance(raw, bool) else str(raw).lower() in ('1', 'true', 'yes')
            try:
                task_id = int(data.get('task_id') or 0)
                has_progress = 'progress' in data and data.get('progress') not in (None, '')
                if has_progress:
                    set_progress(request.user, project, task_id, data.get('progress'), work_date=work_date)
                if body is not None or done is not None or not has_progress:
                    save_entry(request.user, project, task_id, work_date, body=body, done=done)
            except PermissionError as exc:
                return Response({'detail': str(exc)}, status=status.HTTP_403_FORBIDDEN)
            except (DailyLogError, ValueError) as exc:
                return Response({'detail': str(exc) or 'Dữ liệu không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        return Response(day_entries(project, work_date, user=request.user))

    @action(detail=False, methods=['get', 'post'], url_path='construction-progress')
    def construction_progress(self, request):
        """% tiến độ Hạng mục nhỏ (services/construction_progress.py).
        GET ?work_id= · POST {work_id, progress, work_date?} — chỉ hôm nay."""
        from app.models import ConstructionWork
        from app.services.construction_progress import ProgressError, payload, set_progress

        data = request.query_params if request.method.lower() == 'get' else request.data
        try:
            work_id = int(data.get('work_id'))
        except (TypeError, ValueError):
            return Response({'detail': 'Thiếu hạng mục.'}, status=status.HTTP_400_BAD_REQUEST)
        if not user_can_see_source(request.user, 'construction', work_id):
            return Response({'detail': 'Bạn không có việc trên hạng mục này.'}, status=status.HTTP_404_NOT_FOUND)
        work = ConstructionWork.objects.filter(pk=work_id).first()
        if work is None:
            return Response({'detail': 'Không tìm thấy hạng mục.'}, status=status.HTTP_404_NOT_FOUND)
        if request.method.lower() == 'post':
            work_date = parse_date(str(data.get('work_date') or '')) if data.get('work_date') else None
            try:
                work = set_progress(request.user, work_id, data.get('progress'), work_date=work_date)
            except PermissionError as exc:
                return Response({'detail': str(exc)}, status=status.HTTP_403_FORBIDDEN)
            except ProgressError as exc:
                return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(payload(request.user, work))

    @action(detail=False, methods=['get', 'post'])
    def notes(self, request):
        source_type = (request.query_params.get('source_type') or request.data.get('source_type') or '').strip()
        raw_id = request.query_params.get('source_id') or request.data.get('source_id')
        if source_type not in SOURCE_LABELS or not raw_id:
            return Response({'detail': 'Thiếu phiếu nguồn.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            source_id = int(raw_id)
        except (TypeError, ValueError):
            return Response({'detail': 'Phiếu nguồn không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if not user_can_see_source(request.user, source_type, source_id):
            return Response({'detail': 'Bạn không có việc trên phiếu này.'}, status=status.HTTP_404_NOT_FOUND)
        if request.method.lower() == 'get':
            return Response([_serialize_note(note) for note in list_daily_notes(source_type, source_id)])
        work_date = parse_date(str(request.data.get('work_date') or ''))
        try:
            note = save_daily_note(
                request.user,
                source_type=source_type,
                source_id=source_id,
                work_date=work_date,
                body=request.data.get('body') if request.data.get('body') is not None else request.data.get('progress_note') or '',
            )
        except StaffTaskError as exc:
            return _error(exc)
        if note is None:
            return Response({'work_date': work_date.isoformat() if work_date else '', 'body': '', 'done': False})
        return Response(_serialize_note(note))

    @action(detail=False, methods=['post'], url_path='day-done')
    def day_done(self, request):
        source_type = (request.data.get('source_type') or '').strip()
        raw_id = request.data.get('source_id')
        if source_type not in SOURCE_LABELS or not raw_id:
            return Response({'detail': 'Thiếu phiếu nguồn.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            source_id = int(raw_id)
        except (TypeError, ValueError):
            return Response({'detail': 'Phiếu nguồn không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if not user_can_see_source(request.user, source_type, source_id):
            return Response({'detail': 'Bạn không có việc trên phiếu này.'}, status=status.HTTP_404_NOT_FOUND)
        work_date = parse_date(str(request.data.get('work_date') or ''))
        try:
            note, completed = mark_work_day(
                request.user,
                source_type=source_type,
                source_id=source_id,
                work_date=work_date,
                done=bool(request.data.get('done')),
            )
        except StaffTaskError as exc:
            return _error(exc)
        body = _serialize_note(note) if note is not None else {
            'work_date': work_date.isoformat() if work_date else '',
            'body': '',
            'done': False,
            'done_at': None,
        }
        if completed is not None:
            payload = _attach_photo_meta([completed])
            body['task'] = payload[0] if payload else _serialize_task(completed)
        return Response(body)

    @action(detail=False, methods=['get'], url_path=r'photos/(?P<photo_id>[0-9]+)/file')
    def photo_file(self, request, photo_id=None):
        photo = WorkPhoto.objects.filter(pk=photo_id, deleted_at__isnull=True).first()
        if photo is None or not user_can_see_source(request.user, photo.source_type, photo.source_id):
            raise Http404('Không có ảnh')
        variant = (request.query_params.get('variant') or 'full').strip()
        image = photo.thumb if variant == 'thumb' and photo.thumb else photo.file
        if not image:
            raise Http404('Không có ảnh')
        try:
            file_path = image.path
        except Exception as exc:
            raise Http404('Không có ảnh') from exc
        if not os.path.isfile(file_path):
            raise Http404('Không tìm thấy file ảnh')
        response = FileResponse(open(file_path, 'rb'), content_type='image/jpeg')
        response['Cache-Control'] = 'private, max-age=3600'
        return response

    @action(detail=False, methods=['delete'], url_path=r'photos/(?P<photo_id>[0-9]+)')
    def delete_photo(self, request, photo_id=None):
        photo = WorkPhoto.objects.filter(pk=photo_id).first()
        if photo is None or not user_can_see_source(request.user, photo.source_type, photo.source_id):
            return Response({'detail': 'Không có ảnh.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            delete_work_photo(photo, request.user)
        except StaffTaskError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)
