"""Full 5-level project rollup — backend single source of truth."""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from typing import Dict, List, Optional, Set

from django.db import transaction
from django.utils import timezone

from app.models import Project, ProjectItem, ProjectPhase, ProjectTask
from app.services.project_effort_weight import (
    recalculate_sibling_task_weights,
    recalculate_sibling_weights,
)
from app.services.project_planned_progress import (
    calc_duration_days,
    calc_planned_progress,
    calc_spi,
    calc_variance,
)
from app.services.project_progress import (
    derive_rollup_status,
    max_date,
    min_date,
    rollup_planned_progress,
    rollup_progress,
)


@dataclass
class AffectedEntity:
    entity_type: str
    entity_id: int
    progress_percent: int = 0
    planned_progress: int = 0
    weight: Optional[int] = None

    def to_dict(self):
        data = {
            'entity_type': self.entity_type,
            'entity_id': self.entity_id,
            'progress_percent': self.progress_percent,
            'planned_progress': self.planned_progress,
        }
        if self.weight is not None:
            data['weight'] = self.weight
        return data


@dataclass
class RollupResult:
    project_id: int
    overall_progress: int = 0
    planned_progress: int = 0
    variance_percent: int = 0
    spi: Optional[float] = None
    affected_entities: List[AffectedEntity] = field(default_factory=list)
    weights_recalculated: List[dict] = field(default_factory=list)
    mode: str = 'full'  # 'full' | 'incremental'

    def to_dict(self) -> dict:
        return {
            'project_id': self.project_id,
            'overall_progress': self.overall_progress,
            'planned_progress': self.planned_progress,
            'variance_percent': self.variance_percent,
            'spi': self.spi,
            'mode': self.mode,
            'affected_entities': [e.to_dict() for e in self.affected_entities],
        }


def _leaf_planned(task: ProjectTask, as_of: date) -> int:
    return calc_planned_progress(task.start_date, task.due_date, as_of)


def _derive_leaf_status(task: ProjectTask, as_of: date) -> str:
    """
    Derive status for a leaf task (no subtasks) based on its progress_percent
    and due_date. Combines B-01 (status sync) and R-09 (overdue detection).
    """
    progress = min(100, max(0, int(task.progress_percent or 0)))
    if progress >= 100:
        return 'completed'
    if task.due_date and as_of > task.due_date:
        return 'overdue'
    if progress >= 1:
        return 'in_progress'
    return 'pending'


def _task_child_metrics(task: ProjectTask, as_of: date) -> dict:
    duration = task.duration_days or calc_duration_days(task.start_date, task.due_date) or 0
    return {
        'progress_percent': task.progress_percent,
        'planned_progress': task.planned_progress,
        'duration_days': duration,
        'weight': task.weight,
        'weight_override': task.weight_override,
        'planned_effort': float(task.planned_effort) if task.planned_effort else None,
        'start_date': task.start_date,
        'finish_date': task.due_date,
    }


def _rollup_parent_task(
    task: ProjectTask,
    children: List[ProjectTask],
    as_of: date,
    *,
    rollup_strategy: str = 'default',
) -> None:
    metrics = [_task_child_metrics(c, as_of) for c in children]
    progress = rollup_progress(metrics, rollup_strategy=rollup_strategy)
    planned = rollup_planned_progress(metrics, rollup_strategy=rollup_strategy)
    new_start = min_date(c.start_date for c in children)
    new_finish = max_date(c.due_date for c in children)
    effective_start = new_start if new_start is not None else task.start_date
    effective_finish = new_finish if new_finish is not None else task.due_date
    duration = calc_duration_days(effective_start, effective_finish)

    task.progress_percent = progress
    task.planned_progress = planned
    task.status = derive_rollup_status(progress)
    if task.status == 'pending' and any(c.status == 'in_progress' for c in children):
        # Việc con đã bắt đầu ở hiện trường (0%) → việc cha cũng Đang thực hiện
        task.status = 'in_progress'
    if new_start is not None or task.start_date is None:
        task.start_date = new_start
    if new_finish is not None or task.due_date is None:
        task.due_date = new_finish
    if duration:
        task.duration_days = duration


