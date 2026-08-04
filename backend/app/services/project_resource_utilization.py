"""Resource utilization heatmap — weekly allocation vs capacity (Sprint 5).

Demand preference (from staffing audit):
1. ProjectTaskDailyStaffing weights when present for a task
2. Fallback: planned_effort / duration spread across assignees
"""
from __future__ import annotations

import math
import os
from collections import defaultdict
from datetime import date, timedelta
from typing import Dict, List, Optional, Set, Tuple

from app.models import Project, ProjectTask, User


def _weekly_capacity() -> float:
    raw = os.environ.get('PM_WEEKLY_CAPACITY_HOURS', '40')
    try:
        return max(float(raw), 1.0)
    except (TypeError, ValueError):
        return 40.0


def _hours_per_person_day() -> float:
    raw = os.environ.get('PM_DAILY_CAPACITY_HOURS', '8')
    try:
        return max(float(raw), 0.5)
    except (TypeError, ValueError):
        return 8.0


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
        effort = float(duration * _hours_per_person_day())
    per_person = effort / max(assignee_count, 1)
    duration = max(int(task.duration_days or 0), 1)
    return per_person / duration


def _add_hours(
    user_cells: Dict[int, Dict[str, dict]],
    cell_task_ids: Dict[Tuple[int, str], Set[int]],
    user_names: Dict[int, str],
    *,
    uid: int,
    name: str,
    work_day: date,
    hours: float,
    task_id: int,
) -> None:
    if hours <= 0:
        return
    ws = _week_start(work_day).isoformat()
    user_names[uid] = name
    cell = user_cells[uid].setdefault(ws, {
        'week_start': ws,
        'allocated_hours': 0.0,
        'task_count': 0,
        'task_ids': set(),
    })
    cell['allocated_hours'] += hours
    if task_id not in cell['task_ids']:
        cell['task_count'] += 1
        cell['task_ids'].add(task_id)
    cell_task_ids[(uid, ws)].add(task_id)


def _load_staffing_demand(
    task_ids: List[int],
    *,
    range_start: date,
    range_end: date,
) -> Tuple[Dict[int, Dict[str, Dict[int, float]]], Dict[int, str]]:
    """Return ({task_id: {date: {user_id: weight}}}, {user_id: name})."""
    from app.services.project_schema import project_daily_staffing_table_ready
    from app.services.shift_day_weight import weight_from_shift
    from app.models import ProjectTaskDailyStaffing

    weights: Dict[int, Dict[str, Dict[int, float]]] = defaultdict(lambda: defaultdict(dict))
    names: Dict[int, str] = {}
    if not task_ids or not project_daily_staffing_table_ready():
        return weights, names

    qs = (
        ProjectTaskDailyStaffing.objects
        .filter(
            task_id__in=task_ids,
            work_date__gte=range_start,
            work_date__lte=range_end,
        )
        .select_related('user')
        .only('task_id', 'work_date', 'user_id', 'shift', 'user__full_name', 'user__username')
    )
    for row in qs.iterator(chunk_size=500):
        w = weight_from_shift(getattr(row, 'shift', None))
        day_key = row.work_date.isoformat()
        # Same user may appear once per task/day; take max weight if duplicates
        prev = weights[row.task_id][day_key].get(row.user_id, 0.0)
        weights[row.task_id][day_key][row.user_id] = max(prev, w)
        if row.user_id not in names and row.user_id:
            user = row.user
            names[row.user_id] = (user.full_name or user.username) if user else str(row.user_id)
    return weights, names


def _build_day_conflicts(
    day_weights: Dict[Tuple[int, str], float],
    day_tasks: Dict[Tuple[int, str], Set[int]],
    user_names: Dict[int, str],
    *,
    max_items: int = 50,
) -> List[dict]:
    """Flag same-person same-day booking when person-day weight > 1.0 across tasks."""
    conflicts: List[dict] = []
    for (uid, day_key), weight in sorted(day_weights.items(), key=lambda x: -x[1]):
        if weight <= 1.0 + 1e-6:
            continue
        conflicts.append({
            'user_id': uid,
            'name': user_names.get(uid, str(uid)),
            'work_date': day_key,
            'person_day_weight': round(weight, 2),
            'excess_weight': round(weight - 1.0, 2),
            'task_ids': sorted(day_tasks.get((uid, day_key), set())),
        })
        if len(conflicts) >= max_items:
            break
    return conflicts


