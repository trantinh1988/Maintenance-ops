"""Earned Value Management (EVM) — PV, EV, AC, SPI, CPI (Sprint 7)."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import List, Optional

from app.models import Project, ProjectTask
from app.services.project_schema import apply_project_task_schema_hints


def _dec(value) -> Decimal:
    if value is None:
        return Decimal('0')
    return Decimal(str(value))


def _leaf_tasks(project_id: int) -> List[ProjectTask]:
    """Leaf tasks only — subtasks with parent excluded from double-count."""
    return list(
        apply_project_task_schema_hints(
            ProjectTask.objects.filter(project_id=project_id, parent_task_id__isnull=True)
        )
    )


def compute_bac(project: Project, tasks: Optional[List[ProjectTask]] = None) -> Decimal:
    if project.budget_at_completion and project.budget_at_completion > 0:
        return _dec(project.budget_at_completion)
    tasks = tasks if tasks is not None else _leaf_tasks(project.id)
    total = sum(_dec(t.planned_effort) for t in tasks if t.planned_effort)
    if total > 0:
        return total
    total_duration = sum(max(int(t.duration_days or 0), 0) for t in tasks)
    return Decimal(total_duration) if total_duration > 0 else Decimal('0')


def _task_bac_weight(task: ProjectTask, bac: Decimal, leaf_count: int) -> Decimal:
    if task.planned_effort and task.planned_effort > 0:
        return _dec(task.planned_effort)
    duration = max(int(task.duration_days or 0), 0)
    if duration > 0:
        return Decimal(duration)
    if bac > 0 and leaf_count > 0:
        return bac / Decimal(leaf_count)
    return Decimal('1')


def _task_ac(task: ProjectTask) -> Decimal:
    if task.actual_effort is not None and task.actual_effort >= 0:
        return _dec(task.actual_effort)
    if task.planned_effort and task.progress_percent:
        return _dec(task.planned_effort) * Decimal(task.progress_percent) / Decimal('100')
    return Decimal('0')


@dataclass
class EarnedValueMetrics:
    project_id: int
    as_of: str
    bac: float
    pv: float
    ev: float
    ac: float
    schedule_spi: Optional[float]
    evm_spi: Optional[float]
    cpi: Optional[float]
    sv: float
    cv: float
    overall_progress: int
    planned_progress: int
    unit: str = 'hours'

    def to_dict(self) -> dict:
        return {
            'project_id': self.project_id,
            'as_of': self.as_of,
            'bac': self.bac,
            'pv': self.pv,
            'ev': self.ev,
            'ac': self.ac,
            'schedule_spi': self.schedule_spi,
            'evm_spi': self.evm_spi,
            'cpi': self.cpi,
            'sv': self.sv,
            'cv': self.cv,
            'overall_progress': self.overall_progress,
            'planned_progress': self.planned_progress,
            'unit': self.unit,
        }


def compute_earned_value(project_id: int, as_of: Optional[date] = None) -> EarnedValueMetrics:
    as_of = as_of or date.today()
    project = Project.objects.get(pk=project_id)
    tasks = _leaf_tasks(project_id)
    bac = compute_bac(project, tasks)

    from app.services.project_planned_progress import calc_planned_progress, calc_spi

    pv = Decimal('0')
    ev = Decimal('0')
    ac = Decimal('0')

    if bac > 0 and tasks:
        leaf_count = len(tasks)
        for task in tasks:
            weight = _task_bac_weight(task, bac, leaf_count)
            # Prefer schedule-derived planned % at as_of; fall back to stored field
            if task.start_date and task.due_date:
                planned_pct = calc_planned_progress(task.start_date, task.due_date, as_of)
            else:
                planned_pct = int(task.planned_progress or 0)
            pv += weight * Decimal(planned_pct) / Decimal('100')
            ev += weight * Decimal(task.progress_percent or 0) / Decimal('100')
            ac += _task_ac(task)
    elif bac > 0:
        if project.start_date and project.planned_end_date:
            planned_pct = calc_planned_progress(project.start_date, project.planned_end_date, as_of)
        else:
            planned_pct = int(project.planned_progress or 0)
        pv = bac * Decimal(planned_pct) / Decimal('100')
        ev = bac * Decimal(project.overall_progress or 0) / Decimal('100')
        ac = ev
    else:
        schedule_spi = calc_spi(project.overall_progress, project.planned_progress)
        return EarnedValueMetrics(
            project_id=project_id,
            as_of=as_of.isoformat(),
            bac=0.0,
            pv=0.0,
            ev=0.0,
            ac=0.0,
            schedule_spi=schedule_spi,
            evm_spi=None,
            cpi=None,
            sv=0.0,
            cv=0.0,
            overall_progress=project.overall_progress,
            planned_progress=project.planned_progress,
        )

    # Prefer schedule-derived planned % for SPI when project dates exist
    if project.start_date and project.planned_end_date:
        project_planned = calc_planned_progress(
            project.start_date, project.planned_end_date, as_of,
        )
    else:
        project_planned = project.planned_progress
    schedule_spi = calc_spi(project.overall_progress, project_planned)
    evm_spi = round(float(ev / pv), 2) if pv > 0 else None
    cpi = round(float(ev / ac), 2) if ac > 0 else None

    return EarnedValueMetrics(
        project_id=project_id,
        as_of=as_of.isoformat(),
        bac=round(float(bac), 2),
        pv=round(float(pv), 2),
        ev=round(float(ev), 2),
        ac=round(float(ac), 2),
        schedule_spi=schedule_spi,
        evm_spi=evm_spi,
        cpi=cpi,
        sv=round(float(ev - pv), 2),
        cv=round(float(ev - ac), 2),
        overall_progress=project.overall_progress,
        planned_progress=project.planned_progress,
    )
