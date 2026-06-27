"""Resource utilization heatmap — weekly allocation vs capacity (Sprint 7)."""
from __future__ import annotations

import os
from collections import defaultdict
from datetime import date, timedelta
from typing import Dict, List, Optional

from app.models import Project, ProjectTask


def _weekly_capacity() -> float:
    raw = os.environ.get('PM_WEEKLY_CAPACITY_HOURS', '40')
    try:
        return max(float(raw), 1.0)
    except (TypeError, ValueError):
        return 40.0


def _week_start(d: date) -> date:
    return d - timedelta(days=d.weekday())


def _iter_weeks(start: date, end: date) -> List[date]:
    weeks: List[date] = []
    current = _week_start(start)
    last = _week_start(end)
    while current <= last:
        weeks.append(current)
        current += timedelta(days=7)
    return weeks


def _task_daily_hours(task: ProjectTask, assignee_count: int) -> float:
    effort = float(task.planned_effort or 0)
    if effort <= 0:
        duration = max(int(task.duration_days or 0), 1)
        effort = float(duration * 8)
    per_person = effort / max(assignee_count, 1)
    duration = max(int(task.duration_days or 0), 1)
    return per_person / duration


def compute_resource_utilization(
    project_id: int,
    *,
    as_of: Optional[date] = None,
    horizon_weeks: int = 12,
) -> dict:
    as_of = as_of or date.today()
    project = Project.objects.get(pk=project_id)
    tasks = list(
        ProjectTask.objects.filter(
            project_id=project_id,
            parent_task_id__isnull=True,
            status__in=('pending', 'in_progress', 'overdue'),
        ).prefetch_related('assignments__user')
    )

    range_start = project.start_date or as_of
    range_end = project.planned_end_date or (as_of + timedelta(weeks=horizon_weeks))
    if range_end < range_start:
        range_end = range_start + timedelta(weeks=horizon_weeks)

    weeks = _iter_weeks(range_start, range_end)
    if not weeks:
        weeks = [_week_start(as_of)]

    weekly_capacity = _weekly_capacity()
    user_cells: Dict[int, Dict[str, dict]] = defaultdict(dict)
    user_names: Dict[int, str] = {}

    for task in tasks:
        if not task.start_date or not task.due_date:
            continue
        assignments = list(task.assignments.all())
        if not assignments:
            continue
        assignee_count = len(assignments)
        daily_hours = _task_daily_hours(task, assignee_count)
        task_start = max(task.start_date, range_start)
        task_end = min(task.due_date, range_end)
        if task_end < task_start:
            continue

        current = task_start
        while current <= task_end:
            ws = _week_start(current).isoformat()
            for assignment in assignments:
                uid = assignment.user_id
                user_names[uid] = assignment.user.full_name or assignment.user.username
                cell = user_cells[uid].setdefault(ws, {
                    'week_start': ws,
                    'allocated_hours': 0.0,
                    'task_count': 0,
                    'task_ids': set(),
                })
                cell['allocated_hours'] += daily_hours
                if task.id not in cell['task_ids']:
                    cell['task_count'] += 1
                    cell['task_ids'].add(task.id)
            current += timedelta(days=1)

    users_out = []
    for uid in sorted(user_names.keys(), key=lambda x: user_names[x].lower()):
        cells = []
        for ws in weeks:
            key = ws.isoformat()
            raw = user_cells[uid].get(key)
            hours = round(raw['allocated_hours'], 1) if raw else 0.0
            util = round(hours / weekly_capacity * 100, 1) if weekly_capacity else 0
            cells.append({
                'week_start': key,
                'allocated_hours': hours,
                'utilization_percent': util,
                'task_count': raw['task_count'] if raw else 0,
            })
        users_out.append({
            'user_id': uid,
            'name': user_names[uid],
            'cells': cells,
        })

    return {
        'project_id': project_id,
        'as_of': as_of.isoformat(),
        'range_start': range_start.isoformat(),
        'range_end': range_end.isoformat(),
        'weekly_capacity_hours': weekly_capacity,
        'weeks': [w.isoformat() for w in weeks],
        'users': users_out,
    }