def _build_leveling_suggestions(
    *,
    overloads: List[dict],
    task_by_id: Dict[int, ProjectTask],
    cell_task_ids: Dict[Tuple[int, str], Set[int]],
    task_daily_hours: Dict[int, float],
    weekly_capacity: float,
    max_suggestions: int = 20,
) -> List[dict]:
    """
    Light leveling heuristics (preview only — does not mutate schedule).

    Prefer delaying non-critical tasks that have float, enough to reduce
    the overloaded week below capacity.
    """
    suggestions: List[dict] = []
    seen: Set[Tuple[int, int, str]] = set()

    for ov in sorted(overloads, key=lambda x: -x['excess_hours']):
        uid = ov['user_id']
        week = ov['week_start']
        excess = ov['excess_hours']
        if excess <= 0:
            continue
        task_ids = list(cell_task_ids.get((uid, week), set()))
        candidates = []
        for tid in task_ids:
            task = task_by_id.get(tid)
            if not task or not task.start_date or not task.due_date:
                continue
            daily = task_daily_hours.get(tid) or 0
            if daily <= 0:
                continue
            total_float = getattr(task, 'total_float', None)
            free_float = getattr(task, 'free_float', None)
            is_critical = bool(getattr(task, 'is_critical', False))
            float_days = 0
            if free_float is not None:
                float_days = max(int(free_float), 0)
            elif total_float is not None:
                float_days = max(int(total_float), 0)
            if is_critical and float_days <= 0:
                continue
            # Hours this task contributes in the overloaded week (cap 7 days)
            week_date = date.fromisoformat(week)
            week_end = week_date + timedelta(days=6)
            overlap_start = max(task.start_date, week_date)
            overlap_end = min(task.due_date, week_end)
            if overlap_end < overlap_start:
                continue
            overlap_days = (overlap_end - overlap_start).days + 1
            week_hours = daily * overlap_days
            candidates.append({
                'task': task,
                'daily': daily,
                'week_hours': week_hours,
                'float_days': float_days,
                'is_critical': is_critical,
            })

        # Non-critical / higher float / larger week contribution first
        candidates.sort(
            key=lambda c: (
                c['is_critical'],
                -c['float_days'],
                -c['week_hours'],
            )
        )

        remaining = excess
        for cand in candidates:
            if remaining <= 0 or len(suggestions) >= max_suggestions:
                break
            task = cand['task']
            key = (uid, task.id, week)
            if key in seen:
                continue
            delay = max(1, min(
                cand['float_days'] if cand['float_days'] > 0 else 7,
                int(math.ceil(remaining / cand['daily'])),
            ))
            if cand['float_days'] > 0:
                delay = min(delay, cand['float_days'])
            if delay <= 0:
                continue
            relieved = round(min(remaining, cand['daily'] * delay), 1)
            suggestions.append({
                'user_id': uid,
                'user_name': ov['name'],
                'week_start': week,
                'task_id': task.id,
                'task_name': task.name,
                'current_start': task.start_date.isoformat(),
                'current_finish': task.due_date.isoformat(),
                'suggested_delay_days': delay,
                'suggested_start': (task.start_date + timedelta(days=delay)).isoformat(),
                'suggested_finish': (task.due_date + timedelta(days=delay)).isoformat(),
                'relieved_hours': relieved,
                'total_float': getattr(task, 'total_float', None),
                'free_float': getattr(task, 'free_float', None),
                'is_critical': cand['is_critical'],
                'reason': (
                    f'Dời {delay} ngày (float tổng={cand["float_days"]}) để giảm quá tải tuần {week}'
                    if cand['float_days'] > 0
                    else f'Dời {delay} ngày (chưa có float) — kiểm tra phụ thuộc trước khi áp dụng'
                ),
                'apply': False,
            })
            seen.add(key)
            remaining = round(remaining - relieved, 1)

        if len(suggestions) >= max_suggestions:
            break

    return suggestions


