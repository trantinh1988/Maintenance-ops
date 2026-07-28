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
    planned = rollup_planned_progress(metrics)
    new_start = min_date(c.start_date for c in children)
    new_finish = max_date(c.due_date for c in children)
    effective_start = new_start if new_start is not None else task.start_date
    effective_finish = new_finish if new_finish is not None else task.due_date
    duration = calc_duration_days(effective_start, effective_finish)

    task.progress_percent = progress
    task.planned_progress = planned
    task.status = derive_rollup_status(progress)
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
    planned = rollup_planned_progress(metrics)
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

    progress = rollup_progress(children, rollup_strategy=rollup_strategy)
    planned = rollup_planned_progress(children)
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


@transaction.atomic
def recalculate_project(project_id: int, as_of: Optional[date] = None) -> RollupResult:
    as_of = as_of or date.today()
    project = Project.objects.prefetch_related('phases__items').get(pk=project_id)
    strategy = getattr(project, 'rollup_strategy', None) or 'default'
    tasks = list(ProjectTask.objects.filter(project_id=project_id))
    task_by_id = {t.id: t for t in tasks}

    subtasks_by_parent: Dict[int, List[ProjectTask]] = defaultdict(list)
    for t in tasks:
        if t.parent_task_id:
            subtasks_by_parent[t.parent_task_id].append(t)

    parent_task_ids: Set[int] = set(subtasks_by_parent.keys())

    # --- Step 1: leaf planned progress, duration, and leaf status sync ---
    for t in tasks:
        # Keep status/progress consistent when an external flow updates status only.
        if t.status == 'completed' and int(t.progress_percent or 0) < 100:
            t.progress_percent = 100
        t.planned_progress = _leaf_planned(t, as_of)
        duration = calc_duration_days(t.start_date, t.due_date)
        if duration:
            t.duration_days = duration
        # Sync status for leaf tasks (parent task status is set in Step 3 via derive_rollup_status)
        if t.id not in parent_task_ids:
            t.status = _derive_leaf_status(t, as_of)

    # --- Step 2: weights within sibling groups ---
    weight_groups: Dict[tuple, List[ProjectTask]] = defaultdict(list)
    for t in tasks:
        if t.parent_task_id:
            weight_groups[('parent', t.parent_task_id)].append(t)
        elif t.item_id:
            weight_groups[('item', t.item_id)].append(t)

    for group_tasks in weight_groups.values():
        recalculate_sibling_task_weights(group_tasks)

    # Phase / item sibling weights (remaining % after manual overrides)
    _recalculate_phase_item_weights(project)

    weight_updates = _collect_weight_updates(tasks)

    # --- Step 3: bottom-up task rollup (parents with subtasks) ---
    def task_depth(tid: int) -> int:
        depth = 0
        current = task_by_id.get(tid)
        while current and current.parent_task_id:
            depth += 1
            current = task_by_id.get(current.parent_task_id)
        return depth

    parent_ids = sorted(subtasks_by_parent.keys(), key=task_depth, reverse=True)
    affected_tasks: Set[int] = set()
    for parent_id in parent_ids:
        parent = task_by_id.get(parent_id)
        if not parent:
            continue
        children = subtasks_by_parent[parent_id]
        recalculate_sibling_task_weights(children)
        _rollup_parent_task(parent, children, as_of, rollup_strategy=strategy)
        affected_tasks.add(parent_id)

    # --- Step 4: items ---
    affected: List[AffectedEntity] = []
    phase_item_metrics: Dict[int, List[dict]] = defaultdict(list)
    root_tasks = [t for t in tasks if not t.parent_task_id]
    # Collect the SAME item objects we mutate here so persist writes computed
    # values (re-querying would silently discard these mutations).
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
            orphan_metrics = [_task_child_metrics(t, as_of) for t in orphan_tasks]
            phase_item_metrics[phase.id].append({
                'progress_percent': rollup_progress(orphan_metrics, rollup_strategy=strategy),
                'planned_progress': rollup_planned_progress(orphan_metrics),
                'duration_days': max((m['duration_days'] for m in orphan_metrics), default=0),
                'weight': 0,
                'start_date': min_date(m['start_date'] for m in orphan_metrics),
                'finish_date': max_date(m['finish_date'] for m in orphan_metrics),
                'is_virtual': True,
            })

    # --- Step 5: phases ---
    project_phase_metrics: List[dict] = []
    for phase in project.phases.all():
        metrics = _rollup_phase(phase, phase_item_metrics.get(phase.id, []), as_of, rollup_strategy=strategy)
        project_phase_metrics.append(metrics)
        affected.append(AffectedEntity(
            'phase', phase.id, phase.progress_percent, phase.planned_progress
        ))

    orphan_root = [t for t in root_tasks if not t.phase_id]
    if orphan_root:
        orphan_metrics = [_task_child_metrics(t, as_of) for t in orphan_root]
        project_phase_metrics.append({
            'progress_percent': rollup_progress(orphan_metrics, rollup_strategy=strategy),
            'planned_progress': rollup_planned_progress(orphan_metrics),
            'duration_days': max((m['duration_days'] for m in orphan_metrics), default=0),
            'weight': 0,
            'start_date': min_date(m['start_date'] for m in orphan_metrics),
            'finish_date': max_date(m['finish_date'] for m in orphan_metrics),
            'is_virtual': True,
        })

    # --- Step 6: project ---
    if project_phase_metrics:
        overall = rollup_progress(project_phase_metrics, rollup_strategy=strategy)
        planned = rollup_planned_progress(project_phase_metrics)
    else:
        overall = 0
        planned = calc_planned_progress(
            project.start_date, project.planned_end_date, as_of
        )

    project.overall_progress = overall
    project.planned_progress = planned
    affected.append(AffectedEntity('project', project.id, overall, planned))

    # --- Persist ---
    now = timezone.now()
    for t in tasks:
        t.updated_at = now
    ProjectTask.objects.bulk_update(
        tasks,
        [
            'progress_percent', 'planned_progress', 'status',
            'start_date', 'due_date', 'duration_days', 'weight', 'updated_at',
        ],
    )

    # Persist the SAME item objects mutated in Step 4 (NOT a fresh re-query,
    # which would discard the computed progress/status/dates).
    for item in mutated_items:
        item.updated_at = now
    if mutated_items:
        ProjectItem.objects.bulk_update(
            mutated_items,
            [
                'progress_percent', 'planned_progress', 'status',
                'start_date', 'planned_end_date', 'weight', 'updated_at',
            ],
        )

    phases = list(project.phases.all())
    for phase in phases:
        phase.updated_at = now
    if phases:
        ProjectPhase.objects.bulk_update(
            phases,
            [
                'progress_percent', 'planned_progress', 'status',
                'start_date', 'planned_end_date', 'weight', 'updated_at',
            ],
        )

    project.save(update_fields=['overall_progress', 'planned_progress', 'updated_at'])

    variance = calc_variance(overall, planned)
    return RollupResult(
        project_id=project_id,
        overall_progress=overall,
        planned_progress=planned,
        variance_percent=variance,
        spi=calc_spi(overall, planned),
        affected_entities=affected,
        weights_recalculated=weight_updates,
    )
