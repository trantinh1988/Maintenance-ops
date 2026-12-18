"""
Warehouse / materials lifecycle: checkout, checkin, auto-create Repair,
resolve assignment location from Điều phối công việc.
"""
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from app.models import (
    EquipmentAsset,
    EquipmentMovement,
    EquipmentMovementEvent,
    Incident,
    Repair,
    Project,
    Building,
    PersonnelTask,
    ConstructionWork,
    ConstructionWorkAssignment,
    ConstructionWorkDailyStaffing,
    ProjectTaskDailyStaffing,
    User,
    UserBuildingAssignment,
)


ACTIVE_TASK_STATUSES = ('active', 'in_progress')
COMPLETED_TASK_STATUSES = ('completed', 'done')

# Đã xuất kho = đang ở chỗ người mượn (dự án / bảo trì / sự cố / thi công / cá nhân / phiếu sửa chữa)
ALLOCATED_LIFECYCLE_STATUSES = (
    EquipmentAsset.LIFECYCLE_ALLOCATED_PROJECT,
    EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE,
    EquipmentAsset.LIFECYCLE_ALLOCATED_INCIDENT,
    EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
    EquipmentAsset.LIFECYCLE_ALLOCATED_PERSONAL,
    EquipmentAsset.LIFECYCLE_ALLOCATED_REPAIR,
)
# Thiết bị hỏng của chính kho, chờ xử lý tiếp
EXCEPTION_LIFECYCLE_STATUSES = (
    EquipmentAsset.LIFECYCLE_UNDER_REPAIR,
    EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT,
)
CONDITION_VALUES = {'good', 'fair', 'damaged'}
MAX_BATCH_ITEMS = 100
# Cho phép lệch giờ máy người dùng một chút khi ghi giờ trả
RETURN_CLOCK_SKEW_MINUTES = 10


def first_error_message(exc):
    """Câu lỗi đầu tiên trong ValidationError (dict / list / chuỗi)."""
    detail = getattr(exc, 'detail', exc)
    while isinstance(detail, (dict, list)):
        if not detail:
            return ''
        detail = next(iter(detail.values())) if isinstance(detail, dict) else detail[0]
    return str(detail)


def _active_borrower(borrower_id, field='borrower_id'):
    """Người mượn / người giữ phải là nhân viên còn làm việc."""
    try:
        pk = int(borrower_id)
    except (TypeError, ValueError):
        raise ValidationError({field: 'Bắt buộc chọn người mượn.'})
    user = User.objects.filter(pk=pk).first()
    if not user:
        raise ValidationError({field: 'Không tìm thấy nhân viên.'})
    if (user.status or '') != 'active' or getattr(user, 'is_terminated', False):
        raise ValidationError({field: f'{user.full_name or user.username} đã ngừng hoạt động hoặc nghỉ việc.'})
    return user


def _clean_ids(raw, field):
    if not isinstance(raw, (list, tuple)):
        raise ValidationError({field: 'Phải là danh sách.'})
    ids = []
    for value in raw:
        try:
            pk = int(value)
        except (TypeError, ValueError):
            raise ValidationError({field: 'Mã không hợp lệ.'})
        if pk not in ids:
            ids.append(pk)
    if not ids:
        raise ValidationError({field: 'Chọn ít nhất một thiết bị.'})
    if len(ids) > MAX_BATCH_ITEMS:
        raise ValidationError({field: f'Tối đa {MAX_BATCH_ITEMS} thiết bị một lần.'})
    return ids


def log_event(movement, kind, actor=None, note='', **data):
    """Ghi một dòng nhật ký phiếu (xuất, chuyển, gia hạn, cố định, nhận trả, việc đã xong)."""
    return EquipmentMovementEvent.objects.create(
        movement=movement,
        kind=kind,
        actor=actor if getattr(actor, 'pk', None) else None,
        note=(note or '')[:2000],
        data={k: v for k, v in data.items() if v not in (None, '')},
    )


def _iso(dt):
    return dt.isoformat() if dt else None


LOCATION_MODE_AUTO = 'auto'
LOCATION_MODE_LOCK = 'lock'
LOCATION_MODE_FOLLOW = 'follow'


def _wants_location_lock(data, asset, destination_type):
    """
    Cố định tại công trình hay đi theo người mượn:
    location_mode = lock | follow | auto (mặc định: theo loại công cụ - dụng cụ «Để tại công trình»).
    Vẫn nhận location_locked (bool) kiểu cũ.
    """
    if destination_type not in _SITE_LOCK_DESTINATIONS:
        return False
    mode = (data.get('location_mode') or '').strip().lower()
    if mode == LOCATION_MODE_LOCK:
        return True
    if mode == LOCATION_MODE_FOLLOW:
        return False
    if not mode and 'location_locked' in data:
        return _as_bool(data.get('location_locked'))
    category = getattr(asset, 'category', None)
    return bool(category and category.stays_on_site)


def resolve_movement_building_name(movement):
    """
    Tên công trình / nơi hiển thị trên phiếu xuất–trả.
    Thi công gắn ConstructionWork (không có Building FK) → lấy building_name của hạng mục.
    """
    if movement is None:
        return None
    if getattr(movement, 'building_id', None):
        building = getattr(movement, 'building', None)
        if building and building.name:
            return building.name
    cw = getattr(movement, 'construction_work', None)
    if cw:
        name = (cw.building_name or '').strip()
        if name:
            return name
    repair = getattr(movement, 'target_repair', None)
    if repair:
        name = (repair.building_name or '').strip()
        if name:
            return name
    return None


def _next_asset_code():
    year = timezone.now().year
    prefix = f'TB-{year}-'
    last = (
        EquipmentAsset.objects.filter(asset_code__startswith=prefix)
        .order_by('-asset_code')
        .values_list('asset_code', flat=True)
        .first()
    )
    seq = 1
    if last:
        try:
            seq = int(str(last).split('-')[-1]) + 1
        except (TypeError, ValueError):
            seq = EquipmentAsset.objects.count() + 1
    return f'{prefix}{seq:04d}'


def _next_code_with_prefix(prefix, *, field='code'):
    """Sinh mã tuần tự YYYY-NNNN theo prefix, không trùng với mã đã dùng trên field."""
    last = (
        EquipmentMovement.objects.filter(**{f'{field}__startswith': prefix})
        .order_by(f'-{field}')
        .values_list(field, flat=True)
        .first()
    )
    seq = 1
    if last:
        try:
            seq = int(str(last).split('-')[-1]) + 1
        except (TypeError, ValueError):
            seq = EquipmentMovement.objects.count() + 1
    return f'{prefix}{seq:04d}'


def _next_movement_code():
    """Mã dòng / số phiếu mượn: PM-YYYY-NNNN."""
    year = timezone.now().year
    return _next_code_with_prefix(f'PM-{year}-', field='code')


def _next_return_slip_code():
    """Số phiếu trả riêng: PT-YYYY-NNNN — không trùng với phiếu mượn PM."""
    year = timezone.now().year
    prefix = f'PT-{year}-'
    # Quét cả return_slip_code và code (phòng trường hợp dữ liệu cũ)
    candidates = list(
        EquipmentMovement.objects.filter(return_slip_code__startswith=prefix)
        .order_by('-return_slip_code')
        .values_list('return_slip_code', flat=True)[:1]
    )
    seq = 1
    if candidates:
        try:
            seq = int(str(candidates[0]).split('-')[-1]) + 1
        except (TypeError, ValueError):
            seq = 1
    return f'{prefix}{seq:04d}'


def _site_match_kwargs(*, destination_type, building_id, project_id, construction_work_id, target_repair_id):
    """Khóa công trình / đích xuất để nhóm phiếu."""
    if destination_type == EquipmentMovement.DEST_PROJECT:
        return {'project_id': project_id}
    if destination_type in (EquipmentMovement.DEST_MAINTENANCE, EquipmentMovement.DEST_INCIDENT):
        return {'building_id': building_id}
    if destination_type == EquipmentMovement.DEST_CONSTRUCTION:
        return {'construction_work_id': construction_work_id}
    if destination_type == EquipmentMovement.DEST_REPAIR:
        return {'target_repair_id': target_repair_id}
    return {}


def resolve_slip_code(
    *,
    destination_type,
    borrower_id,
    checkout_at,
    building_id=None,
    project_id=None,
    construction_work_id=None,
    target_repair_id=None,
):
    """
    Phiếu mượn (PM): cùng công trình + loại xuất + người mượn + ngày mượn → cùng slip_code.
    """
    from datetime import datetime, time, timedelta

    if not checkout_at or not borrower_id or not destination_type:
        return None

    local_dt = timezone.localtime(checkout_at)
    day_start = timezone.make_aware(datetime.combine(local_dt.date(), time.min))
    day_end = day_start + timedelta(days=1)

    site = _site_match_kwargs(
        destination_type=destination_type,
        building_id=building_id,
        project_id=project_id,
        construction_work_id=construction_work_id,
        target_repair_id=target_repair_id,
    )

    return (
        EquipmentMovement.objects.filter(
            destination_type=destination_type,
            borrower_id=borrower_id,
            checkout_at__gte=day_start,
            checkout_at__lt=day_end,
            **site,
        )
        .exclude(slip_code='')
        .order_by('id')
        .values_list('slip_code', flat=True)
        .first()
    )


