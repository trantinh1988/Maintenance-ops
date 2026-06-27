"""Finish-to-Start constraint helpers."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Optional


def fs_required_start(predecessor_finish: Optional[date], lag_days: int = 0) -> Optional[date]:
    """Earliest successor start: day after predecessor finish + lag."""
    if not predecessor_finish:
        return None
    return predecessor_finish + timedelta(days=int(lag_days or 0) + 1)


def shift_delta_days(current_start: Optional[date], required_start: Optional[date]) -> int:
    if not required_start or not current_start:
        return 0
    if current_start >= required_start:
        return 0
    return (required_start - current_start).days
