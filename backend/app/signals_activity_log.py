"""
Signals ghi nhận hoạt động vào ActivityLog.
Tự động theo dõi create/update/delete trên các model chính.
"""
from __future__ import annotations

import threading
from datetime import date, datetime, timedelta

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


_request_seen = threading.local()
_mute_depth = threading.local()


class mute_activity_log:
    """Tắt log cho hiệu ứng phụ (đồng bộ kho, hạng mục nhỏ), không ghi thao tác người dùng."""

    def __enter__(self):
        _mute_depth.n = getattr(_mute_depth, 'n', 0) + 1
        return self

    def __exit__(self, exc_type, exc, tb):
        _mute_depth.n = max(0, getattr(_mute_depth, 'n', 1) - 1)
        return False


def reset_request_activity_dedup():
    """Mỗi request chỉ ghi một dòng cho cùng một đối tượng."""
    _request_seen.keys = set()


def _activity_muted():
    return getattr(_mute_depth, 'n', 0) > 0


def _clip(text, limit=160):
    text = ' '.join(str(text or '').split())
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip() + '…'


def _mark_seen(action, module, object_id, scope=''):
    keys = getattr(_request_seen, 'keys', None)
    if keys is None:
        keys = set()
        _request_seen.keys = keys
    keys.add((action, module, str(object_id or ''), scope))


def _already_seen(action, module, object_id, scope=''):
    keys = getattr(_request_seen, 'keys', None) or set()
    return (action, module, str(object_id or ''), scope) in keys


def _log(action, module, object_name='', object_id='', description='', scope=''):
    """Helper gọi ActivityLog.log() mà không block nếu lỗi.

    scope: tách nhóm chống trùng khi hai loại đối tượng chung module và có thể trùng id
    (vd. Dự án và Công việc dự án cùng module `projects`).
    """
    if _activity_muted():
        return
    if _already_seen(action, module, object_id, scope):
        return
    if _identical_recent_log(action, module, object_id, '', object_name=object_name if scope else None):
        _mark_seen(action, module, object_id, scope)
        return
    try:
        from app.models import ActivityLog
        ActivityLog.log(
            action=action,
            module=module,
            object_name=object_name,
            object_id=object_id,
            description=description,
        )
        _mark_seen(action, module, object_id, scope)
    except Exception:
        pass


# Tiến độ / lịch tổng hợp do rollup và schedule engine ghi — không phải người dùng sửa dự án.
_AUTO_PROJECT_UPDATE_FIELDS = frozenset({
    'overall_progress',
    'planned_progress',
    'updated_at',
    'start_date',
    'planned_end_date',
})

_PROJECT_TASK_FIELDS = (
    'name', 'description', 'status', 'priority', 'progress_percent',
    'start_date', 'due_date', 'completed_date', 'notes',
    'phase_id', 'item_id', 'parent_task_id',
)

_PERSONNEL_TASK_FIELDS = (
    'work_type', 'building_id', 'system_type_id', 'so_thu_tu_dot',
    'description', 'phuong_an_khac_phuc', 'status',
    'execution_date', 'end_date', 'leader_id', 'incident_id',
    'execution_plan_status',
)

_CONSTRUCTION_FIELDS = (
    'name', 'building_name', 'system', 'description', 'status',
    'start_date', 'end_date', 'leader_id',
)

_TASK_TRACKED_FIELDS = {
    'ProjectTask': _PROJECT_TASK_FIELDS,
    'PersonnelTask': _PERSONNEL_TASK_FIELDS,
    'ConstructionWork': _CONSTRUCTION_FIELDS,
}

_PERSONNEL_STATUS_LABEL = {
    'active': 'Đang làm',
    'in_progress': 'Đang làm',
    'completed': 'Hoàn thành',
    'pending': 'Chờ thực hiện',
    'cancelled': 'Đã hủy',
    'on_hold': 'Tạm dừng',
}

