"""Schedule Engine adapter — implements unified validate / preview / execute."""
from __future__ import annotations

from app.services.engines.base import BaseProjectEngine, EngineValidation
from app.services.schedule.schedule_engine import ManualScheduleModeError, ScheduleEngine, ScheduleResult


class ScheduleEngineAdapter(BaseProjectEngine):
    name = 'schedule'

    def validate(self, context: dict) -> EngineValidation:
        project_id = context['project_id']
        trigger = context.get('trigger') or {}
        errors = []
        warnings = []

        for key in ('entity_type', 'entity_id', 'field', 'new_value'):
            if key not in trigger:
                errors.append(f'Missing trigger.{key}')

        if errors:
            return EngineValidation(valid=False, errors=errors)

        try:
            ScheduleEngine.validate_trigger(project_id, trigger)
        except ManualScheduleModeError as exc:
            errors.append(str(exc))
        except ValueError as exc:
            errors.append(str(exc))

        return EngineValidation(valid=not errors, errors=errors, warnings=warnings)

    def preview(self, context: dict) -> ScheduleResult:
        return ScheduleEngine.preview(context['project_id'], context['trigger'])

    def execute(self, context: dict) -> ScheduleResult:
        return ScheduleEngine.execute(context['project_id'], context['trigger'])
