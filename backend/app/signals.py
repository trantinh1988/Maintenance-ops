"""
Django signals for project module — trigger backend rollup on task/phase/item changes.

Recalculate strategy:
- Uses transaction.on_commit() so rollup always runs AFTER the saving transaction
  commits, never on in-flight state. This prevents reading partial writes.
- bulk_update inside recalculate_project() does NOT fire post_save signals,
  so there is no recursive loop.
- Multi-worker note: with multiple Gunicorn/uWSGI workers each worker handles its
  own on_commit callbacks independently. For fully cross-process deduplication,
  upgrade to Celery task: `recalculate_project.apply_async(args=[project_id],
  task_id=f'recalc-{project_id}', countdown=1)` with `CELERY_TASK_ACKS_LATE=True`.
"""
import logging

from django.db import transaction
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)


def _bump_dashboard_schedule():
    try:
        from app.services.dashboard_schedule_cache import bump_dashboard_schedule_cache_version

        bump_dashboard_schedule_cache_version()
    except Exception:
        logger.debug('[dashboard schedule] cache bump skipped', exc_info=True)


def _schedule_dashboard_schedule_bump():
    transaction.on_commit(_bump_dashboard_schedule)


def _run_recalculate(project_id: int) -> None:
    """Execute project rollup — called via on_commit after DB transaction commits."""
    try:
        from app.models import Project
        from app.services.project_rollup import recalculate_project

        if not Project.objects.filter(pk=project_id).exists():
            return
        recalculate_project(project_id)
    except Exception as exc:
        logger.exception('[project signals] recalculate failed project=%s: %s', project_id, exc)


def _schedule_recalculate(project_id: int) -> None:
    """Register a post-commit recalculate for project_id (idempotent per transaction)."""
    transaction.on_commit(lambda: _run_recalculate(project_id))


@receiver(post_save, sender='app.ProjectTask')
def project_task_post_save(sender, instance, created, **kwargs):
    if getattr(instance, '_skip_recalculate', False):
        return
    if kwargs.get('raw'):
        return
    try:
        with transaction.atomic():
            from app.services.project_task_daily_staffing import prune_task_daily_staffing_out_of_window

            prune_task_daily_staffing_out_of_window(instance)
    except Exception:
        logger.exception('[project signals] prune daily staffing failed task=%s', instance.id)
    if instance.project_id:
        _schedule_recalculate(instance.project_id)
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.PersonnelTask')
def personnel_task_post_save(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    try:
        # Savepoint: lỗi SQL (bảng chưa migrate) không phá transaction ngoài (vd. migrate RunPython).
        with transaction.atomic():
            from app.services.personnel_task_daily_staffing import prune_task_daily_staffing_out_of_window

            prune_task_daily_staffing_out_of_window(instance)
    except Exception:
        logger.exception(
            '[personnel signals] prune daily staffing failed task=%s', instance.id
        )
    _schedule_dashboard_schedule_bump()


@receiver(post_delete, sender='app.PersonnelTask')
def personnel_task_post_delete(sender, instance, **kwargs):
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.UserBuildingAssignment')
@receiver(post_delete, sender='app.UserBuildingAssignment')
def personnel_assignment_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.PersonnelTaskDailyStaffing')
@receiver(post_delete, sender='app.PersonnelTaskDailyStaffing')
def personnel_daily_staffing_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.ConstructionWork')
def construction_work_post_save(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    try:
        with transaction.atomic():
            from app.services.construction_work_daily_staffing import prune_work_daily_staffing_out_of_window

            prune_work_daily_staffing_out_of_window(instance)
    except Exception:
        logger.exception(
            '[construction signals] prune daily staffing failed work=%s', instance.id
        )
    _schedule_dashboard_schedule_bump()


@receiver(post_delete, sender='app.ConstructionWork')
def construction_work_post_delete(sender, instance, **kwargs):
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.ConstructionWorkAssignment')
@receiver(post_delete, sender='app.ConstructionWorkAssignment')
@receiver(post_save, sender='app.ConstructionWorkDailyStaffing')
@receiver(post_delete, sender='app.ConstructionWorkDailyStaffing')
def construction_staffing_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.Repair')
@receiver(post_delete, sender='app.Repair')
def repair_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.ProjectTaskDailyStaffing')
@receiver(post_delete, sender='app.ProjectTaskDailyStaffing')
def project_daily_staffing_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_delete, sender='app.ProjectTask')
def project_task_post_delete(sender, instance, **kwargs):
    if getattr(instance, '_skip_recalculate', False):
        return
    if instance.project_id:
        _schedule_recalculate(instance.project_id)
    _schedule_dashboard_schedule_bump()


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
