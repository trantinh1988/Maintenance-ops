"""Progress time series for S-curve / burndown / burnup (Sprint 6).

PV is schedule-derived (as-of each sample date).
EV/AC before `as_of` are back-cast from current progress (no history store).
EV after `as_of` is a linear forecast to 100% at task finish.
"""
from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import List, Optional

from app.models import Project, ProjectTask
from app.services.project_earned_value import _leaf_tasks, _task_ac, _task_bac_weight, compute_bac
from app.services.project_planned_progress import calc_elapsed_days, calc_planned_progress


def _sample_dates(start: date, end: date, points: int, *, anchors: Optional[List[date]] = None) -> List[date]:
    if end < start:
        end = start
    points = max(2, min(int(points or 24), 90))
    span = (end - start).days
    if span <= 0:
        return [start]
    step = max(span / (points - 1), 1)
    dates = []
    for i in range(points):
        d = start + timedelta(days=round(i * step))
        if d > end:
            d = end
        dates.append(d)
    for a in anchors or []:
        if a and start <= a <= end:
            dates.append(a)
    # unique sorted
    return sorted(set(dates))


def _estimated_progress_percent(
    task: ProjectTask,
    sample: date,
    *,
    as_of: date,
) -> int:
    """Back-cast / hold / forecast progress for series points."""
    current = int(task.progress_percent or 0)
    start = task.start_date
    finish = task.due_date
    if not start or not finish:
        return current if sample >= as_of else 0

    if sample <= as_of:
        # Back-cast: assume linear climb from 0 at start to current at as_of
        elapsed_today = calc_elapsed_days(start, finish, as_of) or 0
        elapsed_sample = calc_elapsed_days(start, finish, sample) or 0
        if elapsed_today <= 0:
            return 0 if sample < start else current
        return min(100, max(0, round(current * elapsed_sample / elapsed_today)))

    # Forecast after as_of: linear current → 100 by finish
    if current >= 100 or as_of >= finish:
        return min(100, current)
    if sample >= finish:
        return 100
    if as_of < start:
        return calc_planned_progress(start, finish, sample)
    rem_days = (finish - as_of).days
    fut_days = (sample - as_of).days
    if rem_days <= 0:
        return 100
    return min(100, max(0, round(current + (100 - current) * fut_days / rem_days)))


def compute_progress_series(
    project_id: int,
    *,
    as_of: Optional[date] = None,
    points: int = 24,
) -> dict:
    as_of = as_of or date.today()
    project = Project.objects.get(pk=project_id)
    tasks = _leaf_tasks(project_id)
    bac = compute_bac(project, tasks)
    leaf_count = len(tasks) or 1

    starts = [t.start_date for t in tasks if t.start_date]
    finishes = [t.due_date for t in tasks if t.due_date]
    range_start = project.start_date or (min(starts) if starts else as_of)
    range_end = project.planned_end_date or (max(finishes) if finishes else as_of)
    if range_end < range_start:
        range_end = range_start

    dates = _sample_dates(range_start, range_end, points, anchors=[as_of, date.today()])

    series = []
    for d in dates:
        pv = Decimal('0')
        ev = Decimal('0')
        ac = Decimal('0')
        if bac > 0 and tasks:
            for task in tasks:
                weight = _task_bac_weight(task, bac, leaf_count)
                planned_pct = calc_planned_progress(task.start_date, task.due_date, d)
                earned_pct = _estimated_progress_percent(task, d, as_of=as_of)
                pv += weight * Decimal(planned_pct) / Decimal('100')
                ev += weight * Decimal(earned_pct) / Decimal('100')
                # AC: scale current AC by same progress ratio as EV vs current EV share
                task_ac = _task_ac(task)
                cur = max(int(task.progress_percent or 0), 1) if task_ac > 0 else 0
                if task_ac > 0 and cur > 0:
                    ac += task_ac * Decimal(earned_pct) / Decimal(cur)
        elif bac > 0:
            planned_pct = calc_planned_progress(range_start, range_end, d)
            pv = bac * Decimal(planned_pct) / Decimal('100')
            # Project-level fallback: treat overall_progress like a single activity
            current = int(project.overall_progress or 0)
            if d <= as_of:
                elapsed_today = calc_elapsed_days(range_start, range_end, as_of) or 0
                elapsed_sample = calc_elapsed_days(range_start, range_end, d) or 0
                earned_pct = (
                    min(100, max(0, round(current * elapsed_sample / elapsed_today)))
                    if elapsed_today > 0 else 0
                )
            else:
                if current >= 100 or as_of >= range_end:
                    earned_pct = min(100, current)
                elif d >= range_end:
                    earned_pct = 100
                else:
                    rem = max((range_end - as_of).days, 1)
                    fut = (d - as_of).days
                    earned_pct = min(100, max(0, round(current + (100 - current) * fut / rem)))
            ev = bac * Decimal(earned_pct) / Decimal('100')
            ac = ev

        bac_f = float(bac)
        pv_f = round(float(pv), 2)
        ev_f = round(float(ev), 2)
        ac_f = round(float(ac), 2)
        series.append({
            'date': d.isoformat(),
            'pv': pv_f,
            'ev': ev_f,
            'ac': ac_f,
            'bac': round(bac_f, 2),
            'remaining': round(max(bac_f - ev_f, 0), 2),
            'planned_remaining': round(max(bac_f - pv_f, 0), 2),
            'pv_percent': round(pv_f / bac_f * 100, 1) if bac_f > 0 else 0,
            'ev_percent': round(ev_f / bac_f * 100, 1) if bac_f > 0 else 0,
            'is_forecast': d > as_of,
        })

    return {
        'project_id': project_id,
        'as_of': as_of.isoformat(),
        'range_start': range_start.isoformat(),
        'range_end': range_end.isoformat(),
        'bac': round(float(bac), 2),
        'unit': 'hours',
        'points': len(series),
        'series': series,
    }