def _rollup_item(
    item: ProjectItem,
    root_tasks: List[ProjectTask],
    as_of: date,
    *,
    rollup_strategy: str = 'default',
) -> dict:
    if not root_tasks:
        # No tasks → reset to 0 so stale progress does not persist after tasks are deleted
        item.progress_percent = 0
        item.status = derive_rollup_status(0)
        item.planned_progress = calc_planned_progress(
            item.start_date, item.planned_end_date, as_of
        )
        return _item_metrics(item)

    metrics = [_task_child_metrics(t, as_of) for t in root_tasks]
    progress = rollup_progress(metrics, rollup_strategy=rollup_strategy)
    planned = rollup_planned_progress(metrics, rollup_strategy=rollup_strategy)
    new_start = min_date(t.start_date for t in root_tasks)
    new_finish = max_date(t.due_date for t in root_tasks)
    effective_start = new_start if new_start is not None else item.start_date
    effective_finish = new_finish if new_finish is not None else item.planned_end_date
    duration = calc_duration_days(effective_start, effective_finish)

    item.progress_percent = progress
    item.planned_progress = planned
    item.status = derive_rollup_status(progress)
    if new_start is not None or item.start_date is None:
        item.start_date = new_start
    if new_finish is not None or item.planned_end_date is None:
        item.planned_end_date = new_finish
    return {
        'progress_percent': progress,
        'planned_progress': planned,
        'duration_days': duration or 0,
        'weight': item.weight,
        'start_date': item.start_date,
        'finish_date': item.planned_end_date,
    }


def _item_metrics(item: ProjectItem) -> dict:
    duration = calc_duration_days(item.start_date, item.planned_end_date) or 0
    return {
        'progress_percent': item.progress_percent,
        'planned_progress': item.planned_progress,
        'duration_days': duration,
        'weight': item.weight,
        'start_date': item.start_date,
        'finish_date': item.planned_end_date,
    }


def _orphan_bucket_metrics(
    orphan_tasks: List[ProjectTask],
    as_of: date,
    *,
    rollup_strategy: str = 'default',
) -> dict:
    """
    Aggregate tasks that sit outside a real Item/Phase into a virtual sibling
    bucket so they still contribute to parent progress (Sprint 1).
    Kept as is_virtual for WBS display; rollup call sites pass exclude_virtual=False.
    """
    orphan_metrics = [_task_child_metrics(t, as_of) for t in orphan_tasks]
    duration = max((m['duration_days'] for m in orphan_metrics), default=0)
    return {
        'progress_percent': rollup_progress(orphan_metrics, rollup_strategy=rollup_strategy),
        'planned_progress': rollup_planned_progress(orphan_metrics, rollup_strategy=rollup_strategy),
        'duration_days': duration,
        # weight 0 → manual_weight strategy skips; duration/effort/average apply
        'weight': 0,
        'start_date': min_date(m['start_date'] for m in orphan_metrics),
        'finish_date': max_date(m['finish_date'] for m in orphan_metrics),
        'is_virtual': True,
    }


def _rollup_phase(
    phase: ProjectPhase,
    children: List[dict],
    as_of: date,
    *,
    rollup_strategy: str = 'default',
) -> dict:
    if not children:
        phase.planned_progress = calc_planned_progress(
            phase.start_date, phase.planned_end_date, as_of
        )
        return _phase_metrics(phase)

    # Include orphan (virtual) buckets so phase progress reflects all work.
    progress = rollup_progress(
        children, rollup_strategy=rollup_strategy, exclude_virtual=False,
    )
    planned = rollup_planned_progress(
        children, rollup_strategy=rollup_strategy, exclude_virtual=False,
    )
    new_start = min_date(c['start_date'] for c in children)
    new_finish = max_date(c['finish_date'] for c in children)
    effective_start = new_start if new_start is not None else phase.start_date
    effective_finish = new_finish if new_finish is not None else phase.planned_end_date
    duration = calc_duration_days(effective_start, effective_finish)

    phase.progress_percent = progress
    phase.planned_progress = planned
    phase.status = derive_rollup_status(progress)
    if new_start is not None or phase.start_date is None:
        phase.start_date = new_start
    if new_finish is not None or phase.planned_end_date is None:
        phase.planned_end_date = new_finish
    return {
        'progress_percent': progress,
        'planned_progress': planned,
        'duration_days': duration or 0,
        'weight': phase.weight,
        'start_date': phase.start_date,
        'finish_date': phase.planned_end_date,
    }


