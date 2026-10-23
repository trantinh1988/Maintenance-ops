"""Personnel contribution report — team + workspace assignees (Sprint 8)."""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Dict, List, Optional, Set

from django.utils import timezone

from app.models import (
    Project,
    ProjectAssignment,
    ProjectTask,
    ProjectTaskAssignment,
    ProjectTaskDailyStaffing,
    User,
)
from app.services.project_planned_progress import calc_duration_days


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


def _task_planned_days(task: ProjectTask) -> int:
    """Số ngày kế hoạch — khớp cột Số ngày trên Workspace (tính từ ngày, không dùng cache cũ)."""
    if task.start_date and task.due_date:
        from_dates = calc_duration_days(task.start_date, task.due_date)
        if from_dates:
            return from_dates
    duration = int(task.duration_days or 0)
    if duration > 0:
        return duration
    return 1


def _task_actual_days(task: ProjectTask) -> int:
    """Số ngày thực tế — từ ngày bắt đầu đến ngày hoàn thành (chỉ khi task đã xong)."""
    if task.status != 'completed':
        return 0
    if task.start_date and task.completed_date:
        return calc_duration_days(task.start_date, task.completed_date) or 0
    if task.start_date and task.due_date:
        return calc_duration_days(task.start_date, task.due_date) or 0
    duration = int(task.duration_days or 0)
    return duration if duration > 0 else 0


def _task_end_date(task: ProjectTask) -> Optional[date]:
    """Ngày kết thúc CV: ưu tiên completed_date, không có thì due_date."""
    return _to_date(task.completed_date) or _to_date(task.due_date)


def _project_work_span_days(tasks: List[ProjectTask]) -> int:
    """Ngày HT dự án = khoảng lịch từ ngày bắt đầu sớm nhất → ngày kết thúc muộn nhất."""
    starts: List[date] = []
    ends: List[date] = []
    for task in tasks:
        start = _to_date(task.start_date)
        end = _task_end_date(task)
        if start:
            starts.append(start)
        if end:
            ends.append(end)
    if not starts or not ends:
        return 0
    return calc_duration_days(min(starts), max(ends)) or 0


def _split_days(total_days: int, assignee_count: int, assignee_index: int) -> int:
    """Chia số ngày nguyên cho nhiều người — phần dư +1 cho người đầu danh sách."""
    count = max(assignee_count, 1)
    total = max(int(total_days), 0)
    base = total // count
    remainder = total % count
    return base + (1 if assignee_index < remainder else 0)


def _load_staffing_index(project_id: int) -> Dict[int, List[ProjectTaskDailyStaffing]]:
    index: Dict[int, List[ProjectTaskDailyStaffing]] = defaultdict(list)
    rows = ProjectTaskDailyStaffing.objects.filter(task__project_id=project_id).order_by(
        'work_date', 'user_id',
    )
    for row in rows:
        index[row.task_id].append(row)
    return index


def _user_work_dates(task_id: int, user_id: int, staffing_index: dict) -> List[date]:
    rows = staffing_index.get(task_id, [])
    return sorted({r.work_date for r in rows if r.user_id == user_id})


def _user_planned_days(
    task_id: int,
    user_id: int,
    staffing_index: dict,
    planned_total: int,
    assignee_count: int,
    assignee_index: int,
):
    from app.services.shift_day_weight import weight_from_shift

    rows = [r for r in staffing_index.get(task_id, []) if r.user_id == user_id]
    if rows:
        return round(sum(weight_from_shift(getattr(r, 'shift', None)) for r in rows), 2)
    return _split_days(planned_total, assignee_count, assignee_index)


def _user_actual_days(
    task: ProjectTask,
    user_id: int,
    staffing_index: dict,
    actual_total: int,
    assignee_count: int,
    assignee_index: int,
):
    from app.services.shift_day_weight import weight_from_shift

    rows = [r for r in staffing_index.get(task.id, []) if r.user_id == user_id]
    if rows:
        if task.status != 'completed':
            return 0
        completed = _to_date(task.completed_date)
        if completed:
            return round(
                sum(
                    weight_from_shift(getattr(r, 'shift', None))
                    for r in rows
                    if r.work_date <= completed
                ),
                2,
            )
        return round(sum(weight_from_shift(getattr(r, 'shift', None)) for r in rows), 2)
    if actual_total <= 0:
        return 0
    return _split_days(actual_total, assignee_count, assignee_index)


def _task_person_days(task_id: int, staffing_index: dict):
    from app.services.shift_day_weight import weight_from_shift

    rows = staffing_index.get(task_id, [])
    return round(sum(weight_from_shift(getattr(r, 'shift', None)) for r in rows), 2)


