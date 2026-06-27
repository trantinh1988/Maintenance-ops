"""Unified progress rollup — single source of truth for Maintenance Ops PM module."""
from __future__ import annotations

from typing import Iterable, Mapping, Sequence


def _progress_value(child: Mapping) -> int:
    if 'progress_percent' in child:
        return int(child.get('progress_percent') or 0)
    return int(child.get('progress') or 0)


def _weight_value(child: Mapping) -> int:
    return int(child.get('weight') or 0)


def rollup_progress(children: Sequence[Mapping], *, exclude_virtual: bool = True) -> int:
    """
    Roll up actual progress from children.

    Priority (reflects schedule impact, not MS Project complexity):
    1. Duration-weighted — when any child has duration_days > 0
    2. Weight-weighted — when any child has weight > 0 (from planned_effort)
    3. Simple arithmetic mean

    Virtual nodes (node_type=virtual or is_virtual=True) are excluded when exclude_virtual.
    """
    if exclude_virtual:
        real = [
            c for c in children
            if c.get('node_type') != 'virtual' and not c.get('is_virtual')
        ]
    else:
        real = list(children)

    if not real:
        if not children:
            return 0
        total = sum(_progress_value(c) for c in children)
        return round(total / len(children))

    total_duration = sum(max(int(c.get('duration_days') or 0), 0) for c in real)
    if total_duration > 0:
        weighted = sum(
            _progress_value(c) * max(int(c.get('duration_days') or 0), 0)
            for c in real
        )
        return int(weighted / total_duration)

    total_weight = sum(_weight_value(c) for c in real if _weight_value(c) > 0)
    if total_weight > 0:
        weighted = sum(_progress_value(c) * _weight_value(c) for c in real if _weight_value(c) > 0)
        return int(weighted / total_weight)

    total = sum(_progress_value(c) for c in real)
    return round(total / len(real))


def rollup_planned_progress(children: Sequence[Mapping], *, exclude_virtual: bool = True) -> int:
    """Duration-weighted planned progress rollup; falls back to simple average."""
    if exclude_virtual:
        real = [
            c for c in children
            if c.get('node_type') != 'virtual' and not c.get('is_virtual')
        ]
    else:
        real = list(children)

    if not real:
        return 0

    total_duration = sum(max(int(c.get('duration_days') or 0), 0) for c in real)
    if total_duration > 0:
        weighted = sum(
            int(c.get('planned_progress') or 0) * max(int(c.get('duration_days') or 0), 0)
            for c in real
        )
        return int(weighted / total_duration)

    return round(sum(int(c.get('planned_progress') or 0) for c in real) / len(real))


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
