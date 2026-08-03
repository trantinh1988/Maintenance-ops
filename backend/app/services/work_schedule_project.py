"""Lịch công tác — nguồn dữ liệu từ Tab Phân công dự án."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Dict, List, Optional

from app.models import Project, ProjectTask, ProjectTaskDailyStaffing
from app.services.project_access import filter_projects_queryset_for_user
from app.services.project_schema import (
    apply_model_schema_hints,
    project_daily_staffing_table_ready,
    project_task_related_defer_fields,
    project_task_work_schedule_fields_ready,
)
from app.services.project_task_daily_staffing import (
    _filter_rows_to_assigned_pool,
    _is_work_date_within_task_window,
    _load_assigned_user_ids_by_task,
)
from app.services.shift_day_weight import normalize_shift

EXCLUDED_PROJECT_STATUSES = frozenset({'closed', 'cancelled'})
BUSINESS_HOUR_START = 8
BUSINESS_HOUR_END = 17


def _to_date(value) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, str):
        return date.fromisoformat(value[:10])
    return None


def _resolve_building_name(project: Project) -> str:
    if project.building_id and project.building:
        name = (project.building.name or '').strip()
        if name:
            return name
    return (project.name or '').strip()


def _normalize_excluded_dates(raw) -> set:
    if not raw:
        return set()
    if isinstance(raw, list):
        return {str(d)[:10] for d in raw if d}
    return set()


def build_work_schedule_project_entries(
    *,
    user,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    user_id: Optional[int] = None,
    building_id: Optional[int] = None,
    project_id: Optional[int] = None,
) -> List[dict]:
    """
    Trả về các dòng Lịch công tác loại Dự án.
    Chỉ ngày có ít nhất 1 nhân sự tick trên Tab Phân công (ProjectTaskDailyStaffing).
    """
    if not project_daily_staffing_table_ready():
        return []

    visible_project_ids = filter_projects_queryset_for_user(
        apply_model_schema_hints(
            Project.objects.exclude(status__in=EXCLUDED_PROJECT_STATUSES),
        ),
        user,
    ).values_list('id', flat=True)

    staffing_qs = ProjectTaskDailyStaffing.objects.filter(
        task__project_id__in=visible_project_ids,
    ).select_related(
        'user',
        'task',
        'task__project',
        'task__project__building',
        'task__project__project_manager',
    )
    task_defer = project_task_related_defer_fields('task')
    if task_defer:
        staffing_qs = staffing_qs.defer(*task_defer)

    if project_id:
        staffing_qs = staffing_qs.filter(task__project_id=project_id)
    if building_id:
        staffing_qs = staffing_qs.filter(task__project__building_id=building_id)
    if user_id:
        staffing_qs = staffing_qs.filter(user_id=user_id)
    if date_from:
        staffing_qs = staffing_qs.filter(work_date__gte=date_from)
    if date_to:
        staffing_qs = staffing_qs.filter(work_date__lte=date_to)

    rows = list(staffing_qs.order_by('work_date', 'task_id', 'user_id'))
    if not rows:
        return []

    task_ids = {r.task_id for r in rows}
    assigned_by_task = _load_assigned_user_ids_by_task(task_ids)

    rows_by_task: Dict[int, List[ProjectTaskDailyStaffing]] = defaultdict(list)
    for row in rows:
        rows_by_task[row.task_id].append(row)

    task_meta: Dict[int, ProjectTask] = {}
    for row in rows:
        if row.task_id not in task_meta:
            task_meta[row.task_id] = row.task

    entries: List[dict] = []
    grouped: Dict[tuple, dict] = {}

    for task_id, task_rows in rows_by_task.items():
        task = task_meta.get(task_id)
        if not task:
            continue

        assigned = assigned_by_task.get(task_id, set())
        valid_rows = _filter_rows_to_assigned_pool(
            task_id,
            task_rows,
            assigned_ids=assigned,
            prune_orphans=False,
        )
        valid_rows = [r for r in valid_rows if _is_work_date_within_task_window(task, r.work_date)]
        if not valid_rows:
            continue

        project = task.project
        building_name = _resolve_building_name(project)
        excluded_set = (
            _normalize_excluded_dates(task.excluded_dates)
            if project_task_work_schedule_fields_ready()
            else set()
        )
        project_status = project.status

        by_date: Dict[str, List[ProjectTaskDailyStaffing]] = defaultdict(list)
        for row in valid_rows:
            by_date[row.work_date.isoformat()].append(row)

        for work_date_str, day_rows in sorted(by_date.items()):
            assignments = []
            seen_users = set()
            for row in day_rows:
                if row.user_id in seen_users:
                    continue
                seen_users.add(row.user_id)
                u = row.user
                assignments.append({
                    'user_id': row.user_id,
                    'user_name': (u.full_name or u.username) if u else f'User {row.user_id}',
                    'shift': normalize_shift(getattr(row, 'shift', None)),
                })

            if not assignments:
                continue

            status = 'paused' if work_date_str in excluded_set else project_status
            row_id = f'project_task_{task_id}_day_{work_date_str}'

            entry = {
                'id': row_id,
                'original_task_id': task_id,
                'project_id': project.id,
                'project_code': project.code,
                'project_name': project.name,
                'task_name': task.name,
                'execution_date': work_date_str,
                'end_date': work_date_str,
                'incident_execution_datetime': f'{work_date_str}T{BUSINESS_HOUR_START:02d}:00:00',
                'incident_end_datetime': f'{work_date_str}T{BUSINESS_HOUR_END:02d}:00:00',
                'building_name': building_name,
                'building_id': project.building_id,
                'assignments': assignments,
                'status': status,
                'project_status': project_status,
                'work_type': 'project',
                'source': 'project_task',
                'system_type_name': None,
                'so_thu_tu_dot': None,
                'excluded_dates': (task.excluded_dates or []) if project_task_work_schedule_fields_ready() else [],
                'excluded_date_notes': (task.excluded_date_notes or {}) if project_task_work_schedule_fields_ready() else {},
                'overtime_dates': (task.overtime_dates or []) if project_task_work_schedule_fields_ready() else [],
                'overtime_date_notes': (task.overtime_date_notes or {}) if project_task_work_schedule_fields_ready() else {},
                'leader_id': project.project_manager_id,
                'leader_name': (
                    project.project_manager.full_name
                    if project.project_manager_id and project.project_manager
                    else None
                ),
            }
            grouped[(task_id, work_date_str)] = entry

    entries = list(grouped.values())
    entries.sort(key=lambda e: (e['execution_date'], e['building_name'] or '', e['task_name'] or ''))
    return entries
