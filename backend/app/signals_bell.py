"""Signals ghi sự kiện chuông: tạo phiếu, giao người phụ trách, hoàn thành.

Áp cho 5 loại việc: Sự cố, Sửa chữa, Bảo trì (Điều phối), Hạng mục nhỏ, Dự án. Mỗi sự kiện chuông
cũng là một thông báo đẩy (services/web_push.py).
"""
from __future__ import annotations

from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

# Trạng thái coi là "đã hoàn thành" của từng loại phiếu → sự kiện `<loại>_completed`.
# Chuyển giữa hai trạng thái xong (vd. Sửa chữa Hoàn thành → Đã trả) không báo lại.
DONE_STATUSES = {
    'incident': ('resolved', 'closed'),
    'repair': ('completed', 'returned'),
    'maintenance': ('completed', 'done'),
    'construction_work': ('completed',),
    'project': ('accepted', 'closed'),
}

LEADER_WATCHED = ('leader', 'leader_id')


def _stash(instance, kwargs, leader_column='leader_id', leader_watched=LEADER_WATCHED):
    """Nhớ người phụ trách + trạng thái trước khi lưu (một truy vấn)."""
    if kwargs.get('raw'):
        return
    fields = {
        '_bell_prev_leader_id': (leader_column, leader_watched),
        '_bell_prev_status': ('status', ('status',)),
    }
    if not getattr(instance, 'pk', None):
        for attr in fields:
            setattr(instance, attr, None)
        return
    update_fields = kwargs.get('update_fields')
    need = {}
    for attr, (column, watched) in fields.items():
        if update_fields is not None and not any(name in update_fields for name in watched):
            setattr(instance, attr, getattr(instance, column, None))
        else:
            need[attr] = column
    if not need:
        return
    row = instance.__class__.objects.filter(pk=instance.pk).values(*need.values()).first() or {}
    for attr, column in need.items():
        setattr(instance, attr, row.get(column))


def _just_completed(instance, created, entity_type) -> bool:
    done = DONE_STATUSES[entity_type]
    if created or (getattr(instance, 'status', None) or '') not in done:
        return False
    return (getattr(instance, '_bell_prev_status', None) or '') not in done


def _leader_changed(instance, leader_id) -> bool:
    return bool(leader_id) and leader_id != getattr(instance, '_bell_prev_leader_id', None)


def _emit(event_type, instance, entity_type, label, *, leader_id=None, extra=None, with_leader=True):
    from app.middleware.current_user import get_current_user
    from app.services.bell_events import leader_name, record_bell_event

    # Tạo phiếu: người tạo. Giao / hoàn thành: người đang thao tác (không phải người tạo phiếu),
    # để thông báo đẩy bỏ đúng người vừa bấm.
    actor = None if event_type.endswith('_created') else get_current_user()
    meta = {}
    if with_leader:
        meta = {'leader_id': leader_id, 'leader_name': leader_name(leader_id)}
    meta.update(extra or {})
    record_bell_event(
        event_type,
        actor=actor,
        instance=instance,
        entity_type=entity_type,
        entity_id=instance.id,
        entity_label=label,
        metadata=meta,
    )


def _project_label(project) -> str:
    code = getattr(project, 'code', '') or ''
    name = getattr(project, 'name', '') or ''
    if code and name:
        return f'{code} - {name}'
    return name or code or f'Dự án #{project.pk}'


def _repair_label(instance) -> str:
    label = instance.equipment_name or instance.model or instance.serial_number or ''
    try:
        from app.services.repair_code import code_for

        code = code_for(instance)
    except Exception:
        code = ''
    if code:
        return f'{code} · {label}' if label else code
    return label or f'Sửa chữa #{instance.id}'


def _construction_label(instance) -> str:
    return instance.name or instance.building_name or f'Hạng mục nhỏ #{instance.id}'


def maintenance_label(instance) -> str:
    """Công trình · Hệ thống · Đợt N (mô tả của việc bảo trì thường để trống)."""
    parts = []
    building = getattr(instance, 'building', None)
    if building is not None and getattr(building, 'name', ''):
        parts.append(building.name)
    system_type = getattr(instance, 'system_type', None) if instance.system_type_id else None
    if system_type is not None and getattr(system_type, 'name', ''):
        parts.append(system_type.name)
    if instance.so_thu_tu_dot:
        parts.append(f'Đợt {instance.so_thu_tu_dot}')
    if parts:
        return ' · '.join(parts)
    return (instance.description or '').strip() or f'Bảo trì #{instance.id}'


