"""Unified progress rollup — single source of truth for Maintenance Ops PM module."""
from __future__ import annotations

from typing import Iterable, Mapping, Sequence

from app.services.progress.engine import rollup_progress as _rollup_progress_strategic


def _progress_value(child: Mapping) -> int:
    if 'progress_percent' in child:
        return int(child.get('progress_percent') or 0)
    return int(child.get('progress') or 0)


def _weight_value(child: Mapping) -> int:
    return int(child.get('weight') or 0)


def rollup_progress(
    children: Sequence[Mapping],
    *,
    exclude_virtual: bool = True,
    rollup_strategy: str = 'default',
) -> int:
    """
    Roll up actual progress via Strategy Pattern (default config order):
    manual_weight → planned_effort → duration → average.
    """
    return _rollup_progress_strategic(
        children,
        exclude_virtual=exclude_virtual,
        rollup_strategy=rollup_strategy,
    )


def rollup_planned_progress(
    children: Sequence[Mapping],
    *,
    exclude_virtual: bool = True,
    rollup_strategy: str = 'default',
) -> int:
    """
    % kế hoạch của cấp cha — CÙNG trọng số với % thực tế (`rollup_progress`).

    Trước 2026-12-05 hàm này luôn bình quân theo số ngày, trong khi % thực tế đi theo trọng số
    (mặc định chia đều cho công việc không có giờ công KH) → «Lệch» so hai phép bình quân khác nhau:
    3 việc 2 / 10 / 18 ngày, xong việc 2 ngày, hôm nay ngày 3 của việc 10 ngày → thực tế 34%
    (bình quân đều) mà kế hoạch 13% (theo ngày) → báo «Vượt 21%» dù đang chậm.
    """
    return _rollup_progress_strategic(
        children,
        exclude_virtual=exclude_virtual,
        rollup_strategy=rollup_strategy,
        value_key='planned',
    )


def derive_rollup_status(progress_percent: int) -> str:
    p = min(100, max(0, int(progress_percent or 0)))
    if p >= 100:
        return 'completed'
    if p >= 1:
        return 'in_progress'
    return 'pending'


def min_date(dates: Iterable):
    valid = [d for d in dates if d is not None]
    return min(valid) if valid else None


def max_date(dates: Iterable):
    valid = [d for d in dates if d is not None]
    return max(valid) if valid else None
