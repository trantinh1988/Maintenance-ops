"""Signals that append bell events on create and when a leader is assigned."""
from __future__ import annotations

from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver


def _remember_prev(instance, attr, column, update_fields, watched):
    if not getattr(instance, 'pk', None):
        setattr(instance, attr, None)
        return
    if update_fields is not None and not any(name in update_fields for name in watched):
        setattr(instance, attr, getattr(instance, column, None))
        return
    prev = (
        instance.__class__.objects.filter(pk=instance.pk)
        .values_list(column, flat=True)
        .first()
    )
    setattr(instance, attr, prev)


def _project_label(project) -> str:
    code = getattr(project, 'code', '') or ''
    name = getattr(project, 'name', '') or ''
    if code and name:
        return f'{code} - {name}'
    return name or code or f'Dự án #{project.pk}'


@receiver(pre_save, sender='app.Incident')
def stash_incident_leader(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _remember_prev(
        instance,
        '_bell_prev_leader_id',
        'leader_id',
        kwargs.get('update_fields'),
        ('leader', 'leader_id'),
    )


@receiver(post_save, sender='app.Incident')
def incident_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    from app.services.bell_events import leader_name, record_bell_event

    label = instance.title or f'Sự cố #{instance.id}'
    if created:
        record_bell_event(
            'incident_created',
            instance=instance,
            entity_type='incident',
            entity_id=instance.id,
            entity_label=label,
            metadata={'priority': getattr(instance, 'priority', '') or ''},
        )
        return
    if instance.leader_id and instance.leader_id != getattr(instance, '_bell_prev_leader_id', None):
        record_bell_event(
            'incident_assigned',
            instance=instance,
            entity_type='incident',
            entity_id=instance.id,
            entity_label=label,
            metadata={
                'leader_id': instance.leader_id,
                'leader_name': leader_name(instance.leader_id),
            },
        )


def _repair_label(instance) -> str:
    return (
        instance.equipment_name
        or instance.model
        or instance.serial_number
        or f'Sửa chữa #{instance.id}'
    )


@receiver(pre_save, sender='app.Repair')
def stash_repair_leader(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _remember_prev(
        instance,
        '_bell_prev_leader_id',
        'leader_id',
        kwargs.get('update_fields'),
        ('leader', 'leader_id'),
    )


@receiver(post_save, sender='app.Repair')
def repair_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    from app.services.bell_events import leader_name, record_bell_event

    label = _repair_label(instance)
    if created:
        record_bell_event(
            'repair_created',
            instance=instance,
            entity_type='repair',
            entity_id=instance.id,
            entity_label=label,
            metadata={'building_name': getattr(instance, 'building_name', '') or ''},
        )
        return
    if instance.leader_id and instance.leader_id != getattr(instance, '_bell_prev_leader_id', None):
        record_bell_event(
            'repair_assigned',
            instance=instance,
            entity_type='repair',
            entity_id=instance.id,
            entity_label=label,
            metadata={
                'leader_id': instance.leader_id,
                'leader_name': leader_name(instance.leader_id),
                'building_name': instance.building_name or '',
            },
        )


@receiver(pre_save, sender='app.Project')
def stash_project_manager(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _remember_prev(
        instance,
        '_bell_prev_project_manager_id',
        'project_manager_id',
        kwargs.get('update_fields'),
        ('project_manager', 'project_manager_id'),
    )


@receiver(post_save, sender='app.Project')
def project_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    from app.services.bell_events import leader_name, record_bell_event

    label = _project_label(instance)
    if created:
        record_bell_event(
            'project_created',
            instance=instance,
            entity_type='project',
            entity_id=instance.id,
            entity_label=label,
        )
        return
    if (
        instance.project_manager_id
        and instance.project_manager_id != getattr(instance, '_bell_prev_project_manager_id', None)
    ):
        record_bell_event(
            'project_assigned',
            instance=instance,
            entity_type='project',
            entity_id=instance.id,
            entity_label=label,
            metadata={
                'leader_id': instance.project_manager_id,
                'leader_name': leader_name(instance.project_manager_id),
            },
        )


def _construction_label(instance) -> str:
    return instance.name or instance.building_name or f'Hạng mục nhỏ #{instance.id}'


@receiver(pre_save, sender='app.ConstructionWork')
def stash_construction_leader(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _remember_prev(
        instance,
        '_bell_prev_leader_id',
        'leader_id',
        kwargs.get('update_fields'),
        ('leader', 'leader_id'),
    )


@receiver(post_save, sender='app.ConstructionWork')
def construction_work_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    from app.services.bell_events import leader_name, record_bell_event

    label = _construction_label(instance)
    if created:
        record_bell_event(
            'construction_work_created',
            instance=instance,
            entity_type='construction_work',
            entity_id=instance.id,
            entity_label=label,
            metadata={'building_name': instance.building_name or ''},
        )
        return
    if instance.leader_id and instance.leader_id != getattr(instance, '_bell_prev_leader_id', None):
        record_bell_event(
            'construction_work_assigned',
            instance=instance,
            entity_type='construction_work',
            entity_id=instance.id,
            entity_label=label,
            metadata={
                'leader_id': instance.leader_id,
                'leader_name': leader_name(instance.leader_id),
                'building_name': instance.building_name or '',
            },
        )


@receiver(pre_save, sender='app.PersonnelTask')
def stash_maintenance_leader(sender, instance, **kwargs):
    if kwargs.get('raw') or getattr(instance, 'work_type', None) != 'maintenance':
        return
    _remember_prev(
        instance,
        '_bell_prev_leader_id',
        'leader_id',
        kwargs.get('update_fields'),
        ('leader', 'leader_id'),
    )


@receiver(post_save, sender='app.PersonnelTask')
def maintenance_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw') or getattr(instance, 'work_type', None) != 'maintenance':
        return
    from app.services.bell_events import leader_name, record_bell_event

    label = (instance.description or '').strip() or f'Bảo trì #{instance.id}'
    meta = {'leader_id': instance.leader_id, 'leader_name': leader_name(instance.leader_id)}
    if created:
        if not instance.leader_id:
            return
        record_bell_event(
            'maintenance_created',
            instance=instance,
            entity_type='maintenance',
            entity_id=instance.id,
            entity_label=label,
            metadata=meta,
        )
        return
    if instance.leader_id and instance.leader_id != getattr(instance, '_bell_prev_leader_id', None):
        record_bell_event(
            'maintenance_assigned',
            instance=instance,
            entity_type='maintenance',
            entity_id=instance.id,
            entity_label=label,
            metadata=meta,
        )
