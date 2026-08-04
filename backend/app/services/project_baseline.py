"""Project baseline — snapshot / activate / restore (Sprint 6 + Sprint 4)."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional

from django.db import transaction
from django.utils import timezone

from app.models import (
    Project,
    ProjectBaseline,
    ProjectBaselineItem,
    ProjectItem,
    ProjectPhase,
    ProjectTask,
    User,
)
from app.services.schedule.entity_ref import EntityRef, calc_duration


@dataclass
class BaselineSummary:
    id: int
    name: str
    description: str
    created_at: str
    item_count: int
    is_active: bool

    def to_dict(self) -> dict:
        return {
            'id': self.id,
            'name': self.name,
            'description': self.description,
            'created_at': self.created_at,
            'item_count': self.item_count,
            'is_active': self.is_active,
        }


def _snapshot_rows(project: Project) -> List[ProjectBaselineItem]:
    rows: List[ProjectBaselineItem] = []

    if project.start_date or project.planned_end_date:
        dur = calc_duration(project.start_date, project.planned_end_date)
        rows.append(ProjectBaselineItem(
            entity_type='project',
            entity_id=project.id,
            start_date=project.start_date,
            finish_date=project.planned_end_date,
            duration_days=dur,
            progress_percent=project.overall_progress,
        ))

    for phase in ProjectPhase.objects.filter(project_id=project.id):
        dur = calc_duration(phase.start_date, phase.planned_end_date)
        rows.append(ProjectBaselineItem(
            entity_type='phase',
            entity_id=phase.id,
            start_date=phase.start_date,
            finish_date=phase.planned_end_date,
            duration_days=dur,
            progress_percent=phase.progress_percent,
        ))

    for item in ProjectItem.objects.filter(phase__project_id=project.id):
        dur = calc_duration(item.start_date, item.planned_end_date)
        rows.append(ProjectBaselineItem(
            entity_type='item',
            entity_id=item.id,
            start_date=item.start_date,
            finish_date=item.planned_end_date,
            duration_days=dur,
            progress_percent=item.progress_percent,
        ))

    for task in ProjectTask.objects.filter(project_id=project.id):
        dur = task.duration_days or calc_duration(task.start_date, task.due_date)
        rows.append(ProjectBaselineItem(
            entity_type='task',
            entity_id=task.id,
            start_date=task.start_date,
            finish_date=task.due_date,
            duration_days=dur,
            progress_percent=task.progress_percent,
        ))

    return rows


@transaction.atomic
def create_baseline(
    project_id: int,
    name: str,
    *,
    description: str = '',
    user: Optional[User] = None,
    set_active: bool = True,
) -> ProjectBaseline:
    project = Project.objects.get(pk=project_id)
    baseline = ProjectBaseline.objects.create(
        project=project,
        name=name.strip() or f'Baseline {project.code}',
        description=description or '',
        created_by=user,
    )
    items = _snapshot_rows(project)
    for row in items:
        row.baseline = baseline
    ProjectBaselineItem.objects.bulk_create(items)

    if set_active:
        activate_baseline(project_id, baseline.id)

    return baseline


@transaction.atomic
def activate_baseline(project_id: int, baseline_id: int) -> ProjectBaseline:
    baseline = ProjectBaseline.objects.get(pk=baseline_id, project_id=project_id)
    Project.objects.filter(pk=project_id).update(active_baseline_id=baseline.id)
    return baseline


def list_baselines(project_id: int) -> List[BaselineSummary]:
    project = Project.objects.only('id', 'active_baseline_id').get(pk=project_id)
    active_id = project.active_baseline_id
    out: List[BaselineSummary] = []
    for b in ProjectBaseline.objects.filter(project_id=project_id).order_by('-created_at'):
        out.append(BaselineSummary(
            id=b.id,
            name=b.name,
            description=b.description,
            created_at=b.created_at.isoformat(),
            item_count=b.items.count(),
            is_active=b.id == active_id,
        ))
    return out


def load_baseline_map(baseline_id: Optional[int]) -> Dict[str, dict]:
    if not baseline_id:
        return {}
    items = ProjectBaselineItem.objects.filter(baseline_id=baseline_id)
    result = {}
    for item in items:
        key = EntityRef(item.entity_type, item.entity_id).key()
        result[key] = {
            'start_date': item.start_date.isoformat() if item.start_date else None,
            'finish_date': item.finish_date.isoformat() if item.finish_date else None,
            'duration_days': item.duration_days,
            'progress_percent': item.progress_percent,
        }
    return result


def clear_active_baseline(project_id: int) -> None:
    Project.objects.filter(pk=project_id).update(active_baseline_id=None)


@dataclass
class BaselineRestoreResult:
    project_id: int
    baseline_id: int
    dry_run: bool
    restore_dates: bool
    restore_progress: bool
    changes: List[dict] = field(default_factory=list)
    tasks_updated: int = 0
    phases_updated: int = 0
    items_updated: int = 0
    project_updated: bool = False

    def to_dict(self) -> dict:
        return {
            'project_id': self.project_id,
            'baseline_id': self.baseline_id,
            'dry_run': self.dry_run,
            'restore_dates': self.restore_dates,
            'restore_progress': self.restore_progress,
            'changes': self.changes,
            'tasks_updated': self.tasks_updated,
            'phases_updated': self.phases_updated,
            'items_updated': self.items_updated,
            'project_updated': self.project_updated,
            'change_count': len(self.changes),
        }


def _append_change(changes: List[dict], entity_type: str, entity_id: int, field: str, old, new) -> None:
    if old == new:
        return
    changes.append({
        'entity_type': entity_type,
        'entity_id': entity_id,
        'field': field,
        'old_value': old.isoformat() if hasattr(old, 'isoformat') and old is not None else old,
        'new_value': new.isoformat() if hasattr(new, 'isoformat') and new is not None else new,
    })


@transaction.atomic
def restore_baseline(
    project_id: int,
    baseline_id: int,
    *,
    restore_dates: bool = True,
    restore_progress: bool = False,
    dry_run: bool = False,
) -> BaselineRestoreResult:
    """
    Restore schedule dates (and optionally progress) from a baseline snapshot.

    Opt-in restore_progress defaults False — dates-only is the safe Sprint 4 path.
    After apply: bumps project version and runs full progress rollup + CPM persist.
    """
    if not restore_dates and not restore_progress:
        raise ValueError('Chọn ít nhất restore_dates hoặc restore_progress.')

    baseline = ProjectBaseline.objects.get(pk=baseline_id, project_id=project_id)
    project = Project.objects.get(pk=project_id)
    rows = list(ProjectBaselineItem.objects.filter(baseline_id=baseline.id))

    changes: List[dict] = []
    tasks_updated = phases_updated = items_updated = 0
    project_updated = False

    phase_by_id = {p.id: p for p in ProjectPhase.objects.filter(project_id=project_id)}
    item_by_id = {i.id: i for i in ProjectItem.objects.filter(phase__project_id=project_id)}
    task_by_id = {t.id: t for t in ProjectTask.objects.filter(project_id=project_id)}

    dirty_phases: List[ProjectPhase] = []
    dirty_items: List[ProjectItem] = []
    dirty_tasks: List[ProjectTask] = []

    for row in rows:
        if row.entity_type == 'project' and row.entity_id == project_id:
            if restore_dates:
                _append_change(changes, 'project', project.id, 'start_date', project.start_date, row.start_date)
                _append_change(
                    changes, 'project', project.id, 'planned_end_date',
                    project.planned_end_date, row.finish_date,
                )
                if not dry_run:
                    project.start_date = row.start_date
                    project.planned_end_date = row.finish_date
                    project_updated = True
            if restore_progress and row.progress_percent is not None:
                _append_change(
                    changes, 'project', project.id, 'overall_progress',
                    project.overall_progress, row.progress_percent,
                )
                if not dry_run:
                    project.overall_progress = row.progress_percent
                    project_updated = True

        elif row.entity_type == 'phase':
            phase = phase_by_id.get(row.entity_id)
            if not phase:
                continue
            touched = False
            if restore_dates:
                _append_change(changes, 'phase', phase.id, 'start_date', phase.start_date, row.start_date)
                _append_change(
                    changes, 'phase', phase.id, 'planned_end_date',
                    phase.planned_end_date, row.finish_date,
                )
                if not dry_run:
                    phase.start_date = row.start_date
                    phase.planned_end_date = row.finish_date
                    touched = True
            if restore_progress and row.progress_percent is not None:
                _append_change(
                    changes, 'phase', phase.id, 'progress_percent',
                    phase.progress_percent, row.progress_percent,
                )
                if not dry_run:
                    phase.progress_percent = row.progress_percent
                    touched = True
            if touched:
                dirty_phases.append(phase)
                phases_updated += 1

        elif row.entity_type == 'item':
            item = item_by_id.get(row.entity_id)
            if not item:
                continue
            touched = False
            if restore_dates:
                _append_change(changes, 'item', item.id, 'start_date', item.start_date, row.start_date)
                _append_change(
                    changes, 'item', item.id, 'planned_end_date',
                    item.planned_end_date, row.finish_date,
                )
                if not dry_run:
                    item.start_date = row.start_date
                    item.planned_end_date = row.finish_date
                    touched = True
            if restore_progress and row.progress_percent is not None:
                _append_change(
                    changes, 'item', item.id, 'progress_percent',
                    item.progress_percent, row.progress_percent,
                )
                if not dry_run:
                    item.progress_percent = row.progress_percent
                    touched = True
            if touched:
                dirty_items.append(item)
                items_updated += 1

        elif row.entity_type == 'task':
            task = task_by_id.get(row.entity_id)
            if not task:
                continue
            touched = False
            if restore_dates:
                _append_change(changes, 'task', task.id, 'start_date', task.start_date, row.start_date)
                _append_change(changes, 'task', task.id, 'due_date', task.due_date, row.finish_date)
                if not dry_run:
                    task.start_date = row.start_date
                    task.due_date = row.finish_date
                    task.duration_days = row.duration_days or calc_duration(row.start_date, row.finish_date)
                    touched = True
            if restore_progress and row.progress_percent is not None:
                _append_change(
                    changes, 'task', task.id, 'progress_percent',
                    task.progress_percent, row.progress_percent,
                )
                if not dry_run:
                    task.progress_percent = row.progress_percent
                    touched = True
            if touched:
                dirty_tasks.append(task)
                tasks_updated += 1

    result = BaselineRestoreResult(
        project_id=project_id,
        baseline_id=baseline_id,
        dry_run=dry_run,
        restore_dates=restore_dates,
        restore_progress=restore_progress,
        changes=changes,
        tasks_updated=tasks_updated,
        phases_updated=phases_updated,
        items_updated=items_updated,
        project_updated=project_updated,
    )

    if dry_run:
        return result

    now = timezone.now()
    if dirty_tasks:
        for t in dirty_tasks:
            t.updated_at = now
        ProjectTask.objects.bulk_update(
            dirty_tasks,
            ['start_date', 'due_date', 'duration_days', 'progress_percent', 'updated_at'],
        )
    if dirty_items:
        for i in dirty_items:
            i.updated_at = now
        ProjectItem.objects.bulk_update(
            dirty_items,
            ['start_date', 'planned_end_date', 'progress_percent', 'updated_at'],
        )
    if dirty_phases:
        for p in dirty_phases:
            p.updated_at = now
        ProjectPhase.objects.bulk_update(
            dirty_phases,
            ['start_date', 'planned_end_date', 'progress_percent', 'updated_at'],
        )
    if project_updated or dirty_tasks or dirty_phases or dirty_items:
        project.updated_at = now
        project.save(update_fields=[
            'start_date', 'planned_end_date', 'overall_progress', 'updated_at',
        ])

    # Ensure restored baseline is active for comparison
    if project.active_baseline_id != baseline.id:
        Project.objects.filter(pk=project_id).update(active_baseline_id=baseline.id)

    from app.services.project_concurrency import bump_project_version
    bump_project_version(project_id)

    from app.services.project_rollup import recalculate_project
    recalculate_project(project_id)

    from app.services.project_critical_path import recalculate_and_persist_critical_path
    recalculate_and_persist_critical_path(project_id)

    return result
