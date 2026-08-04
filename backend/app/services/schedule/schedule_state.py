"""In-memory schedule state for preview / forward pass."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

from app.models import Project, ProjectItem, ProjectPhase, ProjectTask
from app.services.schedule.entity_ref import (
    EntityRef,
    calc_duration,
    finish_field_for,
    parse_iso_date,
    shift_dates,
)


@dataclass
class DateChange:
    entity_type: str
    entity_id: int
    name: str
    field: str
    old_value: Optional[str]
    new_value: Optional[str]
    shift_days: int = 0
    reason: str = ''

    def to_dict(self) -> dict:
        return {
            'entity_type': self.entity_type,
            'entity_id': self.entity_id,
            'name': self.name,
            'field': self.field,
            'old_value': self.old_value,
            'new_value': self.new_value,
            'shift_days': self.shift_days,
            'reason': self.reason,
        }


@dataclass
class ScheduleState:
    project_id: int
    starts: Dict[str, Optional[date]] = field(default_factory=dict)
    finishes: Dict[str, Optional[date]] = field(default_factory=dict)
    names: Dict[str, str] = field(default_factory=dict)
    task_phase_id: Dict[str, Optional[int]] = field(default_factory=dict)
    task_item_id: Dict[str, Optional[int]] = field(default_factory=dict)
    constraint_types: Dict[str, str] = field(default_factory=dict)
    constraint_dates: Dict[str, Optional[date]] = field(default_factory=dict)
    initial_starts: Dict[str, Optional[date]] = field(default_factory=dict)
    initial_finishes: Dict[str, Optional[date]] = field(default_factory=dict)
    project_end_initial: Optional[date] = None

    @classmethod
    def load(cls, project_id: int) -> 'ScheduleState':
        state = cls(project_id=project_id)
        project = Project.objects.get(pk=project_id)
        pref = EntityRef('project', project.id)
        state._set(pref, project.name, project.start_date, project.planned_end_date)
        state.project_end_initial = project.planned_end_date

        phases = ProjectPhase.objects.filter(project_id=project_id)
        for phase in phases:
            ref = EntityRef('phase', phase.id)
            state._set(
                ref, phase.name, phase.start_date, phase.planned_end_date,
                getattr(phase, 'constraint_type', 'ASAP') or 'ASAP',
                getattr(phase, 'constraint_date', None),
            )

        items = ProjectItem.objects.filter(phase__project_id=project_id)
        for item in items:
            ref = EntityRef('item', item.id)
            state._set(
                ref, item.name, item.start_date, item.planned_end_date,
                getattr(item, 'constraint_type', 'ASAP') or 'ASAP',
                getattr(item, 'constraint_date', None),
            )

        tasks = ProjectTask.objects.filter(project_id=project_id)
        for task in tasks:
            ref = EntityRef('task', task.id)
            state._set(
                ref, task.name, task.start_date, task.due_date,
                getattr(task, 'constraint_type', 'ASAP') or 'ASAP',
                getattr(task, 'constraint_date', None),
            )
            key = ref.key()
            state.task_phase_id[key] = task.phase_id
            state.task_item_id[key] = task.item_id

        state.initial_starts = dict(state.starts)
        state.initial_finishes = dict(state.finishes)
        return state

    def _set(
        self,
        ref: EntityRef,
        name: str,
        start,
        finish,
        constraint_type: str = 'ASAP',
        constraint_date=None,
    ) -> None:
        key = ref.key()
        self.names[key] = name or ''
        self.starts[key] = start
        self.finishes[key] = finish
        self.constraint_types[key] = constraint_type or 'ASAP'
        self.constraint_dates[key] = constraint_date

    def get_constraint(self, ref: EntityRef) -> Tuple[str, Optional[date]]:
        key = ref.key()
        return (
            self.constraint_types.get(key, 'ASAP') or 'ASAP',
            self.constraint_dates.get(key),
        )

    def get_start(self, ref: EntityRef) -> Optional[date]:
        return self.starts.get(ref.key())

    def get_finish(self, ref: EntityRef) -> Optional[date]:
        return self.finishes.get(ref.key())

    def get_name(self, ref: EntityRef) -> str:
        return self.names.get(ref.key(), '')

    def apply_trigger(
        self,
        entity_type: str,
        entity_id: int,
        field: str,
        new_value,
    ) -> None:
        ref = EntityRef(entity_type, entity_id)
        key = ref.key()
        if key not in self.starts:
            raise ValueError(f'Unknown entity {key}')

        new_date = parse_iso_date(new_value)
        start = self.starts[key]
        finish = self.finishes[key]

        if field == 'start_date':
            duration = calc_duration(start, finish)
            self.starts[key] = new_date
            if duration and new_date:
                self.finishes[key] = new_date + timedelta(days=duration - 1)
        elif field in ('planned_end_date', 'due_date'):
            self.finishes[key] = new_date
        else:
            raise ValueError(f'Unsupported trigger field: {field}')

    def set_dates(
        self,
        ref: EntityRef,
        new_start: Optional[date],
        new_finish: Optional[date],
        reason: str = '',
    ) -> List[DateChange]:
        """Set absolute dates and emit DateChange rows (preserves None)."""
        key = ref.key()
        old_start = self.starts.get(key)
        old_finish = self.finishes.get(key)
        if new_start == old_start and new_finish == old_finish:
            return []

        changes: List[DateChange] = []
        if new_start != old_start and new_start is not None:
            delta = (new_start - old_start).days if old_start else 0
            changes.append(DateChange(
                entity_type=ref.entity_type,
                entity_id=ref.entity_id,
                name=self.get_name(ref),
                field='start_date',
                old_value=old_start.isoformat() if old_start else None,
                new_value=new_start.isoformat(),
                shift_days=delta,
                reason=reason,
            ))
        if new_finish != old_finish and new_finish is not None:
            delta = (new_finish - old_finish).days if old_finish else 0
            changes.append(DateChange(
                entity_type=ref.entity_type,
                entity_id=ref.entity_id,
                name=self.get_name(ref),
                field=finish_field_for(ref.entity_type),
                old_value=old_finish.isoformat() if old_finish else None,
                new_value=new_finish.isoformat(),
                shift_days=delta,
                reason=reason,
            ))

        self.starts[key] = new_start
        self.finishes[key] = new_finish
        return changes

    def shift_entity(
        self,
        ref: EntityRef,
        delta_days: int,
        reason: str,
    ) -> List[DateChange]:
        if delta_days == 0:
            return []

        key = ref.key()
        old_start = self.starts.get(key)
        old_finish = self.finishes.get(key)
        new_start, new_finish = shift_dates(old_start, old_finish, delta_days)
        return self.set_dates(ref, new_start, new_finish, reason)

    def shift_with_children(
        self,
        ref: EntityRef,
        delta_days: int,
        reason: str,
    ) -> List[DateChange]:
        changes = self.shift_entity(ref, delta_days, reason)
        if ref.entity_type == 'phase':
            for key in self.starts:
                if not key.startswith('task:') or self.task_phase_id.get(key) != ref.entity_id:
                    continue
                changes.extend(self.shift_entity(EntityRef.from_key(key), delta_days, reason))
        elif ref.entity_type == 'item':
            for key in self.starts:
                if not key.startswith('task:') or self.task_item_id.get(key) != ref.entity_id:
                    continue
                changes.extend(self.shift_entity(EntityRef.from_key(key), delta_days, reason))
        return changes

    def recompute_project_end(self) -> None:
        """Set project finish to max phase finish (if any)."""
        max_finish: Optional[date] = None
        for key, finish in self.finishes.items():
            if key.startswith('phase:') and finish:
                if not max_finish or finish > max_finish:
                    max_finish = finish
        if max_finish:
            proj_key = EntityRef('project', self.project_id).key()
            old = self.finishes.get(proj_key)
            if old != max_finish:
                self.finishes[proj_key] = max_finish

    def project_end(self) -> Optional[date]:
        return self.finishes.get(EntityRef('project', self.project_id).key())

    def collect_all_changes(self) -> List[DateChange]:
        changes: List[DateChange] = []
        for key in self.starts:
            ref = EntityRef.from_key(key)
            i_start = self.initial_starts.get(key)
            i_finish = self.initial_finishes.get(key)
            c_start = self.starts.get(key)
            c_finish = self.finishes.get(key)
            if i_start != c_start and c_start is not None:
                delta = (c_start - i_start).days if i_start else 0
                changes.append(DateChange(
                    entity_type=ref.entity_type,
                    entity_id=ref.entity_id,
                    name=self.get_name(ref),
                    field='start_date',
                    old_value=i_start.isoformat() if i_start else None,
                    new_value=c_start.isoformat(),
                    shift_days=delta,
                    reason='',
                ))
            if i_finish != c_finish and c_finish is not None:
                delta = (c_finish - i_finish).days if i_finish else 0
                changes.append(DateChange(
                    entity_type=ref.entity_type,
                    entity_id=ref.entity_id,
                    name=self.get_name(ref),
                    field=finish_field_for(ref.entity_type),
                    old_value=i_finish.isoformat() if i_finish else None,
                    new_value=c_finish.isoformat(),
                    shift_days=delta,
                    reason='',
                ))
        return changes

    def persist(self) -> None:
        """
        Write current dates to database using bulk_update to avoid N+1 writes.
        Project is saved individually (single row). Phases, Items, and Tasks use
        bulk_update so the entire schedule persist is O(4 queries) instead of
        O(num_phases + num_items + num_tasks + 1).
        """
        from django.utils import timezone
        now = timezone.now()

        # Project (single row — save individually)
        project = Project.objects.get(pk=self.project_id)
        pk = EntityRef('project', self.project_id).key()
        project.start_date = self.starts.get(pk)
        project.planned_end_date = self.finishes.get(pk)
        project.updated_at = now
        project.save(update_fields=['start_date', 'planned_end_date', 'updated_at'])

        # Phases — bulk_update
        phases = list(ProjectPhase.objects.filter(project_id=self.project_id))
        for phase in phases:
            key = EntityRef('phase', phase.id).key()
            phase.start_date = self.starts.get(key)
            phase.planned_end_date = self.finishes.get(key)
            phase.updated_at = now
        if phases:
            ProjectPhase.objects.bulk_update(
                phases, ['start_date', 'planned_end_date', 'updated_at']
            )

        # Items — bulk_update
        items = list(ProjectItem.objects.filter(phase__project_id=self.project_id))
        for item in items:
            key = EntityRef('item', item.id).key()
            item.start_date = self.starts.get(key)
            item.planned_end_date = self.finishes.get(key)
            item.updated_at = now
        if items:
            ProjectItem.objects.bulk_update(
                items, ['start_date', 'planned_end_date', 'updated_at']
            )

        # Tasks — bulk_update (also recompute duration_days)
        tasks = list(ProjectTask.objects.filter(project_id=self.project_id))
        for task in tasks:
            key = EntityRef('task', task.id).key()
            task.start_date = self.starts.get(key)
            task.due_date = self.finishes.get(key)
            task.duration_days = calc_duration(task.start_date, task.due_date)
            task.updated_at = now
        if tasks:
            ProjectTask.objects.bulk_update(
                tasks, ['start_date', 'due_date', 'duration_days', 'updated_at']
            )
