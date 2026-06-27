"""Progress Engine adapter — implements unified validate / preview / execute."""
from __future__ import annotations

from app.models import Project
from app.services.engines.base import BaseProjectEngine, EngineValidation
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
        project = Project.objects.get(pk=context['project_id'])
        return {
            'project_id': project.id,
            'overall_progress': project.overall_progress,
            'planned_progress': project.planned_progress,
            'preview': True,
            'message': 'Progress recalculate preview — metrics after execute may differ',
        }

    def execute(self, context: dict) -> RollupResult:
        return recalculate_project(context['project_id'])