_EXEC_PLAN_STATUS_LABEL = {
    'planning': 'Lập kế hoạch',
    'approved': 'Đồng ý',
    'rejected': 'Không đồng ý',
}

_PROJECT_TASK_FIELD_LABEL = {
    'name': 'Tên công việc',
    'description': 'Mô tả',
    'status': 'Trạng thái',
    'priority': 'Ưu tiên',
    'progress_percent': 'Tiến độ',
    'start_date': 'Ngày bắt đầu',
    'due_date': 'Hạn hoàn thành',
    'completed_date': 'Ngày hoàn thành',
    'notes': 'Ghi chú',
    'phase_id': 'Giai đoạn',
    'item_id': 'Hạng mục',
    'parent_task_id': 'Công việc cha',
}

_PERSONNEL_TASK_FIELD_LABEL = {
    'work_type': 'Loại',
    'building_id': 'Công trình',
    'system_type_id': 'Hệ thống',
    'so_thu_tu_dot': 'Đợt',
    'description': 'Mô tả',
    'phuong_an_khac_phuc': 'Phương án khắc phục',
    'status': 'Trạng thái',
    'execution_date': 'Ngày thực hiện',
    'end_date': 'Ngày kết thúc',
    'leader_id': 'Người phụ trách',
    'incident_id': 'Sự cố',
    'execution_plan_status': 'Trạng thái kế hoạch',
}


def _fmt_value(value):
    if value is None or value == '':
        return '—'
    from django.utils import timezone
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            value = timezone.localtime(value)
        return value.strftime('%d/%m/%Y %H:%M')
    if isinstance(value, date):
        return value.strftime('%d/%m/%Y')
    text = str(value).strip()
    return text or '—'


def _lookup_label(model, pk, attr='name'):
    if not pk:
        return '—'
    try:
        val = model.objects.filter(pk=pk).values_list(attr, flat=True).first()
        return (val or '').strip() or f'#{pk}'
    except Exception:
        return f'#{pk}'


def _store_task_snapshot(sender, instance):
    fields = _TASK_TRACKED_FIELDS.get(sender.__name__)
    if not fields or not instance.pk:
        return
    if not hasattr(_pre_save_cache, 'data'):
        _pre_save_cache.data = {}
    key = f'snap:{sender.__name__}:{instance.pk}'
    try:
        _pre_save_cache.data[key] = sender.objects.filter(pk=instance.pk).values(*fields).first()
    except Exception:
        _pre_save_cache.data[key] = None


def _pop_task_snapshot(sender, instance):
    if not hasattr(_pre_save_cache, 'data') or not instance.pk:
        return None
    key = f'snap:{sender.__name__}:{instance.pk}'
    return _pre_save_cache.data.pop(key, None)


def _allowed_update_names(sender, update_fields):
    if update_fields is None:
        return None
    names = set(update_fields)
    for field in sender._meta.fields:
        if field.name in names or field.attname in names:
            names.add(field.name)
            names.add(field.attname)
    return names


def _task_diff_lines(instance, old, fields, update_fields, display):
    """Danh sách trường thực sự đổi. None nếu không đọc được dữ liệu cũ."""
    if not old:
        return None
    allowed = _allowed_update_names(type(instance), update_fields)
    lines = []
    for field in fields:
        if allowed is not None and field not in allowed:
            continue
        new_val = getattr(instance, field, None)
        old_val = old.get(field)
        if old_val == new_val:
            continue
        old_txt = display(instance, field, old_val)
        new_txt = display(instance, field, new_val)
        if old_txt == new_txt:
            continue
        label = (
            _PROJECT_TASK_FIELD_LABEL.get(field)
            or _PERSONNEL_TASK_FIELD_LABEL.get(field)
            or field
        )
        lines.append(f'- {label}: {old_txt} → {new_txt}')
    return lines


