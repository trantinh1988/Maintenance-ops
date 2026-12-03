"""Planned progress, variance, SPI — schedule performance metrics."""
from __future__ import annotations

from datetime import date
from typing import Optional, Tuple


SCHEDULE_STATUS_THRESHOLD = 5


def overdue_task_q(as_of: Optional[date] = None):
    """
    Công việc quá hạn: quá ngày hạn mà chưa hoàn thành — không chờ rollup gắn status='overdue'
    (status chỉ được tính lại khi có người sửa dự án hoặc job hằng ngày).
    """
    from django.db.models import Q

    as_of = as_of or date.today()
    return Q(status='overdue') | (Q(due_date__lt=as_of) & ~Q(status='completed') & Q(progress_percent__lt=100))


def project_days_remaining(project, as_of: Optional[date] = None) -> Optional[int]:
    """Số ngày tới hạn kết thúc dự kiến; âm = đã quá hạn. None khi chưa có hạn hoặc đã xong."""
    if not project.planned_end_date:
        return None
    if project.status in ('accepted', 'closed', 'cancelled') or int(project.overall_progress or 0) >= 100:
        return None
    return (project.planned_end_date - (as_of or date.today())).days


def calc_duration_days(start_date, finish_date) -> Optional[int]:
    if not start_date or not finish_date:
        return None
    days = (finish_date - start_date).days + 1
    return max(days, 1)


def calc_elapsed_days(start_date, finish_date, as_of: Optional[date] = None) -> Optional[int]:
    """Inclusive elapsed calendar days from start through as_of (capped at duration)."""
    if not start_date or not finish_date:
        return None
    as_of = as_of or date.today()
    duration = calc_duration_days(start_date, finish_date)
    if not duration:
        return None
    if as_of < start_date:
        return 0
    if as_of >= finish_date:
        return duration
    return (as_of - start_date).days + 1


def calc_remaining_days(
    start_date,
    finish_date,
    as_of: Optional[date] = None,
    progress_percent: int = 0,
) -> Optional[int]:
    """Calendar days remaining in the schedule window (0 when complete)."""
    if int(progress_percent or 0) >= 100:
        return 0
    duration = calc_duration_days(start_date, finish_date)
    elapsed = calc_elapsed_days(start_date, finish_date, as_of)
    if duration is None or elapsed is None:
        return None
    return max(duration - elapsed, 0)


def calc_planned_progress(
    start_date,
    finish_date,
    as_of: Optional[date] = None,
) -> int:
    """
    Kế hoạch tới hôm nay (%) — chỉ tính những ngày ĐÃ QUA TRỌN (chủ app chốt 2026-12-03, lộ trình G1).

    total_days đếm cả hai đầu (Thứ 2–Thứ 4 = 3 ngày). Ngày đang diễn ra chưa tính: Thứ 2 (ngày đầu) = 0%,
    Thứ 3 = round(1/3*100) = 33%. Trước đó đếm trọn hôm nay nên ngày đầu đã 33% kế hoạch → dự án / công việc
    vừa bắt đầu, đội đang làm, đã bị báo «chậm 33%» (TTTM Sense City 03/12/2026).
    Giữ mốc cũ: từ ngày kết thúc trở đi = 100% (việc một ngày đúng ngày của nó = 100%, xong trong ngày không
    bị coi là vượt kế hoạch — test_project_rollup).
    """
    if not start_date or not finish_date:
        return 0
    as_of = as_of or date.today()
    if as_of < start_date:
        return 0
    if as_of >= finish_date:
        return 100
    total_days = (finish_date - start_date).days + 1  # inclusive duration
    if total_days <= 0:
        return 100
    elapsed = (as_of - start_date).days  # ngày đã qua trọn (0 vào ngày bắt đầu)
    return min(100, max(0, round(elapsed / total_days * 100)))


def calc_variance(actual: int, planned: int) -> int:
    return int(actual or 0) - int(planned or 0)


def calc_spi(actual: int, planned: int) -> Optional[float]:
    if not planned or planned <= 0:
        return None
    return round(float(actual or 0) / float(planned), 2)


def calc_schedule_status(variance: int, threshold: int = SCHEDULE_STATUS_THRESHOLD) -> str:
    if variance > threshold:
        return 'ahead'
    if variance < -threshold:
        return 'behind'
    return 'on_track'


def schedule_metrics(actual: int, planned: int) -> dict:
    variance = calc_variance(actual, planned)
    return {
        'planned_progress': int(planned or 0),
        'actual_progress': int(actual or 0),
        'variance_percent': variance,
        'spi': calc_spi(actual, planned),
        'schedule_status': calc_schedule_status(variance),
    }