def _phase_metrics(phase: ProjectPhase) -> dict:
    duration = calc_duration_days(phase.start_date, phase.planned_end_date) or 0
    return {
        'progress_percent': phase.progress_percent,
        'planned_progress': phase.planned_progress,
        'duration_days': duration,
        'weight': phase.weight,
        'start_date': phase.start_date,
        'finish_date': phase.planned_end_date,
    }


def _collect_weight_updates(tasks: List[ProjectTask]) -> List[dict]:
    updates = []
    for t in tasks:
        if not t.weight_override:
            updates.append({
                'entity_type': 'task',
                'entity_id': t.id,
                'planned_effort': float(t.planned_effort) if t.planned_effort else None,
                'weight': t.weight,
                'weight_override': t.weight_override,
            })
    return updates


def _recalculate_phase_item_weights(project: Project) -> None:
    """Auto-split remaining weight among phases (project) and items (per phase)."""
    phases = list(project.phases.all())
    recalculate_sibling_weights(phases, preserve_legacy_manual=True)
    for phase in phases:
        items = list(phase.items.all())
        recalculate_sibling_weights(items, preserve_legacy_manual=True)


def _task_snapshot(task: ProjectTask) -> tuple:
    return (
        task.progress_percent, task.planned_progress, task.status,
        task.start_date, task.due_date, task.duration_days, task.weight,
    )


def _prepare_leaf_tasks(
    tasks: List[ProjectTask],
    parent_task_ids: Set[int],
    as_of: date,
    *,
    only_ids: Optional[Set[int]] = None,
) -> None:
    # Công việc 0% mà đội đã có ảnh / «Đã làm hôm nay» vào ngày có lịch = Đang thực hiện
    # (services/project_field_start.py) — lần tính lại không trả về «Chưa bắt đầu».
    from app.services.project_field_start import field_started_task_ids

    candidates = [
        t.id for t in tasks
        if (only_ids is None or t.id in only_ids)
        and t.id not in parent_task_ids
        and int(t.progress_percent or 0) <= 0
    ]
    started = field_started_task_ids(tasks[0].project_id, candidates, as_of) if candidates else set()
    for t in tasks:
        if only_ids is not None and t.id not in only_ids:
            continue
        if t.status == 'completed' and int(t.progress_percent or 0) < 100:
            t.progress_percent = 100
        t.planned_progress = _leaf_planned(t, as_of)
        duration = calc_duration_days(t.start_date, t.due_date)
        if duration:
            t.duration_days = duration
        if t.id not in parent_task_ids:
            t.status = _derive_leaf_status(t, as_of)
            if t.status == 'pending' and t.id in started:
                t.status = 'in_progress'


def _task_depth(task_by_id: Dict[int, ProjectTask], tid: int) -> int:
    depth = 0
    current = task_by_id.get(tid)
    while current and current.parent_task_id:
        depth += 1
        current = task_by_id.get(current.parent_task_id)
    return depth


def _rollup_parent_tasks(
    task_by_id: Dict[int, ProjectTask],
    subtasks_by_parent: Dict[int, List[ProjectTask]],
    as_of: date,
    strategy: str,
    *,
    only_parent_ids: Optional[Set[int]] = None,
) -> Set[int]:
    parent_ids = sorted(subtasks_by_parent.keys(), key=lambda tid: _task_depth(task_by_id, tid), reverse=True)
    affected: Set[int] = set()
    for parent_id in parent_ids:
        if only_parent_ids is not None and parent_id not in only_parent_ids:
            continue
        parent = task_by_id.get(parent_id)
        if not parent:
            continue
        children = subtasks_by_parent[parent_id]
        recalculate_sibling_task_weights(children)
        _rollup_parent_task(parent, children, as_of, rollup_strategy=strategy)
        affected.add(parent_id)
    return affected


