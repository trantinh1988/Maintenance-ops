"""Cài đặt ghi nhận OT bằng phiên (bảng overtime_settings, sửa ở Chấm công → Ngoài giờ → Cài đặt OT).

- get_ot_settings(): đọc dòng pk=1, giữ trong bộ nhớ tiến trình CACHE_SECONDS giây. Không dùng Redis: máy dev và
  test trỏ Redis thật, cache chung có thể bật / tắt nhầm hệ thống đang chạy. Lưu ở tiến trình khác (gunicorn,
  worker) có hiệu lực trong vòng CACHE_SECONDS giây.
- Bảng chưa có (worker chạy code mới trước khi migrate) → giá trị mặc định, tính năng tắt.
- Loại ngày: ngày lễ (PublicHoliday) > ngày nghỉ hằng tuần (WorkScheduleSettings) > ngày làm việc. Công tắc từng
  loại quyết định có được BẮT ĐẦU phiên lúc đó không; phiên đã chạy thì mọi phút vẫn tính theo đúng loại ngày.
"""
from __future__ import annotations

import logging
import time as clock
from datetime import time
from types import SimpleNamespace

from django.utils import timezone

logger = logging.getLogger(__name__)

CACHE_SECONDS = 30
FIELDS = (
    'enabled', 'allow_weekday', 'allow_rest_day', 'allow_holiday', 'end_of_day_prompt', 'pilot_lead_ids',
    'confirm_hours', 'auto_approve_days', 'remind_idle_hours', 'auto_close_time', 'long_session_hours',
    'sessions_from',
)
DEFAULTS = {
    'enabled': False,
    'allow_weekday': True,
    'allow_rest_day': True,
    'allow_holiday': True,
    'end_of_day_prompt': True,
    'pilot_lead_ids': [],
    'confirm_hours': 24,
    'auto_approve_days': 3,
    'remind_idle_hours': 3,
    'auto_close_time': time(6, 0),
    'long_session_hours': 12,
    'sessions_from': None,
}
LIMITS = {
    'confirm_hours': (1, 168),
    'auto_approve_days': (1, 30),
    'remind_idle_hours': (1, 24),
    'long_session_hours': (4, 48),
}

KIND_WEEKDAY = 'weekday'
KIND_REST_DAY = 'rest_day'
KIND_HOLIDAY = 'holiday'
KIND_LABEL = {
    KIND_WEEKDAY: 'ngoài giờ ngày làm việc',
    KIND_REST_DAY: 'ngày nghỉ hằng tuần',
    KIND_HOLIDAY: 'ngày lễ',
}

_cached = {'at': 0.0, 'value': None}


def _row():
    from django.db import connection
    from app.models import OvertimeSettings

    if OvertimeSettings._meta.db_table not in connection.introspection.table_names():
        return None
    row, created = OvertimeSettings.objects.get_or_create(pk=1)
    if created:
        row.refresh_from_db()  # default auto_close_time là chuỗi cho tới khi đọc lại
    return row


def clear_cache():
    _cached['at'] = 0.0
    _cached['value'] = None


def get_ot_settings():
    now = clock.monotonic()
    if _cached['value'] is not None and now - _cached['at'] < CACHE_SECONDS:
        return _cached['value']
    values = dict(DEFAULTS)
    try:
        row = _row()
        if row is not None:
            values = {field: getattr(row, field) for field in FIELDS}
    except Exception:
        logger.exception('overtime settings unavailable')
    values['pilot_lead_ids'] = [int(pk) for pk in values.get('pilot_lead_ids') or [] if str(pk).isdigit()]
    value = SimpleNamespace(**values)
    _cached.update(at=now, value=value)
    return value


def serialize(values=None):
    values = values or get_ot_settings()
    data = {field: getattr(values, field) for field in FIELDS}
    data['auto_close_time'] = data['auto_close_time'].strftime('%H:%M')
    data['sessions_from'] = data['sessions_from'].isoformat() if data['sessions_from'] else None
    return data


