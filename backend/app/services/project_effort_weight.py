"""Auto-calculate sibling weights; locked (override) keep their share, rest split among auto."""
from __future__ import annotations

from typing import Iterable, List, Optional, Sequence, TYPE_CHECKING

if TYPE_CHECKING:
    from app.models import ProjectTask


def distribute_integer_weights(values: List[float], total: int = 100) -> List[int]:
    """Distribute ``total`` integer weight points proportional to values."""
    if not values:
        return []
    total = max(0, int(total))
    if total == 0:
        return [0] * len(values)

    value_sum = sum(values)
    if value_sum <= 0:
        n = len(values)
        base = total // n
        weights = [base] * n
        weights[-1] = total - base * (n - 1)
        return weights

    raw = [v / value_sum * total for v in values]
    floored = [int(x) for x in raw]
    remainder = total - sum(floored)
    fractions = sorted(
        [(i, raw[i] - floored[i]) for i in range(len(raw))],
        key=lambda x: x[1],
        reverse=True,
    )
    for i in range(remainder):
        floored[fractions[i % len(fractions)][0]] += 1
    return floored


def _proportion_values(entities: Sequence, proportion_attr: Optional[str]) -> List[float]:
    if not proportion_attr:
        return [1.0] * len(entities)
    values = []
    for entity in entities:
        raw = getattr(entity, proportion_attr, None)
        try:
            values.append(float(raw or 0))
        except (TypeError, ValueError):
            values.append(0.0)
    # Only weight by proportion when EVERY sibling has a real value (> 0).
    if all(v > 0 for v in values):
        return values
    return [1.0] * len(entities)


def recalculate_sibling_weights(
    entities: Sequence,
    *,
    proportion_attr: Optional[str] = None,
    preserve_legacy_manual: bool = False,
    proportion_fn=None,
) -> list:
    """
    Recalculate weight among siblings.

    - ``weight_override=True`` entities keep their weight (locked).
    - Remaining ``max(0, 100 - locked_sum)`` is split among auto entities
      (equal, or proportional to ``proportion_attr`` when all have values > 0).

    If ``preserve_legacy_manual`` and nobody is locked but some auto entities
    already have weight > 0, leave them unchanged (phase/item legacy data).
    """
    entities_list = list(entities)
    if not entities_list:
        return []

    locked = [e for e in entities_list if getattr(e, 'weight_override', False)]
    auto = [e for e in entities_list if not getattr(e, 'weight_override', False)]
    if not auto:
        return []

    if not locked and preserve_legacy_manual:
        if any(int(getattr(e, 'weight', 0) or 0) > 0 for e in auto):
            return []

    locked_sum = sum(max(0, int(getattr(e, 'weight', 0) or 0)) for e in locked)
    remaining = max(0, 100 - locked_sum)
    proportions = proportion_fn(auto) if proportion_fn else _proportion_values(auto, proportion_attr)
    weights = distribute_integer_weights(proportions, total=remaining)

    changed = []
    for entity, weight in zip(auto, weights):
        entity.weight = weight
        changed.append(entity)
    return changed


def _task_duration(task) -> float:
    start, due = getattr(task, 'start_date', None), getattr(task, 'due_date', None)
    if start and due and due >= start:
        return float((due - start).days + 1)
    try:
        return float(getattr(task, 'duration_days', 0) or 0)
    except (TypeError, ValueError):
        return 0.0


def _task_proportions(tasks: Sequence) -> List[float]:
    """Giờ công KH khi MỌI việc đều có → số ngày (bắt đầu → hạn) khi mọi việc đều có ngày → chia đều.

    Chủ app chốt 2026-12-05: việc chưa nhập giờ công KH tính trọng số theo số ngày (trước đó chia đều —
    xong một việc 2 ngày đã bằng 1/3 dự án 30 ngày).
    """
    efforts = []
    for t in tasks:
        try:
            efforts.append(float(getattr(t, 'planned_effort', 0) or 0))
        except (TypeError, ValueError):
            efforts.append(0.0)
    if efforts and all(e > 0 for e in efforts):
        return efforts
    durations = [_task_duration(t) for t in tasks]
    if durations and all(d > 0 for d in durations):
        return durations
    return [1.0] * len(tasks)


def recalculate_sibling_task_weights(tasks: Iterable['ProjectTask']) -> List['ProjectTask']:
    """
    Recalculate weight for tasks sharing the same parent (item or parent_task).
    Tasks with weight_override=True are left unchanged; remaining % is split
    among auto tasks: by planned_effort when all have effort, else by duration
    (days start → due) when all have dates, else equal.
    """
    return recalculate_sibling_weights(
        list(tasks),
        preserve_legacy_manual=False,
        proportion_fn=_task_proportions,
    )