# Cửa sổ gom phiếu trả cùng đợt (phút). Hết cửa sổ → số phiếu trả mới
# (vd: mượn 10, trả 2 sáng → PT-A; trả 8 chiều / hôm khác → PT-B).
RETURN_SLIP_SESSION_MINUTES = 60


def resolve_return_slip_code(
    *,
    borrower_id,
    returned_at,
    destination_type=None,
    building_id=None,
    project_id=None,
    construction_work_id=None,
    target_repair_id=None,
    source_slip_code='',
    explicit_return_slip_code='',
):
    """
    Phiếu trả (PT): cùng công trình + người + ngày + cùng đợt trả → cùng return_slip_code.

    - Truyền explicit_return_slip_code (FE gom nhiều TB một lần) → dùng mã đó nếu hợp lệ.
    - Chỉ tái sử dụng phiếu trả gần nhất trong RETURN_SLIP_SESSION_MINUTES
      cùng công trình — phần còn lại trả sau sẽ nhận số phiếu khác.
    """
    from datetime import datetime, time, timedelta

    if explicit_return_slip_code:
        code = str(explicit_return_slip_code).strip()
        if code.upper().startswith('PT-'):
            return code

    if not returned_at or not borrower_id:
        return None

    local_dt = timezone.localtime(returned_at)
    day_start = timezone.make_aware(datetime.combine(local_dt.date(), time.min))
    day_end = day_start + timedelta(days=1)
    session_start = returned_at - timedelta(minutes=RETURN_SLIP_SESSION_MINUTES)
    # Cùng ngày + trong cửa sổ đợt trả (lấy mốc bắt đầu muộn hơn)
    lower = max(day_start, session_start)

    qs = EquipmentMovement.objects.filter(
        borrower_id=borrower_id,
        actual_return_at__gte=lower,
        actual_return_at__lt=day_end,
        status=EquipmentMovement.STATUS_CLOSED,
    ).exclude(return_slip_code='')

    if destination_type:
        qs = qs.filter(destination_type=destination_type)
        site = _site_match_kwargs(
            destination_type=destination_type,
            building_id=building_id,
            project_id=project_id,
            construction_work_id=construction_work_id,
            target_repair_id=target_repair_id,
        )
        if site:
            qs = qs.filter(**site)

    if source_slip_code:
        qs = qs.filter(slip_code=source_slip_code)

    return qs.order_by('-actual_return_at', '-id').values_list('return_slip_code', flat=True).first()



def ensure_asset_code(asset):
    if not asset.asset_code:
        asset.asset_code = _next_asset_code()
    return asset


def _parse_dt(value):
    if not value:
        return None
    if hasattr(value, 'isoformat') and not isinstance(value, str):
        return value
    from django.utils.dateparse import parse_datetime, parse_date
    from datetime import datetime, time as dtime
    s = str(value).strip()
    dt = parse_datetime(s.replace('Z', '+00:00')) if s else None
    if dt:
        if timezone.is_naive(dt):
            dt = timezone.make_aware(dt, timezone.get_current_timezone())
        return dt
    d = parse_date(s[:10]) if s else None
    if d:
        # Hạn trả theo ngày (không có giờ) → cuối ngày 23:59, tránh quá hạn ngay 00:00.
        return timezone.make_aware(datetime.combine(d, dtime(23, 59)), timezone.get_current_timezone())
    return None


def _as_bool(value):
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    if isinstance(value, str):
        return value.strip().lower() in ('1', 'true', 'yes', 'on')
    return bool(value)


_SITE_LOCK_DESTINATIONS = {
    EquipmentMovement.DEST_PROJECT,
    EquipmentMovement.DEST_MAINTENANCE,
    EquipmentMovement.DEST_INCIDENT,
    EquipmentMovement.DEST_CONSTRUCTION,
    EquipmentMovement.DEST_REPAIR,
}


def _personnel_tasks_for_borrower(borrower_id, work_type):
    """Task đang/sắp thực hiện: status active và chưa kết thúc theo end_date."""
    now = timezone.now()
    return (
        PersonnelTask.objects
        .filter(work_type=work_type, status__in=ACTIVE_TASK_STATUSES)
        .filter(Q(end_date__isnull=True) | Q(end_date__gte=now))
        .filter(Q(leader_id=borrower_id) | Q(assignments__user_id=borrower_id))
        .select_related('building')
        .distinct()
    )


def resolve_borrower_assignment(borrower_id, destination_type):
    """
    Suy công trình / hạn trả từ phân công Điều phối.
    Trả dict cho form xuất kho (FE) và checkout auto-fill.
    """
    if not borrower_id:
        raise ValidationError({'borrower_id': 'Bắt buộc.'})

    now = timezone.now()
    result = {
        'borrower_id': int(borrower_id),
        'destination_type': destination_type,
        'building_id': None,
        'building_name': None,
        'region': None,
        'personnel_task_id': None,
        'maintenance_dot': None,
        'expected_return_at': None,
        'purpose_label': None,
        'current_task_label': None,
        'project_id': None,
        'planned_end_date': None,
    }

    if destination_type == EquipmentMovement.DEST_PROJECT:
        return result

    if destination_type in (
        EquipmentMovement.DEST_MAINTENANCE,
        EquipmentMovement.DEST_INCIDENT,
    ):
        work_type = (
            'maintenance'
            if destination_type == EquipmentMovement.DEST_MAINTENANCE
            else 'incident'
        )
        qs = _personnel_tasks_for_borrower(borrower_id, work_type).order_by('execution_date', 'id')
        no_assignment_msg = (
            'Người này chưa có công việc bảo trì đang thực hiện trên Điều phối.'
            if work_type == 'maintenance'
            else 'Người này chưa có công việc sự cố đang thực hiện trên Điều phối.'
        )
        if not qs.exists():
            raise ValidationError({'borrower_id': no_assignment_msg})

        # Task hiện tại: đang overlapping hôm nay, hoặc task gần nhất sắp tới
        current = (
            qs.filter(execution_date__lte=now).order_by('-execution_date').first()
            or qs.filter(execution_date__gte=now).order_by('execution_date').first()
        )
        if not current:
            raise ValidationError({'borrower_id': no_assignment_msg})
        last = _last_task_by_end(qs)

        # Hạn trả = hết việc hiện tại (không phải việc cuối cùng trong lịch) — xong việc là phải trả / chuyển
        current_end = current.end_date or current.execution_date
        schedule_end = (last.end_date or last.execution_date) if last else current_end
        result.update({
            'building_id': current.building_id,
            'building_name': current.building.name if current.building_id else None,
            'region': getattr(current.building, 'region', None) if current.building_id else None,
            'personnel_task_id': current.id,
            'maintenance_dot': current.so_thu_tu_dot,
            'expected_return_at': current_end.isoformat() if current_end else None,
            'current_expected_return_at': current_end.isoformat() if current_end else None,
            'schedule_end_at': schedule_end.isoformat() if schedule_end else None,
            'purpose_label': (
                f"{'BT' if work_type == 'maintenance' else 'SC'} "
                f"{current.building.name if current.building_id else ''}"
                f"{f' – đợt {current.so_thu_tu_dot}' if current.so_thu_tu_dot else ''}"
            ).strip(),
            'current_task_label': str(current),
        })
        return result

    if destination_type == EquipmentMovement.DEST_CONSTRUCTION:
        work = _pick_construction_work_for_checkout(borrower_id)
        if work:
            active = _construction_works_for_checkout(borrower_id)
            last = _last_construction_by_end(active)
            current_end = work.end_date or work.start_date
            schedule_end = (last.end_date or last.start_date) if last else current_end
            place = work.building_name or work.name
            result.update({
                'construction_work_id': work.id,
                'construction_work_name': work.name,
                'building_name': place,
                'expected_return_at': current_end.isoformat() if current_end else None,
                'schedule_end_at': schedule_end.isoformat() if schedule_end else None,
                'current_expected_return_at': current_end.isoformat() if current_end else None,
                'purpose_label': f'Thi công {place}',
                'current_task_label': work.name,
            })
            return result

        project = _project_assigned_today(borrower_id)
        if project:
            end = project.planned_end_date
            label = f'{project.code or ""} {project.name}'.strip()
            result.update({
                'project_id': project.id,
                'project_name': project.name,
                'project_code': project.code,
                'building_name': project.building.name if project.building_id else project.name,
                'planned_end_date': end.isoformat() if end else None,
                'expected_return_at': end.isoformat() if end else None,
                'current_expected_return_at': end.isoformat() if end else None,
                'purpose_label': f'Dự án {label}',
                'current_task_label': label,
            })
            return result

        raise ValidationError({
            'borrower_id': 'Người này chưa có công trình thi công đang được giao.',
        })

    return result