# ---------------------------------------------------------------- Sự cố


@receiver(pre_save, sender='app.Incident')
def stash_incident_leader(sender, instance, **kwargs):
    _stash(instance, kwargs)


@receiver(post_save, sender='app.Incident')
def incident_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    label = instance.title or f'Sự cố #{instance.id}'
    if created:
        _emit('incident_created', instance, 'incident', label, with_leader=False,
              extra={'priority': getattr(instance, 'priority', '') or ''})
        return
    if _leader_changed(instance, instance.leader_id):
        _emit('incident_assigned', instance, 'incident', label, leader_id=instance.leader_id)
    if _just_completed(instance, created, 'incident'):
        _emit('incident_completed', instance, 'incident', label, leader_id=instance.leader_id)


# ---------------------------------------------------------------- Sửa chữa


@receiver(pre_save, sender='app.Repair')
def stash_repair_leader(sender, instance, **kwargs):
    _stash(instance, kwargs)


@receiver(post_save, sender='app.Repair')
def repair_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    label = _repair_label(instance)
    extra = {'building_name': getattr(instance, 'building_name', '') or ''}
    if created:
        _emit('repair_created', instance, 'repair', label, with_leader=False, extra=extra)
        return
    if _leader_changed(instance, instance.leader_id):
        _emit('repair_assigned', instance, 'repair', label, leader_id=instance.leader_id, extra=extra)
    if _just_completed(instance, created, 'repair'):
        _emit('repair_completed', instance, 'repair', label, leader_id=instance.leader_id, extra=extra)


# ---------------------------------------------------------------- Dự án


@receiver(pre_save, sender='app.Project')
def stash_project_manager(sender, instance, **kwargs):
    _stash(instance, kwargs, 'project_manager_id', ('project_manager', 'project_manager_id'))


@receiver(post_save, sender='app.Project')
def project_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    label = _project_label(instance)
    if created:
        _emit('project_created', instance, 'project', label, with_leader=False)
        return
    if _leader_changed(instance, instance.project_manager_id):
        _emit('project_assigned', instance, 'project', label, leader_id=instance.project_manager_id)
    if _just_completed(instance, created, 'project'):
        _emit('project_completed', instance, 'project', label, leader_id=instance.project_manager_id)


# ---------------------------------------------------------------- Hạng mục nhỏ


@receiver(pre_save, sender='app.ConstructionWork')
def stash_construction_leader(sender, instance, **kwargs):
    _stash(instance, kwargs)


@receiver(post_save, sender='app.ConstructionWork')
def construction_work_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    label = _construction_label(instance)
    extra = {'building_name': instance.building_name or ''}
    if created:
        _emit('construction_work_created', instance, 'construction_work', label, with_leader=False, extra=extra)
        return
    if _leader_changed(instance, instance.leader_id):
        _emit('construction_work_assigned', instance, 'construction_work', label,
              leader_id=instance.leader_id, extra=extra)
    if _just_completed(instance, created, 'construction_work'):
        _emit('construction_work_completed', instance, 'construction_work', label,
              leader_id=instance.leader_id, extra=extra)


# ---------------------------------------------------------------- Bảo trì (Điều phối)


@receiver(pre_save, sender='app.PersonnelTask')
def stash_maintenance_leader(sender, instance, **kwargs):
    if getattr(instance, 'work_type', None) != 'maintenance':
        return
    _stash(instance, kwargs)


@receiver(post_save, sender='app.PersonnelTask')
def maintenance_bell_event(sender, instance, created, **kwargs):
    if kwargs.get('raw') or getattr(instance, 'work_type', None) != 'maintenance':
        return
    label = maintenance_label(instance)
    if created:
        # Việc bảo trì luôn có người phụ trách (ô bắt buộc) → tạo = phiếu mới + giao việc.
        if instance.leader_id:
            _emit('maintenance_created', instance, 'maintenance', label, leader_id=instance.leader_id)
        return
    if _leader_changed(instance, instance.leader_id):
        _emit('maintenance_assigned', instance, 'maintenance', label, leader_id=instance.leader_id)
    if _just_completed(instance, created, 'maintenance'):
        _emit('maintenance_completed', instance, 'maintenance', label, leader_id=instance.leader_id)
