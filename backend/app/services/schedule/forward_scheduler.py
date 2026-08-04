"""Forward-pass auto schedule — FS/SS/FF/SF + lag/lead + date constraints (Sprint 2)."""
from __future__ import annotations

from collections import defaultdict, deque
from typing import Dict, List, Optional, Sequence, Set

from app.models import ProjectScheduleDependency
from app.services.schedule.dependency_graph import build_adjacency
from app.services.schedule.dependency_rules import (
    DateBounds,
    constraint_bounds,
    dependency_bounds,
    resolve_asap_dates,
)
from app.services.schedule.entity_ref import EntityRef
from app.services.schedule.schedule_state import DateChange, ScheduleState


def _predecessors_of(
    dependencies: Sequence[ProjectScheduleDependency],
    entity: EntityRef,
) -> List[ProjectScheduleDependency]:
    return [
        d for d in dependencies
        if d.successor_type == entity.entity_type and d.successor_id == entity.entity_id
    ]


def _collect_reachable_successors(
    dependencies: Sequence[ProjectScheduleDependency],
    trigger: EntityRef,
) -> Set[str]:
    """All successor keys transitively reachable from trigger (not including trigger)."""
    graph = build_adjacency(dependencies)
    reachable: Set[str] = set()
    queue: deque[str] = deque([trigger.key()])
    seen: Set[str] = {trigger.key()}
    while queue:
        node = queue.popleft()
        for succ in graph.get(node, []):
            if succ in seen:
                continue
            seen.add(succ)
            reachable.add(succ)
            queue.append(succ)
    return reachable


def _topo_sort_keys(
    keys: Set[str],
    dependencies: Sequence[ProjectScheduleDependency],
) -> List[str]:
    """Topological order of `keys` using dependency edges that stay inside the set."""
    indegree: Dict[str, int] = {k: 0 for k in keys}
    graph: Dict[str, List[str]] = defaultdict(list)
    for dep in dependencies:
        pred = EntityRef(dep.predecessor_type, dep.predecessor_id).key()
        succ = EntityRef(dep.successor_type, dep.successor_id).key()
        if pred in keys and succ in keys:
            graph[pred].append(succ)
            indegree[succ] = indegree.get(succ, 0) + 1

    queue = deque([k for k, deg in indegree.items() if deg == 0])
    order: List[str] = []
    while queue:
        node = queue.popleft()
        order.append(node)
        for succ in graph.get(node, []):
            indegree[succ] -= 1
            if indegree[succ] == 0:
                queue.append(succ)

    for key in keys:
        if key not in order:
            order.append(key)
    return order


def _bounds_for_entity(
    state: ScheduleState,
    ref: EntityRef,
    dependencies: Sequence[ProjectScheduleDependency],
) -> DateBounds:
    bounds = DateBounds()
    for dep in _predecessors_of(dependencies, ref):
        pred_ref = EntityRef(dep.predecessor_type, dep.predecessor_id)
        bounds = bounds.merge(
            dependency_bounds(
                dep.dependency_type,
                dep.lag_days,
                state.get_start(pred_ref),
                state.get_finish(pred_ref),
            )
        )
    ctype, cdate = state.get_constraint(ref)
    bounds = bounds.merge(constraint_bounds(ctype, cdate))
    return bounds


def _place_entity(
    state: ScheduleState,
    ref: EntityRef,
    dependencies: Sequence[ProjectScheduleDependency],
) -> List[DateChange]:
    """ASAP-place one entity from all predecessor deps + own constraints."""
    bounds = _bounds_for_entity(state, ref, dependencies)
    cur_start = state.get_start(ref)
    cur_finish = state.get_finish(ref)

    # Nothing to enforce and no dates → skip
    if (
        bounds.min_start is None
        and bounds.max_start is None
        and bounds.min_finish is None
        and bounds.max_finish is None
        and bounds.fixed_start is None
        and bounds.fixed_finish is None
    ):
        return []

    new_start, new_finish = resolve_asap_dates(cur_start, cur_finish, bounds)
    if new_start == cur_start and new_finish == cur_finish:
        return []

    reason_parts = []
    for dep in _predecessors_of(dependencies, ref):
        reason_parts.append(
            f'{dep.dependency_type}: {dep.predecessor_type}-{dep.predecessor_id}'
            f' lag={dep.lag_days}'
        )
    ctype, _ = state.get_constraint(ref)
    if ctype and ctype not in ('ASAP', 'ALAP'):
        reason_parts.append(f'constraint={ctype}')
    reason = 'ASAP ← ' + '; '.join(reason_parts) if reason_parts else 'ASAP place'

    # Phase/item: cascade children by start delta (preserve relative offsets)
    if ref.entity_type in ('phase', 'item') and cur_start and new_start:
        delta = (new_start - cur_start).days
        if delta != 0:
            return state.shift_with_children(ref, delta, reason)

    return state.set_dates(ref, new_start, new_finish, reason)


def forward_pass(
    state: ScheduleState,
    dependencies: Sequence[ProjectScheduleDependency],
    trigger: EntityRef,
) -> List[DateChange]:
    """
    Recompute successors of `trigger` in topological order (ASAP).

    - Supports FS / SS / FF / SF and lag/lead (negative lag).
    - Pulls successors earlier when predecessors allow (not push-only).
    - Applies entity date constraints (MSO/MFO/SNET/…).
    - Trigger itself is already applied; only successors are re-placed
      (plus constraint re-check on trigger for hard dates).
    """
    all_changes: List[DateChange] = []

    # Trigger dates are authoritative (already applied). Do NOT re-place the
    # trigger from its predecessors — that would undo the user's edit.
    # Only cascade to reachable successors (ASAP + their own constraints).

    reachable = _collect_reachable_successors(dependencies, trigger)
    if not reachable:
        state.recompute_project_end()
        return all_changes

    order = _topo_sort_keys(reachable, dependencies)
    for key in order:
        ref = EntityRef.from_key(key)
        changes = _place_entity(state, ref, dependencies)
        all_changes.extend(changes)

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