def _last_task_by_end(qs):
    """Task có ngày kết thúc / thực hiện muộn nhất (hạn trả dự kiến)."""
    tasks = list(qs)
    if not tasks:
        return None

    def sort_key(t):
        return t.end_date or t.execution_date or timezone.now()

    return max(tasks, key=sort_key)


def _without_activity_log(fn):
    """Hiệu ứng phụ (đổi công trình phiếu kho) không tạo thêm dòng log."""

    def wrapper(*args, **kwargs):
        from app.signals_activity_log import mute_activity_log
        with mute_activity_log():
            return fn(*args, **kwargs)

    wrapper.__name__ = getattr(fn, '__name__', 'wrapper')
    wrapper.__doc__ = getattr(fn, '__doc__', None)
    return wrapper


def advance_assets_after_personnel_task_completed(task):
    """
    Việc bảo trì / sự cố hoàn thành: KHÔNG tự đổi phiếu mượn sang việc tiếp theo nữa
    (trước đây sửa ngầm công trình + hạn trả, thủ kho mất kiểm soát).
    Chỉ báo người mượn rằng thiết bị cần trả hoặc nhờ thủ kho chuyển; phiếu hiện ở nhóm
    "Việc đã xong, chưa trả" trên tab Đang mượn.
    """
    if not task or task.work_type not in ('maintenance', 'incident'):
        return 0
    if task.status not in COMPLETED_TASK_STATUSES:
        return 0
    ids = list(
        EquipmentMovement.objects.filter(
            status=EquipmentMovement.STATUS_OPEN, personnel_task=task, asset__status='active',
        ).values_list('id', flat=True)
    )
    for movement in EquipmentMovement.objects.filter(pk__in=ids):
        log_event(movement, EquipmentMovementEvent.KIND_WORK_DONE, note=str(task)[:200])
    if ids:
        from app.services.warehouse_notify import queue_work_done_notice
        queue_work_done_notice(ids)
    return len(ids)


def _construction_user_ids(work):
    ids = set()
    if work.leader_id:
        ids.add(work.leader_id)
    if work.employee_id:
        ids.add(work.employee_id)
    ids.update(
        ConstructionWorkAssignment.objects.filter(construction_work=work).values_list('user_id', flat=True)
    )
    for raw in work.employee_ids or []:
        value = raw.get('id') if isinstance(raw, dict) else raw
        try:
            ids.add(int(value))
        except (TypeError, ValueError):
            continue
    return ids


def _construction_works_for_checkout(borrower_id):
    """Hạng mục đang mở của người mượn, gồm cả phân công theo ngày hôm nay."""
    works = list(_active_construction_works_for_user(borrower_id))
    seen = {w.id for w in works}
    today = timezone.localdate()
    extra_ids = ConstructionWorkDailyStaffing.objects.filter(
        user_id=borrower_id,
        work_date=today,
    ).values_list('construction_work_id', flat=True)
    if extra_ids:
        for work in ConstructionWork.objects.filter(
            pk__in=list(extra_ids),
            status__in=('pending', 'in_progress', 'active'),
        ):
            if work.id not in seen:
                works.append(work)
                seen.add(work.id)
    return works


def _overlaps_now(work, now):
    start = _as_aware(work.start_date)
    end = _as_aware(work.end_date) or start
    if not start or not end:
        return False
    return start <= now <= end


def _pick_construction_work_for_checkout(borrower_id):
    """Hạng mục thi công để điền form xuất: ưu tiên ngày hôm nay, rồi hạng mục đang diễn ra."""
    works = _construction_works_for_checkout(borrower_id)
    if not works:
        return None
    now = timezone.now()
    today = timezone.localdate()
    staffed_today = set(
        ConstructionWorkDailyStaffing.objects.filter(
            user_id=borrower_id,
            work_date=today,
        ).values_list('construction_work_id', flat=True)
    )
    today_works = [w for w in works if w.id in staffed_today]
    if today_works:
        return max(today_works, key=lambda w: _as_aware(w.start_date) or now)
    overlapping = [w for w in works if _overlaps_now(w, now)]
    if overlapping:
        return max(overlapping, key=lambda w: _as_aware(w.start_date) or now)
    return resolve_next_construction_work(borrower_id)


def _project_assigned_today(borrower_id):
    today = timezone.localdate()
    row = (
        ProjectTaskDailyStaffing.objects
        .filter(user_id=borrower_id, work_date=today)
        .select_related('task', 'task__project', 'task__project__building')
        .order_by('-id')
        .first()
    )
    project = row.task.project if row and row.task_id else None
    if not project or project.status not in ('in_progress', 'planning'):
        return None
    return project


def _active_construction_works_for_user(borrower_id):
    borrower_id = int(borrower_id)
    works = list(
        ConstructionWork.objects.filter(
            status__in=('pending', 'in_progress', 'active'),
        ).filter(
            Q(leader_id=borrower_id)
            | Q(employee_id=borrower_id)
            | Q(assignments__user_id=borrower_id)
        ).distinct()
    )
    seen = {w.id for w in works}
    for work in ConstructionWork.objects.filter(
        status__in=('pending', 'in_progress', 'active'),
    ).exclude(pk__in=seen):
        if borrower_id in _construction_user_ids(work):
            works.append(work)
    return works


def _as_aware(dt):
    if dt is None:
        return None
    if timezone.is_naive(dt):
        return timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def resolve_next_construction_work(borrower_id, after_work=None):
    """Hạng mục thi công active tiếp theo của người mượn (sau hạng mục vừa hoàn thành)."""
    works = [w for w in _active_construction_works_for_user(borrower_id) if not after_work or w.id != after_work.id]
    if not works:
        return None

    def start_key(w):
        return _as_aware(w.start_date) or timezone.now()

    after_start = _as_aware(after_work.start_date) if after_work else None
    if after_start:
        later = [w for w in works if w.start_date and start_key(w) > after_start]
        if later:
            return min(later, key=start_key)
    now = timezone.now()
    current = [w for w in works if w.start_date and start_key(w) <= now]
    if current:
        return max(current, key=start_key)
    upcoming = [w for w in works if w.start_date and start_key(w) >= now]
    if upcoming:
        return min(upcoming, key=start_key)
    return min(works, key=lambda w: w.id)


def _last_construction_by_end(works):
    if not works:
        return None

    def end_key(w):
        return w.end_date or w.start_date or timezone.now()

    return max(works, key=end_key)


def advance_assets_after_construction_work_completed(work):
    """Hạng mục thi công hoàn thành: báo người mượn trả / chuyển, không tự sửa phiếu (xem hàm bảo trì)."""
    if not work or work.status != 'completed':
        return 0
    ids = list(
        EquipmentMovement.objects.filter(
            status=EquipmentMovement.STATUS_OPEN, construction_work=work, asset__status='active',
        ).values_list('id', flat=True)
    )
    for movement in EquipmentMovement.objects.filter(pk__in=ids):
        log_event(movement, EquipmentMovementEvent.KIND_WORK_DONE, note=work.name[:200])
    if ids:
        from app.services.warehouse_notify import queue_work_done_notice
        queue_work_done_notice(ids)
    return len(ids)


def _manual_building(building_id):
    building = Building.objects.filter(pk=building_id, building_type='building').first()
    if not building:
        raise ValidationError({'building_id': 'Không tìm thấy công trình.'})
    return building


def _create_checkout_movement(*, slip_code, **fields):
    """Tạo dòng phiếu với mã PM tuần tự; hai lần xuất cùng lúc không đụng mã nhau."""
    for _attempt in range(5):
        code = _next_movement_code()
        try:
            with transaction.atomic():
                return EquipmentMovement.objects.create(code=code, slip_code=slip_code or code, **fields)
        except IntegrityError:
            continue
    raise ValidationError({'detail': 'Không cấp được số phiếu, hãy thử lại.'})


