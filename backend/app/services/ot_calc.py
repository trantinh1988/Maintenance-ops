"""Bộ tính giờ OT theo đặc tả OT v1.0 mục 9 — hàm thuần, không đọc DB.

Đầu vào: giờ bắt đầu / kết thúc (giờ máy chủ lúc nhận ảnh), một bản thông số OvertimePolicy (bản hiệu lực ở
ngày bắt đầu phiếu) và tập ngày lễ. Đầu ra: phút theo loại ngày, phút đêm, phút bù tối thiểu.

Luật:
- Cắt [bắt đầu, kết thúc) theo từng ngày lịch (qua nửa đêm = hai ngày).
- Loại ngày: Lễ > Nghỉ hằng tuần > Thường. Thứ Bảy không có giờ hành chính = ngày nghỉ.
- Ngày thường: chỉ tính phần ngoài các khung giờ hành chính, không tính khung nghỉ trưa.
- Ngày nghỉ / lễ: tính hết, trừ nghỉ trưa nếu bật «Trừ nghỉ trưa ngày nghỉ / lễ».
- Phút đêm (mặc định 22:00–6:00) = phần đã tính rơi vào khung đêm, ghi riêng (không cộng thêm).
- B2 (làm ngoài giờ) dưới ngưỡng → hủy phiếu. B1 / B3 có «phải đến công trình khác» → bù lên mức tối thiểu
  gọi ra; các lần gọi gộp cụm thì so tổng thực tế của cụm, phần bù ghi ở phiếu cuối cụm.
- Làm tròn xuống theo bước, sau ngưỡng và mức tối thiểu.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, time, timedelta

from django.utils import timezone

DAY_MINUTES = 24 * 60
NORMAL = 'normal'
REST = 'rest'
HOLIDAY = 'holiday'
DAY_TYPE_LABEL = {NORMAL: 'Ngày thường', REST: 'Ngày nghỉ', HOLIDAY: 'Ngày lễ'}

SOURCE_PLANNED = 'A'
SOURCE_URGENT = 'B1'
SOURCE_OVERRUN = 'B2'
SOURCE_REQUESTED = 'B3'
SOURCE_TRAVEL_OUT = 'T1'
SOURCE_TRAVEL_BACK = 'T2'
TRAVEL_SOURCES = (SOURCE_TRAVEL_OUT, SOURCE_TRAVEL_BACK)
TRAVEL_RATE = 1  # quy định công ty: giờ di chuyển nhân hệ số 1 mọi loại ngày (người dùng chốt 2026-11-19)


def hm(value):
    """'HH:MM' / time → phút trong ngày."""
    if isinstance(value, time):
        return value.hour * 60 + value.minute
    hours, minutes = str(value).strip().split(':')[:2]
    return int(hours) * 60 + int(minutes)


def business_windows(day, policy):
    """Khung giờ hành chính của một ngày làm việc, dạng [(phút bắt đầu, phút kết thúc)]."""
    raw = policy.saturday_hours if day.weekday() == 5 else policy.weekday_hours
    return sorted((hm(start), hm(end)) for start, end in (raw or []))


def day_type(day, policy, holidays):
    if day in holidays:
        return HOLIDAY
    if day.weekday() in (policy.weekly_off_days or []):
        return REST
    if day.weekday() == 5 and not policy.saturday_hours:
        return REST
    return NORMAL


def _cut(parts, start, end):
    """Bỏ [start, end) khỏi danh sách khoảng."""
    result = []
    for a, b in parts:
        if end <= a or start >= b:
            result.append((a, b))
            continue
        if a < start:
            result.append((a, start))
        if end < b:
            result.append((end, b))
    return result


def _overlap(parts, windows):
    return sum(max(0, min(b, wb) - max(a, wa)) for a, b in parts for wa, wb in windows)


def _night_windows(policy):
    start, end = hm(policy.night_start), hm(policy.night_end)
    if start == end:
        return []
    if start < end:
        return [(start, end)]
    return [(start, DAY_MINUTES), (0, end)]


@dataclass
class Split:
    normal: int = 0
    rest: int = 0
    holiday: int = 0
    night: int = 0
    days: list = field(default_factory=list)

    @property
    def total(self):
        return self.normal + self.rest + self.holiday


def _local(moment):
    if timezone.is_aware(moment):
        return timezone.localtime(moment)
    return moment


def split_minutes(start, end, policy, holidays=frozenset()):
    """Phút OT theo loại ngày + phút đêm, chưa áp ngưỡng / tối thiểu / làm tròn."""
    start, end = _local(start), _local(end)
    result = Split()
    if end <= start:
        return result
    lunch = (hm(policy.lunch_start), hm(policy.lunch_end))
    night = _night_windows(policy)
    day = start.date()
    while day <= end.date():
        day_start = datetime.combine(day, time.min, tzinfo=start.tzinfo)
        a = max(0, int((start - day_start).total_seconds() // 60))
        b = min(DAY_MINUTES, int((end - day_start).total_seconds() // 60))
        if a < b:
            kind = day_type(day, policy, holidays)
            parts = [(a, b)]
            if kind == NORMAL:
                for wa, wb in business_windows(day, policy):
                    parts = _cut(parts, wa, wb)
                parts = _cut(parts, *lunch)
            elif policy.deduct_lunch_off_days:
                parts = _cut(parts, *lunch)
            counted = sum(pb - pa for pa, pb in parts)
            night_minutes = _overlap(parts, night)
            setattr(result, kind, getattr(result, kind) + counted)
            result.night += night_minutes
            result.days.append({'date': day, 'type': kind, 'minutes': counted, 'night': night_minutes})
        day += timedelta(days=1)
    return result


def travel_split(start, end, policy, holidays=frozenset()):
    """Phút di chuyển (người dùng chốt 2026-11-19): ngày làm việc chỉ tính phần TRƯỚC giờ vào ca sáng và SAU giờ hết
    ca chiều (khoảng giữa — gồm nghỉ trưa — là giờ làm bình thường); ngày nghỉ hằng tuần / lễ tính cả khoảng.
    Không tách phút đêm (không phụ cấp đêm), không trừ nghỉ trưa / nghỉ giữa ca. Chưa làm tròn.
    Phút ghi theo loại ngày chỉ để hiển thị — mọi loại đều hệ số TRAVEL_RATE."""
    start, end = _local(start), _local(end)
    result = Split()
    if end <= start:
        return result
    day = start.date()
    while day <= end.date():
        day_start = datetime.combine(day, time.min, tzinfo=start.tzinfo)
        a = max(0, int((start - day_start).total_seconds() // 60))
        b = min(DAY_MINUTES, int((end - day_start).total_seconds() // 60))
        if a < b:
            kind = day_type(day, policy, holidays)
            parts = [(a, b)]
            windows = business_windows(day, policy) if kind == NORMAL else []
            if windows:
                parts = _cut(parts, windows[0][0], windows[-1][1])
            counted = sum(pb - pa for pa, pb in parts)
            setattr(result, kind, getattr(result, kind) + counted)
            result.days.append({'date': day, 'type': kind, 'minutes': counted, 'night': 0})
        day += timedelta(days=1)
    return result


def _business_blocks(start, end, policy, holidays):
    """Các đoạn giờ hành chính (đầu ca sáng → hết ca chiều, gồm nghỉ trưa) giao với [start, end), theo thứ tự.
    `policy` = một bản Cài đặt OT hoặc hàm ngày → bản của ngày đó."""
    blocks = []
    day = start.date()
    while day <= end.date():
        pol = policy(day) if callable(policy) else policy
        if day_type(day, pol, holidays) == NORMAL:
            windows = business_windows(day, pol)
            if windows:
                day_start = datetime.combine(day, time.min, tzinfo=start.tzinfo)
                a = max(start, day_start + timedelta(minutes=windows[0][0]))
                b = min(end, day_start + timedelta(minutes=windows[-1][1]))
                if a < b:
                    blocks.append((a, b))
        day += timedelta(days=1)
    return blocks


def edge_pieces(start, end, policy, holidays=frozenset()):
    """Phần có thể là OT của một khung thực hiện trên phiếu (bắt đầu → xong), người dùng chốt 2026-11-27.

    Khung trên phiếu Sự cố / Sửa chữa kéo qua nhiều ngày không có nghĩa là đội làm suốt: khoảng ngoài giờ nằm KẸP
    GIỮA hai đoạn giờ hành chính của khung (đêm, Chủ nhật ở giữa) là lúc nghỉ → bỏ. Chỉ giữ phần ngoài giờ dính
    vào đầu khung (bắt đầu trước giờ vào ca) và cuối khung (xong sau giờ hết ca).

    - Khung có ≤ 1 đoạn giờ hành chính → [(start, end)] (split_minutes tự bỏ phần trong giờ: 06:00 → 19:00 = 4 giờ,
      20:00 → 02:00 = 6 giờ).
    - ≥ 2 đoạn → tối đa hai khoảng: [start, đầu đoạn đầu) và [cuối đoạn cuối, end); khoảng rỗng bị bỏ.
      25/11 09:13 → 26/11 14:04 = [] ; 25/11 09:13 → 26/11 19:00 = [(26/11 17:00, 19:00)].
    """
    start, end = _local(start), _local(end)
    if end <= start:
        return []
    blocks = _business_blocks(start, end, policy, holidays)
    if len(blocks) <= 1:
        return [(start, end)]
    pieces = [(start, blocks[0][0]), (blocks[-1][1], end)]
    return [(a, b) for a, b in pieces if a < b]


def cluster_bonus(actual_minutes, minimum):
    """Phần bù cho cả cụm gọi ra (ghi ở phiếu cuối cụm)."""
    return max(0, int(minimum) - sum(int(m) for m in actual_minutes))


@dataclass
class Result:
    cancelled: bool = False
    normal: int = 0
    rest: int = 0
    holiday: int = 0
    night: int = 0
    bonus: int = 0
    bonus_type: str = NORMAL
    actual: int = 0
    days: list = field(default_factory=list)

    @property
    def total(self):
        return self.normal + self.rest + self.holiday + self.bonus


def applies_callout_minimum(source, must_travel=False):
    """Mức tối thiểu gọi ra: B1 luôn áp; B3 khi tích «Phải đến công trình khác»; A / B2 không áp."""
    return source == SOURCE_URGENT or (source == SOURCE_REQUESTED and must_travel)


def compute(source, start, end, policy, holidays=frozenset(), *, must_travel=False, cluster_prior_actual=0):
    """Kết quả một phiếu. cluster_prior_actual = tổng phút thực tế các phiếu trước trong cùng cụm gọi ra."""
    split = split_minutes(start, end, policy, holidays)
    actual = split.total
    result = Result(normal=split.normal, rest=split.rest, holiday=split.holiday, night=split.night,
                    actual=actual, days=split.days)
    if source == SOURCE_OVERRUN and actual < policy.b2_threshold_minutes:
        return Result(cancelled=True, actual=actual, days=split.days)
    if applies_callout_minimum(source, must_travel):
        result.bonus = cluster_bonus([cluster_prior_actual, actual], policy.callout_minimum_minutes)
        result.bonus_type = day_type(_local(start).date(), policy, holidays)
    _round_down(result, policy.rounding_minutes)
    return result


def _round_down(result, step):
    """Làm tròn xuống tổng phút theo bước; phần dư bớt ở loại có nhiều phút nhất trước, bù sau cùng."""
    step = int(step or 0)
    if step <= 0:
        return result
    excess = result.total % step
    for kind in sorted((NORMAL, REST, HOLIDAY), key=lambda k: -getattr(result, k)):
        if not excess:
            break
        take = min(excess, getattr(result, kind))
        setattr(result, kind, getattr(result, kind) - take)
        excess -= take
    if excess:
        result.bonus -= min(excess, result.bonus)
    result.night = min(result.night, result.normal + result.rest + result.holiday)
    return result


def business_end(day, policy, holidays=frozenset()):
    """Giờ kết thúc hành chính của ngày (None nếu ngày nghỉ / lễ) — dùng cho nhắc B2, ô «Chưa rõ giờ»."""
    if day_type(day, policy, holidays) != NORMAL:
        return None
    windows = business_windows(day, policy)
    if not windows:
        return None
    minutes = windows[-1][1]
    return time(minutes // 60, minutes % 60)


def is_business_time(moment, policy, holidays=frozenset()):
    moment = _local(moment)
    day = moment.date()
    if day_type(day, policy, holidays) != NORMAL:
        return False
    now = moment.hour * 60 + moment.minute
    return any(a <= now < b for a, b in business_windows(day, policy))


def hours_text(minutes):
    """Phút → '2 giờ', '1 giờ 40', '20 phút'."""
    minutes = int(minutes or 0)
    hours, rest = divmod(minutes, 60)
    if hours and rest:
        return f'{hours} giờ {rest}'
    if hours:
        return f'{hours} giờ'
    return f'{rest} phút'


__all__ = [
    'DAY_TYPE_LABEL', 'HOLIDAY', 'NORMAL', 'REST', 'Result', 'Split',
    'SOURCE_OVERRUN', 'SOURCE_PLANNED', 'SOURCE_REQUESTED', 'SOURCE_TRAVEL_BACK', 'SOURCE_TRAVEL_OUT', 'SOURCE_URGENT',
    'TRAVEL_RATE', 'TRAVEL_SOURCES', 'travel_split',
    'applies_callout_minimum', 'business_end', 'business_windows', 'cluster_bonus', 'compute', 'day_type', 'edge_pieces',
    'hm', 'hours_text', 'is_business_time', 'split_minutes',
]
