"""Utilities for overtime (ngoài giờ) scheduling."""
from datetime import timedelta

from rest_framework.exceptions import PermissionDenied


OVERTIME_FIELD_NAMES = ('overtime_dates', 'overtime_date_notes')


def _user_has_module_action(user, module, action='view') -> bool:
    try:
        from app.services.role_permissions import resolve_effective_permissions
        perms = resolve_effective_permissions(user) or {}
    except Exception:
        perms = getattr(user, 'permissions', None) or {}
    if not isinstance(perms, dict):
        return False
    mod = perms.get(module)
    return isinstance(mod, dict) and mod.get(action) is True


def user_can_manage_overtime(user) -> bool:
    """
    Được đánh dấu / ghi chú ngoài giờ khi:
    - admin / manager
    - role hr (hoặc role tùy chỉnh) có hr_attendance.edit|create|view
      hoặc hr_schedule.edit
      hoặc assignments_maintenance.edit
    """
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    role = getattr(user, 'role', None)
    if role in ('admin', 'manager'):
        return True
    if role == 'hr':
        return True
    return (
        _user_has_module_action(user, 'hr_attendance', 'edit')
        or _user_has_module_action(user, 'hr_attendance', 'create')
        or _user_has_module_action(user, 'hr_attendance', 'view')
        or _user_has_module_action(user, 'hr_schedule', 'edit')
        or _user_has_module_action(user, 'assignments_maintenance', 'edit')
    )


def assert_can_manage_overtime(user) -> None:
    if not user_can_manage_overtime(user):
        raise PermissionDenied(
            'Không có quyền đánh dấu ngoài giờ. Cần quyền Chấm công / Lịch công tác hoặc vai trò Quản trị / HR.'
        )


def request_updates_overtime_fields(data) -> bool:
    if not data:
        return False
    try:
        keys = data.keys()
    except AttributeError:
        return False
    return any(k in keys for k in OVERTIME_FIELD_NAMES)


def iter_calendar_days(start_dt, end_dt):
    """Yield each calendar date from start_dt through end_dt (inclusive)."""
    if not start_dt:
        return
    start = start_dt.date() if hasattr(start_dt, 'date') else start_dt
    end = start
    if end_dt:
        end = end_dt.date() if hasattr(end_dt, 'date') else end_dt
    if end < start:
        end = start
    current = start
    while current <= end:
        yield current
        current += timedelta(days=1)


def sunday_dates_in_range(start_dt, end_dt):
    """Return YYYY-MM-DD strings for Sat/Sun in [start, end]."""
    return [
        d.isoformat()
        for d in iter_calendar_days(start_dt, end_dt)
        if d.weekday() in (5, 6)
    ]
