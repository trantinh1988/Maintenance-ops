"""Baseline Engine — snapshot / activate (Sprint 6)."""
from __future__ import annotations

from app.models import Project, ProjectItem, ProjectPhase, ProjectTask
from app.services.engines.base import BaseProjectEngine, EngineValidation
from app.services.project_baseline import activate_baseline, create_baseline


class BaselineEngine(BaseProjectEngine):
    name = 'baseline'

    def validate(self, context: dict) -> EngineValidation:
        errors = []
        action = context.get('action', 'create')
        if not context.get('project_id'):
            errors.append('Missing project_id')
        if action == 'create' and not (context.get('name') or '').strip():
            errors.append('Missing name for baseline create')
        if action == 'activate' and not context.get('baseline_id'):
            errors.append('Missing baseline_id for activate')
        return EngineValidation(valid=not errors, errors=errors)

    def preview(self, context: dict) -> dict:
        project_id = context['project_id']
        project = Project.objects.only('id', 'code').get(pk=project_id)
        phase_count = ProjectPhase.objects.filter(project_id=project_id).count()
        item_count = ProjectItem.objects.filter(phase__project_id=project_id).count()
        task_count = ProjectTask.objects.filter(project_id=project_id).count()
        return {
            'preview': True,
            'project_id': project_id,
            'project_code': project.code,
            'entity_count': 1 + phase_count + item_count + task_count,
        }

    def execute(self, context: dict) -> dict:
        project_id = context['project_id']
        action = context.get('action', 'create')
        user = context.get('user')

        if action == 'activate':
            baseline = activate_baseline(project_id, int(context['baseline_id']))
            return {
                'action': 'activate',
                'baseline_id': baseline.id,
                'name': baseline.name,
            }

        baseline = create_baseline(
            project_id,
            context.get('name', ''),
            description=context.get('description', ''),
            user=user,
            set_active=context.get('set_active', True),
        )
        return {
            'action': 'create',
            'baseline_id': baseline.id,
            'name': baseline.name,
            'item_count': baseline.items.count(),
        }
