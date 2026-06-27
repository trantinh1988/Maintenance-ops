"""Schedule audit log writer."""
from __future__ import annotations

from typing import Optional

from app.models import ProjectScheduleLog, User
from app.services.schedule.schedule_engine import ImpactSummary, ScheduleResult


def write_schedule_log(
    project_id: int,
    *,
    action: str,
    triggered_by: Optional[User],
    trigger: dict,
    result: ScheduleResult,
    committed: bool,
) -> ProjectScheduleLog:
    return ProjectScheduleLog.objects.create(
        project_id=project_id,
        triggered_by=triggered_by,
        action=action,
        trigger_entity_type=trigger.get('entity_type', ''),
        trigger_entity_id=trigger.get('entity_id'),
        trigger_field=trigger.get('field', ''),
        changes_json=result.changes,
        impact_summary_json=result.impact_summary.to_dict()
        if isinstance(result.impact_summary, ImpactSummary)
        else result.impact_summary,
        committed=committed,
    )