def _identical_recent_log(action, module, object_id, description='', seconds=5, object_name=None):
    """Một task chỉ một dòng cùng hành động trong vài giây (kể cả double-submit)."""
    if not object_id:
        return False
    try:
        from django.utils import timezone
        from app.models import ActivityLog
        recent = ActivityLog.objects.filter(
            action=action,
            module=module,
            object_id=str(object_id),
            timestamp__gte=timezone.now() - timedelta(seconds=seconds),
        )
        if object_name is not None:
            recent = recent.filter(object_name=object_name)
        return recent.exists()
    except Exception:
        return False


def _drop_recent_incident_log(incident_id):
    """Phiếu sự cố và công việc sự cố là cùng một thao tác — chỉ giữ log công việc."""
    if not incident_id:
        return
    try:
        from django.utils import timezone
        from app.models import ActivityLog
        ActivityLog.objects.filter(
            module='incident',
            action='update',
            object_id=str(incident_id),
            timestamp__gte=timezone.now() - timedelta(seconds=8),
        ).delete()
    except Exception:
        pass


# ─── Project ────────────────────────────────────────────────────────────────

@receiver(post_save, sender='app.Project')
def project_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    if not created:
        update_fields = kwargs.get('update_fields')
        if update_fields is not None and set(update_fields) <= _AUTO_PROJECT_UPDATE_FIELDS:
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
    # Không ghi khi hệ thống tự lưu (khởi động container, đồng bộ quyền) — chỉ thao tác UI.
    if not created:
        update_fields = kwargs.get('update_fields')
        if update_fields is not None and set(update_fields) <= {
            'last_login', 'permissions', 'updated_at', 'password',
        }:
            return
        try:
            from app.middleware.current_user import get_current_user
            actor = get_current_user()
        except Exception:
            actor = None
        if actor is None or not getattr(actor, 'is_authenticated', False):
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


# ─── ProjectTask ──────────────────────────────────────────────────────────────