def _persist_rollup(
    project: Project,
    tasks: List[ProjectTask],
    mutated_items: List[ProjectItem],
    phases: List[ProjectPhase],
    *,
    dirty_task_ids: Optional[Set[int]] = None,
    dirty_item_ids: Optional[Set[int]] = None,
    dirty_phase_ids: Optional[Set[int]] = None,
    task_before: Optional[Dict[int, tuple]] = None,
) -> None:
    now = timezone.now()
    task_fields = [
        'progress_percent', 'planned_progress', 'status',
        'start_date', 'due_date', 'duration_days', 'weight', 'updated_at',
    ]
    if dirty_task_ids is None:
        to_update_tasks = tasks
    else:
        to_update_tasks = []
        for t in tasks:
            if t.id not in dirty_task_ids:
                continue
            if task_before and task_before.get(t.id) == _task_snapshot(t):
                continue
            to_update_tasks.append(t)
    for t in to_update_tasks:
        t.updated_at = now
    if to_update_tasks:
        ProjectTask.objects.bulk_update(to_update_tasks, task_fields)

    items_to_save = mutated_items
    if dirty_item_ids is not None:
        items_to_save = [i for i in mutated_items if i.id in dirty_item_ids]
    for item in items_to_save:
        item.updated_at = now
    if items_to_save:
        ProjectItem.objects.bulk_update(
            items_to_save,
            [
                'progress_percent', 'planned_progress', 'status',
                'start_date', 'planned_end_date', 'weight', 'updated_at',
            ],
        )

    phases_to_save = phases
    if dirty_phase_ids is not None:
        phases_to_save = [p for p in phases if p.id in dirty_phase_ids]
    for phase in phases_to_save:
        phase.updated_at = now
    if phases_to_save:
        ProjectPhase.objects.bulk_update(
            phases_to_save,
            [
                'progress_percent', 'planned_progress', 'status',
                'start_date', 'planned_end_date', 'weight', 'updated_at',
            ],
        )

    project.save(update_fields=['overall_progress', 'planned_progress', 'updated_at'])


def _ancestor_task_ids(task_by_id: Dict[int, ProjectTask], seed_id: int) -> Set[int]:
    ids: Set[int] = set()
    current = task_by_id.get(seed_id)
    while current:
        ids.add(current.id)
        if not current.parent_task_id:
            break
        current = task_by_id.get(current.parent_task_id)
    return ids


def _recalculate_full(project_id: int, as_of: date) -> RollupResult:
    project = Project.objects.prefetch_related('phases__items').get(pk=project_id)
    strategy = getattr(project, 'rollup_strategy', None) or 'default'
    tasks = list(ProjectTask.objects.filter(project_id=project_id))
    task_by_id = {t.id: t for t in tasks}

    subtasks_by_parent: Dict[int, List[ProjectTask]] = defaultdict(list)
    for t in tasks:
        if t.parent_task_id:
            subtasks_by_parent[t.parent_task_id].append(t)
    parent_task_ids: Set[int] = set(subtasks_by_parent.keys())

    _prepare_leaf_tasks(tasks, parent_task_ids, as_of)

    weight_groups: Dict[tuple, List[ProjectTask]] = defaultdict(list)
    for t in tasks:
        if t.parent_task_id:
            weight_groups[('parent', t.parent_task_id)].append(t)
        elif t.item_id:
            weight_groups[('item', t.item_id)].append(t)
    for group_tasks in weight_groups.values():
        recalculate_sibling_task_weights(group_tasks)

    _recalculate_phase_item_weights(project)
    weight_updates = _collect_weight_updates(tasks)
    _rollup_parent_tasks(task_by_id, subtasks_by_parent, as_of, strategy)

    affected: List[AffectedEntity] = []
    phase_item_metrics: Dict[int, List[dict]] = defaultdict(list)
    root_tasks = [t for t in tasks if not t.parent_task_id]
    mutated_items: List[ProjectItem] = []

    for phase in project.phases.all():
        phase_root = [t for t in root_tasks if t.phase_id == phase.id]
        for item in phase.items.all():
            item_tasks = [t for t in phase_root if t.item_id == item.id]
            metrics = _rollup_item(item, item_tasks, as_of, rollup_strategy=strategy)
            mutated_items.append(item)
            phase_item_metrics[phase.id].append(metrics)
            affected.append(AffectedEntity(
                'item', item.id, item.progress_percent, item.planned_progress
            ))

        orphan_tasks = [t for t in phase_root if not t.item_id]
        if orphan_tasks:
            phase_item_metrics[phase.id].append(
                _orphan_bucket_metrics(orphan_tasks, as_of, rollup_strategy=strategy)
            )

    project_phase_metrics: List[dict] = []
    phases = list(project.phases.all())
    for phase in phases:
        metrics = _rollup_phase(
            phase, phase_item_metrics.get(phase.id, []), as_of, rollup_strategy=strategy,
        )
        project_phase_metrics.append(metrics)
        affected.append(AffectedEntity(
            'phase', phase.id, phase.progress_percent, phase.planned_progress
        ))

    orphan_root = [t for t in root_tasks if not t.phase_id]
    if orphan_root:
        project_phase_metrics.append(
            _orphan_bucket_metrics(orphan_root, as_of, rollup_strategy=strategy)
        )

    if project_phase_metrics:
        overall = rollup_progress(
            project_phase_metrics, rollup_strategy=strategy, exclude_virtual=False,
        )
        planned = rollup_planned_progress(
            project_phase_metrics, rollup_strategy=strategy, exclude_virtual=False,
        )
    else:
        overall = 0
        planned = calc_planned_progress(project.start_date, project.planned_end_date, as_of)

    project.overall_progress = overall
    project.planned_progress = planned
    affected.append(AffectedEntity('project', project.id, overall, planned))

    _persist_rollup(project, tasks, mutated_items, phases)

    return RollupResult(
        project_id=project_id,
        overall_progress=overall,
        planned_progress=planned,
        variance_percent=calc_variance(overall, planned),
        spi=calc_spi(overall, planned),
        affected_entities=affected,
        weights_recalculated=weight_updates,
        mode='full',
    )


