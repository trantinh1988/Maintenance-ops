"""
Dependency + date-constraint rules for Schedule Engine (Sprint 2).

Dependency types (MS Project / Primavera style):
  FS — successor start ≥ predecessor finish + lag + 1 day
  SS — successor start ≥ predecessor start + lag
  FF — successor finish ≥ predecessor finish + lag
  SF — successor finish ≥ predecessor start + lag

lag_days: positive = lag, negative = lead (backward compatible with Sprint 1 FS).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Optional, Tuple

from app.services.schedule.constants import DEPENDENCY_TYPES
from app.services.schedule.entity_ref import calc_duration


@dataclass(frozen=True)
class DateBounds:
    """Lower/upper bounds collected from dependencies + constraints."""
    min_start: Optional[date] = None
    max_start: Optional[date] = None
    min_finish: Optional[date] = None
    max_finish: Optional[date] = None
    fixed_start: Optional[date] = None  # MSO
    fixed_finish: Optional[date] = None  # MFO

    def merge(self, other: 'DateBounds') -> 'DateBounds':
        return DateBounds(
            min_start=_max_date(self.min_start, other.min_start),
            max_start=_min_date(self.max_start, other.max_start),
            min_finish=_max_date(self.min_finish, other.min_finish),
            max_finish=_min_date(self.max_finish, other.max_finish),
            fixed_start=other.fixed_start or self.fixed_start,
            fixed_finish=other.fixed_finish or self.fixed_finish,
        )


def _max_date(a: Optional[date], b: Optional[date]) -> Optional[date]:
    if a is None:
        return b
    if b is None:
        return a
    return max(a, b)


def _min_date(a: Optional[date], b: Optional[date]) -> Optional[date]:
    if a is None:
        return b
    if b is None:
        return a
    return min(a, b)


def fs_required_start(predecessor_finish: Optional[date], lag_days: int = 0) -> Optional[date]:
    """Earliest successor start for FS (day after predecessor finish + lag)."""
    if not predecessor_finish:
        return None
    return predecessor_finish + timedelta(days=int(lag_days or 0) + 1)


def dependency_bounds(
    dependency_type: str,
    lag_days: int,
    pred_start: Optional[date],
    pred_finish: Optional[date],
) -> DateBounds:
    """Translate one dependency link into successor date bounds."""
    dep = (dependency_type or 'FS').upper()
    lag = int(lag_days or 0)
    if dep not in DEPENDENCY_TYPES:
        return DateBounds()

    if dep == 'FS':
        return DateBounds(min_start=fs_required_start(pred_finish, lag))
    if dep == 'SS':
        if not pred_start:
            return DateBounds()
        return DateBounds(min_start=pred_start + timedelta(days=lag))
    if dep == 'FF':
        if not pred_finish:
            return DateBounds()
        return DateBounds(min_finish=pred_finish + timedelta(days=lag))
    if dep == 'SF':
        if not pred_start:
            return DateBounds()
        return DateBounds(min_finish=pred_start + timedelta(days=lag))
    return DateBounds()


def constraint_bounds(constraint_type: str, constraint_date: Optional[date]) -> DateBounds:
    """Translate entity date constraint into bounds."""
    ctype = (constraint_type or 'ASAP').upper()
    if ctype in ('ASAP', 'ALAP') or not constraint_date:
        return DateBounds()
    if ctype == 'MSO':
        return DateBounds(fixed_start=constraint_date, min_start=constraint_date, max_start=constraint_date)
    if ctype == 'MFO':
        return DateBounds(fixed_finish=constraint_date, min_finish=constraint_date, max_finish=constraint_date)
    if ctype == 'SNET':
        return DateBounds(min_start=constraint_date)
    if ctype == 'SNLT':
        return DateBounds(max_start=constraint_date)
    if ctype == 'FNET':
        return DateBounds(min_finish=constraint_date)
    if ctype == 'FNLT':
        return DateBounds(max_finish=constraint_date)
    return DateBounds()


def resolve_asap_dates(
    current_start: Optional[date],
    current_finish: Optional[date],
    bounds: DateBounds,
) -> Tuple[Optional[date], Optional[date]]:
    """
    Place activity as early as possible while satisfying bounds and preserving duration.
    Returns (new_start, new_finish). If dates cannot be resolved, returns current.
    """
    duration = calc_duration(current_start, current_finish)

    # Hard must-start / must-finish first
    if bounds.fixed_start is not None:
        start = bounds.fixed_start
        if duration:
            finish = start + timedelta(days=duration - 1)
        else:
            finish = current_finish
        if bounds.fixed_finish is not None:
            finish = bounds.fixed_finish
            if duration:
                start = finish - timedelta(days=duration - 1)
        return start, finish

    if bounds.fixed_finish is not None:
        finish = bounds.fixed_finish
        if duration:
            start = finish - timedelta(days=duration - 1)
        else:
            start = current_start
        return start, finish

    start = current_start
    finish = current_finish

    # Earliest start from min_start and implied by min_finish
    earliest_candidates = []
    if bounds.min_start is not None:
        earliest_candidates.append(bounds.min_start)
    if bounds.min_finish is not None and duration:
        earliest_candidates.append(bounds.min_finish - timedelta(days=duration - 1))
    if earliest_candidates:
        target = max(earliest_candidates)
        if start is None or start != target:
            start = target
            if duration:
                finish = start + timedelta(days=duration - 1)
            elif finish is not None and start is not None and finish < start:
                finish = start

    # If only finish bound without duration, push finish
    if bounds.min_finish is not None and (not duration or finish is None):
        if finish is None or finish < bounds.min_finish:
            finish = bounds.min_finish
            if start and finish < start:
                start = finish

    # Upper bounds (SNLT / FNLT) — clamp when violated
    if start is not None and bounds.max_start is not None and start > bounds.max_start:
        start = bounds.max_start
        if duration:
            finish = start + timedelta(days=duration - 1)

    if finish is not None and bounds.max_finish is not None and finish > bounds.max_finish:
        finish = bounds.max_finish
        if duration:
            start = finish - timedelta(days=duration - 1)

    # Ensure min_finish still holds after clamps
    if finish is not None and bounds.min_finish is not None and finish < bounds.min_finish:
        finish = bounds.min_finish
        if duration:
            start = finish - timedelta(days=duration - 1)

    if start is not None and bounds.min_start is not None and start < bounds.min_start:
        start = bounds.min_start
        if duration:
            finish = start + timedelta(days=duration - 1)

    return start, finish


def shift_delta_days(current_start: Optional[date], required_start: Optional[date]) -> int:
    """Signed delta (Sprint 2): negative = pull earlier. Legacy push-only used max(0, delta)."""
    if not required_start or not current_start:
        return 0
    return (required_start - current_start).days
