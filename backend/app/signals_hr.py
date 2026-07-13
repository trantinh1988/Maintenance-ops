"""
Signals HR – Đồng bộ 2 chiều giữa LeaveRequest ↔ Timesheet.

Chiều 1 (LeaveRequest → Timesheet):
  Khi LeaveRequest được APPROVED → cập nhật tất cả ô ngày tương ứng
  trong Timesheet thành status=LEAVE, source=LEAVE_SYNC.

Chiều 2 (Timesheet → LeaveRequest):
  Khi Admin sửa một ô Timesheet thành LEAVE → tự động tạo LeaveRequest
  với status=APPROVED, source=TIMESHEET_SYNC.

Tránh vòng lặp vô hạn bằng cờ thread-local _hr_sync_in_progress.
"""
from __future__ import annotations

import threading
import logging
from datetime import date, timedelta

from django.db.models.signals import post_save
from django.dispatch import receiver

from app.services.leave_utils import (
    group_consecutive_leave_blocks,
    iter_working_days,
)

logger = logging.getLogger(__name__)

# Cờ thread-local để tránh signal gọi lại chính nó
_sync_flag = threading.local()


def _is_syncing() -> bool:
    return getattr(_sync_flag, 'active', False)


def _set_syncing(value: bool):
    _sync_flag.active = value


# ─── Chiều 1: LeaveRequest → Timesheet ──────────────────────────────────────

@receiver(post_save, sender='app.LeaveRequest')
def sync_leave_to_timesheet(sender, instance, created, **kwargs):
    """
    Khi LeaveRequest chuyển sang APPROVED → stamp LEAVE vào Timesheet.
    Khi LeaveRequest bị CANCELLED/REJECTED (sau khi đã duyệt) → khôi phục FULL.
    """
    if kwargs.get('raw') or _is_syncing():
        return

    try:
        from app.models import Timesheet
        _set_syncing(True)

        leave = instance
        if leave.source == 'TIMESHEET_SYNC':
            return
        if leave.status == 'APPROVED':
            _stamp_leave_on_timesheet(leave, Timesheet)
        elif leave.status in ('CANCELLED', 'REJECTED'):
            _restore_timesheet_from_leave(leave, Timesheet)
    except Exception:
        logger.exception('[HR Signal] sync_leave_to_timesheet failed for LeaveRequest #%s', instance.pk)
    finally:
        _set_syncing(False)


def _stamp_leave_on_timesheet(leave, Timesheet):
    """Tô trạng thái đúng vào Timesheet dựa theo leave_type:
    MORNING → S, AFTERNOON → C, FULL_DAY/MULTI_DAY → LEAVE (X).
    """
    leave_type_to_status = {
        'MORNING':   'MORNING',
        'AFTERNOON': 'AFTERNOON',
        'FULL_DAY':  'LEAVE',
        'MULTI_DAY': 'LEAVE',
    }
    ts_status = leave_type_to_status.get(leave.leave_type, 'LEAVE')
    days = _iter_leave_days(leave)
    for d in days:
        Timesheet.objects.update_or_create(
            employee=leave.employee,
            year=d.year,
            month=d.month,
            day=d.day,
            defaults={
                'status': ts_status,
                'source': 'LEAVE_SYNC',
                'note': f'Đơn nghỉ #{leave.pk}: {leave.reason or "Nghỉ phép"}',
            },
        )


def _restore_timesheet_from_leave(leave, Timesheet):
    """Khi đơn nghỉ bị hủy/từ chối → đặt lại FULL cho các ô LEAVE_SYNC."""
    days = _iter_leave_days(leave)
    for d in days:
        Timesheet.objects.filter(
            employee=leave.employee,
            year=d.year,
            month=d.month,
            day=d.day,
            source='LEAVE_SYNC',
        ).update(
            status='FULL',
            source='MANUAL',
            note=f'Khôi phục: đơn nghỉ #{leave.pk} bị {leave.get_status_display()}',
        )


def _iter_leave_days(leave):
    """Sinh các ngày nghỉ trong khoảng [start_date, end_date], bỏ qua Chủ nhật."""
    yield from iter_working_days(leave.start_date, leave.end_date)


def _rebuild_timesheet_sync_leaves(employee, year: int, month: int):
    """
    Quét bảng công tháng → gộp các ngày nghỉ liền kề thành 1 LeaveRequest.
    Ví dụ: 9/7–13/7 (qua CN) → 1 đơn MULTI_DAY, duration = 4 ngày.
    """
    from app.models import LeaveRequest, Timesheet

    leave_statuses = ('LEAVE', 'MORNING', 'AFTERNOON')
    rows = list(Timesheet.objects.filter(
        employee=employee,
        year=year,
        month=month,
        status__in=leave_statuses,
        source=Timesheet.Source.MANUAL,
    ).order_by('day'))

    status_by_day = {row.day: row.status for row in rows}
    leave_dates = [date(year, month, day) for day in status_by_day]
    blocks = group_consecutive_leave_blocks(leave_dates)

    month_start = date(year, month, 1)
    if month == 12:
        month_end = date(year + 1, 1, 1) - timedelta(days=1)
    else:
        month_end = date(year, month + 1, 1) - timedelta(days=1)

    LeaveRequest.objects.filter(
        employee=employee,
        source=LeaveRequest.Source.TIMESHEET_SYNC,
        start_date__lte=month_end,
        end_date__gte=month_start,
    ).delete()

    for block_start, block_end in blocks:
        working_count = sum(1 for _ in iter_working_days(block_start, block_end))
        if working_count <= 1:
            day_num = block_start.day
            ts_status = status_by_day.get(day_num, 'LEAVE')
            status_to_type = {
                'MORNING': LeaveRequest.LeaveType.MORNING,
                'AFTERNOON': LeaveRequest.LeaveType.AFTERNOON,
                'LEAVE': LeaveRequest.LeaveType.FULL_DAY,
            }
            leave_type = status_to_type.get(ts_status, LeaveRequest.LeaveType.FULL_DAY)
        else:
            leave_type = LeaveRequest.LeaveType.MULTI_DAY
        LeaveRequest.objects.create(
            employee=employee,
            start_date=block_start,
            end_date=block_end,
            leave_type=leave_type,
            reason='Cập nhật từ bảng công',
            status=LeaveRequest.Status.APPROVED,
            source=LeaveRequest.Source.TIMESHEET_SYNC,
        )


# ─── Chiều 2: Timesheet → LeaveRequest ──────────────────────────────────────

@receiver(post_save, sender='app.Timesheet')
def sync_timesheet_to_leave(sender, instance, created, **kwargs):
    """
    Khi Admin sửa ô bảng công → gộp các ngày nghỉ liền kề thành 1 LeaveRequest.
    Chỉ trigger khi source=MANUAL, không trigger khi source=LEAVE_SYNC.
    """
    if kwargs.get('raw') or _is_syncing():
        return

    ts = instance
    if ts.source != 'MANUAL':
        return

    try:
        _set_syncing(True)
        _rebuild_timesheet_sync_leaves(ts.employee, ts.year, ts.month)
    except Exception:
        logger.exception('[HR Signal] sync_timesheet_to_leave failed for Timesheet #%s', instance.pk)
    finally:
        _set_syncing(False)