@receiver(pre_save, sender='app.ProjectTask')
@receiver(pre_save, sender='app.PersonnelTask')
@receiver(pre_save, sender='app.ConstructionWork')
def task_activity_pre_save(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _store_task_snapshot(sender, instance)


def _project_task_display(instance, field, value):
    if field == 'status':
        return _choice_label(instance, 'status', value)
    if field == 'priority':
        return _choice_label(instance, 'priority', value)
    if field == 'progress_percent':
        return '—' if value is None else f'{value}%'
    if field == 'phase_id':
        from app.models import ProjectPhase
        return _lookup_label(ProjectPhase, value)
    if field == 'item_id':
        from app.models import ProjectItem
        return _lookup_label(ProjectItem, value)
    if field == 'parent_task_id':
        from app.models import ProjectTask
        return _lookup_label(ProjectTask, value)
    return _fmt_value(value)


def _choice_label(instance, field, value):
    try:
        choices = dict(instance._meta.get_field(field).choices or ())
    except Exception:
        choices = {}
    if value in choices and choices[value]:
        return str(choices[value])
    return _fmt_value(value)


def _project_label_for_task(instance):
    try:
        project = instance.project
    except Exception:
        project = None
    if not project:
        return f'Dự án #{instance.project_id}' if instance.project_id else 'Dự án'
    code = getattr(project, 'code', '') or ''
    name = getattr(project, 'name', '') or ''
    if code and name:
        return f'{code} - {name}'
    return name or code or f'Dự án #{project.pk}'


def _build_project_task_log(instance, created, update_fields):
    old = None if created else _pop_task_snapshot(type(instance), instance)
    diffs = None if created else _task_diff_lines(
        instance, old, _PROJECT_TASK_FIELDS, update_fields, _project_task_display,
    )
    if not created and diffs is not None and not diffs:
        return None

    name = (getattr(instance, 'name', '') or '').strip() or f'Công việc #{instance.pk}'
    detail = _clip(getattr(instance, 'description', '') or '')
    status = _project_task_display(instance, 'status', instance.status)
    progress = _project_task_display(instance, 'progress_percent', instance.progress_percent)
    verb = 'Tạo' if created else 'Cập nhật'
    line = f'{verb} công việc "{name}" — {_project_label_for_task(instance)}'
    if detail:
        line += f': {detail}'
    line += f' ({status}, {progress})'
    return name, line


@receiver(post_save, sender='app.ProjectTask')
def project_task_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    built = _build_project_task_log(instance, created, kwargs.get('update_fields'))
    if not built:
        return
    object_name, description = built
    action = 'create' if created else 'update'
    if _identical_recent_log(action, 'projects', instance.pk, description, object_name=object_name):
        return
    _log(action, 'projects', object_name=object_name, object_id=instance.pk, description=description, scope='task')


@receiver(post_delete, sender='app.ProjectTask')
def project_task_delete_activity(sender, instance, **kwargs):
    name = (getattr(instance, 'name', '') or '').strip() or f'Công việc #{instance.pk}'
    detail = _clip(getattr(instance, 'description', '') or '')
    line = f'Xóa công việc "{name}" — {_project_label_for_task(instance)}'
    if detail:
        line += f': {detail}'
    _log('delete', 'projects', object_name=name, object_id=instance.pk, description=line, scope='task')


# ─── PersonnelTask (phân công) ────────────────────────────────────────────────

def _personnel_display(instance, field, value):
    if field == 'work_type':
        return _choice_label(instance, 'work_type', value)
    if field == 'status':
        return _PERSONNEL_STATUS_LABEL.get(value, _fmt_value(value))
    if field == 'execution_plan_status':
        return _EXEC_PLAN_STATUS_LABEL.get(value, _fmt_value(value))
    if field == 'building_id':
        from app.models import Building
        return _lookup_label(Building, value)
    if field == 'system_type_id':
        from app.models import SystemType
        return _lookup_label(SystemType, value)
    if field == 'leader_id':
        from app.models import User
        return _lookup_label(User, value, attr='full_name')
    if field == 'incident_id':
        if not value:
            return '—'
        from app.models import Incident
        title = _lookup_label(Incident, value, attr='title')
        return title
    if field == 'so_thu_tu_dot':
        return '—' if value in (None, '') else str(value)
    return _fmt_value(value)


def _personnel_object_name(instance):
    building = ''
    system = ''
    try:
        building = instance.building.name if instance.building_id else ''
    except Exception:
        building = ''
    try:
        system = instance.system_type.name if instance.system_type_id else ''
    except Exception:
        system = ''
    if not system:
        system = _personnel_display(instance, 'work_type', instance.work_type)
    parts = [p for p in (system, f'Đợt {instance.so_thu_tu_dot}' if instance.so_thu_tu_dot else '', building) if p]
    return ' · '.join(parts) or f'Phân công #{instance.pk}'


def _build_personnel_task_log(instance, created, update_fields):
    old = None if created else _pop_task_snapshot(type(instance), instance)
    diffs = None if created else _task_diff_lines(
        instance, old, _PERSONNEL_TASK_FIELDS, update_fields, _personnel_display,
    )
    if not created and diffs is not None and not diffs:
        return None

    detail = _clip(getattr(instance, 'description', '') or '')
    remedy = _clip(getattr(instance, 'phuong_an_khac_phuc', '') or '', 80)
    work = _personnel_display(instance, 'work_type', instance.work_type)
    status = _personnel_display(instance, 'status', instance.status)
    place_bits = []
    building = _personnel_display(instance, 'building_id', instance.building_id)
    system = _personnel_display(instance, 'system_type_id', instance.system_type_id)
    if building != '—':
        place_bits.append(building)
    if system != '—':
        place_bits.append(system)
    if instance.so_thu_tu_dot:
        place_bits.append(f'đợt {instance.so_thu_tu_dot}')
    place = ' — '.join(place_bits)
    status_changed = any(line.startswith('- Trạng thái:') for line in (diffs or []))
    if created:
        verb = 'Tạo'
    elif status_changed and instance.status == 'completed':
        verb = 'Hoàn thành'
    else:
        verb = 'Cập nhật'
    line = f'{verb} {work.lower()}'
    if place:
        line += f' — {place}'
    if detail:
        line += f': {detail}'
    elif remedy:
        line += f': {remedy}'
    if not status_changed or instance.status != 'completed':
        line += f' ({status})'
    return _personnel_object_name(instance), line


@receiver(post_save, sender='app.PersonnelTask')
def personnel_task_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    built = _build_personnel_task_log(instance, created, kwargs.get('update_fields'))
    if not built:
        return
    object_name, description = built
    action = 'create' if created else 'update'
    if instance.work_type == 'incident' and instance.incident_id:
        _drop_recent_incident_log(instance.incident_id)
    _log(action, 'assignments', object_name=object_name, object_id=instance.pk, description=description)


# ─── Hạng mục nhỏ (ConstructionWork) ─────────────────────────────────────────

def _construction_display(instance, field, value):
    if field == 'status':
        return _choice_label(instance, 'status', value)
    if field == 'leader_id':
        from app.models import User
        return _lookup_label(User, value, attr='full_name')
    return _fmt_value(value)


def _construction_object_name(instance):
    name = (getattr(instance, 'name', '') or '').strip() or f'Hạng mục nhỏ #{instance.pk}'
    building = (getattr(instance, 'building_name', '') or '').strip()
    if building:
        return f'{name} · {building}'
    return name


def _build_construction_log(instance, created, update_fields):
    old = None if created else _pop_task_snapshot(type(instance), instance)
    diffs = None if created else _task_diff_lines(
        instance, old, _CONSTRUCTION_FIELDS, update_fields, _construction_display,
    )
    if not created and diffs is not None and not diffs:
        return None

    name = (getattr(instance, 'name', '') or '').strip() or f'Hạng mục nhỏ #{instance.pk}'
    detail = _clip(getattr(instance, 'description', '') or '')
    status = _construction_display(instance, 'status', instance.status)
    place_bits = [
        bit for bit in (
            (getattr(instance, 'building_name', '') or '').strip(),
            (getattr(instance, 'system', '') or '').strip(),
        ) if bit
    ]
    status_changed = any(line.startswith('- Trạng thái:') for line in (diffs or []))
    if created:
        verb = 'Tạo'
    elif status_changed and instance.status == 'completed':
        verb = 'Hoàn thành'
    elif status_changed and instance.status == 'cancelled':
        verb = 'Hủy'
    else:
        verb = 'Cập nhật'
    line = f'{verb} hạng mục nhỏ "{name}"'
    if place_bits:
        line += f' — {" — ".join(place_bits)}'
    if detail:
        line += f': {detail}'
    if not (status_changed and instance.status in ('completed', 'cancelled')):
        line += f' ({status})'
    return _construction_object_name(instance), line


@receiver(post_save, sender='app.ConstructionWork')
def construction_work_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    built = _build_construction_log(instance, created, kwargs.get('update_fields'))
    if not built:
        return
    object_name, description = built
    _log('create' if created else 'update', 'construction', object_name=object_name, object_id=instance.pk, description=description)


@receiver(post_delete, sender='app.ConstructionWork')
def construction_work_delete_activity(sender, instance, **kwargs):
    name = (getattr(instance, 'name', '') or '').strip() or f'Hạng mục nhỏ #{instance.pk}'
    building = (getattr(instance, 'building_name', '') or '').strip()
    line = f'Xóa hạng mục nhỏ "{name}"'
    if building:
        line += f' — {building}'
    _log('delete', 'construction', object_name=_construction_object_name(instance), object_id=instance.pk, description=line)


_AUTO_WBS_FIELDS = frozenset({
    'progress_percent', 'planned_progress', 'status', 'weight',
    'start_date', 'planned_end_date', 'updated_at', 'duration_days',
})


def _skip_auto_wbs(created, update_fields):
    if created or update_fields is None:
        return False
    return set(update_fields) <= _AUTO_WBS_FIELDS


@receiver(post_save, sender='app.ProjectPhase')
def project_phase_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw') or _skip_auto_wbs(created, kwargs.get('update_fields')):
        return
    name = getattr(instance, 'name', '') or f'Giai đoạn #{instance.pk}'
    project = ''
    try:
        project = _project_label_for_task(instance)
    except Exception:
        project = ''
    verb = 'Tạo' if created else 'Cập nhật'
    line = f'{verb} giai đoạn "{name}"'
    if project:
        line += f' — {project}'
    _log('create' if created else 'update', 'projects', object_name=name, object_id=instance.pk, description=line)


@receiver(post_delete, sender='app.ProjectPhase')
def project_phase_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Giai đoạn #{instance.pk}'
    _log('delete', 'projects', object_name=name, object_id=instance.pk, description=f'Xóa giai đoạn "{name}"')


@receiver(post_save, sender='app.ProjectItem')
def project_item_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw') or _skip_auto_wbs(created, kwargs.get('update_fields')):
        return
    name = getattr(instance, 'name', '') or f'Hạng mục #{instance.pk}'
    verb = 'Tạo' if created else 'Cập nhật'
    _log(
        'create' if created else 'update', 'projects',
        object_name=name, object_id=instance.pk,
        description=f'{verb} hạng mục "{name}"',
    )


@receiver(post_delete, sender='app.ProjectItem')
def project_item_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Hạng mục #{instance.pk}'
    _log('delete', 'projects', object_name=name, object_id=instance.pk, description=f'Xóa hạng mục "{name}"')


@receiver(post_save, sender='app.MaintenanceReport')
def maintenance_report_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    name = getattr(instance, 'original_name', '') or f'Biên bản #{instance.pk}'
    verb = 'Tải lên' if created else 'Cập nhật'
    _log(
        'create' if created else 'update', 'maintenance',
        object_name=name, object_id=instance.pk,
        description=f'{verb} biên bản bảo trì: {name}',
    )


@receiver(post_delete, sender='app.MaintenanceReport')
def maintenance_report_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'original_name', '') or f'Biên bản #{instance.pk}'
    _log('delete', 'maintenance', object_name=name, object_id=instance.pk,
         description=f'Xóa biên bản bảo trì: {name}')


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


