"""Hệ số ngày công theo ca Sáng / Chiều / Full (Điều phối + Hạng mục nhỏ).

- shift trên từng hàng NV×ngày: full=1.0, am=0.5, pm=0.5
- Fallback theo thời gian Task (clip ngày + mốc 13:00) khi suy ca mặc định / backfill
"""
from __future__ import annotations

from datetime import date, datetime, time
from typing import Optional, Tuple

from django.utils import timezone

SHIFT_NOON_MINUTES = 13 * 60  # 13:00
SHIFT_FULL = 'full'
SHIFT_AM = 'am'
SHIFT_PM = 'pm'
VALID_SHIFTS = frozenset({SHIFT_FULL, SHIFT_AM, SHIFT_PM})
SHIFT_WEIGHT = {
    SHIFT_FULL: 1.0,
    SHIFT_AM: 0.5,
    SHIFT_PM: 0.5,
}


def weight_from_shift(shift: Optional[str]) -> float:
    if not shift:
        return 1.0
    return float(SHIFT_WEIGHT.get(str(shift).lower(), 1.0))


def normalize_shift(value, *, default: str = SHIFT_FULL) -> str:
    raw = str(value or '').strip().lower()
    if raw in VALID_SHIFTS:
        return raw
    return default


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
    """Hệ số ca suy từ khoảng giờ trong một ngày lịch (fallback)."""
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


def infer_shift_for_work_date(
    work_date: date,
    range_start: Optional[datetime],
    range_end: Optional[datetime],
) -> str:
    """Suy ca mặc định từ thời gian Task cho một ngày."""
    weight = weight_for_work_date(work_date, range_start, range_end)
    if weight >= 1.0:
        return SHIFT_FULL
    day_start, day_end = clip_range_to_work_date(range_start, range_end, work_date)
    start_mins = day_start.hour * 60 + day_start.minute
    if start_mins >= SHIFT_NOON_MINUTES:
        return SHIFT_PM
    return SHIFT_AM
