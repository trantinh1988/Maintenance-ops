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


# ─── User / Nhân sự ──────────────────────────────────────────────────────────

def _user_module(instance):
    """Admin quản trị → users; nhân viên/HR → hr."""
    role = (getattr(instance, 'role', '') or '').lower()
    return 'users' if role == 'admin' else 'hr'


@receiver(post_save, sender='app.User')
def user_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    # Bỏ qua update last_login (chỉ update 1 field) để tránh noise
    if not created and kwargs.get('update_fields') and set(kwargs['update_fields']) <= {'last_login'}:
        return
    display = getattr(instance, 'full_name', '') or getattr(instance, 'username', '') or f'User #{instance.pk}'
    action = 'create' if created else 'update'
    module = _user_module(instance)
    description = ''
    if not created and getattr(instance, 'is_terminated', False):
        update_fields = kwargs.get('update_fields')
        if update_fields is None or 'is_terminated' in update_fields:
            description = f'Xác nhận nghỉ việc: {display}'
    _log(action, module, object_name=display, object_id=instance.pk, description=description)


@receiver(post_delete, sender='app.User')
def user_delete_activity(sender, instance, **kwargs):
    display = getattr(instance, 'full_name', '') or getattr(instance, 'username', '') or f'User #{instance.pk}'
    _log('delete', _user_module(instance), object_name=display, object_id=instance.pk)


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


# ─── Department (Quản lý nhân sự) ─────────────────────────────────────────────

@receiver(post_save, sender='app.Department')
def department_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    name = getattr(instance, 'name', '') or f'Phòng ban #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'hr', object_name=name, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} phòng ban: {name}')


@receiver(post_delete, sender='app.Department')
def department_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Phòng ban #{instance.pk}'
    _log('delete', 'hr', object_name=name, object_id=instance.pk,
         description=f'Xóa phòng ban: {name}')


# ─── Timesheet (chỉ ghi khi sửa tay MANUAL) ───────────────────────────────────

@receiver(post_save, sender='app.Timesheet')
def timesheet_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    source = getattr(instance, 'source', '') or ''
    if source != 'MANUAL':
        return
    emp_name = ''
    try:
        emp_name = instance.employee.full_name if instance.employee_id else ''
    except Exception:
        pass
    date_label = f'{instance.year}/{instance.month:02d}/{instance.day:02d}'
    status = getattr(instance, 'status', '') or ''
    label = f'{emp_name} – {date_label}' if emp_name else f'Chấm công #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'hr', object_name=label, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} chấm công {label} [{status}]')


# ─── LeaveRequest ─────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.LeaveRequest')
def leave_request_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    emp_name = ''
    try:
        emp_name = instance.employee.full_name if instance.employee_id else ''
    except Exception:
        pass
    start = getattr(instance, 'start_date', None)
    end = getattr(instance, 'end_date', None)
    date_range = ''
    if start and end:
        date_range = f'{start.isoformat()} → {end.isoformat()}'
    elif start:
        date_range = start.isoformat()
    status = getattr(instance, 'status', '') or ''
    label = f'{emp_name} ({date_range})' if emp_name else f'Đơn nghỉ #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'hr', object_name=label, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} đơn nghỉ phép: {label} [{status}]')


@receiver(post_delete, sender='app.LeaveRequest')
def leave_request_delete_activity(sender, instance, **kwargs):
    label = f'Đơn nghỉ #{instance.pk}'
    try:
        emp_name = instance.employee.full_name if instance.employee_id else ''
        if emp_name:
            label = f'{emp_name} – đơn nghỉ #{instance.pk}'
    except Exception:
        pass
    _log('delete', 'hr', object_name=label, object_id=instance.pk)


# ─── PublicHoliday ────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.PublicHoliday')
def public_holiday_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    date_val = getattr(instance, 'date', None)
    name = getattr(instance, 'name', '') or 'Nghỉ lễ'
    label = f'{date_val.isoformat()} – {name}' if date_val else name
    action = 'create' if created else 'update'
    _log(action, 'hr', object_name=label, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} ngày lễ: {label}')


@receiver(post_delete, sender='app.PublicHoliday')
def public_holiday_delete_activity(sender, instance, **kwargs):
    date_val = getattr(instance, 'date', None)
    name = getattr(instance, 'name', '') or 'Nghỉ lễ'
    label = f'{date_val.isoformat()} – {name}' if date_val else name
    _log('delete', 'hr', object_name=label, object_id=instance.pk)


# ─── EquipmentAssetCategory (Quản lý vật tư) ──────────────────────────────────

@receiver(post_save, sender='app.EquipmentAssetCategory')
def equipment_asset_category_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    name = getattr(instance, 'name', '') or f'Loại vật tư #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'materials', object_name=name, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} loại vật tư: {name}')


@receiver(post_delete, sender='app.EquipmentAssetCategory')
def equipment_asset_category_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Loại vật tư #{instance.pk}'
    _log('delete', 'materials', object_name=name, object_id=instance.pk,
         description=f'Xóa loại vật tư: {name}')


# ─── EquipmentAsset ───────────────────────────────────────────────────────────

@receiver(post_save, sender='app.EquipmentAsset')
def equipment_asset_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    code = getattr(instance, 'asset_code', '') or ''
    name = getattr(instance, 'name', '') or ''
    label = f'{code} – {name}' if code and name else (name or code or f'Vật tư #{instance.pk}')
    action = 'create' if created else 'update'
    _log(action, 'materials', object_name=label, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} vật tư: {label}')


@receiver(post_delete, sender='app.EquipmentAsset')
def equipment_asset_delete_activity(sender, instance, **kwargs):
    code = getattr(instance, 'asset_code', '') or ''
    name = getattr(instance, 'name', '') or ''
    label = f'{code} – {name}' if code and name else (name or code or f'Vật tư #{instance.pk}')
    _log('delete', 'materials', object_name=label, object_id=instance.pk,
         description=f'Xóa vật tư: {label}')


# ─── EquipmentMovement ────────────────────────────────────────────────────────

_MOVEMENT_TYPE_LABEL = {
    'checkout': 'Xuất kho',
    'checkin': 'Trả kho',
    'transfer': 'Điều động',
    'adjust': 'Điều chỉnh',
}


@receiver(post_save, sender='app.EquipmentMovement')
def equipment_movement_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    mtype = getattr(instance, 'movement_type', '') or ''
    type_label = _MOVEMENT_TYPE_LABEL.get(mtype, mtype or 'Phiếu kho')
    code = getattr(instance, 'code', '') or f'#{instance.pk}'
    asset_label = ''
    try:
        if instance.asset_id:
            asset = instance.asset
            asset_label = getattr(asset, 'name', '') or getattr(asset, 'asset_code', '') or ''
    except Exception:
        pass
    label = f'{code} – {asset_label}' if asset_label else code
    action = 'create' if created else 'update'
    status = getattr(instance, 'status', '') or ''
    _log(action, 'materials', object_name=label, object_id=instance.pk,
         description=f'{type_label}: {label}' + (f' [{status}]' if status else ''))


@receiver(post_delete, sender='app.EquipmentMovement')
def equipment_movement_delete_activity(sender, instance, **kwargs):
    code = getattr(instance, 'code', '') or f'#{instance.pk}'
    mtype = getattr(instance, 'movement_type', '') or ''
    type_label = _MOVEMENT_TYPE_LABEL.get(mtype, 'Phiếu kho')
    _log('delete', 'materials', object_name=code, object_id=instance.pk,
         description=f'Xóa {type_label}: {code}')
