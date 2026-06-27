"""Personnel contribution report — team + workspace assignees (Sprint 8)."""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Dict, List, Optional, Set

from django.utils import timezone

from app.models import Project, ProjectAssignment, ProjectTask, ProjectTaskAssignment, User


ROLE_LABELS = dict(ProjectAssignment.ROLE_CHOICES)


def _to_date(value) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, datetime):
        return value.date()
    return None


def _to_iso(value) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def _task_planned_effort(task: ProjectTask) -> float:
    effort = float(task.planned_effort or 0)
    if effort > 0:
        return effort
    duration = max(int(task.duration_days or 0), 1)
    if task.start_date and task.due_date:
        duration = max((task.due_date - task.start_date).days + 1, 1)
    return float(duration * 8)


def _split_effort(total: float, assignee_count: int) -> float:
    return round(total / max(assignee_count, 1), 2)


@dataclass
class TaskContribution:
    task_id: int
    task_name: str
    phase_id: Optional[int]
    phase_name: str
    item_id: Optional[int]
    item_name: str
    status: str
    progress_percent: int
    weight: int
    start_date: Optional[date]
    due_date: Optional[date]
    completed_date: Optional[date]
    assigned_at: Optional[datetime]
    started_at: Optional[datetime]
    completed_at: Optional[datetime]
    planned_effort_hours: float
    actual_effort_hours: float
    weighted_contribution: float

    def to_dict(self) -> dict:
        return {
            'task_id': self.task_id,
            'task_name': self.task_name,
            'phase_id': self.phase_id,
            'phase_name': self.phase_name,
            'item_id': self.item_id,
            'item_name': self.item_name,
            'status': self.status,
            'progress_percent': self.progress_percent,
            'weight': self.weight,
            'start_date': _to_iso(self.start_date),
            'due_date': _to_iso(self.due_date),
            'completed_date': _to_iso(self.completed_date),
            'assigned_at': _to_iso(self.assigned_at),
            'started_at': _to_iso(self.started_at),
            'completed_at': _to_iso(self.completed_at),
            'planned_effort_hours': self.planned_effort_hours,
            'actual_effort_hours': self.actual_effort_hours,
            'weighted_contribution': self.weighted_contribution,
        }


@dataclass
class PhaseContribution:
    phase_id: Optional[int]
    phase_name: str
    tasks_count: int = 0
    tasks_completed: int = 0
    planned_effort_hours: float = 0.0
    actual_effort_hours: float = 0.0
    participation_from: Optional[date] = None
    participation_to: Optional[date] = None

    def to_dict(self) -> dict:
        return {
            'phase_id': self.phase_id,
            'phase_name': self.phase_name,
            'tasks_count': self.tasks_count,
            'tasks_completed': self.tasks_completed,
            'planned_effort_hours': round(self.planned_effort_hours, 2),
            'actual_effort_hours': round(self.actual_effort_hours, 2),
            'participation_from': _to_iso(self.participation_from),
            'participation_to': _to_iso(self.participation_to),
        }


@dataclass
class ItemContribution:
    item_id: Optional[int]
    item_name: str
    phase_id: Optional[int]
    phase_name: str
    tasks_count: int = 0
    tasks_completed: int = 0
    planned_effort_hours: float = 0.0
    actual_effort_hours: float = 0.0
    participation_from: Optional[date] = None
    participation_to: Optional[date] = None

    def to_dict(self) -> dict:
        return {
            'item_id': self.item_id,
            'item_name': self.item_name,
            'phase_id': self.phase_id,
            'phase_name': self.phase_name,
            'tasks_count': self.tasks_count,
            'tasks_completed': self.tasks_completed,
            'planned_effort_hours': round(self.planned_effort_hours, 2),
            'actual_effort_hours': round(self.actual_effort_hours, 2),
            'participation_from': _to_iso(self.participation_from),
            'participation_to': _to_iso(self.participation_to),
        }


