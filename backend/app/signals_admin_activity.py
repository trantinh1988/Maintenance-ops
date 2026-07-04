"""Signals that append admin activity events — does not alter business logic."""
from __future__ import annotations

import threading

from django.db.models.signals import pre_save, post_save
from django.dispatch import receiver

_pre_save_status = threading.local()


def _status_cache():
    cache = getattr(_pre_save_status, 'data', None)
    if cache is None:
        cache = {}
        _pre_save_status.data = cache
    return cache


def _cache_key(model_name, pk):
    return f'{model_name}:{pk}'


def _track_pre_save_status(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    key = _cache_key(sender.__name__, instance.pk)
    if instance.pk:
        old = sender.objects.filter(pk=instance.pk).values_list('status', flat=True).first()
        _status_cache()[key] = old
    else:
        _status_cache()[key] = None


def _pop_old_status(sender, instance):
    key = _cache_key(sender.__name__, instance.pk)
    return _status_cache().pop(key, None)


def _project_label(project) -> str:
    code = getattr(project, 'code', '') or ''
    name = getattr(project, 'name', '') or ''
    if code and name:
        return f'{code} - {name}'
    return name or code or f'Dự án #{project.pk}'


@receiver(pre_save, sender='app.Project')
@receiver(pre_save, sender='app.ProjectPhase')
@receiver(pre_save, sender='app.ProjectItem')
@receiver(pre_save, sender='app.ProjectTask')
@receiver(pre_save, sender='app.PersonnelTask')
@receiver(pre_save, sender='app.ConstructionWork')
def admin_activity_pre_save(sender, instance, **kwargs):
    _track_pre_save_status(sender, instance, **kwargs)


@receiver(post_save, sender='app.Project')
def project_admin_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    label = _project_label(instance)
    if created:
        from app.services.admin_activity import record_admin_activity
        record_admin_activity(
            'project_created',
            entity_type='project',
            entity_id=instance.id,
            entity_label=label,
            project_id=instance.id,
        )
        return
    old_status = _pop_old_status(sender, instance)
    if old_status is None or old_status == instance.status:
        return
    from app.services.admin_activity import record_status_change
    record_status_change(
        'project_status_changed',
        instance=instance,
        entity_type='project',
        entity_label=label,
        project_id=instance.id,
        old_status=old_status,
        new_status=instance.status,
    )


@receiver(post_save, sender='app.ProjectPhase')
def project_phase_admin_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw') or created:
        return
    old_status = _pop_old_status(sender, instance)
    if old_status is None or old_status == instance.status:
        return
    from app.services.admin_activity import record_status_change
    record_status_change(
        'project_phase_status_changed',
        instance=instance,
        entity_type='phase',
        entity_label=instance.name or f'Giai đoạn #{instance.id}',
        project_id=instance.project_id,
        old_status=old_status,
        new_status=instance.status,
    )


@receiver(post_save, sender='app.ProjectItem')
def project_item_admin_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw') or created:
        return
    old_status = _pop_old_status(sender, instance)
    if old_status is None or old_status == instance.status:
        return
    from app.models import ProjectPhase
    project_id = (
        ProjectPhase.objects.filter(pk=instance.phase_id).values_list('project_id', flat=True).first()
    )
    from app.services.admin_activity import record_status_change
    record_status_change(
        'project_item_status_changed',
        instance=instance,
        entity_type='item',
        entity_label=instance.name or f'Hạng mục #{instance.id}',
        project_id=project_id,
        old_status=old_status,
        new_status=instance.status,
    )


@receiver(post_save, sender='app.ProjectTask')
def project_task_admin_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw') or created:
        return
    old_status = _pop_old_status(sender, instance)
    if old_status is None or old_status == instance.status:
        return
    from app.services.admin_activity import record_status_change
    record_status_change(
        'project_task_status_changed',
        instance=instance,
        entity_type='task',
        entity_label=instance.name or f'Task #{instance.id}',
        project_id=instance.project_id,
        old_status=old_status,
        new_status=instance.status,
    )


@receiver(post_save, sender='app.PersonnelTask')
def personnel_task_admin_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    work_type = instance.work_type
    if work_type == 'maintenance':
        created_type = 'maintenance_created'
        status_type = 'maintenance_status_changed'
        prefix = 'Công việc bảo trì'
    elif work_type == 'incident':
        created_type = 'incident_created'
        status_type = 'incident_status_changed'
        prefix = 'Công việc sự cố'
    elif work_type == 'construction':
        created_type = 'construction_created'
        status_type = 'construction_status_changed'
        prefix = 'Công việc thi công'
    else:
        return

    building_name = ''
    try:
        building_name = instance.building.name if instance.building_id else ''
    except Exception:
        pass
    label = building_name or prefix

    from app.services.admin_activity import record_admin_activity, record_status_change

    if created:
        record_admin_activity(
            created_type,
            entity_type='personnel_task',
            entity_id=instance.id,
            entity_label=label,
            metadata={'work_type': work_type, 'building_name': building_name},
        )
        return

    old_status = _pop_old_status(sender, instance)
    if old_status is None or old_status == instance.status:
        return
    record_status_change(
        status_type,
        instance=instance,
        entity_type='personnel_task',
        entity_label=label,
        old_status=old_status,
        new_status=instance.status,
    )


@receiver(post_save, sender='app.ConstructionWork')
def construction_work_admin_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    label = instance.name or instance.building_name or f'Công việc thi công #{instance.id}'
    from app.services.admin_activity import record_admin_activity, record_status_change

    if created:
        record_admin_activity(
            'construction_created',
            entity_type='construction_work',
            entity_id=instance.id,
            entity_label=label,
            metadata={'building_name': instance.building_name or ''},
        )
        return

    old_status = _pop_old_status(sender, instance)
    if old_status is None or old_status == instance.status:
        return
    record_status_change(
        'construction_status_changed',
        instance=instance,
        entity_type='construction_work',
        entity_label=label,
        old_status=old_status,
        new_status=instance.status,
    )
