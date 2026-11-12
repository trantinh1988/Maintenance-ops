"""
Signals HR – Đồng bộ 2 chiều giữa LeaveRequest ↔ Timesheet.

Chiều 1 (LeaveRequest → Timesheet):
  Khi LeaveRequest được APPROVED → cập nhật tất cả ô ngày tương ứng
  trong Timesheet thành status=LEAVE, source=LEAVE_SYNC.

Chiều 2 (Timesheet → LeaveRequest):
  Khi Admin sửa một ô Timesheet thành LEAVE → tự động tạo LeaveRequest
  với status=APPROVED, source=TIMESHEET_SYNC.
  Khi Admin đổi ô về FULL (N) → xóa/tái tạo đơn TIMESHEET_SYNC cho đúng
  các ngày nghỉ còn lại trên bảng công.

Tránh vòng lặp vô hạn bằng cờ thread-local _hr_sync_in_progress.
"""
from __future__ import annotations

import threading
import logging
from datetime import date, timedelta

from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from app.services.leave_utils import (
    group_consecutive_leave_blocks,
    iter_working_days,
)

logger = logging.getLogger(__name__)

LEAVE_TS_STATUSES = ('LEAVE', 'MORNING', 'AFTERNOON')

# Cờ thread-local để tránh signal gọi lại chính nó
_sync_flag = threading.local()


def _is_syncing() -> bool:
    return getattr(_sync_flag, 'active', False)


def _set_syncing(value: bool):
    _sync_flag.active = value


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    month_start = date(year, month, 1)
    if month == 12:
        month_end = date(year + 1, 1, 1) - timedelta(days=1)
    else:
        month_end = date(year, month + 1, 1) - timedelta(days=1)
    return month_start, month_end


# ─── Chiều 1: LeaveRequest → Timesheet ──────────────────────────────────────

@receiver(pre_save, sender='app.LeaveRequest')
def cache_leave_before_save(sender, instance, **kwargs):
    """Lưu khoảng ngày / trạng thái cũ để chỉnh Timesheet khi sửa đơn đã duyệt."""
    if kwargs.get('raw') or _is_syncing() or not instance.pk:
        return
    try:
        from app.models import LeaveRequest
        old = LeaveRequest.objects.filter(pk=instance.pk).only(
            'start_date', 'end_date', 'status', 'leave_type', 'source',
        ).first()
        if not old:
            return
        instance._prev_start = old.start_date
        instance._prev_end = old.end_date
        instance._prev_status = old.status
        instance._prev_leave_type = old.leave_type
        instance._prev_source = old.source
    except Exception:
        logger.exception('[HR Signal] cache_leave_before_save failed for LeaveRequest #%s', instance.pk)


@receiver(post_save, sender='app.LeaveRequest')
def sync_leave_to_timesheet(sender, instance, created, **kwargs):
    """
    Khi LeaveRequest chuyển sang APPROVED → stamp LEAVE vào Timesheet.
    Khi LeaveRequest bị CANCELLED/REJECTED (sau khi đã duyệt) → khôi phục FULL.
    Khi sửa đơn đã duyệt → khôi phục ngày cũ không còn trong khoảng mới.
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
            prev_status = getattr(leave, '_prev_status', None)
            if prev_status == 'APPROVED' and hasattr(leave, '_prev_start') and hasattr(leave, '_prev_end'):
                _restore_days_not_in_leave(
                    leave.employee,
                    leave._prev_start,
                    leave._prev_end,
                    leave.start_date,
                    leave.end_date,
                    Timesheet,
                    leave_pk=leave.pk,
                )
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
    Bỏ Chủ nhật, ngày lễ và ngày từ lúc nghỉ việc (giống bảng công).
    """
    leave_type_to_status = {
        'MORNING':   'MORNING',
        'AFTERNOON': 'AFTERNOON',
        'FULL_DAY':  'LEAVE',
        'MULTI_DAY': 'LEAVE',
    }
    from app.models import PublicHoliday

    ts_status = leave_type_to_status.get(leave.leave_type, 'LEAVE')
    days = list(_iter_leave_days(leave))
    if not days:
        return
    # Ngày lễ và ngày từ lúc nghỉ việc không có ô công → không tạo ô nghỉ phép
    holidays = set(
        PublicHoliday.objects.filter(date__gte=days[0], date__lte=days[-1]).values_list('date', flat=True)
    )
    employee = leave.employee
    cutoff = employee.termination_date if employee.is_terminated else None
    for d in days:
        if d in holidays or (cutoff and d >= cutoff):
            continue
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