def _weighted_contribution(
    weight: int,
    progress: int,
    user_days: int,
    task_person_days: int,
    assignee_count: int,
) -> float:
    progress = progress or 0
    if task_person_days > 0:
        return round(weight * progress / 100.0 * user_days / task_person_days)
    count = max(assignee_count, 1)
    return round(weight * progress / 100.0 / count)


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
    planned_days: int
    actual_days: int
    weighted_contribution: float
    work_dates: List[date] = field(default_factory=list)
    staffing_source: str = 'assignment'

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
            'planned_days': self.planned_days,
            'actual_days': self.actual_days,
            'weighted_contribution': self.weighted_contribution,
            'work_dates': [_to_iso(d) for d in self.work_dates],
            'staffing_source': self.staffing_source,
        }


@dataclass
class PhaseContribution:
    phase_id: Optional[int]
    phase_name: str
    tasks_count: int = 0
    tasks_completed: int = 0
    planned_days: int = 0
    actual_days: int = 0
    participation_from: Optional[date] = None
    participation_to: Optional[date] = None

    def to_dict(self) -> dict:
        return {
            'phase_id': self.phase_id,
            'phase_name': self.phase_name,
            'tasks_count': self.tasks_count,
            'tasks_completed': self.tasks_completed,
            'planned_days': self.planned_days,
            'actual_days': self.actual_days,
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
    planned_days: int = 0
    actual_days: int = 0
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
            'planned_days': self.planned_days,
            'actual_days': self.actual_days,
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
    planned_days: int = 0
    actual_days: int = 0
    person_days: int = 0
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
            'planned_days': self.planned_days,
            'actual_days': self.actual_days,
            'person_days': self.person_days,
            'weighted_contribution': round(self.weighted_contribution),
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


def _person_participation_days(person: 'PersonnelContribution') -> int:
    """Số ngày tham gia dùng cho %: ưu tiên ngày công → khoảng Tham gia từ/đến → ngày làm CV."""
    if person.person_days > 0:
        return person.person_days
    if person.participation_from and person.participation_to:
        return calc_duration_days(person.participation_from, person.participation_to) or 0
    return max(int(person.actual_days or 0), 0)


def _apply_participation_percent(
    personnel: List['PersonnelContribution'],
    project_ht_days: int,
) -> None:
    """% Tham Gia = (ngày tham gia NS / Ngày HT dự án) × 100, tối đa 100."""
    for person in personnel:
        if project_ht_days <= 0 or person.tasks_count <= 0:
            person.weighted_contribution = 0
            continue
        days = _person_participation_days(person)
        if days <= 0:
            person.weighted_contribution = 0
        else:
            person.weighted_contribution = min(100, round(100 * days / project_ht_days))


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
    staffing_index = _load_staffing_index(project_id)

    user_ids: Set[int] = set(project_assignments.keys())
    for task in tasks:
        for ta in task.assignments.all():
            user_ids.add(ta.user_id)
        for row in staffing_index.get(task.id, []):
            user_ids.add(row.user_id)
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
            participation_from=None,
            participation_to=None,
            workspace_only=workspace_only,
        )
        personnel[user_id] = entry
        return entry

    for uid in user_ids:
        ensure_personnel(uid)

    phase_acc: Dict[int, Dict[int, PhaseContribution]] = defaultdict(dict)
    item_acc: Dict[int, Dict[int, ItemContribution]] = defaultdict(dict)
    total_assigned_tasks = 0
    assigned_tasks: List[ProjectTask] = []

    for task in tasks:
        assignments = list(task.assignments.all())
        staffing_rows = staffing_index.get(task.id, [])
        if not assignments and not staffing_rows:
            continue

        assignment_by_user = {a.user_id: a for a in assignments}
        participant_ids = sorted(set(assignment_by_user.keys()) | {r.user_id for r in staffing_rows})
        if not participant_ids:
            continue

        assigned_tasks.append(task)
        total_assigned_tasks += 1
        assignee_count = len(participant_ids)
        planned_total = _task_planned_days(task)
        actual_total = _task_actual_days(task)
        weight = int(task.weight or 0)
        task_person_days = _task_person_days(task.id, staffing_index)
        has_daily = task_person_days > 0

        phase_id = task.phase_id
        phase_name = task.phase.name if task.phase else '—'
        item_id = task.item_id
        item_name = task.item.name if task.item else '—'

        for assignee_index, user_id in enumerate(participant_ids):
            ta = assignment_by_user.get(user_id)
            person = ensure_personnel(user_id)
            if not person:
                continue

            work_dates = _user_work_dates(task.id, user_id, staffing_index)
            planned_share = _user_planned_days(
                task.id, user_id, staffing_index,
                planned_total, assignee_count, assignee_index,
            )
            actual_share = _user_actual_days(
                task, user_id, staffing_index,
                actual_total, assignee_count, assignee_index,
            )
            weighted_base = _weighted_contribution(
                weight,
                task.progress_percent or 0,
                planned_share,
                task_person_days,
                assignee_count,
            )

            if work_dates:
                task_from, task_to = work_dates[0], work_dates[-1]
            else:
                task_from = _to_date(task.start_date) or _to_date(
                    ta.assigned_at if ta else None
                )
                task_to = _to_date(task.completed_date) or _to_date(task.due_date) or as_of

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
                assigned_at=ta.assigned_at if ta else None,
                started_at=ta.started_at if ta else None,
                completed_at=ta.completed_at if ta else None,
                planned_days=planned_share,
                actual_days=actual_share,
                weighted_contribution=weighted_base,
                work_dates=work_dates,
                staffing_source='daily' if has_daily else 'assignment',
            )
            person.tasks.append(tc)
            person.tasks_count += 1
            if task.status == 'completed':
                person.tasks_completed += 1
            person.planned_days += planned_share
            person.actual_days += actual_share
            person.weighted_contribution += weighted_base

            person.participation_from, person.participation_to = _extend_date_range(
                person.participation_from, person.participation_to, task_from, task_to,
            )
            if ta:
                if person.project_joined_at is None and ta.assigned_at:
                    person.project_joined_at = ta.assigned_at
                elif person.project_joined_at and ta.assigned_at and ta.assigned_at < person.project_joined_at:
                    person.project_joined_at = ta.assigned_at

            phase_key = phase_id or 0
            if phase_key not in phase_acc[user_id]:
                phase_acc[user_id][phase_key] = PhaseContribution(
                    phase_id=phase_id, phase_name=phase_name,
                )
            ph = phase_acc[user_id][phase_key]
            ph.tasks_count += 1
            if task.status == 'completed':
                ph.tasks_completed += 1
            ph.planned_days += planned_share
            ph.actual_days += actual_share
            ph.participation_from, ph.participation_to = _extend_date_range(
                ph.participation_from, ph.participation_to, task_from, task_to,
            )

            if item_id:
                if item_id not in item_acc[user_id]:
                    item_acc[user_id][item_id] = ItemContribution(
                        item_id=item_id,
                        item_name=item_name,
                        phase_id=phase_id,
                        phase_name=phase_name,
                    )
                it = item_acc[user_id][item_id]
                it.tasks_count += 1
                if task.status == 'completed':
                    it.tasks_completed += 1
                it.planned_days += planned_share
                it.actual_days += actual_share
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

        # Tổng ngày công theo ca (F=1, S/C=0.5) — chỉ task có lưới phân công theo ngày.
        # Task không có lưới thì % tham gia lấy theo khoảng Tham gia từ/đến (_person_participation_days).
        person.person_days = round(
            sum(float(t.planned_days or 0) for t in person.tasks if t.staffing_source == 'daily'),
            2,
        )

        if not person.workspace_only and person.tasks_count <= 0:
            pa = project_assignments.get(person.user_id)
            if pa:
                if pa.participation_from is not None:
                    person.participation_from = pa.participation_from
                elif pa.assigned_at:
                    person.participation_from = pa.assigned_at.date()
                if pa.participation_to is not None:
                    person.participation_to = pa.participation_to

        result_list.append(person)

    summary_planned = calc_duration_days(project.start_date, project.planned_end_date) or 0
    if not summary_planned and assigned_tasks:
        summary_planned = sum(_task_planned_days(t) for t in assigned_tasks)
    summary_actual = _project_work_span_days(assigned_tasks)

    _apply_participation_percent(result_list, summary_actual)

    result_list.sort(key=lambda p: (
        0 if p.project_role == 'manager' else 1,
        p.project_role or 'z',
        p.name,
    ))

    from app.services.project_task_daily_staffing import build_project_staffing_plan
    resource = build_project_staffing_plan(project_id)
    resource_summary = resource.get('summary') or {}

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
            'total_planned_days': summary_planned,
            'total_actual_days': summary_actual,
            'total_tasks_assigned': total_assigned_tasks,
            'total_person_days': resource_summary.get('total_person_days') or 0,
            'tasks_with_daily_staffing': resource_summary.get('tasks_with_daily_staffing') or 0,
            'peak_headcount': resource_summary.get('peak_headcount'),
            'peak_date': resource_summary.get('peak_date'),
        },
        'personnel': [p.to_dict() for p in result_list],
    }
