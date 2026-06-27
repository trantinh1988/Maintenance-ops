"""Project baseline — snapshot / activate (Sprint 6)."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional

from django.db import transaction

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