def _recalculate_incremental(project_id: int, seed_task_id: int, as_of: date) -> Optional[RollupResult]:
    """
    Roll up only the subgraph touched by one task edit (Sprint 3).

    Recomputes the seed's sibling group, ancestor tasks, containing item/phase,
    then project using other phases' persisted metrics. Falls back to full when
    the seed task is missing.
    """
    project = Project.objects.prefetch_related('phases__items').get(pk=project_id)
    strategy = getattr(project, 'rollup_strategy', None) or 'default'
    tasks = list(ProjectTask.objects.filter(project_id=project_id))
    task_by_id = {t.id: t for t in tasks}
    seed = task_by_id.get(seed_task_id)
    if not seed:
        return None

    task_before = {t.id: _task_snapshot(t) for t in tasks}

    subtasks_by_parent: Dict[int, List[ProjectTask]] = defaultdict(list)
    for t in tasks:
        if t.parent_task_id:
            subtasks_by_parent[t.parent_task_id].append(t)
    parent_task_ids: Set[int] = set(subtasks_by_parent.keys())

    ancestry = _ancestor_task_ids(task_by_id, seed_task_id)
    affected_phase_id = seed.phase_id
    affected_item_id = seed.item_id

    # Refresh planned/status for tasks in the affected phase (or all orphans / all tasks)
    if affected_phase_id is not None:
        scope_ids = {t.id for t in tasks if t.phase_id == affected_phase_id}
    elif affected_item_id is not None:
        scope_ids = {t.id for t in tasks if t.item_id == affected_item_id}
    else:
        scope_ids = {t.id for t in tasks if not t.phase_id}

    # Always include ancestry (seed may be a subtask under another item/phase edge case)
    scope_ids |= ancestry
    _prepare_leaf_tasks(tasks, parent_task_ids, as_of, only_ids=scope_ids)

    # Sibling weight groups intersecting the scope
    weight_groups: Dict[tuple, List[ProjectTask]] = defaultdict(list)
    for t in tasks:
        if t.id not in scope_ids and t.parent_task_id not in ancestry:
            continue
        if t.parent_task_id:
            weight_groups[('parent', t.parent_task_id)].append(t)
        elif t.item_id:
            weight_groups[('item', t.item_id)].append(t)
    # Fill groups with ALL siblings (not only scoped) for correct weight split
    full_groups: Dict[tuple, List[ProjectTask]] = defaultdict(list)
    for t in tasks:
        if t.parent_task_id:
            key = ('parent', t.parent_task_id)
            if key in weight_groups:
                full_groups[key].append(t)
        elif t.item_id:
            key = ('item', t.item_id)
            if key in weight_groups:
                full_groups[key].append(t)
    for group_tasks in full_groups.values():
        recalculate_sibling_task_weights(group_tasks)

    # Phase/item weights: only within affected phase (or all if orphan root)
    if affected_phase_id is not None:
        phase_obj = next((p for p in project.phases.all() if p.id == affected_phase_id), None)
        if phase_obj:
            items = list(phase_obj.items.all())
            recalculate_sibling_weights(items, preserve_legacy_manual=True)
    else:
        _recalculate_phase_item_weights(project)

    # Parent-task rollup: only ancestors of seed that are parents
    only_parents = {tid for tid in ancestry if tid in parent_task_ids}
    # Also re-rollup any parent in scope that has children
    for tid in scope_ids:
        if tid in parent_task_ids:
            only_parents.add(tid)
    _rollup_parent_tasks(
        task_by_id, subtasks_by_parent, as_of, strategy, only_parent_ids=only_parents,
    )

    root_tasks = [t for t in tasks if not t.parent_task_id]
    affected: List[AffectedEntity] = []
    mutated_items: List[ProjectItem] = []
    dirty_item_ids: Set[int] = set()
    dirty_phase_ids: Set[int] = set()

    phases = list(project.phases.all())
    project_phase_metrics: List[dict] = []

    if affected_phase_id is not None:
        phase = next((p for p in phases if p.id == affected_phase_id), None)
        phase_root = [t for t in root_tasks if t.phase_id == affected_phase_id]
        phase_item_metrics: List[dict] = []
        affected_phase_metrics: Optional[dict] = None
        if phase:
            for item in phase.items.all():
                item_metrics = _rollup_item(
                    item,
                    [t for t in phase_root if t.item_id == item.id],
                    as_of,
                    rollup_strategy=strategy,
                )
                mutated_items.append(item)
                dirty_item_ids.add(item.id)
                phase_item_metrics.append(item_metrics)
                affected.append(AffectedEntity(
                    'item', item.id, item.progress_percent, item.planned_progress
                ))
            orphan_tasks = [t for t in phase_root if not t.item_id]
            if orphan_tasks:
                phase_item_metrics.append(
                    _orphan_bucket_metrics(orphan_tasks, as_of, rollup_strategy=strategy)
                )
            affected_phase_metrics = _rollup_phase(
                phase, phase_item_metrics, as_of, rollup_strategy=strategy,
            )
            dirty_phase_ids.add(phase.id)
            affected.append(AffectedEntity(
                'phase', phase.id, phase.progress_percent, phase.planned_progress
            ))

        for p in phases:
            if p.id == affected_phase_id and affected_phase_metrics is not None:
                project_phase_metrics.append(affected_phase_metrics)
            else:
                project_phase_metrics.append(_phase_metrics(p))
    else:
        # Orphan-root / no-phase seed: recompute all phases lightly from persisted
        # values, then orphan bucket + project.
        for p in phases:
            project_phase_metrics.append(_phase_metrics(p))

    orphan_root = [t for t in root_tasks if not t.phase_id]
    if orphan_root:
        project_phase_metrics.append(
            _orphan_bucket_metrics(orphan_root, as_of, rollup_strategy=strategy)
        )

    if project_phase_metrics:
        overall = rollup_progress(
            project_phase_metrics, rollup_strategy=strategy, exclude_virtual=False,
        )
        planned = rollup_planned_progress(
            project_phase_metrics, rollup_strategy=strategy, exclude_virtual=False,
        )
    else:
        overall = 0
        planned = calc_planned_progress(project.start_date, project.planned_end_date, as_of)

    project.overall_progress = overall
    project.planned_progress = planned
    affected.append(AffectedEntity('project', project.id, overall, planned))

    dirty_task_ids = set(scope_ids) | set(only_parents)
    for group in full_groups.values():
        for t in group:
            dirty_task_ids.add(t.id)

    weight_updates = [
        u for u in _collect_weight_updates(tasks) if u['entity_id'] in dirty_task_ids
    ]

    _persist_rollup(
        project, tasks, mutated_items, phases,
        dirty_task_ids=dirty_task_ids,
        dirty_item_ids=dirty_item_ids,
        dirty_phase_ids=dirty_phase_ids,
        task_before=task_before,
    )

    return RollupResult(
        project_id=project_id,
        overall_progress=overall,
        planned_progress=planned,
        variance_percent=calc_variance(overall, planned),
        spi=calc_spi(overall, planned),
        affected_entities=affected,
        weights_recalculated=weight_updates,
        mode='incremental',
    )


@transaction.atomic
def recalculate_project(
    project_id: int,
    as_of: Optional[date] = None,
    *,
    seed_task_id: Optional[int] = None,
) -> RollupResult:
    """
    Full or incremental project rollup (Sprint 3).

    - seed_task_id=None → full bottom-up recalculate (default, backward compatible)
    - seed_task_id set → incremental subgraph rollup; falls back to full if needed
    """
    as_of = as_of or date.today()
    if seed_task_id is not None:
        result = _recalculate_incremental(project_id, seed_task_id, as_of)
        if result is not None:
            return result
    return _recalculate_full(project_id, as_of)
