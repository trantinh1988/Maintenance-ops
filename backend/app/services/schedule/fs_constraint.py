"""Finish-to-Start helpers — re-exported from dependency_rules (Sprint 2)."""
from app.services.schedule.dependency_rules import (  # noqa: F401
    fs_required_start,
    shift_delta_days,
)

# Sprint 1 used push-only delta; keep helper name for callers that want clamp ≥ 0.
from datetime import date
from typing import Optional


def shift_delta_days_push_only(
    current_start: Optional[date],
    required_start: Optional[date],
) -> int:
    delta = shift_delta_days(current_start, required_start)
    return delta if delta > 0 else 0