@transaction.atomic
def checkout_asset(*, asset_id, actor, data, slip_code=None, notify=True):
    """
    Xuất kho công cụ - dụng cụ.
    destination_type: project | maintenance | incident | construction | repair | personal
    slip_code: ép vào phiếu có sẵn (xuất nhiều thiết bị một lần).
    """
    asset = (
        EquipmentAsset.objects.select_for_update()
        .select_related('current_movement', 'category')
        .filter(pk=asset_id)
        .first()
    )
    if not asset:
        raise ValidationError({'asset_id': 'Không tìm thấy công cụ - dụng cụ.'})
    if asset.status != 'active':
        raise ValidationError({'asset_id': 'Công cụ - Dụng cụ không còn hoạt động.'})
    if asset.lifecycle_status != EquipmentAsset.LIFECYCLE_IN_STOCK:
        raise ValidationError({
            'asset_id': f'Công cụ - Dụng cụ không còn trong kho (trạng thái: {asset.lifecycle_status}).',
        })

    destination_type = data.get('destination_type')
    allowed = {
        EquipmentMovement.DEST_PROJECT,
        EquipmentMovement.DEST_MAINTENANCE,
        EquipmentMovement.DEST_INCIDENT,
        EquipmentMovement.DEST_CONSTRUCTION,
        EquipmentMovement.DEST_REPAIR,
        EquipmentMovement.DEST_PERSONAL,
    }
    if destination_type not in allowed:
        raise ValidationError({'destination_type': 'Loại xuất kho không hợp lệ.'})

    location_locked = _wants_location_lock(data, asset, destination_type)

    borrower_id = _active_borrower(data.get('borrower_id')).id

    project = None
    building = None
    personnel_task_id = data.get('personnel_task_id')
    project_task_id = data.get('project_task_id')
    construction_work_id = data.get('construction_work_id')
    target_repair_id = data.get('repair_id') or data.get('target_repair_id')
    maintenance_dot = data.get('maintenance_dot')
    purpose_label = data.get('purpose_label') or ''
    work_context_type = data.get('work_context_type') or EquipmentMovement.WORK_CONTEXT_AD_HOC
    work_context_id = data.get('work_context_id')

    if destination_type == EquipmentMovement.DEST_PROJECT:
        project_id = data.get('project_id')
        if not project_id:
            raise ValidationError({'project_id': 'Xuất kho dự án cần chọn dự án.'})
        project = Project.objects.filter(pk=project_id).first()
        if not project:
            raise ValidationError({'project_id': 'Không tìm thấy dự án.'})
        building = project.building
        lifecycle = EquipmentAsset.LIFECYCLE_ALLOCATED_PROJECT
        if not purpose_label:
            purpose_label = f'Dự án {project.code or project.name}'

    elif destination_type == EquipmentMovement.DEST_INCIDENT and data.get('incident_id'):
        # Chọn đúng sự cố trên form → công trình của sự cố, không đoán theo Điều phối
        incident = Incident.objects.select_related('building').filter(pk=data.get('incident_id')).first()
        if not incident:
            raise ValidationError({'incident_id': 'Không tìm thấy sự cố.'})
        if incident.status in ('resolved', 'closed', 'cancelled'):
            raise ValidationError({'incident_id': 'Sự cố đã xử lý xong.'})
        building = incident.building
        maintenance_dot = None
        if not purpose_label:
            purpose_label = f'SC {incident.title} – {building.name}' if building else f'SC {incident.title}'
        work_context_type = EquipmentMovement.WORK_CONTEXT_AD_HOC
        work_context_id = incident.id
        lifecycle = EquipmentAsset.LIFECYCLE_ALLOCATED_INCIDENT

    elif destination_type in (
        EquipmentMovement.DEST_MAINTENANCE,
        EquipmentMovement.DEST_INCIDENT,
    ) and data.get('building_id'):
        # Thủ kho chọn công trình tay (kỹ thuật đi gấp, chưa có việc trên Điều phối)
        building = _manual_building(data.get('building_id'))
        personnel_task_id = None
        maintenance_dot = None
        if not purpose_label:
            prefix = 'BT' if destination_type == EquipmentMovement.DEST_MAINTENANCE else 'SC'
            purpose_label = f'{prefix} {building.name}'
        work_context_type = EquipmentMovement.WORK_CONTEXT_AD_HOC
        work_context_id = None
        lifecycle = _lifecycle_for_destination(destination_type)

    elif destination_type in (
        EquipmentMovement.DEST_MAINTENANCE,
        EquipmentMovement.DEST_INCIDENT,
    ):
        # Tự động từ phân công Điều phối — không chọn công trình/đợt tay
        ctx = resolve_borrower_assignment(borrower_id, destination_type)
        building = Building.objects.filter(pk=ctx['building_id']).first() if ctx.get('building_id') else None
        if not building:
            raise ValidationError({'borrower_id': 'Không xác định được công trình từ phân công.'})
        personnel_task_id = ctx.get('personnel_task_id')
        maintenance_dot = ctx.get('maintenance_dot')
        if not data.get('expected_return_at'):
            due = (
                ctx.get('current_expected_return_at')
                if location_locked
                else ctx.get('expected_return_at')
            ) or ctx.get('expected_return_at')
            if due:
                data = {**data, 'expected_return_at': due}
        if not purpose_label:
            purpose_label = ctx.get('purpose_label') or ''
        work_context_type = EquipmentMovement.WORK_CONTEXT_PERSONNEL_TASK
        work_context_id = personnel_task_id
        lifecycle = (
            EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE
            if destination_type == EquipmentMovement.DEST_MAINTENANCE
            else EquipmentAsset.LIFECYCLE_ALLOCATED_INCIDENT
        )

    elif destination_type == EquipmentMovement.DEST_CONSTRUCTION:
        if not construction_work_id:
            raise ValidationError({'construction_work_id': 'Chọn hạng mục nhỏ.'})
        cw = ConstructionWork.objects.filter(pk=construction_work_id).first()
        if not cw:
            raise ValidationError({'construction_work_id': 'Không tìm thấy hạng mục nhỏ.'})
        if cw.status not in ('in_progress', 'pending', 'active'):
            raise ValidationError({
                'construction_work_id': 'Chỉ xuất cho hạng mục nhỏ đang thực hiện hoặc chưa bắt đầu.',
            })
        work_context_type = EquipmentMovement.WORK_CONTEXT_CONSTRUCTION
        work_context_id = cw.id
        if not data.get('expected_return_at') and cw.end_date:
            data = {**data, 'expected_return_at': cw.end_date}
        if not purpose_label:
            purpose_label = f'Thi công {cw.building_name or cw.name}'
        lifecycle = EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION

    elif destination_type == EquipmentMovement.DEST_REPAIR:
        if not target_repair_id:
            raise ValidationError({'repair_id': 'Chọn phiếu sửa chữa đang thực hiện.'})
        repair = Repair.objects.filter(pk=target_repair_id).first()
        if not repair:
            raise ValidationError({'repair_id': 'Không tìm thấy phiếu sửa chữa.'})
        if repair.status not in ('received', 'in_progress'):
            raise ValidationError({'repair_id': 'Chỉ xuất cho phiếu sửa chữa đang thực hiện.'})
        target_repair_id = repair.id
        work_context_type = EquipmentMovement.WORK_CONTEXT_REPAIR
        work_context_id = repair.id
        if not data.get('expected_return_at') and repair.expected_return_date:
            data = {**data, 'expected_return_at': repair.expected_return_date}
        if not purpose_label:
            purpose_label = f'Sửa chữa #{repair.id} – {repair.equipment_name or repair.building_name or ""}'
        # Dụng cụ mang đi làm phiếu sửa chữa — không phải bản thân thiết bị đang hỏng
        lifecycle = EquipmentAsset.LIFECYCLE_ALLOCATED_REPAIR

    elif destination_type == EquipmentMovement.DEST_PERSONAL:
        # Xuất cá nhân: chỉ người mượn + ngày / bàn giao — không gắn công trình.
        project = None
        building = None
        construction_work_id = None
        target_repair_id = None
        personnel_task_id = None
        project_task_id = None
        maintenance_dot = None
        work_context_type = EquipmentMovement.WORK_CONTEXT_AD_HOC
        work_context_id = None
        if not purpose_label:
            purpose_label = 'Cá nhân'
        lifecycle = EquipmentAsset.LIFECYCLE_ALLOCATED_PERSONAL

    else:
        raise ValidationError({'destination_type': 'Không hỗ trợ.'})

    if maintenance_dot in ('', None):
        maintenance_dot = None
    else:
        try:
            maintenance_dot = int(maintenance_dot)
        except (TypeError, ValueError):
            raise ValidationError({'maintenance_dot': 'Phải là số nguyên.'})

    region = (building.region if building and building.region else None) or None
    now = timezone.now()
    checkout_at = _parse_dt(data.get('checkout_at')) or now
    expected_return_at = _parse_dt(data.get('expected_return_at'))
    if expected_return_at and expected_return_at < checkout_at:
        raise ValidationError({
            'expected_return_at': 'Ngày dự kiến trả không được nhỏ hơn ngày mượn.',
        })

    condition_out = data.get('condition_out') or 'good'
    if condition_out not in CONDITION_VALUES:
        raise ValidationError({'condition_out': 'Tình trạng không hợp lệ.'})

    slip_code = slip_code or resolve_slip_code(
        destination_type=destination_type,
        borrower_id=borrower_id,
        checkout_at=checkout_at,
        building_id=building.id if building else None,
        project_id=project.id if project else None,
        construction_work_id=construction_work_id,
        target_repair_id=target_repair_id,
    )

    movement = _create_checkout_movement(
        slip_code=slip_code,
        movement_type=EquipmentMovement.MOVEMENT_CHECKOUT,
        asset=asset,
        destination_type=destination_type,
        project=project,
        building=building,
        personnel_task_id=personnel_task_id,
        project_task_id=project_task_id,
        construction_work_id=construction_work_id,
        target_repair_id=target_repair_id,
        work_context_type=work_context_type,
        work_context_id=work_context_id,
        region_snapshot=region,
        maintenance_dot=maintenance_dot,
        purpose_label=purpose_label,
        borrower_id=borrower_id,
        issued_by=actor,
        checkout_at=checkout_at,
        expected_return_at=expected_return_at,
        condition_out=condition_out,
        handover_notes_out=data.get('handover_notes_out') or '',
        location_locked=location_locked,
        status=EquipmentMovement.STATUS_OPEN,
    )

    asset.lifecycle_status = lifecycle
    asset.current_project = project
    asset.current_building = building
    asset.current_holder_id = borrower_id
    asset.current_movement = movement
    asset.condition_on_hand = movement.condition_out
    # Đồng bộ ghi chú bàn giao lên cột Ghi chú danh sách công cụ - dụng cụ (có thể sửa sau).
    asset.notes = data.get('handover_notes_out') or ''
    asset.save(update_fields=[
        'lifecycle_status', 'current_project', 'current_building',
        'current_holder', 'current_movement', 'condition_on_hand', 'notes', 'updated_at',
    ])
    log_event(
        movement, EquipmentMovementEvent.KIND_CHECKOUT, actor,
        note=movement.handover_notes_out or '',
        place=resolve_movement_building_name(movement) or movement.purpose_label,
        borrower=movement.borrower_id,
        due=_iso(movement.expected_return_at),
        locked=movement.location_locked,
    )
    if notify:
        from app.services.warehouse_notify import queue_checkout_notice
        queue_checkout_notice([movement.id])
    return movement


