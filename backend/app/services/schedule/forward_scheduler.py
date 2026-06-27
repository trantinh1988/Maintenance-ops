"""Forward-pass auto shift for FS dependencies (multi-level)."""
from __future__ import annotations

from collections import deque
from typing import List, Sequence

from app.models import ProjectScheduleDependency
from app.services.schedule.dependency_graph import successors_of
from app.services.schedule.entity_ref import EntityRef
from app.services.schedule.fs_constraint import fs_required_start, shift_delta_days
from app.services.schedule.schedule_state import DateChange, ScheduleState


def forward_pass(
    state: ScheduleState,
    dependencies: Sequence[ProjectScheduleDependency],
    trigger: EntityRef,
) -> List[DateChange]:
    """
    BFS from trigger — shift FS successors when predecessor finish moves.
    Returns accumulated DateChange list (may include duplicates merged later).
    """
    all_changes: List[DateChange] = []
    queue: deque[EntityRef] = deque([trigger])
    visited_pass: set[str] = set()

    while queue:
        pred_ref = queue.popleft()
        pred_key = pred_ref.key()
        if pred_key in visited_pass:
            continue
        visited_pass.add(pred_key)

        pred_finish = state.get_finish(pred_ref)
        for dep in successors_of(dependencies, pred_ref):
            if dep.dependency_type != 'FS':
                continue
            succ_ref = EntityRef(dep.successor_type, dep.successor_id)
            required = fs_required_start(pred_finish, dep.lag_days)
            current_start = state.get_start(succ_ref)
            delta = shift_delta_days(current_start, required)
            if delta <= 0:
                continue

            reason = (
                f'FS: {pred_ref.entity_type}-{pred_ref.entity_id} kết thúc '
                f'+ lag {dep.lag_days} → dịch {delta} ngày'
            )
            if succ_ref.entity_type in ('phase', 'item'):
                changes = state.shift_with_children(succ_ref, delta, reason)
            else:
                changes = state.shift_entity(succ_ref, delta, reason)
            all_changes.extend(changes)
            queue.append(succ_ref)

    state.recompute_project_end()
    return all_changes


def merge_changes(changes: List[DateChange]) -> List[DateChange]:
    """Deduplicate by entity+field keeping latest new_value."""
    merged: dict[tuple, DateChange] = {}
    for ch in changes:
        key = (ch.entity_type, ch.entity_id, ch.field)
        if key in merged:
            prev = merged[key]
            merged[key] = DateChange(
                entity_type=ch.entity_type,
                entity_id=ch.entity_id,
                name=ch.name or prev.name,
                field=ch.field,
                old_value=prev.old_value,
                new_value=ch.new_value,
                shift_days=ch.shift_days,
                reason=ch.reason or prev.reason,
            )
        else:
            merged[key] = ch
    return list(merged.values())
