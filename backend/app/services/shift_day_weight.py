"""Hệ số ngày công theo ca Sáng / Chiều / Full (Điều phối, Sự cố, Sửa chữa, Hạng mục nhỏ).

- shift trên từng hàng NV×ngày: full=1.0, am=0.5, pm=0.5
- Ca phải nằm trong khung giờ của việc (người dùng chốt 2026-10-30), chỉ ràng buộc ngày đầu / cuối:
  ca Sáng = việc bắt đầu trước giờ nghỉ trưa, ca Chiều = việc kết thúc sau hết nghỉ trưa, chạm cả hai buổi = N;
  mốc nghỉ trưa lấy theo bản **Cài đặt OT** hiệu lực ngày đó (2026-11-19, đồng bộ với việc Dự án —
  `day_shift_bounds`; hiện 11:30 – 13:00), không đọc được thì mặc định của Cài đặt OT.
  việc nằm gọn trong giờ nghỉ trưa được chọn S hoặc C. Giờ 00:00 = không ghi giờ (không ràng buộc);
  giờ kết thúc không sau giờ bắt đầu (vd. Sửa chữa chưa có ngày trả) = không ràng buộc.
  FE mirror: allowedShiftsForWorkDate trong pages/assignments/staffingUtils.js.
"""
from __future__ import annotations

from datetime import date, datetime, time
from typing import Optional, Tuple

from django.utils import timezone

MORNING_BEFORE_MINUTES = 12 * 60   # dự phòng khi không đọc được Cài đặt OT: ca Sáng = bắt đầu trước 12:00
AFTERNOON_AFTER_MINUTES = 13 * 60  # dự phòng: ca Chiều = kết thúc sau 13:00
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


def _minutes(dt: datetime) -> int:
    return dt.hour * 60 + dt.minute


def day_shift_bounds(work_date: date) -> Tuple[int, int]:
    """(phút bắt đầu nghỉ trưa, phút hết nghỉ trưa) của ngày theo bản Cài đặt OT hiệu lực ngày đó.
    Ca Sáng = phần trước mốc đầu, ca Chiều = phần sau mốc sau (cùng `project_day_display.shift_window`)."""
    try:
        from app.services import ot_calc, ot_policy

        try:
            policy = ot_policy.policy_for(work_date)
        except Exception:
            policy = ot_policy.default_policy()  # chưa có bảng / test không DB → mặc định của Cài đặt OT
        lunch_start, lunch_end = ot_calc.hm(policy.lunch_start), ot_calc.hm(policy.lunch_end)
        if 0 < lunch_start < lunch_end < 24 * 60:
            return lunch_start, lunch_end
    except Exception:
        pass
    return MORNING_BEFORE_MINUTES, AFTERNOON_AFTER_MINUTES


def day_portion(
    work_date: date,
    range_start: Optional[datetime],
    range_end: Optional[datetime],
) -> float:
    """Phần ngày của việc trong một ngày làm việc: 1 nếu được ca N, 0,5 nếu chỉ một buổi
    (bắt đầu từ giờ nghỉ trưa / kết thúc trước khi hết nghỉ trưa / nằm gọn giờ nghỉ trưa)."""
    return 1.0 if SHIFT_FULL in allowed_shifts_for_work_date(work_date, range_start, range_end) else 0.5


def day_time_bounds(
    work_date: date,
    range_start: Optional[datetime],
    range_end: Optional[datetime],
) -> Tuple[Optional[int], Optional[int]]:
    """(phút bắt đầu, phút kết thúc) của việc trong ngày work_date; None = không ràng buộc."""
    start_min = end_min = None
    if range_start is not None and range_start.date() == work_date and range_start.time() != time.min:
        start_min = _minutes(range_start)
    if (
        range_end is not None
        and range_end.date() == work_date
        and range_end.time() != time.min
        and (range_start is None or range_end > range_start)
    ):
        end_min = _minutes(range_end)
    return start_min, end_min


def allowed_shifts_for_work_date(
    work_date: date,
    range_start: Optional[datetime],
    range_end: Optional[datetime],
) -> frozenset:
    """Các ca hợp lệ trong một ngày theo khung giờ của việc (giờ local naive)."""
    start_min, end_min = day_time_bounds(work_date, range_start, range_end)
    if start_min is None and end_min is None:
        return frozenset({SHIFT_FULL, SHIFT_AM, SHIFT_PM})
    morning_before, afternoon_after = day_shift_bounds(work_date)
    morning = start_min is None or start_min < morning_before
    afternoon = end_min is None or end_min > afternoon_after
    if not morning and not afternoon:
        # Nằm gọn trong giờ nghỉ trưa
        return frozenset({SHIFT_AM, SHIFT_PM})
    allowed = set()
    if morning:
        allowed.add(SHIFT_AM)
    if afternoon:
        allowed.add(SHIFT_PM)
    if morning and afternoon:
        allowed.add(SHIFT_FULL)
    return frozenset(allowed)


def fit_shift(shift: Optional[str], allowed: frozenset) -> str:
    """Đưa ca về ca hợp lệ gần nhất: giữ nguyên nếu hợp lệ, N → nửa buổi còn lại, S ↔ C."""
    shift = normalize_shift(shift)
    if shift in allowed:
        return shift
    if SHIFT_FULL in allowed:
        return SHIFT_FULL
    return SHIFT_AM if SHIFT_AM in allowed else SHIFT_PM


def fit_rows_to_window(rows_qs, range_start: Optional[datetime], range_end: Optional[datetime]) -> int:
    """Sửa ca của các hàng lưới ngày đầu / cuối không còn nằm trong khung giờ. Trả số hàng đã sửa."""
    edge_days = {d.date() for d in (range_start, range_end) if d is not None}
    if not edge_days:
        return 0
    changed = 0
    for row in rows_qs.filter(work_date__in=edge_days):
        allowed = allowed_shifts_for_work_date(row.work_date, range_start, range_end)
        fitted = fit_shift(row.shift, allowed)
        if fitted != row.shift:
            row.shift = fitted
            row.save(update_fields=['shift'])
            changed += 1
    return changed


def weight_for_work_date(
    work_date: date,
    range_start: Optional[datetime],
    range_end: Optional[datetime],
) -> float:
    return weight_from_shift(infer_shift_for_work_date(work_date, range_start, range_end))


def infer_shift_for_work_date(
    work_date: date,
    range_start: Optional[datetime],
    range_end: Optional[datetime],
) -> str:
    """Ca mặc định cho một ngày: rộng nhất trong các ca hợp lệ (N > S > C)."""
    allowed = allowed_shifts_for_work_date(work_date, range_start, range_end)
    if SHIFT_FULL in allowed:
        return SHIFT_FULL
    return SHIFT_AM if SHIFT_AM in allowed else SHIFT_PM
