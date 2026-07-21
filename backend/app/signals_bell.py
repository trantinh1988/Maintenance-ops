"""Signals that append bell events on create — fail-soft, no business side effects."""
from __future__ import annotations

from django.db.models.signals import post_save
from django.dispatch import receiver


def _project_label(project) -> str:
    code = getattr(project, 'code', '') or ''
    name = getattr(project, 'name', '') or ''
    if code and name:
        return f'{code} - {name}'
    return name or code or f'Dự án #{project.pk}'


@receiver(post_save, sender='app.Incident')
def incident_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw') or not created:
        return
    from app.services.bell_events import record_bell_event

    record_bell_event(
        'incident_created',
        instance=instance,
        entity_type='incident',
        entity_id=instance.id,
        entity_label=instance.title or f'Sự cố #{instance.id}',
        metadata={'priority': getattr(instance, 'priority', '') or ''},
    )


@receiver(post_save, sender='app.Repair')
def repair_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw') or not created:
        return
    from app.services.bell_events import record_bell_event

    label = (
        instance.equipment_name
        or instance.model
        or instance.serial_number
        or f'Sửa chữa #{instance.id}'
    )
    record_bell_event(
        'repair_created',
        instance=instance,
        entity_type='repair',
        entity_id=instance.id,
        entity_label=label,
        metadata={'building_name': getattr(instance, 'building_name', '') or ''},
    )


@receiver(post_save, sender='app.Project')
def project_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw') or not created:
        return
    from app.services.bell_events import record_bell_event

    record_bell_event(
        'project_created',
        instance=instance,
        entity_type='project',
        entity_id=instance.id,
        entity_label=_project_label(instance),
    )


@receiver(post_save, sender='app.ConstructionWork')
def construction_work_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw') or not created:
        return
    from app.services.bell_events import record_bell_event

    label = instance.name or instance.building_name or f'Hạng mục nhỏ #{instance.id}'
    record_bell_event(
        'construction_work_created',
        instance=instance,
        entity_type='construction_work',
        entity_id=instance.id,
        entity_label=label,
        metadata={'building_name': instance.building_name or ''},
    )