# ─── EquipmentAssetCategory (Quản lý công cụ - dụng cụ) ──────────────────────────────────

@receiver(post_save, sender='app.EquipmentAssetCategory')
def equipment_asset_category_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    name = getattr(instance, 'name', '') or f'Loại công cụ - dụng cụ #{instance.pk}'
    action = 'create' if created else 'update'
    _log(action, 'materials', object_name=name, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} loại công cụ - dụng cụ: {name}')


@receiver(post_delete, sender='app.EquipmentAssetCategory')
def equipment_asset_category_delete_activity(sender, instance, **kwargs):
    name = getattr(instance, 'name', '') or f'Loại công cụ - dụng cụ #{instance.pk}'
    _log('delete', 'materials', object_name=name, object_id=instance.pk,
         description=f'Xóa loại công cụ - dụng cụ: {name}')


# ─── EquipmentAsset ───────────────────────────────────────────────────────────

_ASSET_SYNC_FIELDS = frozenset({
    'lifecycle_status', 'current_project', 'current_building', 'current_holder',
    'current_movement', 'condition_on_hand', 'notes', 'updated_at',
    'current_project_id', 'current_building_id', 'current_holder_id', 'current_movement_id',
})


@receiver(post_save, sender='app.EquipmentAsset')
def equipment_asset_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    # Xuất/điều động đã ghi ở phiếu kho — không ghi thêm dòng cập nhật công cụ - dụng cụ đi kèm.
    if not created:
        update_fields = kwargs.get('update_fields')
        if update_fields is not None and set(update_fields) <= _ASSET_SYNC_FIELDS:
            return
    code = getattr(instance, 'asset_code', '') or ''
    name = getattr(instance, 'name', '') or ''
    label = f'{code} – {name}' if code and name else (name or code or f'Công cụ - Dụng cụ #{instance.pk}')
    action = 'create' if created else 'update'
    _log(action, 'materials', object_name=label, object_id=instance.pk,
         description=f'{"Tạo" if created else "Cập nhật"} công cụ - dụng cụ: {label}')


