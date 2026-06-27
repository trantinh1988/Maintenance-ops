"""Sync ProjectTaskAssignment timestamps from task status (Sprint 8)."""
from __future__ import annotations

from django.utils import timezone

from app.models import ProjectTask, ProjectTaskAssignment


def sync_task_assignment_timestamps(task: ProjectTask, *, old_status: str | None = None) -> None:
    """
    Update started_at / completed_at on all assignees when task status changes.
    """
    status = task.status
    now = timezone.now()
    assignments = ProjectTaskAssignment.objects.filter(task_id=task.id)

    if status == 'in_progress':
        assignments.filter(started_at__isnull=True).update(started_at=now, status='in_progress')
    elif status == 'completed':
        assignments.filter(started_at__isnull=True).update(started_at=now)
        assignments.filter(completed_at__isnull=True).update(completed_at=now, status='completed')
    elif old_status == 'completed' and status != 'completed':
        assignments.update(completed_at=None, status='assigned')