@dataclass
class PersonnelContribution:
    user_id: int
    name: str
    username: str
    project_role: Optional[str]
    project_role_label: str
    role_source: str
    assignment_id: Optional[int]
    assignment_status: Optional[str]
    project_joined_at: Optional[datetime] = None
    participation_from: Optional[date] = None
    participation_to: Optional[date] = None
    tasks_count: int = 0
    tasks_completed: int = 0
    planned_effort_hours: float = 0.0
    actual_effort_hours: float = 0.0
    weighted_contribution: float = 0.0
    tasks: List[TaskContribution] = field(default_factory=list)
    phases: List[PhaseContribution] = field(default_factory=list)
    items: List[ItemContribution] = field(default_factory=list)
    workspace_only: bool = False

    def to_dict(self) -> dict:
        return {
            'user_id': self.user_id,
            'name': self.name,
            'username': self.username,
            'project_role': self.project_role,
            'project_role_label': self.project_role_label,
            'role_source': self.role_source,
            'assignment_id': self.assignment_id,
            'assignment_status': self.assignment_status,
            'project_joined_at': _to_iso(self.project_joined_at),
            'participation_from': _to_iso(self.participation_from),
            'participation_to': _to_iso(self.participation_to),
            'tasks_count': self.tasks_count,
            'tasks_completed': self.tasks_completed,
            'planned_effort_hours': round(self.planned_effort_hours, 2),
            'actual_effort_hours': round(self.actual_effort_hours, 2),
            'weighted_contribution': round(self.weighted_contribution, 2),
            'workspace_only': self.workspace_only,
            'tasks': [t.to_dict() for t in self.tasks],
            'phases': [p.to_dict() for p in self.phases],
            'items': [i.to_dict() for i in self.items],
        }


def _extend_date_range(
    current_from: Optional[date],
    current_to: Optional[date],
    candidate_from: Optional[date],
    candidate_to: Optional[date],
) -> tuple:
    new_from = current_from
    new_to = current_to
    if candidate_from:
        new_from = min(new_from, candidate_from) if new_from else candidate_from
    if candidate_to:
        new_to = max(new_to, candidate_to) if new_to else candidate_to
    return new_from, new_to


