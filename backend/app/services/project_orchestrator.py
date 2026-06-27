"""Project Orchestrator — coordinates Schedule + Progress + Audit (no cross-engine imports)."""
from __future__ import annotations

from typing import Optional

from django.db import transaction

from app.models import Project, User
from app.services.project_rollup import RollupResult, recalculate_project
from app.services.schedule.schedule_engine import ManualScheduleModeError, ScheduleEngine, ScheduleResult
from app.services.schedule.schedule_log import write_schedule_log


@transaction.atomic
def preview_schedule_change(
    project_id: int,
    trigger: dict,
    user: Optional[User] = None,
) -> dict:
    """
    Preview auto schedule shift + write audit log (committed=false).
    Does NOT recalculate progress.
    """
    try:
        result = ScheduleEngine.preview(project_id, trigger)
    except ManualScheduleModeError as exc:
        return {
            'error': 'manual_mode',
            'message': str(exc),
        }

    log = write_schedule_log(
        project_id,
        action='preview',
        triggered_by=user,
        trigger=trigger,
        result=result,
        committed=False,
    )

    payload = result.to_dict()
    payload['log_id'] = log.id
    return payload


@transaction.atomic
def apply_schedule_change(
    project_id: int,
    trigger: dict,
    user: Optional[User] = None,
) -> dict:
    """
    Apply schedule changes, audit log, then recalculate progress (separate engine).
    """
    try:
        schedule_result = ScheduleEngine.apply(project_id, trigger)
    except ManualScheduleModeError as exc:
        return {
            'error': 'manual_mode',
            'message': str(exc),
        }

    log = write_schedule_log(
        project_id,
        action='apply',
        triggered_by=user,
        trigger=trigger,
        result=schedule_result,
        committed=True,
    )

    rollup: RollupResult = recalculate_project(project_id)

    return {
        **schedule_result.to_dict(),
        'committed': True,
        'log_id': log.id,
        'rollup': {
            'overall_progress': rollup.overall_progress,
            'planned_progress': rollup.planned_progress,
            'variance_percent': rollup.variance_percent,
            'spi': rollup.spi,
        },
    }


def get_project_schedule_mode(project_id: int) -> str:
    return Project.objects.values_list('schedule_mode', flat=True).get(pk=project_id)
