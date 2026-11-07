"""Chốt tháng OT (2026-11-07). Tháng đã chốt:
- không đồng bộ OT từ Lịch công tác (OTSyncService.sync_all), không sửa tay / bỏ khóa dòng OT;
- không duyệt / từ chối / chỉnh giờ / hủy phiếu, không tự hoàn tất (xác nhận muộn, tự đồng ý), không dời phần bù gọi ra.
Người duyệt OT (can_review) chốt; chỉ admin mở chốt, bắt buộc lý do. Bảng chưa migrate → coi như chưa chốt.
"""
from __future__ import annotations

import time as clock

from django.db import connection
from django.utils import timezone

CACHE_SECONDS = 30
_cache = {'at': 0.0, 'months': None, 'ready': False, 'ready_at': 0.0}
LOCKED_ERROR = 'Tháng {m:02d}/{y} đã chốt OT — muốn sửa phải nhờ quản trị viên mở chốt.'


class MonthLocked(Exception):
    pass


def table_ready():
    now = clock.monotonic()
    if _cache['ready'] or now - _cache['ready_at'] < 60:
        return _cache['ready']
    _cache['ready_at'] = now
    try:
        _cache['ready'] = 'overtime_month_locks' in connection.introspection.table_names()
    except Exception:
        _cache['ready'] = False
    return _cache['ready']


def clear_cache():
    _cache.update(at=0.0, months=None)


def locked_months():
    now = clock.monotonic()
    if _cache['months'] is not None and now - _cache['at'] < CACHE_SECONDS:
        return _cache['months']
    months = set()
    if table_ready():
        from app.models import OvertimeMonthLock

        months = set(OvertimeMonthLock.objects.filter(is_locked=True).values_list('year', 'month'))
    _cache.update(at=now, months=months)
    return months


def is_locked(year, month):
    return (int(year), int(month)) in locked_months()


def is_day_locked(day):
    return bool(day) and is_locked(day.year, day.month)


def error_for(day):
    return LOCKED_ERROR.format(m=day.month, y=day.year)


def status(year, month):
    from app.models import OvertimeMonthLock

    row = OvertimeMonthLock.objects.select_related('locked_by', 'unlocked_by').filter(year=year, month=month).first() \
        if table_ready() else None

    def name(user):
        return (user.full_name or user.username or '').strip() if user else ''

    return {
        'ready': table_ready(),
        'locked': bool(row and row.is_locked),
        'locked_by': name(row.locked_by) if row else '',
        'locked_at': row.locked_at.isoformat() if row and row.locked_at else None,
        'unlocked_by': name(row.unlocked_by) if row else '',
        'unlocked_at': row.unlocked_at.isoformat() if row and row.unlocked_at else None,
        'note': row.note if row else '',
    }


def lock(user, year, month, note=''):
    from app.models import OvertimeMonthLock
    from app.services import overtime_sessions as ot

    if not table_ready():
        raise ot.OvertimeError('Chưa chạy migrate cho chốt tháng OT (0198).')
    if not ot.can_review(user):
        raise ot.OvertimeError('Chỉ người duyệt OT chốt tháng được.')
    today = timezone.localdate()
    if (year, month) >= (today.year, today.month):
        raise ot.OvertimeError('Chỉ chốt tháng đã kết thúc.')
    OvertimeMonthLock.objects.update_or_create(year=year, month=month, defaults={
        'is_locked': True, 'locked_by': user, 'locked_at': timezone.now(), 'note': (note or '').strip()[:255],
    })
    clear_cache()
    return status(year, month)


def unlock(user, year, month, reason):
    from app.models import OvertimeMonthLock
    from app.services import overtime_sessions as ot

    if getattr(user, 'role', None) != 'admin':
        raise ot.OvertimeError('Chỉ quản trị viên mở chốt tháng OT.')
    reason = (reason or '').strip()
    if not reason:
        raise ot.OvertimeError('Nhập lý do mở chốt.')
    OvertimeMonthLock.objects.filter(year=year, month=month).update(
        is_locked=False, unlocked_by=user, unlocked_at=timezone.now(), note=f'Mở chốt: {reason}'[:255],
    )
    clear_cache()
    return status(year, month)