@receiver(post_delete, sender='app.EquipmentAsset')
def equipment_asset_delete_activity(sender, instance, **kwargs):
    code = getattr(instance, 'asset_code', '') or ''
    name = getattr(instance, 'name', '') or ''
    label = f'{code} – {name}' if code and name else (name or code or f'Công cụ - Dụng cụ #{instance.pk}')
    _log('delete', 'materials', object_name=label, object_id=instance.pk,
         description=f'Xóa công cụ - dụng cụ: {label}')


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


# ─── ResourceFile ─────────────────────────────────────────────────────────────

_RESOURCE_CATEGORY_LABEL = {
    'operation': 'Hướng dẫn vận hành',
    'technical': 'Hồ sơ công trình',
    'system_info': 'Tài liệu kỹ thuật',
}


def _delete_resource_stored_file(instance):
    file_field = getattr(instance, 'file', None)
    name = getattr(file_field, 'name', '') if file_field else ''
    if not name:
        return
    try:
        file_field.delete(save=False)
    except Exception:
        pass


@receiver(post_save, sender='app.ResourceFile')
def resource_file_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    label = getattr(instance, 'name', '') or f'File #{instance.pk}'
    cat = _RESOURCE_CATEGORY_LABEL.get(getattr(instance, 'category', ''), '')
    action = 'create' if created else 'update'
    description = f'{cat}: {label}' if cat else label
    _log(action, 'resources', object_name=label, object_id=instance.pk, description=description)


