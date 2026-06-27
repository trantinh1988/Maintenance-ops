"""Django signals for project module — trigger backend rollup on task changes."""
import logging
import threading

from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)

_recalculate_in_progress = set()
_recalculate_timers = {}
_RECALCULATE_DEBOUNCE_SEC = 0.5


@receiver(post_save, sender='app.ProjectTask')
def project_task_post_save(sender, instance, created, **kwargs):
    if getattr(instance, '_skip_recalculate', False):
        return
    if kwargs.get('raw'):
        return
    if instance.project_id:
        _schedule_recalculate(instance.project_id)


@receiver(post_delete, sender='app.ProjectTask')
def project_task_post_delete(sender, instance, **kwargs):
    if getattr(instance, '_skip_recalculate', False):
        return
    if instance.project_id:
        _schedule_recalculate(instance.project_id)


@receiver(post_save, sender='app.ProjectPhase')
def project_phase_post_save(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    if instance.project_id:
        _schedule_recalculate(instance.project_id)


@receiver(post_save, sender='app.ProjectItem')
def project_item_post_save(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    if instance.phase_id:
        from app.models import ProjectPhase
        project_id = ProjectPhase.objects.filter(pk=instance.phase_id).values_list(
            'project_id', flat=True
        ).first()
        if project_id:
            _schedule_recalculate(project_id)


@receiver(post_delete, sender='app.ProjectPhase')
def project_phase_post_delete(sender, instance, **kwargs):
    if instance.project_id:
        _schedule_recalculate(instance.project_id)


@receiver(post_delete, sender='app.ProjectItem')
def project_item_post_delete(sender, instance, **kwargs):
    if not instance.phase_id:
        return
    from app.models import ProjectPhase
    project_id = ProjectPhase.objects.filter(pk=instance.phase_id).values_list(
        'project_id', flat=True
    ).first()
    if project_id:
        _schedule_recalculate(project_id)


def _run_recalculate(project_id: int):
    _recalculate_timers.pop(project_id, None)
    if project_id in _recalculate_in_progress:
        return
    _recalculate_in_progress.add(project_id)
    try:
        from app.models import Project
        from app.services.project_rollup import recalculate_project

        if not Project.objects.filter(pk=project_id).exists():
            return
        recalculate_project(project_id)
    except Project.DoesNotExist:
        return
    except Exception as exc:
        logger.exception('[project signals] recalculate failed project=%s: %s', project_id, exc)
    finally:
        _recalculate_in_progress.discard(project_id)


def _schedule_recalculate(project_id: int):
    existing = _recalculate_timers.get(project_id)
    if existing is not None:
        existing.cancel()

    timer = threading.Timer(_RECALCULATE_DEBOUNCE_SEC, _run_recalculate, args=(project_id,))
    timer.daemon = True
    _recalculate_timers[project_id] = timer
    timer.start()
