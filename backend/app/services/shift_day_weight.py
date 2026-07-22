"""Hệ số ngày công theo ca Sáng / Chiều (Điều phối + Hạng mục nhỏ).

Quy tắc:
- Chỉ sáng (kết thúc <= 13:00): 0.5
- Chỉ chiều (bắt đầu >= 13:00): 0.5
- Từ sáng kéo sau 13:00 (start < 13:00 và end > 13:00): 1.0
"""
from __future__ import annotations

from datetime import date, datetime, time
from typing import Optional, Tuple

from django.utils import timezone

SHIFT_NOON_MINUTES = 13 * 60  # 13:00


def to_local_datetime(value) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            return timezone.localtime(value).replace(tzinfo=None)
        return value
    if isinstance(value, date) and not isinstance(value, datetime):
        return datetime.combine(value, time.min)
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        try:
            if 'T' in raw or ' ' in raw:
                dt = datetime.fromisoformat(raw.replace('Z', '+00:00'))
                if timezone.is_aware(dt):
                    return timezone.localtime(dt).replace(tzinfo=None)
                return dt
            d = date.fromisoformat(raw[:10])
            return datetime.combine(d, time.min)
        except ValueError:
            return None
    return None


def get_shift_day_weight(day_start: datetime, day_end: datetime) -> float:
    """Hệ số ca cho một đoạn thời gian trong cùng một ngày lịch."""
    if day_start is None or day_end is None:
        return 1.0
    if day_end < day_start:
        day_start, day_end = day_end, day_start

    start_mins = day_start.hour * 60 + day_start.minute
    end_mins = day_end.hour * 60 + day_end.minute

    if start_mins < SHIFT_NOON_MINUTES and end_mins > SHIFT_NOON_MINUTES:
        return 1.0
    if end_mins <= SHIFT_NOON_MINUTES:
        return 0.5
    if start_mins >= SHIFT_NOON_MINUTES:
        return 0.5
    return 1.0


def clip_range_to_work_date(
    range_start: Optional[datetime],
    range_end: Optional[datetime],
    work_date: date,
) -> Tuple[datetime, datetime]:
    """Cắt khoảng start–end vào một ngày lịch (local naive)."""
    day_start = datetime.combine(work_date, time.min)
    day_end = datetime.combine(work_date, time(23, 59, 59))

    if range_start is not None and range_start.date() == work_date:
        start = range_start
    else:
        start = day_start

    if range_end is not None and range_end.date() == work_date:
        end = range_end
    else:
        end = day_end

    if end < start:
        end = start
    return start, end


def weight_for_work_date(
    work_date: date,
    range_start: Optional[datetime],
    range_end: Optional[datetime],
) -> float:
    day_start, day_end = clip_range_to_work_date(range_start, range_end, work_date)
    return get_shift_day_weight(day_start, day_end)