@transaction.atomic
def checkout_assets(*, asset_ids, actor, data):
    """Xuất nhiều thiết bị cho một người trên cùng một phiếu mượn; lỗi một cái thì không xuất cái nào."""
    ids = _clean_ids(asset_ids, 'asset_ids')
    labels = dict(EquipmentAsset.objects.filter(pk__in=ids).values_list('id', 'asset_code'))
    movements = []
    slip_code = None
    for asset_id in ids:
        try:
            movement = checkout_asset(
                asset_id=asset_id, actor=actor, data=data, slip_code=slip_code, notify=False,
            )
        except ValidationError as exc:
            if len(ids) == 1:
                raise
            raise ValidationError({'detail': f'{labels.get(asset_id, asset_id)}: {first_error_message(exc)}'})
        slip_code = slip_code or movement.slip_code
        movements.append(movement)
    from app.services.warehouse_notify import queue_checkout_notice
    queue_checkout_notice([m.id for m in movements])
    return movements


@transaction.atomic
def checkin_asset(*, movement_id, actor, data, return_slip_code='', notify=True):
    """
    Trả kho. damage_flag (hoặc tình trạng Hư hỏng) → tạo phiếu Sửa chữa;
    replace_flag → Chờ thay thế. return_slip_code: gom vào phiếu trả đã cấp trong cùng lần nhận.
    """
    movement = (
        EquipmentMovement.objects.select_for_update()
        .select_related('asset', 'building', 'project', 'construction_work', 'target_repair')
        .filter(pk=movement_id)
        .first()
    )
    if not movement:
        raise ValidationError({'movement_id': 'Không tìm thấy phiếu mượn.'})
    if movement.status != EquipmentMovement.STATUS_OPEN:
        raise ValidationError({'movement_id': 'Phiếu đã đóng hoặc đã hủy.'})

    asset = EquipmentAsset.objects.select_for_update().filter(pk=movement.asset_id).first()
    if not asset:
        raise ValidationError({'asset_id': 'Công cụ - Dụng cụ không tồn tại.'})

    now = timezone.now()
    condition_in = data.get('condition_in') or 'good'
    if condition_in not in CONDITION_VALUES:
        raise ValidationError({'condition_in': 'Tình trạng không hợp lệ.'})
    damage_flag = _as_bool(data.get('damage_flag'))
    replace_flag = _as_bool(data.get('replace_flag'))
    notes_in = data.get('handover_notes_in') or ''

    actual_return_at = _parse_dt(data.get('actual_return_at')) or now
    if movement.checkout_at and actual_return_at < movement.checkout_at:
        raise ValidationError({'actual_return_at': 'Ngày trả không được trước ngày mượn.'})
    if actual_return_at > now + timedelta(minutes=RETURN_CLOCK_SKEW_MINUTES):
        raise ValidationError({'actual_return_at': 'Ngày trả không được ở tương lai.'})

    repair = None
    if replace_flag:
        lifecycle = EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT
        condition_in = 'damaged'
    elif damage_flag or condition_in == 'damaged':
        damage_flag = True
        lifecycle = EquipmentAsset.LIFECYCLE_UNDER_REPAIR
        condition_in = 'damaged'
        building_name = ''
        if movement.building_id and movement.building:
            building_name = movement.building.name
        elif movement.construction_work_id and movement.construction_work:
            building_name = movement.construction_work.building_name or ''
        elif movement.project_id and movement.project:
            building_name = movement.project.name
        elif movement.target_repair_id and movement.target_repair:
            building_name = movement.target_repair.building_name or ''
        repair = Repair.objects.create(
            equipment_asset=asset,
            equipment_name=asset.name,
            model=asset.model,
            serial_number=asset.serial_number,
            building_name=building_name or None,
            receive_date=now,
            status='received',
            description=notes_in or f'Trả kho hư hỏng từ phiếu {movement.code}',
            created_by=actor,
            repair_location='at_company',
        )
    else:
        lifecycle = EquipmentAsset.LIFECYCLE_IN_STOCK

    return_slip = resolve_return_slip_code(
        borrower_id=movement.borrower_id,
        returned_at=actual_return_at,
        destination_type=movement.destination_type,
        building_id=movement.building_id,
        project_id=movement.project_id,
        construction_work_id=movement.construction_work_id,
        target_repair_id=movement.target_repair_id,
        source_slip_code=movement.slip_code or '',
        explicit_return_slip_code=return_slip_code,
    ) or _next_return_slip_code()

    movement.actual_return_at = actual_return_at
    movement.condition_in = condition_in
    movement.damage_flag = damage_flag
    movement.replace_flag = replace_flag
    movement.handover_notes_in = notes_in
    movement.received_by = actor
    movement.linked_repair = repair
    movement.status = EquipmentMovement.STATUS_CLOSED
    movement.movement_type = EquipmentMovement.MOVEMENT_CHECKIN
    movement.return_slip_code = return_slip
    movement.save(update_fields=[
        'actual_return_at', 'condition_in', 'damage_flag', 'replace_flag',
        'handover_notes_in', 'received_by', 'linked_repair', 'status',
        'movement_type', 'return_slip_code', 'updated_at',
    ])

    asset.lifecycle_status = lifecycle
    asset.condition_on_hand = condition_in
    asset.current_project = None
    asset.current_building = None
    asset.current_holder = None
    asset.current_movement = None
    asset.save(update_fields=[
        'lifecycle_status', 'condition_on_hand', 'current_project',
        'current_building', 'current_holder', 'current_movement', 'updated_at',
    ])
    log_event(
        movement, EquipmentMovementEvent.KIND_CHECKIN, actor,
        note=notes_in,
        slip=movement.return_slip_code,
        condition=condition_in,
        repair=repair.id if repair else None,
        replace=replace_flag or None,
    )
    if notify:
        from app.services.warehouse_notify import queue_checkin_notice
        queue_checkin_notice([movement.id])
    return movement, repair


@transaction.atomic
def checkin_movements(*, movement_ids, actor, data, items=None):
    """
    Nhận trả nhiều thiết bị một lần. Mỗi người trả nhận một phiếu trả (PT) chung.
    items: [{movement_id, condition_in, damage_flag, replace_flag, handover_notes_in}] —
    tình trạng riêng từng thiết bị, thiếu thì dùng giá trị chung trong data.
    """
    ids = _clean_ids(movement_ids, 'movement_ids')
    overrides = {}
    for item in items or []:
        if isinstance(item, dict) and item.get('movement_id') is not None:
            try:
                overrides[int(item['movement_id'])] = item
            except (TypeError, ValueError):
                continue
    labels = dict(
        EquipmentMovement.objects.filter(pk__in=ids).values_list('id', 'asset__asset_code')
    )
    slip_by_borrower = {}
    movements = []
    repairs = []
    for movement_id in ids:
        row = {**data, **{k: v for k, v in overrides.get(movement_id, {}).items() if k != 'movement_id'}}
        borrower_id = (
            EquipmentMovement.objects.filter(pk=movement_id).values_list('borrower_id', flat=True).first()
        )
        try:
            movement, repair = checkin_asset(
                movement_id=movement_id,
                actor=actor,
                data=row,
                return_slip_code=slip_by_borrower.get(borrower_id, ''),
                notify=False,
            )
        except ValidationError as exc:
            if len(ids) == 1:
                raise
            raise ValidationError({'detail': f'{labels.get(movement_id, movement_id)}: {first_error_message(exc)}'})
        slip_by_borrower.setdefault(movement.borrower_id, movement.return_slip_code)
        movements.append(movement)
        if repair:
            repairs.append(repair)
    from app.services.warehouse_notify import queue_checkin_notice
    queue_checkin_notice([m.id for m in movements])
    return movements, repairs


