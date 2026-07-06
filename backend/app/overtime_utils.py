"""Utilities for Sunday overtime (ngoài giờ) scheduling."""
from datetime import timedelta

from rest_framework.exceptions import PermissionDenied


OVERTIME_FIELD_NAMES = ('overtime_dates', 'overtime_date_notes')


def user_can_manage_overtime(user) -> bool:
    return bool(user and user.is_authenticated and getattr(user, 'role', None) in ('admin', 'manager'))


def assert_can_manage_overtime(user) -> None:
    if not user_can_manage_overtime(user):
        raise PermissionDenied('Chỉ quản trị viên và quản lý mới được đánh dấu ngoài giờ.')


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
