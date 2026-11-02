"""Khoảng thời gian cho câu hỏi tiếng Việt: Gemini chỉ chọn mã kỳ (`period`) hoặc ngày cụ thể,
backend tự tính khoảng ngày — múi giờ Asia/Ho_Chi_Minh (settings.TIME_ZONE), tuần từ Thứ Hai đến Chủ nhật,
quý theo năm dương lịch.
"""
from dataclasses import dataclass
from datetime import date, timedelta

from django.utils import timezone

MAX_RANGE_DAYS = 366

PERIODS = {
    'today': 'Hôm nay',
    'yesterday': 'Hôm qua',
    'tomorrow': 'Ngày mai',
    'this_week': 'Tuần này',
    'last_week': 'Tuần trước',
    'next_week': 'Tuần sau',
    'last_7_days': '7 ngày qua',
    'this_month': 'Tháng này',
    'last_month': 'Tháng trước',
    'next_month': 'Tháng sau',
    'last_30_days': '30 ngày qua',
    'this_quarter': 'Quý này',
    'last_quarter': 'Quý trước',
    'this_year': 'Năm nay',
    'last_year': 'Năm trước',
}
PERIOD_KEYS = tuple(PERIODS)

WEEKDAYS = ('Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật')


class PeriodError(ValueError):
    pass


@dataclass(frozen=True)
class Period:
    date_from: date
    date_to: date
    key: str
    label: str

    def as_dict(self):
        return {
            'from': self.date_from.isoformat(),
            'to': self.date_to.isoformat(),
            'label': self.label,
        }

    def contains(self, day):
        return self.date_from <= day <= self.date_to


def today():
    return timezone.localdate()


def fmt(day):
    return day.strftime('%d/%m/%Y')


def describe_today(day=None):
    day = day or today()
    return f'{WEEKDAYS[day.weekday()]}, {fmt(day)}'


def _month_bounds(year, month):
    start = date(year, month, 1)
    nxt = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    return start, nxt - timedelta(days=1)


def _shift_month(year, month, delta):
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def _quarter_bounds(year, quarter):
    start, _ = _month_bounds(year, 3 * quarter - 2)
    _, end = _month_bounds(year, 3 * quarter)
    return start, end


def _span_label(start, end):
    if start == end:
        return fmt(start)
    if start.year == end.year:
        return f'{start.strftime("%d/%m")}–{fmt(end)}'
    return f'{fmt(start)}–{fmt(end)}'


def bounds(key, base):
    """(từ ngày, đến ngày) của mã kỳ tính từ ngày `base`."""
    week_start = base - timedelta(days=base.weekday())
    quarter = (base.month - 1) // 3 + 1
    if key == 'today':
        return base, base
    if key == 'yesterday':
        day = base - timedelta(days=1)
        return day, day
    if key == 'tomorrow':
        day = base + timedelta(days=1)
        return day, day
    if key == 'this_week':
        return week_start, week_start + timedelta(days=6)
    if key == 'last_week':
        return week_start - timedelta(days=7), week_start - timedelta(days=1)
    if key == 'next_week':
        return week_start + timedelta(days=7), week_start + timedelta(days=13)
    if key == 'last_7_days':
        return base - timedelta(days=6), base
    if key == 'last_30_days':
        return base - timedelta(days=29), base
    if key == 'this_month':
        return _month_bounds(base.year, base.month)
    if key == 'last_month':
        return _month_bounds(*_shift_month(base.year, base.month, -1))
    if key == 'next_month':
        return _month_bounds(*_shift_month(base.year, base.month, 1))
    if key == 'this_quarter':
        return _quarter_bounds(base.year, quarter)
    if key == 'last_quarter':
        year, q = (base.year - 1, 4) if quarter == 1 else (base.year, quarter - 1)
        return _quarter_bounds(year, q)
    if key == 'this_year':
        return date(base.year, 1, 1), date(base.year, 12, 31)
    if key == 'last_year':
        return date(base.year - 1, 1, 1), date(base.year - 1, 12, 31)
    raise PeriodError(f'Mã kỳ không hợp lệ: {key}')


def _label(key, start, end):
    if key in ('this_month', 'last_month', 'next_month'):
        return f'{PERIODS[key]} ({start.month}/{start.year})'
    if key in ('this_quarter', 'last_quarter'):
        return f'{PERIODS[key]} (Quý {(start.month - 1) // 3 + 1}/{start.year})'
    if key in ('this_year', 'last_year'):
        return f'{PERIODS[key]} ({start.year})'
    return f'{PERIODS[key]} ({_span_label(start, end)})'


def _parse_day(value, field):
    try:
        return date.fromisoformat(str(value).strip()[:10])
    except (TypeError, ValueError):
        raise PeriodError(f'{field} phải có dạng YYYY-MM-DD') from None


def resolve(args, *, default='this_month', base=None, max_days=MAX_RANGE_DAYS):
    """Khoảng ngày từ tham số tool: `date_from`/`date_to` (ưu tiên) hoặc `period`; không có thì `default`."""
    base = base or today()
    args = args or {}
    raw_from, raw_to = args.get('date_from'), args.get('date_to')
    if raw_from or raw_to:
        start = _parse_day(raw_from or raw_to, 'date_from')
        end = _parse_day(raw_to or raw_from, 'date_to')
        if end < start:
            start, end = end, start
        if (end - start).days >= max_days:
            raise PeriodError(f'Khoảng ngày tối đa {max_days} ngày.')
        whole_month = start.day == 1 and end == _month_bounds(start.year, start.month)[1]
        label = f'Tháng {start.month}/{start.year}' if whole_month else _span_label(start, end)
        return Period(start, end, 'custom', label)
    key = args.get('period') or default
    if key not in PERIODS:
        raise PeriodError(f'Mã kỳ không hợp lệ: {key}. Dùng một trong: {", ".join(PERIOD_KEYS)}')
    start, end = bounds(key, base)
    return Period(start, end, key, _label(key, start, end))


def schema(default='this_month'):
    """Tham số chung cho tool có khoảng thời gian."""
    return {
        'period': {
            'type': 'string',
            'enum': list(PERIOD_KEYS),
            'description': (
                f'Kỳ tương đối (tuần từ Thứ Hai, quý dương lịch). Mặc định {default}. '
                'Bỏ qua nếu dùng date_from / date_to.'
            ),
        },
        'date_from': {'type': 'string', 'description': 'Ngày bắt đầu YYYY-MM-DD (vd. tháng 9/2026 → 2026-09-01).'},
        'date_to': {'type': 'string', 'description': 'Ngày kết thúc YYYY-MM-DD (tính cả ngày này).'},
    }
