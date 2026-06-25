"""Django signals for project module — trigger backend rollup on task changes."""
import logging

from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)

_recalculate_in_progress = set()


@receiver(post_save, sender='app.ProjectTask')
def project_task_post_save(sender, instance, created, **kwargs):
    if getattr(instance, '_skip_recalculate', False):
        return
    if instance.project_id:
        _schedule_recalculate(instance.project_id)


@receiver(post_delete, sender='app.ProjectTask')
def project_task_post_delete(sender, instance, **kwargs):
    if getattr(instance, '_skip_recalculate', False):
        return
    if instance.project_id:
        _schedule_recalculate(instance.project_id)


def _schedule_recalculate(project_id: int):
    if project_id in _recalculate_in_progress:
        return
    _recalculate_in_progress.add(project_id)
    try:
        from app.services.project_rollup import recalculate_project
        recalculate_project(project_id)
    except Exception as exc:
        logger.exception('[project signals] recalculate failed project=%s: %s', project_id, exc)
    finally:
        _recalculate_in_progress.discard(project_id)