def _restore_days_not_in_leave(employee, old_start, old_end, new_start, new_end, Timesheet, leave_pk=None):
    """Khôi phục FULL cho các ngày đã bỏ khỏi khoảng nghỉ khi sửa đơn."""
    old_days = set(iter_working_days(old_start, old_end))
    new_days = set(iter_working_days(new_start, new_end))
    note = f'Khôi phục: đơn nghỉ #{leave_pk} đã chỉnh sửa' if leave_pk else 'Khôi phục: đơn nghỉ đã chỉnh sửa'
    for d in old_days - new_days:
        Timesheet.objects.filter(
            employee=employee,
            year=d.year,
            month=d.month,
            day=d.day,
            source='LEAVE_SYNC',
        ).update(
            status='FULL',
            source='MANUAL',
            note=note,
        )


def _iter_leave_days(leave):
    """Sinh các ngày nghỉ trong khoảng [start_date, end_date], bỏ qua Chủ nhật."""
    yield from iter_working_days(leave.start_date, leave.end_date)


def _cancel_orphan_manual_leaves(employee, year: int, month: int):
    """
    Hủy đơn MANUAL đã duyệt nếu trong tháng không còn ngày nghỉ nào trên bảng công.
    Ví dụ: đổi ô X/S/C → V cả ngày → đơn nghỉ tương ứng biến mất khỏi tab Nghỉ phép.
    """
    from app.models import LeaveRequest, Timesheet

    month_start, month_end = _month_bounds(year, month)
    leave_dates = {
        date(year, month, day)
        for day in Timesheet.objects.filter(
            employee=employee,
            year=year,
            month=month,
            status__in=LEAVE_TS_STATUSES,
        ).values_list('day', flat=True)
    }

    manuals = LeaveRequest.objects.filter(
        employee=employee,
        source=LeaveRequest.Source.MANUAL,
        status=LeaveRequest.Status.APPROVED,
        start_date__lte=month_end,
        end_date__gte=month_start,
    )
    for leave in manuals:
        days_in_month = [
            d for d in iter_working_days(leave.start_date, leave.end_date)
            if d.year == year and d.month == month
        ]
        if not days_in_month:
            continue
        if any(d in leave_dates for d in days_in_month):
            continue
        leave.status = LeaveRequest.Status.CANCELLED
        leave.save(update_fields=['status', 'updated_at'])


def _rebuild_timesheet_sync_leaves(employee, year: int, month: int):
    """
    Quét bảng công tháng → gộp các ngày nghỉ liền kề thành 1 LeaveRequest.
    Ví dụ: 9/7–13/7 (qua CN) → 1 đơn MULTI_DAY, duration = 4 ngày.
    Đổi ô nghỉ về V (FULL) → xóa đơn TIMESHEET_SYNC cũ và chỉ tạo lại từ ngày còn nghỉ.
    """
    from app.models import LeaveRequest, Timesheet

    rows = list(Timesheet.objects.filter(
        employee=employee,
        year=year,
        month=month,
        status__in=LEAVE_TS_STATUSES,
        source=Timesheet.Source.MANUAL,
    ).order_by('day'))

    status_by_day = {row.day: row.status for row in rows}
    leave_dates = [date(year, month, day) for day in status_by_day]
    blocks = group_consecutive_leave_blocks(leave_dates)

    month_start, month_end = _month_bounds(year, month)

    with transaction.atomic():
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

        _cancel_orphan_manual_leaves(employee, year, month)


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




# ─── Cờ «Trùng ngày nghỉ» của phiếu OT theo bảng công / đơn nghỉ hiện tại ──────

def _queue_ot_leave_refresh(user_id, days):
    def run():
        try:
            from app.services.overtime_sessions import refresh_leave_flags_for
            refresh_leave_flags_for([user_id], days)
        except Exception:
            logger.exception('[HR Signal] refresh OT leave flags failed for user #%s', user_id)
    transaction.on_commit(run)


@receiver(post_save, sender='app.Timesheet')
def refresh_ot_leave_flag_on_timesheet(sender, instance, **kwargs):
    """Đổi ô bảng công (vd. đánh nghỉ bù B sau khi đã bắt đầu OT) → gỡ / gắn lại cờ trên phiếu OT ngày đó."""
    if kwargs.get('raw') or (kwargs.get('created') and instance.status not in ('LEAVE', 'ABSENT')):
        return
    try:
        day = date(instance.year, instance.month, instance.day)
    except (TypeError, ValueError):
        return
    _queue_ot_leave_refresh(instance.employee_id, [day])


@receiver(post_save, sender='app.LeaveRequest')
def refresh_ot_leave_flag_on_leave(sender, instance, **kwargs):
    if kwargs.get('raw') or not instance.start_date or not instance.end_date:
        return
    span = (instance.end_date - instance.start_date).days
    if span < 0 or span > 62:
        return
    _queue_ot_leave_refresh(instance.employee_id,
                            [instance.start_date + timedelta(days=i) for i in range(span + 1)])