def save(user, data):
    """Lưu từng phần (chỉ khóa có trong data). Trả (dict đã lưu, lỗi hoặc '')."""
    from app.models import User

    row = _row()
    if row is None:
        return None, 'Chưa chạy migrate cho bảng cài đặt OT.'
    for field in ('enabled', 'allow_weekday', 'allow_rest_day', 'allow_holiday', 'end_of_day_prompt'):
        if field in data:
            setattr(row, field, bool(data[field]))
    for field, (low, high) in LIMITS.items():
        if field in data:
            try:
                number = int(data[field])
            except (TypeError, ValueError):
                return None, 'Thông số phải là số nguyên.'
            if not low <= number <= high:
                return None, f'Giá trị phải từ {low} đến {high}.'
            setattr(row, field, number)
    if 'auto_close_time' in data:
        try:
            row.auto_close_time = time.fromisoformat(str(data['auto_close_time'])[:5])
        except ValueError:
            return None, 'Giờ tự đóng không hợp lệ (HH:mm).'
    if 'pilot_lead_ids' in data:
        raw = data['pilot_lead_ids'] or []
        if not isinstance(raw, list):
            return None, 'Danh sách người áp dụng không hợp lệ.'
        ids = sorted({int(pk) for pk in raw if str(pk).isdigit()})
        if len(ids) != User.objects.filter(pk__in=ids).count():
            return None, 'Có người trong danh sách không tồn tại.'
        row.pilot_lead_ids = ids
    if row.enabled and not row.sessions_from:
        # Bật lần đầu: từ hôm nay OT của việc do phiên quản lý không còn tự tính từ Lịch công tác.
        # Không lùi về trước để đồng bộ lại tháng cũ không làm mất OT đã có.
        row.sessions_from = timezone.localdate()
    row.updated_by = user
    row.save()
    clear_cache()
    return serialize(get_ot_settings()), ''


# ---------------------------------------------------------------- luật dùng chung

def day_kind(day, work_settings, holidays):
    if day in holidays:
        return KIND_HOLIDAY
    if (day.weekday() == 6 and work_settings.sunday_off) or (day.weekday() == 5 and work_settings.saturday_off):
        return KIND_REST_DAY
    return KIND_WEEKDAY


def lead_allowed(user, values=None):
    """Người phụ trách thuộc danh sách thử (trống = mọi người). So theo tài khoản + hồ sơ đã liên kết."""
    from app.services.staff_task_service import task_subject_ids

    values = values or get_ot_settings()
    if not values.pilot_lead_ids:
        return True
    return bool(task_subject_ids(user) & set(values.pilot_lead_ids))


def start_block_reason(moment=None, values=None):
    """Lý do chưa được bắt đầu OT lúc này, hoặc '' nếu được."""
    from app.services import overtime_sessions as ot

    values = values or get_ot_settings()
    if not values.enabled:
        return 'Ghi nhận OT chưa bật.'
    from app.services import ot_policy

    moment = moment or timezone.now()
    local = timezone.localtime(moment)
    kind = ot_policy.day_kind(local.date())
    if kind == KIND_WEEKDAY:
        until = ot.business_block_until(moment)
        if until is not None:
            return f'Đang trong giờ hành chính. Bắt đầu OT từ {timezone.localtime(until):%H:%M} hoặc ngày nghỉ, ngày lễ.'
        if not values.allow_weekday:
            return 'Không ghi OT ngoài giờ ngày làm việc (theo Cài đặt OT).'
    if kind == KIND_REST_DAY and not values.allow_rest_day:
        return 'Không ghi OT ngày nghỉ hằng tuần (theo Cài đặt OT).'
    if kind == KIND_HOLIDAY and not values.allow_holiday:
        return 'Không ghi OT ngày lễ (theo Cài đặt OT).'
    return ''
