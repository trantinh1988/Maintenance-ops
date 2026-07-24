"""
Cutover phân công khi xác nhận nghỉ việc.

Giữ nguyên dữ liệu / tên NV trước termination_date;
gỡ khỏi phân công (staffing, team active, sự cố đang xử lý) từ termination_date trở đi.
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Iterable, List, Optional, Sequence, Set

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from app.models import (
    ConstructionWork,
    ConstructionWorkAssignment,
    ConstructionWorkDailyStaffing,
    IncidentAssignment,
    PersonnelTaskDailyStaffing,
    ProjectAssignment,
    ProjectTaskDailyStaffing,
    User,
    UserBuildingAssignment,
)


def _participation_end(termination_date: date) -> date:
    """Ngày cuối được tính là còn tham gia (ngày trước ngày nghỉ)."""
    return termination_date - timedelta(days=1)


def apply_termination_assignment_cutover(user: User, termination_date: date) -> dict:
    """
    Gọi trong cùng transaction với terminate().

    - Xóa daily staffing từ termination_date trở đi
    - Deactivate ProjectAssignment đang active + chốt participation_to
    - Hoàn tất IncidentAssignment đang assigned/in_progress
    - Gỡ khỏi pool hạng mục / điều phối chỉ khi công việc nằm hoàn toàn trong tương lai
      (start >= termination_date) — giữ pool nếu còn ngày lịch sử
    """
    stats = {
        'personnel_daily_deleted': 0,
        'construction_daily_deleted': 0,
        'project_task_daily_deleted': 0,
        'project_assignments_deactivated': 0,
        'incident_assignments_completed': 0,
        'future_personnel_pool_removed': 0,
        'future_construction_pool_removed': 0,
    }

    _, detail = PersonnelTaskDailyStaffing.objects.filter(
        user=user, work_date__gte=termination_date,
    ).delete()
    stats['personnel_daily_deleted'] = detail.get(
        'app.PersonnelTaskDailyStaffing', 0,
    )

    _, detail = ConstructionWorkDailyStaffing.objects.filter(
        user=user, work_date__gte=termination_date,
    ).delete()
    stats['construction_daily_deleted'] = detail.get(
        'app.ConstructionWorkDailyStaffing', 0,
    )

    _, detail = ProjectTaskDailyStaffing.objects.filter(
        user=user, work_date__gte=termination_date,
    ).delete()
    stats['project_task_daily_deleted'] = detail.get(
        'app.ProjectTaskDailyStaffing', 0,
    )

    part_end = _participation_end(termination_date)
    for pa in ProjectAssignment.objects.filter(user=user, status='active'):
        pa.status = 'inactive'
        if pa.participation_from and pa.participation_from >= termination_date:
            pa.participation_to = pa.participation_from
        else:
            end = part_end
            if pa.participation_to and pa.participation_to < end:
                end = pa.participation_to
            if pa.participation_from and end < pa.participation_from:
                end = pa.participation_from
            pa.participation_to = end
        pa.save(update_fields=['status', 'participation_to'])
        stats['project_assignments_deactivated'] += 1

    now = timezone.now()
    completed = IncidentAssignment.objects.filter(
        user=user,
        status__in=['assigned', 'in_progress'],
    ).update(status='completed', completed_at=now)
    stats['incident_assignments_completed'] = completed

    # Điều phối: gỡ khỏi pool nếu task bắt đầu từ ngày nghỉ và không còn staffing lịch sử
    future_task_ids = []
    for task_id, exec_dt in (
        UserBuildingAssignment.objects.filter(user=user, personnel_task_id__isnull=False)
        .values_list('personnel_task_id', 'personnel_task__execution_date')
        .distinct()
    ):
        if not task_id or not exec_dt:
            continue
        if timezone.is_aware(exec_dt):
            exec_d = timezone.localtime(exec_dt).date()
        else:
            exec_d = exec_dt.date() if hasattr(exec_dt, 'date') else exec_dt
        if exec_d < termination_date:
            continue
        has_past = PersonnelTaskDailyStaffing.objects.filter(
            personnel_task_id=task_id,
            user=user,
            work_date__lt=termination_date,
        ).exists()
        if not has_past:
            future_task_ids.append(task_id)

    if future_task_ids:
        deleted, _ = UserBuildingAssignment.objects.filter(
            user=user, personnel_task_id__in=future_task_ids,
        ).delete()
        stats['future_personnel_pool_removed'] = deleted

    # Hạng mục nhỏ: gỡ khỏi pool nếu start_date >= termination_date và không còn staffing quá khứ
    work_ids = set(
        ConstructionWorkAssignment.objects.filter(user=user).values_list(
            'construction_work_id', flat=True,
        )
    )
    processed_work_ids = set()
    candidates = list(ConstructionWork.objects.filter(id__in=work_ids))
    candidates.extend(
        list(ConstructionWork.objects.filter(employee=user).exclude(id__in=work_ids))
    )
    for work in candidates:
        if work.id in processed_work_ids:
            continue
        processed_work_ids.add(work.id)
        ids = list(work.employee_ids or [])
        in_pool = user.id in ids or work.employee_id == user.id or work.id in work_ids
        if not in_pool:
            continue
        start = work.start_date
        if not start or start < termination_date:
            continue
        has_past = ConstructionWorkDailyStaffing.objects.filter(
            construction_work_id=work.id,
            user=user,
            work_date__lt=termination_date,
        ).exists()
        if has_past:
            continue
        ConstructionWorkAssignment.objects.filter(
            construction_work_id=work.id, user=user,
        ).delete()
        if user.id in ids:
            ids = [i for i in ids if i != user.id]
            work.employee_ids = ids
            update_fields = ['employee_ids']
            if work.employee_id == user.id:
                work.employee_id = ids[0] if ids else None
                update_fields.append('employee')
            work.save(update_fields=update_fields)
        stats['future_construction_pool_removed'] += 1

    return stats


def _user_blocked_on_date(user: User, on_date: Optional[date]) -> bool:
    if not getattr(user, 'is_terminated', False):
        return False
    term = getattr(user, 'termination_date', None)
    if term is None:
        return True
    if on_date is None:
        return True
    return on_date >= term


def assert_users_assignable(
    user_ids: Iterable[int],
    *,
    on_date: Optional[date] = None,
    field: str = 'user_ids',
    existing_ids: Optional[Sequence[int]] = None,
    only_new: bool = False,
) -> None:
    """
    Chặn gán NV đã nghỉ việc.

    - on_date: nếu có, chỉ chặn khi on_date >= termination_date (cho phép sửa lịch sử).
    - only_new + existing_ids: chỉ kiểm tra ID mới thêm (Repair / pool update).
    """
    ids: Set[int] = set()
    for raw in user_ids or []:
        if raw is None or raw == '':
            continue
        try:
            ids.add(int(raw))
        except (TypeError, ValueError):
            continue

    if only_new and existing_ids is not None:
        existing = {int(x) for x in existing_ids if x is not None and str(x).strip() != ''}
        ids = ids - existing

    if not ids:
        return

    users = list(User.objects.filter(id__in=ids).only(
        'id', 'full_name', 'username', 'is_terminated', 'termination_date',
    ))
    found = {u.id for u in users}
    missing = ids - found
    if missing:
        raise ValidationError({field: f'Không tìm thấy user: {sorted(missing)}'})

    blocked: List[str] = []
    for u in users:
        if _user_blocked_on_date(u, on_date):
            name = u.full_name or u.username or f'User #{u.id}'
            blocked.append(name)

    if blocked:
        raise ValidationError({
            field: (
                'Không thể phân công nhân viên đã nghỉ việc: '
                + ', '.join(blocked)
            ),
        })


def count_assignment_links(user: User) -> dict:
    """Đếm liên kết phân công còn tồn tại — dùng khi cảnh báo hard-delete."""
    return {
        'project_assignments': ProjectAssignment.objects.filter(user=user).count(),
        'personnel_assignments': UserBuildingAssignment.objects.filter(user=user).count(),
        'incident_assignments': IncidentAssignment.objects.filter(user=user).count(),
        'construction_assignments': ConstructionWorkAssignment.objects.filter(user=user).count(),
        'personnel_daily': PersonnelTaskDailyStaffing.objects.filter(user=user).count(),
        'construction_daily': ConstructionWorkDailyStaffing.objects.filter(user=user).count(),
        'project_task_daily': ProjectTaskDailyStaffing.objects.filter(user=user).count(),
    }
