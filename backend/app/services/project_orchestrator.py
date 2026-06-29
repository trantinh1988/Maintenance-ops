"""Project Orchestrator — coordinates Schedule + Progress + Audit in one transaction."""
from __future__ import annotations

import logging
from typing import Optional

from django.db import transaction

logger = logging.getLogger(__name__)

from app.models import Project, User
from app.services.engines.registry import get_engine
from app.services.project_concurrency import (
    ProjectVersionConflictError,
    assert_project_version,
    bump_project_version,
)
from app.services.project_dashboard_sync import build_dashboard_snapshot
from app.services.project_events import ProjectUpdatedEvent, dispatch_project_updated
from app.services.project_recalc_executor import RecalculateExecutor
from app.services.schedule.schedule_engine import ManualScheduleModeError
from app.services.schedule.schedule_log import write_schedule_log


def _parse_expected_version(data: dict) -> Optional[int]:
    raw = data.get('project_version')
    if raw is None:
        raw = data.get('expected_version')
    if raw is None:
        return None
    return int(raw)


@transaction.atomic
def preview_schedule_change(
    project_id: int,
    trigger: dict,
    user: Optional[User] = None,
    expected_version: Optional[int] = None,
) -> dict:
    """
    Preview auto schedule shift + audit log (committed=false).
    Does NOT recalculate progress.
    """
    project = Project.objects.select_for_update().get(pk=project_id)
    assert_project_version(project, expected_version)

    schedule_engine = get_engine('schedule')
    ctx = {'project_id': project_id, 'trigger': trigger}
    validation = schedule_engine.validate(ctx)
    if not validation.valid:
        if any('Lịch thủ công' in e for e in validation.errors):
            return {'error': 'manual_mode', 'message': validation.errors[0]}
        return {'error': 'validation', 'validation': validation.to_dict()}

    try:
        result = schedule_engine.preview(ctx)
    except ManualScheduleModeError as exc:
        return {'error': 'manual_mode', 'message': str(exc)}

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
    payload['project_version'] = project.version
    return payload


@transaction.atomic
def apply_schedule_change(
    project_id: int,
    trigger: dict,
    user: Optional[User] = None,
    expected_version: Optional[int] = None,
) -> dict:
    """
    Atomic pipeline (single DB transaction — rollback all on any failure):

    1. Schedule Apply (execute)
    2. Progress Recalculate (sync — always in transaction for consistency)
    3. Dashboard snapshot (derived from persisted state)
    4. Schedule Log (committed=true)
    5. Version bump
    6. ProjectUpdated event (on_commit)
    """
    project = Project.objects.select_for_update().get(pk=project_id)
    assert_project_version(project, expected_version)

    schedule_engine = get_engine('schedule')
    ctx = {'project_id': project_id, 'trigger': trigger}
    validation = schedule_engine.validate(ctx)
    if not validation.valid:
        if any('Lịch thủ công' in e for e in validation.errors):
            return {'error': 'manual_mode', 'message': validation.errors[0]}
        return {'error': 'validation', 'validation': validation.to_dict()}

    try:
        schedule_result = schedule_engine.execute(ctx)
    except ManualScheduleModeError as exc:
        return {'error': 'manual_mode', 'message': str(exc)}

    recalc_exec = RecalculateExecutor.execute_for_apply(project_id)
    rollup = recalc_exec.result
    if rollup is None:
        raise RuntimeError('Progress recalculate did not return a result')

    # Auto-refresh CPM after schedule apply so is_critical flags stay current.
    # Only when schedule_mode='auto' since manual mode users control CPM explicitly.
    project_obj = Project.objects.get(pk=project_id)
    if getattr(project_obj, 'schedule_mode', None) == 'auto':
        try:
            from app.services.project_critical_path import recalculate_and_persist_critical_path
            recalculate_and_persist_critical_path(project_id)
        except Exception:
            logger.warning('[orchestrator] CPM recalculate failed for project=%s', project_id)

    dashboard = build_dashboard_snapshot(project_id)

    log = write_schedule_log(
        project_id,
        action='apply',
        triggered_by=user,
        trigger=trigger,
        result=schedule_result,
        committed=True,
    )

    new_version = bump_project_version(project_id)
    dashboard['version'] = new_version

    recalc_plan = RecalculateExecutor.plan(project_id)
    payload = {
        **schedule_result.to_dict(),
        'committed': True,
        'log_id': log.id,
        'project_version': new_version,
        'rollup': {
            'overall_progress': rollup.overall_progress,
            'planned_progress': rollup.planned_progress,
            'variance_percent': rollup.variance_percent,
            'spi': rollup.spi,
        },
        'dashboard': dashboard,
        'recalculate': recalc_exec.to_dict(),
        'async_recommended': recalc_plan.mode == 'async',
    }

    event = ProjectUpdatedEvent(
        project_id=project_id,
        version=new_version,
        source='schedule_apply',
        user_id=user.id if user else None,
        schedule_changes_count=schedule_result.affected_count,
        rollup=payload['rollup'],
        dashboard=dashboard,
    )
    transaction.on_commit(lambda: dispatch_project_updated(event))

    return payload


def get_project_schedule_mode(project_id: int) -> str:
    return Project.objects.values_list('schedule_mode', flat=True).get(pk=project_id)