def _lifecycle_for_destination(destination_type):
    return {
        EquipmentMovement.DEST_PROJECT: EquipmentAsset.LIFECYCLE_ALLOCATED_PROJECT,
        EquipmentMovement.DEST_MAINTENANCE: EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE,
        EquipmentMovement.DEST_INCIDENT: EquipmentAsset.LIFECYCLE_ALLOCATED_INCIDENT,
        EquipmentMovement.DEST_CONSTRUCTION: EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
        EquipmentMovement.DEST_PERSONAL: EquipmentAsset.LIFECYCLE_ALLOCATED_PERSONAL,
        EquipmentMovement.DEST_REPAIR: EquipmentAsset.LIFECYCLE_ALLOCATED_REPAIR,
    }.get(destination_type, EquipmentAsset.LIFECYCLE_IN_STOCK)


@transaction.atomic
def delete_slip_task(*, slip_code, slip_type, actor):
    """
    Xóa task phiếu Xuất (borrow) hoặc Trả (return).

    - Xuất: chỉ khi mọi dòng còn đang mượn → hoàn TB về kho, xóa phiếu.
    - Trả: hoàn tác trả kho (mở lại phiếu mượn, gắn lại TB đang cấp).
      Từ chối nếu TB đã xuất lại / đang sửa từ phiếu trả / không còn trong kho.
    """
    slip_code = (slip_code or '').strip()
    if not slip_code:
        raise ValidationError({'slip_code': 'Bắt buộc.'})

    kind = (slip_type or 'borrow').strip().lower()
    if kind in ('return', 'checkin', 'tra', 'trả'):
        kind = 'return'
    else:
        kind = 'borrow'

    if kind == 'borrow':
        movements = list(
            EquipmentMovement.objects.select_for_update()
            .select_related('asset')
            .filter(slip_code=slip_code)
            .order_by('id')
        )
        if not movements:
            raise ValidationError({'slip_code': 'Không tìm thấy phiếu xuất.'})
        closed = [m for m in movements if m.status != EquipmentMovement.STATUS_OPEN]
        if closed:
            raise ValidationError({
                'detail': (
                    f'Phiếu {slip_code} còn {len(closed)} thiết bị đã trả — '
                    'không thể xóa task xuất. Hãy xóa phiếu trả trước hoặc trả hết rồi xử lý.'
                ),
            })
        deleted = 0
        for mov in movements:
            asset = (
                EquipmentAsset.objects.select_for_update()
                .filter(pk=mov.asset_id)
                .first()
            )
            if asset and asset.current_movement_id == mov.id:
                asset.lifecycle_status = EquipmentAsset.LIFECYCLE_IN_STOCK
                asset.current_project = None
                asset.current_building = None
                asset.current_holder = None
                asset.current_movement = None
                asset.save(update_fields=[
                    'lifecycle_status', 'current_project', 'current_building',
                    'current_holder', 'current_movement', 'updated_at',
                ])
            mov.delete()
            deleted += 1
        return {
            'slip_type': 'borrow',
            'slip_code': slip_code,
            'deleted_count': deleted,
        }

    # return task
    movements = list(
        EquipmentMovement.objects.select_for_update()
        .select_related('asset', 'linked_repair')
        .filter(return_slip_code=slip_code, status=EquipmentMovement.STATUS_CLOSED)
        .order_by('id')
    )
    if not movements:
        raise ValidationError({'slip_code': 'Không tìm thấy phiếu trả.'})

    for mov in movements:
        if mov.linked_repair_id:
            raise ValidationError({
                'detail': (
                    f'Phiếu trả {slip_code} có thiết bị đã tạo phiếu sửa chữa '
                    f'({mov.asset.asset_code if mov.asset_id else mov.asset_id}) — không thể xóa.'
                ),
            })
        asset = (
            EquipmentAsset.objects.select_for_update()
            .filter(pk=mov.asset_id)
            .first()
        )
        if not asset:
            raise ValidationError({'detail': f'Không tìm thấy công cụ - dụng cụ của dòng {mov.code}.'})
        if asset.lifecycle_status != EquipmentAsset.LIFECYCLE_IN_STOCK:
            raise ValidationError({
                'detail': (
                    f'Thiết bị {asset.asset_code} không còn trong kho '
                    f'(TT: {asset.lifecycle_status}) — không thể xóa phiếu trả.'
                ),
            })
        if asset.current_movement_id:
            raise ValidationError({
                'detail': (
                    f'Thiết bị {asset.asset_code} đang gắn phiếu khác — không thể xóa phiếu trả.'
                ),
            })

    restored = 0
    for mov in movements:
        asset = EquipmentAsset.objects.select_for_update().filter(pk=mov.asset_id).first()
        lifecycle = _lifecycle_for_destination(mov.destination_type)

        mov.actual_return_at = None
        mov.condition_in = None
        mov.damage_flag = False
        mov.replace_flag = False
        mov.handover_notes_in = ''
        mov.received_by = None
        mov.linked_repair = None
        mov.return_slip_code = ''
        mov.status = EquipmentMovement.STATUS_OPEN
        mov.movement_type = EquipmentMovement.MOVEMENT_CHECKOUT
        mov.save(update_fields=[
            'actual_return_at', 'condition_in', 'damage_flag', 'replace_flag',
            'handover_notes_in', 'received_by', 'linked_repair', 'return_slip_code',
            'status', 'movement_type', 'updated_at',
        ])

        asset.lifecycle_status = lifecycle
        asset.current_project_id = mov.project_id
        asset.current_building_id = mov.building_id
        asset.current_holder_id = mov.borrower_id
        asset.current_movement = mov
        asset.condition_on_hand = mov.condition_out or 'good'
        asset.save(update_fields=[
            'lifecycle_status', 'current_project', 'current_building',
            'current_holder', 'current_movement', 'condition_on_hand', 'updated_at',
        ])
        restored += 1

    return {
        'slip_type': 'return',
        'slip_code': slip_code,
        'restored_count': restored,
    }


def _close_open_movement_for_asset(asset, *, actor=None, note=''):
    """
    Đóng phiếu mượn đang mở gắn với asset (tránh orphan open movement).
    Dùng khi lifecycle kết thúc sửa chữa / thanh lý mà không đi qua checkin.
    """
    movement = None
    if asset.current_movement_id:
        movement = (
            EquipmentMovement.objects.select_for_update()
            .filter(pk=asset.current_movement_id)
            .first()
        )
    if not movement or movement.status != EquipmentMovement.STATUS_OPEN:
        # Fallback: phiếu open còn sót dù current_movement đã null
        movement = (
            EquipmentMovement.objects.select_for_update()
            .filter(asset_id=asset.id, status=EquipmentMovement.STATUS_OPEN)
            .order_by('-id')
            .first()
        )
    if not movement:
        return None

    now = timezone.now()
    stamp_note = (note or '').strip()
    if stamp_note:
        prev = (movement.handover_notes_in or '').strip()
        movement.handover_notes_in = (
            f'{prev}\n{stamp_note}'.strip() if prev else stamp_note
        )
    movement.actual_return_at = movement.actual_return_at or now
    movement.condition_in = movement.condition_in or asset.condition_on_hand or 'good'
    if actor and not movement.received_by_id:
        movement.received_by = actor
    movement.status = EquipmentMovement.STATUS_CLOSED
    if movement.movement_type == EquipmentMovement.MOVEMENT_CHECKOUT:
        movement.movement_type = EquipmentMovement.MOVEMENT_CHECKIN
    movement.save(update_fields=[
        'actual_return_at', 'condition_in', 'handover_notes_in', 'received_by',
        'status', 'movement_type', 'updated_at',
    ])
    return movement


# Hành động vòng đời sau khi trả hỏng / chờ thay
LIFECYCLE_ACTIONS = {
    # under_repair
    'repair_done': {
        'from': {EquipmentAsset.LIFECYCLE_UNDER_REPAIR},
        'to': EquipmentAsset.LIFECYCLE_IN_STOCK,
        'condition': 'good',
        'label': 'Sửa xong → Về kho',
    },
    'repair_failed': {
        'from': {EquipmentAsset.LIFECYCLE_UNDER_REPAIR},
        'to': EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT,
        'condition': 'damaged',
        'label': 'Không sửa được → Chờ thay thế',
    },
    # pending_replacement
    'cancel_replacement': {
        'from': {EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT},
        'to': EquipmentAsset.LIFECYCLE_IN_STOCK,
        'condition': 'good',
        'label': 'Hủy chờ thay → Về kho',
    },
    'send_to_repair': {
        'from': {EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT},
        'to': EquipmentAsset.LIFECYCLE_UNDER_REPAIR,
        'condition': 'damaged',
        'label': 'Chuyển sang sửa chữa',
        'create_repair': True,
    },
    'dispose': {
        'from': {EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT, EquipmentAsset.LIFECYCLE_UNDER_REPAIR},
        'to': None,  # status=disposed
        'condition': 'damaged',
        'label': 'Thanh lý / Đã thay thế',
        'dispose': True,
    },
}


