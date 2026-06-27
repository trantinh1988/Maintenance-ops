"""Dashboard metrics derived from persisted project state (same transaction as rollup)."""
from __future__ import annotations

from datetime import date

from app.models import Project, ProjectItem, ProjectPhase
from app.services.project_planned_progress import schedule_metrics


def build_dashboard_snapshot(project_id: int) -> dict:
    """
    Compute dashboard stats from DB — no separate cache table.
    Called inside orchestrator transaction after progress recalculate.
    """
    project = Project.objects.get(pk=project_id)
    phases = ProjectPhase.objects.filter(project_id=project_id)
    items = ProjectItem.objects.filter(phase__project_id=project_id)
    tasks = project.tasks.all()
    schedule = schedule_metrics(project.overall_progress, project.planned_progress)

    stats = {
        'overall_progress': project.overall_progress,
        'planned_progress': project.planned_progress,
        'variance_percent': schedule['variance_percent'],
        'spi': schedule['spi'],
        'schedule_status': schedule['schedule_status'],
        'phases_total': phases.count(),
        'phases_completed': phases.filter(status='completed').count(),
        'items_total': items.count(),
        'items_completed': items.filter(status='completed').count(),
        'tasks_total': tasks.count(),
        'tasks_completed': tasks.filter(status='completed').count(),
        'tasks_in_progress': tasks.filter(status='in_progress').count(),
        'tasks_overdue': tasks.filter(status='overdue').count(),
        'days_remaining': None,
    }

    if project.planned_end_date:
        delta = (project.planned_end_date - date.today()).days
        stats['days_remaining'] = delta if delta > 0 else 0

    return {
        'project_id': project_id,
        'version': project.version,
        'stats': stats,
    }