@receiver(post_delete, sender='app.ResourceFile')
def resource_file_delete_activity(sender, instance, **kwargs):
    label = getattr(instance, 'name', '') or f'File #{instance.pk}'
    cat = _RESOURCE_CATEGORY_LABEL.get(getattr(instance, 'category', ''), '')
    description = f'Xóa {cat}: {label}' if cat else f'Xóa tài liệu: {label}'
    _delete_resource_stored_file(instance)
    _log('delete', 'resources', object_name=label, object_id=instance.pk, description=description)


def _system_config_parts(instance):
    device = getattr(instance, 'device_name', '') or f'Cấu hình #{instance.pk}'
    try:
        site = instance.display_site()
    except Exception:
        site = getattr(instance, 'site_name', '') or ''
    system = ''
    system_obj = getattr(instance, 'system_type', None)
    if system_obj is not None:
        system = getattr(system_obj, 'name', '') or ''
    label = ' / '.join(part for part in (site, system, device) if part)
    return device, label or device


@receiver(post_save, sender='app.SystemDeviceConfig')
def system_device_config_activity(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    device, label = _system_config_parts(instance)
    action = 'create' if created else 'update'
    verb = 'Thêm' if created else 'Sửa'
    _log(action, 'resources', object_name=device, object_id=instance.pk, description=f'{verb} cấu hình: {label}')


@receiver(post_delete, sender='app.SystemDeviceConfig')
def system_device_config_delete_activity(sender, instance, **kwargs):
    device, label = _system_config_parts(instance)
    _log('delete', 'resources', object_name=device, object_id=instance.pk, description=f'Xóa cấu hình: {label}')