@transaction.atomic
def apply_lifecycle_action(*, asset_id, actor, action, notes=''):
    """
    Xử lý bước tiếp theo cho thiết bị Đang sửa chữa / Chờ thay thế.
    """
    spec = LIFECYCLE_ACTIONS.get(action)
    if not spec:
        raise ValidationError({'action': f'Hành động không hợp lệ: {action}'})

    asset = EquipmentAsset.objects.select_for_update().filter(pk=asset_id).first()
    if not asset:
        raise ValidationError({'asset_id': 'Không tìm thấy công cụ - dụng cụ.'})
    if asset.status != 'active':
        raise ValidationError({'asset_id': 'Công cụ - Dụng cụ đã thanh lý hoặc thất lạc.'})
    if asset.lifecycle_status not in spec['from']:
        raise ValidationError({
            'action': (
                f'Không thể «{spec["label"]}» khi trạng thái hiện tại là '
                f'{asset.get_lifecycle_status_display()}.'
            ),
        })

    repair = None
    if spec.get('create_repair'):
        repair = Repair.objects.create(
            equipment_asset=asset,
            equipment_name=asset.name,
            model=asset.model,
            serial_number=asset.serial_number,
            receive_date=timezone.now(),
            status='received',
            description=notes or f'Chuyển từ Chờ thay thế sang sửa chữa – {asset.asset_code}',
            created_by=actor,
            repair_location='at_company',
        )

    # send_to_repair giữ phiếu open nếu có; các hành động kết thúc phải đóng movement
    closes_movement = action != 'send_to_repair'
    if closes_movement:
        _close_open_movement_for_asset(
            asset,
            actor=actor,
            note=(
                f'[Lifecycle: {spec["label"]}] {notes}'.strip()
                if notes
                else f'[Lifecycle: {spec["label"]}]'
            ),
        )

    if spec.get('dispose'):
        asset.status = 'disposed'
        asset.lifecycle_status = EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT
        asset.condition_on_hand = spec.get('condition') or asset.condition_on_hand
        asset.current_project = None
        asset.current_building = None
        asset.current_holder = None
        asset.current_movement = None
        if notes:
            asset.notes = ((asset.notes or '') + f'\n[Thanh lý] {notes}').strip()
        asset.save(update_fields=[
            'status', 'lifecycle_status', 'condition_on_hand',
            'current_project', 'current_building', 'current_holder',
            'current_movement', 'notes', 'updated_at',
        ])
        return asset, repair

    asset.lifecycle_status = spec['to']
    if spec.get('condition'):
        asset.condition_on_hand = spec['condition']
    if closes_movement:
        asset.current_project = None
        asset.current_building = None
        asset.current_holder = None
        asset.current_movement = None
    if notes:
        asset.notes = ((asset.notes or '') + f'\n[{spec["label"]}] {notes}').strip()
    update_fields = ['lifecycle_status', 'condition_on_hand', 'notes', 'updated_at']
    if closes_movement:
        update_fields = [
            'lifecycle_status', 'condition_on_hand',
            'current_project', 'current_building', 'current_holder',
            'current_movement', 'notes', 'updated_at',
        ]
    asset.save(update_fields=update_fields)

    return asset, repair


@transaction.atomic
@_without_activity_log
def sync_asset_after_repair_completed(repair):
    """Khi phiếu SC hoàn thành/đã trả → đưa công cụ - dụng cụ kho về Trong kho (nếu đang under_repair)."""
    if not repair or not repair.equipment_asset_id:
        return None
    if repair.status not in ('completed', 'returned'):
        return None
    asset = EquipmentAsset.objects.select_for_update().filter(pk=repair.equipment_asset_id).first()
    if not asset:
        return None
    if asset.lifecycle_status != EquipmentAsset.LIFECYCLE_UNDER_REPAIR:
        return None
    if asset.status != 'active':
        return None
    _close_open_movement_for_asset(
        asset,
        actor=getattr(repair, 'created_by', None),
        note=f'[Đồng bộ SC #{repair.id} hoàn thành → về kho]',
    )
    asset.lifecycle_status = EquipmentAsset.LIFECYCLE_IN_STOCK
    asset.condition_on_hand = 'good'
    asset.current_project = None
    asset.current_building = None
    asset.current_holder = None
    asset.current_movement = None
    asset.save(update_fields=[
        'lifecycle_status', 'condition_on_hand',
        'current_project', 'current_building', 'current_holder',
        'current_movement', 'updated_at',
    ])
    return asset


def get_latest_repair_for_asset(asset):
    if not asset:
        return None
    return (
        Repair.objects.filter(equipment_asset_id=asset.id)
        .order_by('-id')
        .only('id', 'status', 'receive_date')
        .first()
    )


