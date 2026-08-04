"""Progress Engine adapter — implements unified validate / preview / execute."""
from __future__ import annotations

from app.models import Project
from app.services.engines.base import BaseProjectEngine, EngineValidation
from app.services.progress.config import describe_strategy_order, resolve_strategy_order
from app.services.project_planned_progress import calc_spi, calc_variance
from app.services.project_rollup import RollupResult, recalculate_project


class ProgressEngine(BaseProjectEngine):
    name = 'progress'

    def validate(self, context: dict) -> EngineValidation:
        project_id = context.get('project_id')
        if not project_id:
            return EngineValidation(valid=False, errors=['Missing project_id'])
        if not Project.objects.filter(pk=project_id).exists():
            return EngineValidation(valid=False, errors=['Project not found'])
        return EngineValidation(valid=True)

    def preview(self, context: dict) -> dict:
        """
        Non-destructive preview of current persisted metrics + strategy chain.

        Full simulated rollup without persist is available via execute(); preview
        stays read-only so callers can inspect strategy order before applying.
        """
        project = Project.objects.get(pk=context['project_id'])
        strategy = getattr(project, 'rollup_strategy', None) or 'default'
        overall = int(project.overall_progress or 0)
        planned = int(project.planned_progress or 0)
        return {
            'project_id': project.id,
            'overall_progress': overall,
            'planned_progress': planned,
            'actual_progress': overall,
            'earned_percent': overall,
            'variance_percent': calc_variance(overall, planned),
            'spi': calc_spi(overall, planned),
            'rollup_strategy': strategy,
            'strategy_order': resolve_strategy_order(strategy),
            'strategy_descriptions': describe_strategy_order(strategy),
            'preview': True,
            'message': (
                'Read-only progress snapshot. Call execute() to recalculate '
                '(supports seed_task_id for incremental).'
            ),
        }

    def execute(self, context: dict) -> RollupResult:
        return recalculate_project(
            context['project_id'],
            seed_task_id=context.get('seed_task_id'),
        )
