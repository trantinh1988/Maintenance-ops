"""Daily task staffing — phân công nhân sự theo ngày (Giai đoạn 1)."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Dict, Iterable, List, Optional, Sequence

from django.db import transaction
from rest_framework.exceptions import ValidationError

from app.models import ProjectTask, ProjectTaskAssignment, ProjectTaskDailyStaffing, User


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


def compute_task_staffing_summary(
    task_id: int,
    rows: Optional[Sequence[ProjectTaskDailyStaffing]] = None,
) -> dict:
    """Tóm tắt nguồn lực cho một task — dùng trên wbs-tree và API."""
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


def load_staffing_rows_by_task(project_id: int) -> Dict[int, List[ProjectTaskDailyStaffing]]:
    """Prefetch toàn bộ daily staffing của dự án — phục vụ build wbs-tree."""
    by_task: Dict[int, List[ProjectTaskDailyStaffing]] = defaultdict(list)
    rows = ProjectTaskDailyStaffing.objects.filter(
        task__project_id=project_id,
    ).select_related('user').order_by('work_date', 'user_id')
    for row in rows:
        by_task[row.task_id].append(row)
    return by_task


def _validate_work_date_for_task(task: ProjectTask, work_date: date) -> None:
    if task.start_date and work_date < task.start_date:
        raise ValidationError(
            {'work_date': f'Ngày {work_date.isoformat()} trước ngày bắt đầu công việc ({task.start_date}).'}
        )
    if task.due_date and work_date > task.due_date:
        raise ValidationError(
            {'work_date': f'Ngày {work_date.isoformat()} sau ngày kết thúc công việc ({task.due_date}).'}
        )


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
        days.append({
            'work_date': work_date,
            'user_ids': [r.user_id for r in day_rows],
            'headcount': len(day_rows),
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


def sync_assignments_from_daily_staffing(task_id: int) -> None:
    """Thêm user vào ProjectTaskAssignment nếu có trong lịch ngày (giữ pool)."""
    user_ids = set(
        ProjectTaskDailyStaffing.objects.filter(task_id=task_id)
        .values_list('user_id', flat=True)
        .distinct()
    )
    if not user_ids:
        return
    existing = set(
        ProjectTaskAssignment.objects.filter(task_id=task_id)
        .values_list('user_id', flat=True)
    )
    to_create = user_ids - existing
    if to_create:
        ProjectTaskAssignment.objects.bulk_create([
            ProjectTaskAssignment(task_id=task_id, user_id=uid)
            for uid in to_create
        ])


@transaction.atomic
def bulk_set_task_daily_staffing(
    task: ProjectTask,
    *,
    days: List[dict],
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    replace_range: bool = True,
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
        found = set(User.objects.filter(id__in=all_user_ids).values_list('id', flat=True))
        missing = all_user_ids - found
        if missing:
            raise ValidationError({'user_ids': f'Không tìm thấy user: {sorted(missing)}'})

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
) -> dict:
    """Kế hoạch nguồn lực cấp dự án — phục vụ Tab Phân công (Giai đoạn 2)."""
    tasks_qs = ProjectTask.objects.filter(project_id=project_id).select_related('phase', 'item')
    if phase_id:
        tasks_qs = tasks_qs.filter(phase_id=phase_id)
    if item_id:
        tasks_qs = tasks_qs.filter(item_id=item_id)
    if task_id:
        tasks_qs = tasks_qs.filter(pk=task_id)

    staffing_qs = ProjectTaskDailyStaffing.objects.filter(
        task__project_id=project_id,
    ).select_related('user', 'task')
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

    daily_users: Dict[str, set] = defaultdict(set)
    task_payloads = []

    for task in tasks_qs.order_by('phase_id', 'item_id', 'start_date', 'name'):
        task_rows = rows_by_task.get(task.id, [])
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