def compute_resource_utilization(
    project_id: int,
    *,
    as_of: Optional[date] = None,
    horizon_weeks: int = 12,
    include_leveling: bool = False,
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
    task_by_id = {t.id: t for t in tasks}

    range_start = project.start_date or as_of
    range_end = project.planned_end_date or (as_of + timedelta(weeks=horizon_weeks))
    if range_end < range_start:
        range_end = range_start + timedelta(weeks=horizon_weeks)

    weeks = _iter_weeks(range_start, range_end)
    if not weeks:
        weeks = [_week_start(as_of)]

    weekly_capacity = _weekly_capacity()
    hours_per_day = _hours_per_person_day()
    user_cells: Dict[int, Dict[str, dict]] = defaultdict(dict)
    user_names: Dict[int, str] = {}
    cell_task_ids: Dict[Tuple[int, str], Set[int]] = defaultdict(set)
    task_daily_hours: Dict[int, float] = {}
    day_weights: Dict[Tuple[int, str], float] = defaultdict(float)
    day_tasks: Dict[Tuple[int, str], Set[int]] = defaultdict(set)

    staffing_by_task, staffing_names = _load_staffing_demand(
        [t.id for t in tasks],
        range_start=range_start,
        range_end=range_end,
    )
    user_names.update(staffing_names)

    tasks_from_staffing = 0
    tasks_from_effort = 0

    for task in tasks:
        if not task.start_date or not task.due_date:
            continue
        task_start = max(task.start_date, range_start)
        task_end = min(task.due_date, range_end)
        if task_end < task_start:
            continue

        day_map = staffing_by_task.get(task.id) or {}
        if day_map:
            tasks_from_staffing += 1
            # Representative daily hours for leveling math
            task_daily_hours[task.id] = hours_per_day
            for day_key, by_user in day_map.items():
                work_day = date.fromisoformat(day_key)
                if work_day < task_start or work_day > task_end:
                    continue
                for uid, weight in by_user.items():
                    name = user_names.get(uid)
                    if not name:
                        try:
                            u = User.objects.only('full_name', 'username').get(pk=uid)
                            name = u.full_name or u.username
                        except User.DoesNotExist:
                            name = str(uid)
                        user_names[uid] = name
                    hours = float(weight) * hours_per_day
                    _add_hours(
                        user_cells, cell_task_ids, user_names,
                        uid=uid, name=name, work_day=work_day,
                        hours=hours, task_id=task.id,
                    )
                    day_weights[(uid, day_key)] += float(weight)
                    day_tasks[(uid, day_key)].add(task.id)
            continue

        assignments = list(task.assignments.all())
        if not assignments:
            continue
        tasks_from_effort += 1
        assignee_count = len(assignments)
        daily_hours = _task_daily_hours(task, assignee_count)
        task_daily_hours[task.id] = daily_hours

        current = task_start
        while current <= task_end:
            day_key = current.isoformat()
            for assignment in assignments:
                uid = assignment.user_id
                name = assignment.user.full_name or assignment.user.username
                _add_hours(
                    user_cells, cell_task_ids, user_names,
                    uid=uid, name=name, work_day=current,
                    hours=daily_hours, task_id=task.id,
                )
                # Effort fallback approximates 1.0 person-day when daily ≈ hours_per_day
                approx_weight = daily_hours / hours_per_day if hours_per_day else 0
                day_weights[(uid, day_key)] += approx_weight
                day_tasks[(uid, day_key)].add(task.id)
            current += timedelta(days=1)

    if tasks_from_staffing and tasks_from_effort:
        allocation_source = 'mixed'
    elif tasks_from_staffing:
        allocation_source = 'daily_staffing'
    else:
        allocation_source = 'planned_effort'

    conflicts = _build_day_conflicts(day_weights, day_tasks, user_names)

    overloads: List[dict] = []
    users_out = []
    for uid in sorted(user_names.keys(), key=lambda x: user_names[x].lower()):
        cells = []
        peak_util = 0.0
        for ws in weeks:
            key = ws.isoformat()
            raw = user_cells[uid].get(key)
            hours = round(raw['allocated_hours'], 1) if raw else 0.0
            util = round(hours / weekly_capacity * 100, 1) if weekly_capacity else 0
            is_overloaded = hours > weekly_capacity
            peak_util = max(peak_util, util)
            cells.append({
                'week_start': key,
                'allocated_hours': hours,
                'utilization_percent': util,
                'task_count': raw['task_count'] if raw else 0,
                'is_overloaded': is_overloaded,
            })
            if is_overloaded:
                overloads.append({
                    'user_id': uid,
                    'name': user_names[uid],
                    'week_start': key,
                    'allocated_hours': hours,
                    'utilization_percent': util,
                    'excess_hours': round(hours - weekly_capacity, 1),
                    'task_count': raw['task_count'] if raw else 0,
                    'task_ids': sorted(raw['task_ids']) if raw else [],
                })
        # Skip users with no allocated hours in range (staffing names may still appear)
        if not any(c['allocated_hours'] for c in cells):
            continue
        users_out.append({
            'user_id': uid,
            'name': user_names[uid],
            'cells': cells,
            'peak_utilization_percent': peak_util,
            'has_overload': any(c['is_overloaded'] for c in cells),
        })

    overloads.sort(key=lambda x: (-x['excess_hours'], x['week_start'], x['name']))

    payload = {
        'project_id': project_id,
        'as_of': as_of.isoformat(),
        'range_start': range_start.isoformat(),
        'range_end': range_end.isoformat(),
        'weekly_capacity_hours': weekly_capacity,
        'daily_capacity_hours': hours_per_day,
        'allocation_source': allocation_source,
        'weeks': [w.isoformat() for w in weeks],
        'users': users_out,
        'overload_count': len(overloads),
        'overloads': overloads,
        'conflict_count': len(conflicts),
        'conflicts': conflicts,
        'leveling_suggestions': [],
    }

    if include_leveling and overloads:
        payload['leveling_suggestions'] = _build_leveling_suggestions(
            overloads=overloads,
            task_by_id=task_by_id,
            cell_task_ids=cell_task_ids,
            task_daily_hours=task_daily_hours,
            weekly_capacity=weekly_capacity,
        )

    return payload
