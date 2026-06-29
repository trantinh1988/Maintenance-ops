"""Auto-calculate task weight from planned_effort within sibling groups."""
from __future__ import annotations

from decimal import Decimal
from typing import Iterable, List, TYPE_CHECKING

if TYPE_CHECKING:
    from app.models import ProjectTask


def distribute_integer_weights(values: List[float]) -> List[int]:
    """Distribute 100 integer weight points proportional to values."""
    if not values:
        return []
    total = sum(values)
    if total <= 0:
        n = len(values)
        base = 100 // n
        weights = [base] * n
        weights[-1] = 100 - base * (n - 1)
        return weights
    raw = [v / total * 100 for v in values]
    floored = [int(x) for x in raw]
    remainder = 100 - sum(floored)
    fractions = sorted(
        [(i, raw[i] - floored[i]) for i in range(len(raw))],
        key=lambda x: x[1],
        reverse=True,
    )
    for i in range(remainder):
        floored[fractions[i % len(fractions)][0]] += 1
    return floored


def recalculate_sibling_task_weights(tasks: Iterable['ProjectTask']) -> List['ProjectTask']:
    """
    Recalculate weight for tasks sharing the same parent (item or parent_task).
    Tasks with weight_override=True are left unchanged.
    """
    tasks_list = list(tasks)
    auto_tasks = [t for t in tasks_list if not getattr(t, 'weight_override', False)]
    if not auto_tasks:
        return []

    efforts = [float(t.planned_effort or 0) for t in auto_tasks]
    # Only weight by effort when EVERY sibling has a real estimate (> 0).
    # If any sibling has effort=0 (= "not entered"), fall back to equal weights
    # so a 0-effort task is never dropped from the rollup.
    all_have_effort = all(e > 0 for e in efforts)

    if all_have_effort:
        weights = distribute_integer_weights(efforts)
    else:
        weights = distribute_integer_weights([1.0] * len(auto_tasks))

    for task, weight in zip(auto_tasks, weights):
        task.weight = weight
    return auto_tasks