def compute_personnel_contribution(project_id: int, *, as_of: Optional[date] = None) -> dict:
    as_of = as_of or date.today()
    project = Project.objects.select_related('project_manager').get(pk=project_id)

    project_assignments = {
        a.user_id: a
        for a in ProjectAssignment.objects.filter(project_id=project_id).select_related('user')
    }

    tasks = list(
        ProjectTask.objects.filter(project_id=project_id)
        .select_related('phase', 'item')
        .prefetch_related('assignments__user')
        .order_by('start_date', 'due_date', 'name')
    )

    user_ids: Set[int] = set(project_assignments.keys())
    for task in tasks:
        for ta in task.assignments.all():
            user_ids.add(ta.user_id)
    if project.project_manager_id:
        user_ids.add(project.project_manager_id)

    users_by_id: Dict[int, User] = {
        u.id: u for u in User.objects.filter(id__in=user_ids)
    }

    personnel: Dict[int, PersonnelContribution] = {}

    def ensure_personnel(user_id: int) -> PersonnelContribution:
        if user_id in personnel:
            return personnel[user_id]
        user = users_by_id.get(user_id)
        if not user:
            return None
        pa = project_assignments.get(user_id)
        role = pa.role if pa else None
        role_source = 'registered'
        workspace_only = False

        if project.project_manager_id == user_id and not pa:
            role = 'manager'
            role_source = 'project_manager'
        elif not pa:
            role = role or 'technician'
            role_source = 'workspace_only'
            workspace_only = True

        entry = PersonnelContribution(
            user_id=user_id,
            name=user.full_name or user.username,
            username=user.username,
            project_role=role,
            project_role_label=ROLE_LABELS.get(role, role or '—'),
            role_source=role_source,
            assignment_id=pa.id if pa else None,
            assignment_status=pa.status if pa else None,
            project_joined_at=pa.assigned_at if pa else None,
            workspace_only=workspace_only,
        )
        personnel[user_id] = entry
        return entry

    for uid in user_ids:
        ensure_personnel(uid)

    phase_acc: Dict[int, Dict[int, PhaseContribution]] = defaultdict(dict)
    item_acc: Dict[int, Dict[int, ItemContribution]] = defaultdict(dict)

    for task in tasks:
        assignments = list(task.assignments.all())
        if not assignments:
            continue
        assignee_count = len(assignments)
        planned_total = _task_planned_effort(task)
        actual_total = float(task.actual_effort or 0)
        planned_share = _split_effort(planned_total, assignee_count)
        actual_share = _split_effort(actual_total, assignee_count) if actual_total > 0 else 0.0
        weight = int(task.weight or 0)
        weighted = round(weight * (task.progress_percent or 0) / 100.0 / assignee_count, 2)

        task_from = _to_date(task.start_date) or _to_date(task.assignments.first().assigned_at if assignments else None)
        task_to = _to_date(task.completed_date) or _to_date(task.due_date) or as_of

        phase_id = task.phase_id
        phase_name = task.phase.name if task.phase else '—'
        item_id = task.item_id
        item_name = task.item.name if task.item else '—'

        for ta in assignments:
            person = ensure_personnel(ta.user_id)
            if not person:
                continue

            tc = TaskContribution(
                task_id=task.id,
                task_name=task.name,
                phase_id=phase_id,
                phase_name=phase_name,
                item_id=item_id,
                item_name=item_name,
                status=task.status,
                progress_percent=task.progress_percent or 0,
                weight=weight,
                start_date=_to_date(task.start_date),
                due_date=_to_date(task.due_date),
                completed_date=_to_date(task.completed_date),
                assigned_at=ta.assigned_at,
                started_at=ta.started_at,
                completed_at=ta.completed_at,
                planned_effort_hours=planned_share,
                actual_effort_hours=actual_share,
                weighted_contribution=weighted,
            )
            person.tasks.append(tc)
            person.tasks_count += 1
            if task.status == 'completed':
                person.tasks_completed += 1
            person.planned_effort_hours += planned_share
            person.actual_effort_hours += actual_share
            person.weighted_contribution += weighted

            p_from = _to_date(ta.assigned_at) or task_from
            p_to = _to_date(ta.completed_at) or _to_date(task.completed_date) or task_to
            person.participation_from, person.participation_to = _extend_date_range(
                person.participation_from, person.participation_to, p_from, p_to,
            )
            if person.project_joined_at is None and ta.assigned_at:
                person.project_joined_at = ta.assigned_at
            elif person.project_joined_at and ta.assigned_at:
                if ta.assigned_at < person.project_joined_at:
                    person.project_joined_at = ta.assigned_at

            phase_key = phase_id or 0
            if phase_key not in phase_acc[ta.user_id]:
                phase_acc[ta.user_id][phase_key] = PhaseContribution(
                    phase_id=phase_id, phase_name=phase_name,
                )
            ph = phase_acc[ta.user_id][phase_key]
            ph.tasks_count += 1
            if task.status == 'completed':
                ph.tasks_completed += 1
            ph.planned_effort_hours += planned_share
            ph.actual_effort_hours += actual_share
            ph.participation_from, ph.participation_to = _extend_date_range(
                ph.participation_from, ph.participation_to, task_from, task_to,
            )

            if item_id:
                if item_id not in item_acc[ta.user_id]:
                    item_acc[ta.user_id][item_id] = ItemContribution(
                        item_id=item_id,
                        item_name=item_name,
                        phase_id=phase_id,
                        phase_name=phase_name,
                    )
                it = item_acc[ta.user_id][item_id]
                it.tasks_count += 1
                if task.status == 'completed':
                    it.tasks_completed += 1
                it.planned_effort_hours += planned_share
                it.actual_effort_hours += actual_share
                it.participation_from, it.participation_to = _extend_date_range(
                    it.participation_from, it.participation_to, task_from, task_to,
                )

    result_list: List[PersonnelContribution] = []
    for person in personnel.values():
        person.phases = sorted(
            phase_acc.get(person.user_id, {}).values(),
            key=lambda p: (p.phase_name or ''),
        )
        person.items = sorted(
            item_acc.get(person.user_id, {}).values(),
            key=lambda i: (i.phase_name or '', i.item_name or ''),
        )
        person.tasks.sort(key=lambda t: (t.phase_name, t.item_name, t.task_name))
        result_list.append(person)

    result_list.sort(key=lambda p: (
        0 if p.project_role == 'manager' else 1,
        p.project_role or 'z',
        p.name,
    ))

    summary_planned = sum(p.planned_effort_hours for p in result_list)
    summary_actual = sum(p.actual_effort_hours for p in result_list)

    return {
        'project_id': project_id,
        'project_code': project.code,
        'project_name': project.name,
        'as_of': as_of.isoformat(),
        'generated_at': timezone.now().isoformat(),
        'summary': {
            'total_personnel': len(result_list),
            'registered_count': sum(1 for p in result_list if not p.workspace_only),
            'workspace_only_count': sum(1 for p in result_list if p.workspace_only),
            'total_planned_effort_hours': round(summary_planned, 2),
            'total_actual_effort_hours': round(summary_actual, 2),
            'total_tasks_assigned': sum(p.tasks_count for p in result_list),
        },
        'personnel': [p.to_dict() for p in result_list],
    }
