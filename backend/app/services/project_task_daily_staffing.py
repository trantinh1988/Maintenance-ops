"""Daily task staffing — phân công nhân sự theo ngày (Giai đoạn 1)."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Dict, Iterable, List, Optional, Sequence

from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import ValidationError

from app.models import ProjectTask, ProjectTaskAssignment, ProjectTaskDailyStaffing, User
from app.services.project_schema import (
    apply_project_task_schema_hints,
    project_daily_staffing_table_ready,
    project_task_related_defer_fields,
)


def _to_date(value) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, str):
        return date.fromisoformat(value)
    return None


def _empty_staffing_summary() -> dict:
    return {
        'staffing_mode': 'assignment_only',
        'min_headcount': None,
        'max_headcount': None,
        'total_person_days': 0,
        'by_date': {},
    }


def _assigned_user_ids(task_id: int) -> set:
    return set(
        ProjectTaskAssignment.objects.filter(task_id=task_id)
        .values_list('user_id', flat=True)
    )


def _load_assigned_user_ids_by_task(task_ids: Iterable[int]) -> Dict[int, set]:
    by_task: Dict[int, set] = defaultdict(set)
    if not task_ids:
        return by_task
    for tid, uid in ProjectTaskAssignment.objects.filter(
        task_id__in=task_ids,
    ).values_list('task_id', 'user_id'):
        by_task[tid].add(uid)
    return by_task


def _filter_rows_to_assigned_pool(
    task_id: int,
    rows: Sequence[ProjectTaskDailyStaffing],
    assigned_ids: Optional[set] = None,
    *,
    prune_orphans: bool = True,
) -> List[ProjectTaskDailyStaffing]:
    """Chỉ giữ lịch ngày của nhân sự còn trong pool phân công; xóa bản ghi mồ côi."""
    assigned = assigned_ids if assigned_ids is not None else _assigned_user_ids(task_id)
    if not assigned:
        orphan_ids = {r.user_id for r in rows}
        if prune_orphans and orphan_ids:
            ProjectTaskDailyStaffing.objects.filter(
                task_id=task_id,
                user_id__in=orphan_ids,
            ).delete()
        return []

    valid = [r for r in rows if r.user_id in assigned]
    orphan_ids = {r.user_id for r in rows if r.user_id not in assigned}
    if prune_orphans and orphan_ids:
        ProjectTaskDailyStaffing.objects.filter(
            task_id=task_id,
            user_id__in=orphan_ids,
        ).delete()
    return valid


def compute_task_staffing_summary(
    task_id: int,
    rows: Optional[Sequence[ProjectTaskDailyStaffing]] = None,
) -> dict:
    """Tóm tắt nguồn lực cho một task — dùng trên wbs-tree và API."""
    if not project_daily_staffing_table_ready():
        return _empty_staffing_summary()
    if rows is None:
        rows = list(
            ProjectTaskDailyStaffing.objects.filter(task_id=task_id).only('work_date', 'user_id')
        )
    if not rows:
        return _empty_staffing_summary()

    by_date: Dict[str, set] = defaultdict(set)
    for row in rows:
        by_date[row.work_date.isoformat()].add(row.user_id)

    headcounts = {day: len(users) for day, users in by_date.items()}
    counts = list(headcounts.values())
    return {
        'staffing_mode': 'daily',
        'min_headcount': min(counts),
        'max_headcount': max(counts),
        'total_person_days': sum(counts),
        'by_date': dict(sorted(headcounts.items())),
    }


def load_staffing_rows_by_task(
    project_id: int,
    *,
    read_only: bool = False,
) -> Dict[int, List[ProjectTaskDailyStaffing]]:
    """Prefetch daily staffing của dự án — chỉ nhân sự còn trong pool phân công."""
    if not project_daily_staffing_table_ready():
        return {}
    by_task: Dict[int, List[ProjectTaskDailyStaffing]] = defaultdict(list)
    rows = ProjectTaskDailyStaffing.objects.filter(
        task__project_id=project_id,
    ).select_related('user').order_by('work_date', 'user_id')
    for row in rows:
        by_task[row.task_id].append(row)

    assigned_by_task = _load_assigned_user_ids_by_task(by_task.keys())
    filtered: Dict[int, List[ProjectTaskDailyStaffing]] = {}
    for task_id, task_rows in by_task.items():
        filtered[task_id] = _filter_rows_to_assigned_pool(
            task_id,
            task_rows,
            assigned_ids=assigned_by_task.get(task_id, set()),
            prune_orphans=not read_only,
        )
    return filtered


def _validate_work_date_for_task(task: ProjectTask, work_date: date) -> None:
    if task.start_date and work_date < task.start_date:
        raise ValidationError(
            {'work_date': f'Ngày {work_date.isoformat()} trước ngày bắt đầu công việc ({task.start_date}).'}
        )
    if task.due_date and work_date > task.due_date:
        raise ValidationError(
            {'work_date': f'Ngày {work_date.isoformat()} sau ngày kết thúc công việc ({task.due_date}).'}
        )


def _is_work_date_within_task_window(task: ProjectTask, work_date: date) -> bool:
    if task.start_date and work_date < task.start_date:
        return False
    if task.due_date and work_date > task.due_date:
        return False
    return True


def _filter_rows_to_task_window(
    task: ProjectTask,
    rows: Sequence[ProjectTaskDailyStaffing],
    *,
    prune_out_of_window: bool = False,
) -> List[ProjectTaskDailyStaffing]:
    valid_rows = [r for r in rows if _is_work_date_within_task_window(task, r.work_date)]
    if not prune_out_of_window:
        return valid_rows

    stale_dates = sorted({r.work_date for r in rows if not _is_work_date_within_task_window(task, r.work_date)})
    if stale_dates:
        ProjectTaskDailyStaffing.objects.filter(
            task_id=task.id,
            work_date__in=stale_dates,
        ).delete()
    return valid_rows


def prune_task_daily_staffing_out_of_window(task: ProjectTask) -> int:
    """Dọn lịch ngày cũ khi khoảng ngày task thay đổi."""
    if not project_daily_staffing_table_ready():
        return 0
    qs = ProjectTaskDailyStaffing.objects.filter(task_id=task.id)
    if task.start_date and task.due_date:
        stale_qs = qs.filter(Q(work_date__lt=task.start_date) | Q(work_date__gt=task.due_date))
    elif task.start_date:
        stale_qs = qs.filter(work_date__lt=task.start_date)
    elif task.due_date:
        stale_qs = qs.filter(work_date__gt=task.due_date)
    else:
        return 0
    deleted, _ = stale_qs.delete()
    return int(deleted or 0)


def _serialize_day_rows(rows: Iterable[ProjectTaskDailyStaffing]) -> List[dict]:
    by_date: Dict[str, List[ProjectTaskDailyStaffing]] = defaultdict(list)
    for row in rows:
        by_date[row.work_date.isoformat()].append(row)

    days = []
    for work_date in sorted(by_date.keys()):
        day_rows = by_date[work_date]
        users = [
            {
                'id': r.user_id,
                'name': (r.user.full_name or r.user.username) if r.user else '',
            }
            for r in day_rows
        ]
        user_ids = sorted({r.user_id for r in day_rows})
        days.append({
            'work_date': work_date,
            'user_ids': user_ids,
            'headcount': len(user_ids),
            'users': users,
        })
    return days


def get_task_daily_staffing(
    task: ProjectTask,
    *,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
) -> dict:
    qs = ProjectTaskDailyStaffing.objects.filter(task=task).select_related('user')
    if date_from:
        qs = qs.filter(work_date__gte=date_from)
    if date_to:
        qs = qs.filter(work_date__lte=date_to)
    rows = list(qs.order_by('work_date', 'user_id'))
    rows = _filter_rows_to_task_window(task, rows, prune_out_of_window=True)
    rows = _filter_rows_to_assigned_pool(task.id, rows)
    return {
        'task_id': task.id,
        'project_id': task.project_id,
        'phase_id': task.phase_id,
        'item_id': task.item_id,
        'name': task.name,
        'start_date': task.start_date.isoformat() if task.start_date else None,
        'due_date': task.due_date.isoformat() if task.due_date else None,
        'staffing_summary': compute_task_staffing_summary(task.id, rows),
        'days': _serialize_day_rows(rows),
    }


def _iter_task_dates(task: ProjectTask) -> List[date]:
    if not task.start_date or not task.due_date:
        return []
    if task.due_date < task.start_date:
        return []
    cursor = task.start_date
    dates: List[date] = []
    while cursor <= task.due_date:
        dates.append(cursor)
        cursor = cursor.fromordinal(cursor.toordinal() + 1)
    return dates


def sync_task_personnel_pool(
    task_id: int,
    user_ids: Iterable[int],
    *,
    auto_seed_daily: bool = False,
) -> None:
    """
    Đồng bộ pool nhân sự công việc: assignments và xóa lịch ngày của user bị loại.

    auto_seed_daily=True: nếu task có start/due và chưa có lịch ngày,
    tự tạo lịch mặc định cho toàn bộ khoảng ngày bằng pool nhân sự hiện tại.
    """
    pool = {int(uid) for uid in user_ids if uid is not None}

    existing = set(
        ProjectTaskAssignment.objects.filter(task_id=task_id)
        .values_list('user_id', flat=True)
    )
    if pool:
        from app.services.terminate_assignment_cutover import assert_users_assignable
        assert_users_assignable(
            pool,
            field='user_ids',
            existing_ids=existing,
            only_new=True,
        )
    to_create = pool - existing
    to_remove = existing - pool
    if to_remove:
        ProjectTaskAssignment.objects.filter(task_id=task_id, user_id__in=to_remove).delete()
    if to_create:
        ProjectTaskAssignment.objects.bulk_create([
            ProjectTaskAssignment(task_id=task_id, user_id=uid)
            for uid in to_create
        ])

    if pool:
        ProjectTaskDailyStaffing.objects.filter(task_id=task_id).exclude(
            user_id__in=pool,
        ).delete()
    else:
        ProjectTaskDailyStaffing.objects.filter(task_id=task_id).delete()

    if not auto_seed_daily or not pool:
        return

    has_daily_rows = ProjectTaskDailyStaffing.objects.filter(task_id=task_id).exists()
    if has_daily_rows:
        return

    task = ProjectTask.objects.only('id', 'start_date', 'due_date').filter(id=task_id).first()
    if not task:
        return

    task_dates = _iter_task_dates(task)
    if not task_dates:
        return

    ProjectTaskDailyStaffing.objects.bulk_create(
        [
            ProjectTaskDailyStaffing(task_id=task_id, user_id=uid, work_date=work_date)
            for work_date in task_dates
            for uid in sorted(pool)
        ],
        ignore_conflicts=True,
    )


def sync_assignments_from_daily_staffing(task_id: int) -> None:
    """Đồng bộ assignments theo user có trong lịch ngày (legacy — dùng khi không gửi personnel_ids)."""
    user_ids = set(
        ProjectTaskDailyStaffing.objects.filter(task_id=task_id)
        .values_list('user_id', flat=True)
        .distinct()
    )
    sync_task_personnel_pool(task_id, user_ids)


@transaction.atomic
def bulk_set_task_daily_staffing(
    task: ProjectTask,
    *,
    days: List[dict],
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    replace_range: bool = True,
    personnel_ids: Optional[Sequence[int]] = None,
    created_by=None,
) -> dict:
    """
    Cập nhật lịch nhân sự theo ngày.

    days: [{ "work_date": "YYYY-MM-DD", "user_ids": [1, 2] }, ...]
    """
    parsed_days: List[tuple] = []
    all_user_ids: set = set()

    for entry in days:
        work_date = _to_date(entry.get('work_date'))
        if not work_date:
            raise ValidationError({'days': 'Mỗi phần tử cần work_date (YYYY-MM-DD).'})
        _validate_work_date_for_task(task, work_date)

        user_ids = entry.get('user_ids') or []
        if not isinstance(user_ids, list):
            raise ValidationError({'user_ids': 'Phải là danh sách user id.'})

        unique_ids = sorted({int(uid) for uid in user_ids if uid is not None})
        parsed_days.append((work_date, unique_ids))
        all_user_ids.update(unique_ids)

    if all_user_ids:
        from app.services.terminate_assignment_cutover import assert_users_assignable

        found = set(User.objects.filter(id__in=all_user_ids).values_list('id', flat=True))
        missing = all_user_ids - found
        if missing:
            raise ValidationError({'user_ids': f'Không tìm thấy user: {sorted(missing)}'})
        for work_date, unique_ids in parsed_days:
            assert_users_assignable(unique_ids, on_date=work_date, field='user_ids')

    dates_in_payload = {wd for wd, _ in parsed_days}

    if replace_range and date_from and date_to:
        ProjectTaskDailyStaffing.objects.filter(
            task=task,
            work_date__gte=date_from,
            work_date__lte=date_to,
        ).delete()
    elif replace_range:
        ProjectTaskDailyStaffing.objects.filter(task=task).delete()
    elif dates_in_payload:
        ProjectTaskDailyStaffing.objects.filter(
            task=task,
            work_date__in=dates_in_payload,
        ).delete()

    to_create = [
        ProjectTaskDailyStaffing(
            task=task,
            user_id=uid,
            work_date=wd,
            created_by=created_by,
        )
        for wd, user_ids in parsed_days
        for uid in user_ids
    ]
    if to_create:
        ProjectTaskDailyStaffing.objects.bulk_create(to_create, ignore_conflicts=True)

    if personnel_ids is not None:
        sync_task_personnel_pool(task.id, personnel_ids)
    else:
        sync_assignments_from_daily_staffing(task.id)
    return get_task_daily_staffing(task, date_from=date_from, date_to=date_to)


def build_project_staffing_plan(
    project_id: int,
    *,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    phase_id: Optional[int] = None,
    item_id: Optional[int] = None,
    task_id: Optional[int] = None,
    read_only: bool = False,
) -> dict:
    """Kế hoạch nguồn lực cấp dự án — phục vụ Tab Phân công (Giai đoạn 2)."""
    empty_plan = {
        'project_id': project_id,
        'from': date_from.isoformat() if date_from else None,
        'to': date_to.isoformat() if date_to else None,
        'summary': {
            'tasks_with_daily_staffing': 0,
            'total_person_days': 0,
            'peak_headcount': None,
            'peak_date': None,
        },
        'daily_totals': {},
        'tasks': [],
    }
    if not project_daily_staffing_table_ready():
        return empty_plan

    tasks_qs = apply_project_task_schema_hints(
        ProjectTask.objects.filter(project_id=project_id)
    ).select_related('phase', 'item')
    if phase_id:
        tasks_qs = tasks_qs.filter(phase_id=phase_id)
    if item_id:
        tasks_qs = tasks_qs.filter(item_id=item_id)
    if task_id:
        tasks_qs = tasks_qs.filter(pk=task_id)

    staffing_qs = ProjectTaskDailyStaffing.objects.filter(
        task__project_id=project_id,
    ).select_related('user', 'task')
    task_defer = project_task_related_defer_fields('task')
    if task_defer:
        staffing_qs = staffing_qs.defer(*task_defer)
    if phase_id:
        staffing_qs = staffing_qs.filter(task__phase_id=phase_id)
    if item_id:
        staffing_qs = staffing_qs.filter(task__item_id=item_id)
    if task_id:
        staffing_qs = staffing_qs.filter(task_id=task_id)
    if date_from:
        staffing_qs = staffing_qs.filter(work_date__gte=date_from)
    if date_to:
        staffing_qs = staffing_qs.filter(work_date__lte=date_to)

    rows_by_task: Dict[int, List[ProjectTaskDailyStaffing]] = defaultdict(list)
    for row in staffing_qs.order_by('work_date', 'user_id'):
        rows_by_task[row.task_id].append(row)

    task_list = list(tasks_qs.order_by('phase_id', 'item_id', 'start_date', 'name'))
    assigned_by_task = _load_assigned_user_ids_by_task(t.id for t in task_list)

    daily_users: Dict[str, set] = defaultdict(set)
    task_payloads = []

    for task in task_list:
        task_rows = _filter_rows_to_task_window(
            task,
            rows_by_task.get(task.id, []),
            prune_out_of_window=not read_only,
        )
        assigned = assigned_by_task.get(task.id, set())
        task_rows = _filter_rows_to_assigned_pool(
            task.id,
            task_rows,
            assigned_ids=assigned,
            prune_orphans=not read_only,
        )
        summary = compute_task_staffing_summary(task.id, task_rows)
        day_entries = _serialize_day_rows(task_rows)
        for day in day_entries:
            for uid in day['user_ids']:
                daily_users[day['work_date']].add(uid)

        task_payloads.append({
            'task_id': task.id,
            'name': task.name,
            'phase_id': task.phase_id,
            'phase_name': task.phase.name if task.phase else None,
            'item_id': task.item_id,
            'item_name': task.item.name if task.item else None,
            'parent_task_id': task.parent_task_id,
            'start_date': task.start_date.isoformat() if task.start_date else None,
            'due_date': task.due_date.isoformat() if task.due_date else None,
            'assignee_ids': sorted(assigned),
            'staffing_summary': summary,
            'days': day_entries,
        })

    tasks_with_staffing = sum(1 for t in task_payloads if t['staffing_summary']['staffing_mode'] == 'daily')
    daily_totals = {day: len(users) for day, users in sorted(daily_users.items())}
    peak_day = None
    peak_count = 0
    for day, count in daily_totals.items():
        if count > peak_count:
            peak_count = count
            peak_day = day

    total_person_days = sum(daily_totals.values())
    return {
        'project_id': project_id,
        'from': date_from.isoformat() if date_from else None,
        'to': date_to.isoformat() if date_to else None,
        'summary': {
            'tasks_with_daily_staffing': tasks_with_staffing,
            'total_person_days': total_person_days,
            'peak_headcount': peak_count or None,
            'peak_date': peak_day,
        },
        'daily_totals': daily_totals,
        'tasks': task_payloads,
    }
