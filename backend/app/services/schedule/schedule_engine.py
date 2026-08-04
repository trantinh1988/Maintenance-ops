"""Schedule Engine — dates only; no progress rollup.

Sprint 2: FS/SS/FF/SF, lag/lead, ASAP pull+push, date constraints (MSO…FNLT).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Dict, List, Optional

from app.models import Project, ProjectScheduleDependency
from app.services.engines.base import EngineValidation
from app.services.schedule.entity_ref import EntityRef
from app.services.schedule.forward_scheduler import forward_pass, merge_changes
from app.services.schedule.schedule_state import DateChange, ScheduleState


class ManualScheduleModeError(Exception):
    pass


@dataclass
class ImpactSummary:
    tasks_affected: int = 0
    phases_affected: int = 0
    items_affected: int = 0
    project_end_old: Optional[str] = None
    project_end_new: Optional[str] = None
    project_end_delta_days: int = 0
    total_shift_days: int = 0

    def to_dict(self) -> dict:
        return {
            'tasks_affected': self.tasks_affected,
            'phases_affected': self.phases_affected,
            'items_affected': self.items_affected,
            'project_end_old': self.project_end_old,
            'project_end_new': self.project_end_new,
            'project_end_delta_days': self.project_end_delta_days,
            'total_shift_days': self.total_shift_days,
        }


@dataclass
class ScheduleResult:
    project_id: int
    schedule_mode: str
    preview: bool
    changes: List[dict] = field(default_factory=list)
    impact_summary: ImpactSummary = field(default_factory=ImpactSummary)
    affected_count: int = 0
    warnings: List[str] = field(default_factory=list)
    # In-memory planned_progress per entity key (preview only — not persisted)
    planned_progress_preview: Dict[str, int] = field(default_factory=dict)

    def to_dict(self) -> dict:
        d = {
            'project_id': self.project_id,
            'schedule_mode': self.schedule_mode,
            'preview': self.preview,
            'changes': self.changes,
            'impact_summary': self.impact_summary.to_dict(),
            'affected_count': self.affected_count,
            'warnings': self.warnings,
        }
        if self.planned_progress_preview:
            d['planned_progress_preview'] = self.planned_progress_preview
        return d


def _compute_impact(state: ScheduleState, changes: List[DateChange]) -> ImpactSummary:
    tasks = phases = items = set()
    total_shift = 0
    for ch in changes:
        total_shift += abs(ch.shift_days or 0)
        if ch.entity_type == 'task':
            tasks.add(ch.entity_id)
        elif ch.entity_type == 'phase':
            phases.add(ch.entity_id)
        elif ch.entity_type == 'item':
            items.add(ch.entity_id)

    old_end = state.project_end_initial
    new_end = state.project_end()
    delta = 0
    if old_end and new_end:
        delta = (new_end - old_end).days
    elif new_end and not old_end:
        delta = 0

    return ImpactSummary(
        tasks_affected=len(tasks),
        phases_affected=len(phases),
        items_affected=len(items),
        project_end_old=old_end.isoformat() if old_end else None,
        project_end_new=new_end.isoformat() if new_end else None,
        project_end_delta_days=delta,
        total_shift_days=total_shift,
    )


def _ensure_auto_mode(project: Project) -> None:
    if project.schedule_mode != 'auto':
        raise ManualScheduleModeError('Dự án đang ở chế độ Lịch thủ công (manual).')


def _compute_schedule(project_id: int, trigger: dict) -> tuple[Project, ScheduleState, List[DateChange], ImpactSummary]:
    project = Project.objects.get(pk=project_id)
    _ensure_auto_mode(project)

    state = ScheduleState.load(project_id)
    entity_type = trigger['entity_type']
    entity_id = int(trigger['entity_id'])
    field = trigger['field']
    new_value = trigger['new_value']

    state.apply_trigger(entity_type, entity_id, field, new_value)
    trigger_ref = EntityRef(entity_type, entity_id)

    deps = list(ProjectScheduleDependency.objects.filter(project_id=project_id))
    forward_pass(state, deps, trigger_ref)

    raw_changes = state.collect_all_changes()
    changes = merge_changes(raw_changes)
    impact = _compute_impact(state, changes)
    return project, state, changes, impact


class ScheduleEngine:
    """Pure schedule operations — does NOT call progress rollup."""

    @staticmethod
    def validate_trigger(project_id: int, trigger: dict) -> None:
        project = Project.objects.get(pk=project_id)
        _ensure_auto_mode(project)
        for key in ('entity_type', 'entity_id', 'field', 'new_value'):
            if key not in trigger:
                raise ValueError(f'Missing trigger.{key}')

    @staticmethod
    def validate(project_id: int, trigger: dict) -> EngineValidation:
        errors = []
        try:
            ScheduleEngine.validate_trigger(project_id, trigger)
        except (ManualScheduleModeError, ValueError) as exc:
            errors.append(str(exc))
        return EngineValidation(valid=not errors, errors=errors)

    @staticmethod
    def preview(project_id: int, trigger: dict) -> ScheduleResult:
        project, state, changes, impact = _compute_schedule(project_id, trigger)

        # Compute planned_progress in-memory using new dates so the preview
        # UI can show accurate SPI/variance without waiting for an apply.
        from datetime import date as date_type
        from app.services.project_planned_progress import calc_planned_progress
        as_of = date_type.today()
        planned_progress_preview: Dict[str, int] = {}
        for key in state.starts:
            start = state.starts.get(key)
            finish = state.finishes.get(key)
            planned_progress_preview[key] = calc_planned_progress(start, finish, as_of)

        return ScheduleResult(
            project_id=project_id,
            schedule_mode=project.schedule_mode,
            preview=True,
            changes=[c.to_dict() for c in changes],
            impact_summary=impact,
            affected_count=len(changes),
            planned_progress_preview=planned_progress_preview,
        )

    @staticmethod
    def execute(project_id: int, trigger: dict) -> ScheduleResult:
        project, state, changes, impact = _compute_schedule(project_id, trigger)
        state.persist()
        return ScheduleResult(
            project_id=project_id,
            schedule_mode=project.schedule_mode,
            preview=False,
            changes=[c.to_dict() for c in changes],
            impact_summary=impact,
            affected_count=len(changes),
        )

    @staticmethod
    def apply(project_id: int, trigger: dict) -> ScheduleResult:
        """Backward-compatible alias for execute()."""
        return ScheduleEngine.execute(project_id, trigger)
