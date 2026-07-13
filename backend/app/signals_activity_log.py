"""
Signals ghi nhận hoạt động vào ActivityLog.
Tự động theo dõi create/update/delete trên các model chính.
"""
from __future__ import annotations

import threading

from django.db.models.signals import post_save, post_delete, pre_save
from django.dispatch import receiver

_pre_save_cache = threading.local()


def _cache_key(model_name, pk):
    return f'actlog:{model_name}:{pk}'


def _store_old_name(sender, instance, field='name'):
    """Lưu tên cũ trước khi save để dùng trong post_save."""
    if not hasattr(_pre_save_cache, 'data'):
        _pre_save_cache.data = {}
    key = _cache_key(sender.__name__, instance.pk)
    if instance.pk:
        try:
            old = sender.objects.filter(pk=instance.pk).values_list(field, flat=True).first()
            _pre_save_cache.data[key] = old
        except Exception:
            _pre_save_cache.data[key] = None
    else:
        _pre_save_cache.data[key] = None


def _pop_old_name(sender, instance):
    if not hasattr(_pre_save_cache, 'data'):
        return None
    key = _cache_key(sender.__name__, instance.pk)
    return _pre_save_cache.data.pop(key, None)


def _log(action, module, object_name='', object_id='', description=''):
    """Helper gọi ActivityLog.log() mà không block nếu lỗi."""
    try:
        from app.models import ActivityLog
        ActivityLog.log(
            action=action,
            module=module,
            object_name=object_name,
            object_id=object_id,
            description=description,
        )
    except Exception:
        pass


# ─── Project ────────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.Project')
def project_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    code = getattr(instance, 'code', '') or ''
    name = getattr(instance, 'name', '') or ''
    label = f'{code} - {name}' if code and name else (name or code or f'Dự án #{instance.pk}')
    action = 'create' if created else 'update'
    _log(action, 'projects', object_name=label, object_id=instance.pk)


@receiver(post_delete, sender='app.Project')
def project_delete_activity(sender, instance, **kwargs):
    code = getattr(instance, 'code', '') or ''
    name = getattr(instance, 'name', '') or ''
    label = f'{code} - {name}' if code and name else (name or code or f'Dự án #{instance.pk}')
    _log('delete', 'projects', object_name=label, object_id=instance.pk)


# ─── MaintenancePlan ─────────────────────────────────────────────────────────

@receiver(post_save, sender='app.MaintenancePlan')
def maintenance_plan_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    name = getattr(instance, 'name', '') or f'Kế hoạch #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'maintenance', object_name=name, object_id=instance.pk)


@receiver(post_delete, sender='app.MaintenancePlan')
def maintenance_plan_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Kế hoạch #{instance.pk}'
    _log('delete', 'maintenance', object_name=name, object_id=instance.pk)


# ─── MaintenanceSchedule ─────────────────────────────────────────────────────

@receiver(post_save, sender='app.MaintenanceSchedule')
def maintenance_schedule_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    building_name = ''
    try:
        building_name = instance.building.name if instance.building_id else ''
    except Exception:
        pass
    system_name = getattr(instance, 'system_type_name', '') or ''
    label = ' - '.join(filter(None, [building_name, system_name])) or f'Lịch #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'maintenance', object_name=label, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} lịch bảo trì: {label}')


@receiver(post_delete, sender='app.MaintenanceSchedule')
def maintenance_schedule_delete_activity(sender, instance, **kwargs):
    label = f'Lịch #{instance.pk}'
    _log('delete', 'maintenance', object_name=label, object_id=instance.pk)


# ─── WarrantyProject ─────────────────────────────────────────────────────────

@receiver(post_save, sender='app.WarrantyProject')
def warranty_project_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    name = getattr(instance, 'name', '') or f'Bảo hành #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'warranty', object_name=name, object_id=instance.pk)


@receiver(post_delete, sender='app.WarrantyProject')
def warranty_project_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Bảo hành #{instance.pk}'
    _log('delete', 'warranty', object_name=name, object_id=instance.pk)


# ─── Repair ──────────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.Repair')
def repair_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    equipment_name = getattr(instance, 'equipment_name', '') or ''
    if not equipment_name:
        try:
            equipment_name = instance.equipment.name if instance.equipment_id else ''
        except Exception:
            pass
    label = equipment_name or f'Phiếu sửa chữa #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'repair', object_name=label, object_id=instance.pk)


@receiver(post_delete, sender='app.Repair')
def repair_delete_activity(sender, instance, **kwargs):
    label = getattr(instance, 'equipment_name', '') or f'Phiếu sửa chữa #{instance.pk}'
    _log('delete', 'repair', object_name=label, object_id=instance.pk)


# ─── Incident ────────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.Incident')
def incident_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    title = getattr(instance, 'title', '') or f'Sự cố #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'incident', object_name=title, object_id=instance.pk)


@receiver(post_delete, sender='app.Incident')
def incident_delete_activity(sender, instance, **kwargs):
    title = getattr(instance, 'title', '') or f'Sự cố #{instance.pk}'
    _log('delete', 'incident', object_name=title, object_id=instance.pk)


# ─── Equipment ───────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.Equipment')
def equipment_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    name = getattr(instance, 'name', '') or f'Thiết bị #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'equipment', object_name=name, object_id=instance.pk)


@receiver(post_delete, sender='app.Equipment')
def equipment_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Thiết bị #{instance.pk}'
    _log('delete', 'equipment', object_name=name, object_id=instance.pk)


# ─── User ────────────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.User')
def user_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    # Bỏ qua update last_login (chỉ update 1 field) để tránh noise
    if not created and kwargs.get('update_fields') and set(kwargs['update_fields']) <= {'last_login'}:
        return
    display = getattr(instance, 'full_name', '') or getattr(instance, 'username', '') or f'User #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'users', object_name=display, object_id=instance.pk)


@receiver(post_delete, sender='app.User')
def user_delete_activity(sender, instance, **kwargs):
    display = getattr(instance, 'full_name', '') or getattr(instance, 'username', '') or f'User #{instance.pk}'
    _log('delete', 'users', object_name=display, object_id=instance.pk)


# ─── Building ────────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.Building')
def building_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    name = getattr(instance, 'name', '') or f'Công trình #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'buildings', object_name=name, object_id=instance.pk)


@receiver(post_delete, sender='app.Building')
def building_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Công trình #{instance.pk}'
    _log('delete', 'buildings', object_name=name, object_id=instance.pk)


# ─── PersonnelTask (phân công) ────────────────────────────────────────────────

@receiver(post_save, sender='app.PersonnelTask')
def personnel_task_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    building_name = ''
    try:
        building_name = instance.building.name if instance.building_id else ''
    except Exception:
        pass
    label = building_name or f'Phân công #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'assignments', object_name=label, object_id=instance.pk)
