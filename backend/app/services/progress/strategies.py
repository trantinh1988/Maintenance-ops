"""Rollup weight strategies — Strategy Pattern."""
from __future__ import annotations

from typing import Mapping, Sequence

from app.services.progress.config import resolve_strategy_order


def _progress_value(child: Mapping) -> int:
    if 'progress_percent' in child:
        return int(child.get('progress_percent') or 0)
    return int(child.get('progress') or 0)


def _planned_value(child: Mapping) -> int:
    return int(child.get('planned_progress') or 0)


# Giá trị đem đi tổng hợp: % thực tế (mặc định) hoặc % kế hoạch. Hai số PHẢI dùng cùng trọng số,
# nếu không «Lệch» = thực tế − kế hoạch so hai phép bình quân khác nhau (xem rollup_planned_progress).
VALUE_GETTERS = {
    'progress': _progress_value,
    'planned': _planned_value,
}


def _weight_value(child: Mapping) -> int:
    return int(child.get('weight') or 0)


def _effort_value(child: Mapping) -> float:
    raw = child.get('planned_effort')
    if raw is None:
        return 0.0
    return float(raw)


def _duration_value(child: Mapping) -> int:
    return max(int(child.get('duration_days') or 0), 0)


def _filter_real(children: Sequence[Mapping], exclude_virtual: bool) -> list:
    if not exclude_virtual:
        return list(children)
    return [
        c for c in children
        if c.get('node_type') != 'virtual' and not c.get('is_virtual')
    ]


def _earned_value_rollup(real: Sequence[Mapping], value=_progress_value) -> int | None:
    """BAC-weighted progress — same weights as planned_effort (EV-ready)."""
    return _effort_rollup(real, value)


def _effort_rollup(real: Sequence[Mapping], value=_progress_value) -> int | None:
    efforts = [_effort_value(c) for c in real]
    total = sum(e for e in efforts if e > 0)
    if total <= 0:
        return None
    weighted = sum(value(c) * _effort_value(c) for c in real if _effort_value(c) > 0)
    return int(weighted / total)


def _duration_rollup(real: Sequence[Mapping], value=_progress_value) -> int | None:
    total_duration = sum(_duration_value(c) for c in real)
    if total_duration <= 0:
        return None
    weighted = sum(value(c) * _duration_value(c) for c in real)
    return int(weighted / total_duration)


def _manual_weight_rollup(real: Sequence[Mapping], value=_progress_value) -> int | None:
    """
    Weighted average by manual weight — applied ONLY when every child has an
    explicit positive weight. If any child is unweighted (weight<=0), return
    None so the rollup falls through to the next strategy instead of silently
    dropping the unweighted children.
    """
    if not real:
        return None
    weights = [_weight_value(c) for c in real]
    if any(w <= 0 for w in weights):
        return None
    total_weight = sum(weights)
    if total_weight <= 0:
        return None
    weighted = sum(value(c) * w for c, w in zip(real, weights))
    return int(weighted / total_weight)


def _average_rollup(real: Sequence[Mapping], value=_progress_value) -> int:
    if not real:
        return 0
    total = sum(value(c) for c in real)
    return round(total / len(real))


def rollup_with_strategies(
    children: Sequence[Mapping],
    *,
    exclude_virtual: bool = True,
    strategy_order: Sequence[str] | None = None,
    value_key: str = 'progress',
) -> int:
    value = VALUE_GETTERS[value_key]
    real = _filter_real(children, exclude_virtual)
    if not real:
        if not children:
            return 0
        return round(sum(value(c) for c in children) / len(children))

    order = list(strategy_order or resolve_strategy_order())
    handlers = {
        'earned_value': _earned_value_rollup,
        'planned_effort': _effort_rollup,
        'duration': _duration_rollup,
        'manual_weight': _manual_weight_rollup,
        'average': _average_rollup,
    }

    for name in order:
        fn = handlers.get(name)
        if not fn:
            continue
        if name == 'average':
            return fn(real, value)
        result = fn(real, value)
        if result is not None:
            return result

    return _average_rollup(real, value)


def rollup_shares(
    children: Sequence[Mapping],
    *,
    exclude_virtual: bool = True,
    strategy_order: Sequence[str] | None = None,
) -> list[float]:
    """Tỉ trọng (0–1) của từng con trong % cấp cha — đúng chuỗi trọng số của
    `rollup_with_strategies` (hiện ở cột «Tỉ trọng» của bảng giai đoạn, tab Tổng quan).
    Con ảo bị loại = 0."""
    real_ids = {id(c) for c in _filter_real(children, exclude_virtual)}
    real = [c for c in children if id(c) in real_ids]
    if not real:
        n = len(children)
        return [1 / n] * n if n else []

    def spread(values):
        total = sum(values)
        by_id = {id(c): v / total for c, v in zip(real, values)}
        return [by_id.get(id(c), 0.0) for c in children]

    order = list(strategy_order or resolve_strategy_order())
    for name in order:
        if name in ('earned_value', 'planned_effort'):
            efforts = [max(_effort_value(c), 0.0) for c in real]
            if sum(efforts) > 0:
                return spread(efforts)
        elif name == 'duration':
            durations = [_duration_value(c) for c in real]
            if sum(durations) > 0:
                return spread(durations)
        elif name == 'manual_weight':
            weights = [_weight_value(c) for c in real]
            if weights and all(w > 0 for w in weights):
                return spread(weights)
        elif name == 'average':
            break
    return spread([1] * len(real))