@transaction.atomic
def transfer_asset(*, movement_id, actor, data):
    """
    Điều động thiết bị đang mượn sang đích mới (không trả kho).
    Cập nhật phiếu mở hiện tại + asset.current_*.
    data: destination_type, project_id?, building_id?, borrower_id?,
          expected_return_at?, purpose_label?, handover_notes?
    """
    movement = (
        EquipmentMovement.objects.select_for_update()
        .select_related('asset', 'building', 'project')
        .filter(pk=movement_id)
        .first()
    )
    if not movement:
        raise ValidationError({'movement_id': 'Không tìm thấy phiếu mượn.'})
    if movement.status != EquipmentMovement.STATUS_OPEN:
        raise ValidationError({'movement_id': 'Chỉ điều động được phiếu đang mở.'})

    asset = EquipmentAsset.objects.select_for_update().filter(pk=movement.asset_id).first()
    if not asset:
        raise ValidationError({'asset_id': 'Công cụ - Dụng cụ không tồn tại.'})
    if asset.lifecycle_status not in ALLOCATED_LIFECYCLE_STATUSES:
        raise ValidationError({'asset_id': 'Thiết bị không ở trạng thái có thể điều động.'})
    previous_holder_id = movement.borrower_id
    previous_place = resolve_movement_building_name(movement) or movement.purpose_label

    destination_type = data.get('destination_type') or movement.destination_type
    allowed = {
        EquipmentMovement.DEST_PROJECT,
        EquipmentMovement.DEST_MAINTENANCE,
        EquipmentMovement.DEST_INCIDENT,
        EquipmentMovement.DEST_CONSTRUCTION,
        EquipmentMovement.DEST_PERSONAL,
    }
    if destination_type not in allowed:
        raise ValidationError({'destination_type': 'Loại điều động không hợp lệ (không dùng sửa chữa).'})

    if data.get('location_mode') or 'location_locked' in data:
        location_locked = _wants_location_lock(data, asset, destination_type)
    else:
        location_locked = bool(movement.location_locked) and destination_type in _SITE_LOCK_DESTINATIONS

    borrower_id = (
        _active_borrower(data.get('borrower_id')).id if data.get('borrower_id') else movement.borrower_id
    )
    project = None
    building = None
    personnel_task_id = None
    construction_work_id = (
        data.get('construction_work_id')
        if destination_type == EquipmentMovement.DEST_CONSTRUCTION
        else None
    )
    # Không giữ nhãn cũ: nơi dùng mới thì nhãn sinh theo nơi mới (trừ khi người dùng tự nhập)
    purpose_label = (data.get('purpose_label') or '').strip()
    maintenance_dot = None
    lifecycle = asset.lifecycle_status

    if destination_type == EquipmentMovement.DEST_PROJECT:
        project_id = data.get('project_id')
        if not project_id:
            raise ValidationError({'project_id': 'Chọn dự án đích.'})
        project = Project.objects.filter(pk=project_id).first()
        if not project:
            raise ValidationError({'project_id': 'Không tìm thấy dự án.'})
        building = project.building
        lifecycle = EquipmentAsset.LIFECYCLE_ALLOCATED_PROJECT
        if not purpose_label:
            purpose_label = f'Điều động → Dự án {project.code or project.name}'

    elif destination_type in (
        EquipmentMovement.DEST_MAINTENANCE,
        EquipmentMovement.DEST_INCIDENT,
    ) and data.get('building_id'):
        building = _manual_building(data.get('building_id'))
        purpose_label = purpose_label or (
            f"{'BT' if destination_type == EquipmentMovement.DEST_MAINTENANCE else 'SC'} {building.name}"
        )
        lifecycle = _lifecycle_for_destination(destination_type)

    elif destination_type in (
        EquipmentMovement.DEST_MAINTENANCE,
        EquipmentMovement.DEST_INCIDENT,
    ):
        ctx = resolve_borrower_assignment(borrower_id, destination_type)
        building = Building.objects.filter(pk=ctx['building_id']).first() if ctx.get('building_id') else None
        if not building:
            raise ValidationError({'borrower_id': 'Không xác định công trình từ phân công người nhận.'})
        personnel_task_id = ctx.get('personnel_task_id')
        maintenance_dot = ctx.get('maintenance_dot')
        if not data.get('expected_return_at'):
            due = (
                ctx.get('current_expected_return_at')
                if location_locked
                else ctx.get('expected_return_at')
            ) or ctx.get('expected_return_at')
            if due:
                data = {**data, 'expected_return_at': due}
        purpose_label = purpose_label or ctx.get('purpose_label') or ''
        lifecycle = (
            EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE
            if destination_type == EquipmentMovement.DEST_MAINTENANCE
            else EquipmentAsset.LIFECYCLE_ALLOCATED_INCIDENT
        )

    elif destination_type == EquipmentMovement.DEST_CONSTRUCTION:
        if not construction_work_id:
            raise ValidationError({'construction_work_id': 'Chọn công việc thi công đích.'})
        cw = ConstructionWork.objects.filter(pk=construction_work_id).first()
        if not cw:
            raise ValidationError({'construction_work_id': 'Không tìm thấy công việc thi công.'})
        if cw.status not in ('in_progress', 'pending', 'active'):
            raise ValidationError({
                'construction_work_id': 'Chỉ chuyển sang hạng mục đang thực hiện hoặc chưa bắt đầu.',
            })
        if not data.get('expected_return_at') and cw.end_date:
            data = {**data, 'expected_return_at': cw.end_date}
        purpose_label = purpose_label or f'Điều động → Thi công {cw.building_name or cw.name}'
        lifecycle = EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION

    elif destination_type == EquipmentMovement.DEST_PERSONAL:
        project = None
        building = None
        construction_work_id = None
        personnel_task_id = None
        maintenance_dot = None
        purpose_label = purpose_label or 'Điều động → Cá nhân'
        lifecycle = EquipmentAsset.LIFECYCLE_ALLOCATED_PERSONAL

    note = (data.get('handover_notes') or '').strip()
    if note:
        prev = movement.handover_notes_out or ''
        stamp = timezone.localtime().strftime('%d/%m/%Y %H:%M')
        movement.handover_notes_out = (
            f'{prev}\n[{stamp} điều động] {note}'.strip() if prev else f'[{stamp} điều động] {note}'
        )

    expected_return_at = _parse_dt(data.get('expected_return_at')) or movement.expected_return_at
    if expected_return_at and movement.checkout_at and expected_return_at < movement.checkout_at:
        raise ValidationError({
            'expected_return_at': 'Ngày dự kiến trả không được nhỏ hơn ngày mượn.',
        })

    movement.destination_type = destination_type
    movement.project = project
    movement.building = building
    movement.personnel_task_id = personnel_task_id
    movement.construction_work_id = construction_work_id
    # Điều động không bao giờ sang sửa chữa → bỏ liên kết phiếu SC cũ
    movement.target_repair = None
    movement.maintenance_dot = maintenance_dot
    movement.purpose_label = purpose_label
    movement.borrower_id = borrower_id
    movement.expected_return_at = expected_return_at
    if destination_type == EquipmentMovement.DEST_PERSONAL:
        movement.region_snapshot = None
    else:
        movement.region_snapshot = (
            building.region if building and building.region else movement.region_snapshot
        )
    movement.location_locked = location_locked
    movement.movement_type = EquipmentMovement.MOVEMENT_TRANSFER
    if personnel_task_id:
        movement.work_context_type = EquipmentMovement.WORK_CONTEXT_PERSONNEL_TASK
        movement.work_context_id = personnel_task_id
    elif construction_work_id:
        movement.work_context_type = EquipmentMovement.WORK_CONTEXT_CONSTRUCTION
        movement.work_context_id = construction_work_id
    elif project:
        movement.work_context_type = EquipmentMovement.WORK_CONTEXT_AD_HOC
        movement.work_context_id = project.id
    else:
        # Cá nhân, hoặc công trình bảo trì / sự cố chọn tay: không gắn việc cụ thể
        movement.work_context_type = EquipmentMovement.WORK_CONTEXT_AD_HOC
        movement.work_context_id = None
    movement.save()

    asset.lifecycle_status = lifecycle
    asset.current_project = project
    asset.current_building = building
    asset.current_holder_id = borrower_id
    asset.save(update_fields=[
        'lifecycle_status', 'current_project', 'current_building',
        'current_holder', 'updated_at',
    ])
    movement.refresh_from_db()
    log_event(
        movement, EquipmentMovementEvent.KIND_TRANSFER, actor,
        note=note,
        from_holder=previous_holder_id,
        to_holder=movement.borrower_id,
        from_place=previous_place,
        to_place=resolve_movement_building_name(movement) or movement.purpose_label,
        due=_iso(movement.expected_return_at),
    )
    from app.services.warehouse_notify import queue_transfer_notice
    queue_transfer_notice(movement.id, previous_holder_id)
    return movement


@transaction.atomic
def extend_movements(*, movement_ids, actor, expected_return_at, note=''):
    """Gia hạn trả cho phiếu đang mở — cách duy nhất để dời hạn (lịch phân công không tự dời nữa)."""
    ids = _clean_ids(movement_ids, 'movement_ids')
    due = _parse_dt(expected_return_at)
    if not due:
        raise ValidationError({'expected_return_at': 'Chọn hạn trả mới.'})
    if due < timezone.now():
        raise ValidationError({'expected_return_at': 'Hạn trả mới phải sau thời điểm hiện tại.'})
    note = (note or '').strip()
    movements = list(
        EquipmentMovement.objects.select_for_update().filter(pk__in=ids).order_by('id')
    )
    if len(movements) != len(ids):
        raise ValidationError({'movement_ids': 'Có phiếu không tồn tại.'})
    stamp = timezone.localtime().strftime('%d/%m/%Y %H:%M')
    who = getattr(actor, 'full_name', None) or getattr(actor, 'username', '') or ''
    for movement in movements:
        if movement.status != EquipmentMovement.STATUS_OPEN:
            raise ValidationError({'movement_ids': f'Phiếu {movement.code} đã đóng.'})
        if movement.checkout_at and due < movement.checkout_at:
            raise ValidationError({'expected_return_at': 'Hạn trả không được trước ngày mượn.'})
        old_due = movement.expected_return_at
        line = (
            f'[{stamp} gia hạn {timezone.localtime(old_due).strftime("%d/%m") if old_due else "—"}'
            f' → {timezone.localtime(due).strftime("%d/%m/%Y")}{f" bởi {who}" if who else ""}]'
            f'{f" {note}" if note else ""}'
        )
        prev = movement.handover_notes_out or ''
        movement.handover_notes_out = f'{prev}\n{line}'.strip() if prev else line
        movement.expected_return_at = due
        movement.save(update_fields=['expected_return_at', 'handover_notes_out', 'updated_at'])
        log_event(movement, EquipmentMovementEvent.KIND_EXTEND, actor, note=note, old_due=_iso(old_due), due=_iso(due))
    from app.services.warehouse_notify import queue_extend_notice
    queue_extend_notice([m.id for m in movements])
    return movements


@transaction.atomic
def set_location_lock(*, movement_id, location_locked, actor=None):
    """Ghim hoặc bỏ ghim phiếu đang mở tại đúng công trình hiện ghi trên phiếu."""
    movement = (
        EquipmentMovement.objects.select_for_update()
        .filter(pk=movement_id)
        .first()
    )
    if not movement:
        raise ValidationError({'movement_id': 'Không tìm thấy phiếu mượn.'})
    if movement.status != EquipmentMovement.STATUS_OPEN:
        raise ValidationError({'movement_id': 'Chỉ cố định được phiếu đang mở.'})

    locked = _as_bool(location_locked)
    if locked and movement.destination_type not in _SITE_LOCK_DESTINATIONS:
        raise ValidationError({'location_locked': 'Phiếu này không gắn công trình để cố định.'})
    if locked and not (
        movement.building_id or movement.project_id or movement.construction_work_id
    ):
        raise ValidationError({'location_locked': 'Phiếu chưa có công trình để cố định.'})

    changed = movement.location_locked != locked
    movement.location_locked = locked
    movement.save(update_fields=['location_locked', 'updated_at'])
    if changed:
        log_event(
            movement,
            EquipmentMovementEvent.KIND_LOCK if locked else EquipmentMovementEvent.KIND_UNLOCK,
            actor,
            place=resolve_movement_building_name(movement),
        )
    return movement
