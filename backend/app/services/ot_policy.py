"""Cài đặt OT theo phiên bản (đặc tả OT mục 11): đọc theo ngày, kiểm tra, lưu kèm lịch sử.

- policy_for(day) / pay_rate_for(day): bản có «Áp dụng từ ngày» lớn nhất ≤ day; chưa có bản nào = mặc định.
- Lưu chỉ cho bản áp dụng từ hôm nay trở đi (bản cũ giữ nguyên để phiếu cũ không bị tính lại); lần lưu đầu
  tiên được chọn ngày bất kỳ. Lưu trùng ngày của một bản tương lai = sửa bản đó.
- Mỗi lần lưu / xóa ghi OvertimePolicyChange (trường, giá trị cũ → mới, người sửa).
- Giờ hành chính ở đây là nguồn duy nhất: sync_work_schedule() ghi lại vào WorkScheduleSettings (Lịch công tác,
  Chấm công, đồng bộ OT cũ đọc bảng đó) theo bản đang hiệu lực hôm nay.
- Bảng mới đọc qua _tables_ready(): worker chạy code mới trước migrate vẫn dùng mặc định, không lỗi.
"""
from __future__ import annotations

import logging
import time as clock
from datetime import date, time
from decimal import Decimal, InvalidOperation

from django.db import DatabaseError, connection, transaction
from django.utils import timezone

from app.models import OvertimePayRate, OvertimePolicy, OvertimePolicyChange, PublicHoliday, User

logger = logging.getLogger(__name__)

BOOTSTRAP_DATE = date(2000, 1, 1)
CACHE_SECONDS = 30
KINDS = ('incident', 'repair', 'maintenance', 'construction', 'project')
KIND_LABEL = {
    'incident': 'Sự cố', 'repair': 'Sửa chữa', 'maintenance': 'Bảo trì',
    'construction': 'Hạng mục nhỏ', 'project': 'Dự án',
}
WEEKDAY_LABEL = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']

# trường → (nhãn, kiểu). Kiểu dùng cho kiểm tra và hiển thị lịch sử.
POLICY_FIELDS = {
    'weekday_hours': ('Giờ hành chính T2–T6', 'windows'),
    'saturday_hours': ('Giờ hành chính Thứ 7', 'windows'),
    'weekly_off_days': ('Ngày nghỉ hằng tuần', 'weekdays'),
    'lunch_start': ('Nghỉ trưa từ', 'time'),
    'lunch_end': ('Nghỉ trưa đến', 'time'),
    'deduct_lunch_off_days': ('Trừ nghỉ trưa ngày nghỉ / lễ', 'bool'),
    'night_start': ('Giờ đêm từ', 'time'),
    'night_end': ('Giờ đêm đến', 'time'),
    'remind_planned_minutes': ('Nhắc OT có kế hoạch trước (phút)', 'minutes'),
    'unknown_time_prompt': ('Giờ hỏi ô «Chưa rõ giờ»', 'time_or_none'),
    'b2_remind_minutes': ('Nhắc «Cần ở lại?» trước giờ kết thúc (phút)', 'minutes'),
    'b2_kinds': ('Loại việc nhận nhắc B2', 'kinds'),
    'missing_end_photo_minutes': ('Nhắc thiếu ảnh Xong việc sau (phút)', 'minutes'),
    'end_photo_deadline': ('Hạn chót ảnh Xong việc (sáng hôm sau)', 'time'),
    'quick_hours': ('Nút giờ nhanh trên lưới', 'hour_list'),
    'b2_threshold_minutes': ('Ngưỡng tối thiểu B2 (phút)', 'minutes'),
    'callout_minimum_minutes': ('Mức tối thiểu mỗi lần gọi ra (phút)', 'minutes'),
    'callout_merge_minutes': ('Khoảng gộp các lần gọi (phút)', 'minutes'),
    'planned_tolerance_minutes': ('Dung sai so với giờ dự kiến (phút)', 'minutes'),
    'rounding_minutes': ('Làm tròn xuống theo bước (phút, 0 = không)', 'minutes'),
    'pending_start_after_minutes': ('Chờ duyệt B2 quá (phút) thì vẫn cho bắt đầu', 'minutes'),
    'staff_auto_agree_hours': ('Nhân viên không xác nhận = đồng ý sau (giờ)', 'hours'),
    'review_remind_hours': ('Nhắc lại phiếu Duyệt sau (giờ)', 'hours'),
    'escalate_hours': ('Chuyển cấp trên sau (giờ)', 'hours'),
    'auto_approve': ('Tự duyệt phiếu chờ duyệt', 'bool'),
    'escalate_user_ids': ('Người nhận khi chuyển cấp trên', 'users'),
    'gps_required': ('Lấy GPS khi chụp ảnh', 'bool'),
    'gps_radius_m': ('Bán kính GPS hợp lệ (m)', 'meters'),
    'allow_gallery': ('Cho chọn ảnh từ thư viện', 'bool'),
    'weekday_break_minutes': ('Nghỉ giữa ca OT ngày thường (phút)', 'minutes'),
    'weekday_break_after_minutes': ('Trừ nghỉ giữa ca ngày thường khi làm từ (phút)', 'minutes'),
    'offday_break_minutes': ('Nghỉ giữa ca OT ngày nghỉ / lễ (phút)', 'minutes'),
    'offday_break_after_minutes': ('Trừ nghỉ giữa ca ngày nghỉ / lễ khi làm từ (phút)', 'minutes'),
    'open_end_flag_minutes': ('Phiếu duyệt trước không có giờ xong: gắn cờ khi quá (phút)', 'minutes'),
}
# Cột thêm sau 0191 (migration 0197): worker / gunicorn chạy code mới trước migrate thì bỏ qua (defer) các cột này
# và đọc giá trị mặc định qua field_value(). Thêm cột mới vào OvertimePolicy thì thêm tên vào đây.
LATE_POLICY_FIELDS = (
    'weekday_break_minutes', 'weekday_break_after_minutes', 'offday_break_minutes', 'offday_break_after_minutes',
    'open_end_flag_minutes',
)
PAY_FIELDS = {
    'weekday_rate': ('Hệ số ngày thường', 'rate'),
    'rest_day_rate': ('Hệ số ngày nghỉ hằng tuần', 'rate'),
    'holiday_rate': ('Hệ số ngày lễ', 'rate_or_none'),
    'night_allowance_percent': ('Phụ cấp giờ đêm (%)', 'percent_or_none'),
    'convert_enabled': ('Quy đổi OT ngày thường ra ngày công', 'bool'),
    'convert_threshold_minutes': ('Tỉ lệ quy đổi (giờ đã × hệ số = 1 công, phút)', 'minutes'),
}

_cache = {}
_tables = {'ok': False, 'at': 0.0}


def _tables_ready():
    now = clock.monotonic()
    if _tables['ok'] or now - _tables['at'] < 60:
        return _tables['ok']
    _tables['at'] = now
    try:
        names = set(connection.introspection.table_names())
    except Exception:
        return False
    _tables['ok'] = {'overtime_policies', 'overtime_pay_rates', 'overtime_policy_changes'} <= names
    return _tables['ok']


def clear_cache():
    _cache.clear()


_columns = {'ok': False, 'at': 0.0}


def late_columns_ready():
    """Cột LATE_POLICY_FIELDS đã có trong overtime_policies (đã chạy migrate 0197)."""
    now = clock.monotonic()
    if _columns['ok'] or now - _columns['at'] < 60:
        return _columns['ok']
    _columns['at'] = now
    try:
        with connection.cursor() as cursor:
            names = {col.name for col in connection.introspection.get_table_description(cursor, 'overtime_policies')}
        _columns['ok'] = set(LATE_POLICY_FIELDS) <= names
    except Exception:
        _columns['ok'] = False
    return _columns['ok']


def _policy_qs():
    qs = OvertimePolicy.objects.all()
    return qs if late_columns_ready() else qs.defer(*LATE_POLICY_FIELDS)


def field_value(obj, name):
    """Giá trị một trường của bản Cài đặt OT; cột chưa migrate (bị defer) → mặc định của model."""
    if name in obj.get_deferred_fields():
        return obj._meta.get_field(name).get_default()
    return getattr(obj, name)


def _cached(key, loader):
    hit = _cache.get(key)
    now = clock.monotonic()
    if hit and now - hit[0] < CACHE_SECONDS:
        return hit[1]
    value = loader()
    _cache[key] = (now, value)
    return value


def default_policy():
    return OvertimePolicy(effective_from=BOOTSTRAP_DATE)


def default_pay_rate():
    return OvertimePayRate(effective_from=BOOTSTRAP_DATE)


def policy_for(day=None):
    """Bản thông số hiệu lực ở ngày `day` (mặc định hôm nay)."""
    day = day or timezone.localdate()

    def load():
        if not _tables_ready():
            return default_policy()
        return _policy_qs().filter(effective_from__lte=day).order_by('-effective_from').first() or default_policy()

    return _cached(('policy', day), load)


def policy_by_id(pk):
    """Bản Cài đặt OT đã lưu trên phiếu (OvertimeSession.policy) — qua _policy_qs để an toàn khi chưa migrate."""
    def load():
        return _policy_qs().filter(pk=pk).first() or default_policy()

    return _cached(('policy_id', pk), load)


def pay_rate_for(day=None):
    day = day or timezone.localdate()

    def load():
        if not _tables_ready():
            return default_pay_rate()
        try:
            return OvertimePayRate.objects.filter(effective_from__lte=day).order_by('-effective_from').first()                 or default_pay_rate()
        except DatabaseError:
            # Code mới chạy trước khi migrate (cột quy đổi 0195 chưa có) → mặc định, không làm hỏng Bảng OT
            logger.warning('overtime pay rate unavailable (migration pending?)', exc_info=True)
            return default_pay_rate()

    return _cached(('pay', day), load)


def day_kind(day, holidays=None):
    """Loại ngày theo bản Cài đặt OT hiệu lực ở ngày đó: 'weekday' | 'rest_day' | 'holiday' (Lễ > Nghỉ tuần > Thường)."""
    from app.services import ot_calc

    holidays = holidays_between(day, day) if holidays is None else holidays
    kind = ot_calc.day_type(day, policy_for(day), holidays)
    return {ot_calc.NORMAL: 'weekday', ot_calc.REST: 'rest_day', ot_calc.HOLIDAY: 'holiday'}[kind]


def holidays_between(start_day, end_day):
    return frozenset(PublicHoliday.objects.filter(date__gte=start_day, date__lte=end_day).values_list('date', flat=True))


# ---------------------------------------------------------------- kiểm tra dữ liệu

def _parse_time(value, label):
    if isinstance(value, time):
        return value
    try:
        hours, minutes = str(value).strip().split(':')[:2]
        return time(int(hours), int(minutes))
    except (ValueError, TypeError):
        raise ValueError(f'{label}: giờ phải dạng HH:MM')


def _hm(value):
    return value.strftime('%H:%M') if isinstance(value, time) else value


def _clean(kind, value, label):
    if kind == 'windows':
        if not isinstance(value, list) or len(value) > 4:
            raise ValueError(f'{label}: tối đa 4 khung giờ')
        windows = []
        for item in value:
            if not isinstance(item, (list, tuple)) or len(item) != 2:
                raise ValueError(f'{label}: mỗi khung gồm giờ bắt đầu và giờ kết thúc')
            start, end = (_parse_time(part, label) for part in item)
            if start >= end:
                raise ValueError(f'{label}: giờ bắt đầu phải trước giờ kết thúc')
            windows.append((start, end))
        windows.sort()
        for (_s1, e1), (s2, _e2) in zip(windows, windows[1:]):
            if s2 < e1:
                raise ValueError(f'{label}: các khung giờ chồng nhau')
        return [[_hm(a), _hm(b)] for a, b in windows]
    if kind == 'weekdays':
        days = sorted({int(d) for d in (value or [])})
        if any(d < 0 or d > 6 for d in days) or len(days) > 6:
            raise ValueError(f'{label}: không hợp lệ')
        return days
    if kind == 'time':
        return _parse_time(value, label)
    if kind == 'time_or_none':
        return None if value in (None, '') else _parse_time(value, label)
    if kind == 'bool':
        return bool(value)
    if kind in ('minutes', 'hours', 'meters'):
        limit = {'minutes': 24 * 60, 'hours': 24 * 30, 'meters': 100000}[kind]
        try:
            number = int(value)
        except (TypeError, ValueError):
            raise ValueError(f'{label}: phải là số')
        if number < 0 or number > limit:
            raise ValueError(f'{label}: phải từ 0 đến {limit}')
        return number
    if kind == 'kinds':
        kinds = [k for k in KINDS if k in (value or [])]
        if len(kinds) != len(set(value or [])):
            raise ValueError(f'{label}: loại việc không hợp lệ')
        return kinds
    if kind == 'hour_list':
        hours = sorted({int(h) for h in (value or [])})
        if any(h < 0 or h > 23 for h in hours) or not hours or len(hours) > 8:
            raise ValueError(f'{label}: 1–8 giờ trong khoảng 0–23')
        return hours
    if kind == 'users':
        ids = sorted({int(uid) for uid in (value or []) if str(uid).isdigit()})
        found = set(User.objects.filter(pk__in=ids, status='active', is_terminated=False).values_list('id', flat=True))
        if set(ids) - found:
            raise ValueError(f'{label}: có người không còn làm việc')
        return ids
    if kind in ('rate', 'rate_or_none', 'percent_or_none'):
        if value in (None, '') and kind != 'rate':
            return None
        try:
            number = Decimal(str(value))
        except (InvalidOperation, TypeError):
            raise ValueError(f'{label}: phải là số')
        top = Decimal('10') if kind.startswith('rate') else Decimal('300')
        if number < 0 or number > top:
            raise ValueError(f'{label}: phải từ 0 đến {top}')
        return number.quantize(Decimal('0.01'))
    raise ValueError(f'{label}: không hỗ trợ')


def _clean_all(fields, data):
    cleaned = {}
    for name, (label, kind) in fields.items():
        if name in data:
            cleaned[name] = _clean(kind, data[name], label)
    return cleaned


def _check_policy(values):
    if values['lunch_start'] >= values['lunch_end']:
        raise ValueError('Nghỉ trưa: giờ bắt đầu phải trước giờ kết thúc')
    if not values['weekday_hours']:
        raise ValueError('Giờ hành chính T2–T6: cần ít nhất một khung giờ')
    if len(values['weekly_off_days']) >= 7:
        raise ValueError('Phải có ít nhất một ngày làm việc trong tuần')


# ---------------------------------------------------------------- lưu / xóa phiên bản

def _display(kind, value):
    if value is None or value == '' or value == []:
        return '—'
    if kind in ('time', 'time_or_none'):
        return _hm(value)
    if kind == 'windows':
        return ', '.join(f'{a}–{b}' for a, b in value)
    if kind == 'weekdays':
        return ', '.join(WEEKDAY_LABEL[d] for d in value)
    if kind == 'bool':
        return 'Có' if value else 'Không'
    if kind == 'kinds':
        return ', '.join(KIND_LABEL.get(k, k) for k in value)
    if kind == 'hour_list':
        return ', '.join(f'{h}h' for h in value)
    if kind == 'users':
        names = dict(User.objects.filter(pk__in=value).values_list('id', 'full_name'))
        return ', '.join(names.get(uid) or f'#{uid}' for uid in value)
    return str(value)


def _comparable(kind, value):
    if kind in ('time', 'time_or_none') and value is not None:
        return _parse_time(value, '') if not isinstance(value, time) else value
    if kind in ('rate', 'rate_or_none', 'percent_or_none') and value is not None:
        return Decimal(str(value)).quantize(Decimal('0.01'))
    return value


def _save_version(model, fields, kind, user, effective_from, data, check=None):
    if not _tables_ready():
        raise ValueError('CSDL chưa cập nhật (migration 0191) — chưa lưu được Cài đặt OT')
    if not isinstance(effective_from, date):
        raise ValueError('Chọn «Áp dụng từ ngày»')
    today = timezone.localdate()
    has_any = model.objects.exists()
    if has_any and effective_from < today:
        raise ValueError('Chỉ áp dụng từ hôm nay trở đi; phiếu OT đã qua giữ cài đặt cũ')
    cleaned = _clean_all(fields, data)
    loader = policy_for if model is OvertimePolicy else pay_rate_for
    base = loader(effective_from)
    if model is OvertimePolicy and not late_columns_ready():
        raise ValueError('CSDL chưa cập nhật (migration 0197) — chưa lưu được Quy định tính OT')
    values = {name: field_value(base, name) for name in fields}
    values.update(cleaned)
    if check:
        check(values)
    changes = []
    for name, (label, ftype) in fields.items():
        old, new = field_value(base, name), values[name]
        if _comparable(ftype, old) != _comparable(ftype, new):
            changes.append([name, label, _display(ftype, old), _display(ftype, new)])
    existing = model.objects.filter(effective_from=effective_from).first()
    if not changes and existing is not None:
        raise ValueError('Không có thay đổi')
    with transaction.atomic():
        row = existing or model(effective_from=effective_from, created_by=user)
        for name, value in values.items():
            setattr(row, name, value)
        row.note = str(data.get('note') or '')[:255]
        row.save()
        OvertimePolicyChange.objects.create(
            kind=kind, effective_from=effective_from, action='save', changes=changes, changed_by=user,
        )
    clear_cache()
    if kind == OvertimePolicyChange.KIND_POLICY:
        sync_work_schedule()
    return row


def save_policy(user, effective_from, data):
    return _save_version(OvertimePolicy, POLICY_FIELDS, OvertimePolicyChange.KIND_POLICY, user,
                         effective_from, data, _check_policy)


def _check_pay(values):
    if values['convert_threshold_minutes'] < 60:
        raise ValueError('Tỉ lệ quy đổi: tối thiểu 1 giờ = 1 công')


def save_pay_rate(user, effective_from, data):
    return _save_version(OvertimePayRate, PAY_FIELDS, OvertimePolicyChange.KIND_PAY, user, effective_from, data,
                         _check_pay)


def delete_version(user, kind, effective_from):
    """Xóa một bản chưa tới ngày áp dụng (bản đang / đã áp dụng thì không xóa)."""
    model = OvertimePolicy if kind == OvertimePolicyChange.KIND_POLICY else OvertimePayRate
    if effective_from <= timezone.localdate():
        raise ValueError('Chỉ xóa được bản chưa tới ngày áp dụng')
    row = model.objects.filter(effective_from=effective_from).first()
    if row is None:
        raise ValueError('Không tìm thấy bản này')
    with transaction.atomic():
        row.delete()
        OvertimePolicyChange.objects.create(kind=kind, effective_from=effective_from, action='delete', changed_by=user)
    clear_cache()


def sync_work_schedule():
    """Ghi giờ hành chính đang hiệu lực sang WorkScheduleSettings (nguồn cũ của Lịch công tác / Chấm công)."""
    from app.models import WorkScheduleSettings
    from app.services.ot_calc import hm

    clear_cache()
    policy = policy_for(timezone.localdate())
    windows = policy.weekday_hours or []
    if not windows:
        return False
    try:
        settings = WorkScheduleSettings.get_singleton()
    except Exception:
        logger.warning('work schedule settings unavailable', exc_info=True)
        return False
    start = _parse_time(windows[0][0], '')
    end = _parse_time(windows[-1][1], '')
    lunch = hm(policy.lunch_end) - hm(policy.lunch_start)
    wanted = {
        'business_hour_start': start,
        'business_hour_end': end,
        'saturday_off': 5 in (policy.weekly_off_days or []) or not policy.saturday_hours,
        'sunday_off': 6 in (policy.weekly_off_days or []),
        'default_lunch_break_minutes': max(0, lunch),
    }
    dirty = [name for name, value in wanted.items() if getattr(settings, name) != value]
    if not dirty:
        return False
    for name in dirty:
        setattr(settings, name, wanted[name])
    settings.save(update_fields=dirty + ['updated_at'])
    return True


# ---------------------------------------------------------------- dữ liệu cho trang Cài đặt OT

def serialize(row, fields):
    data = {'effective_from': row.effective_from.isoformat(), 'saved': bool(row.pk), 'note': row.note}
    for name, (_label, kind) in fields.items():
        current = field_value(row, name)
        if kind in ('time', 'time_or_none'):
            current = _hm(current) if current is not None else None
            if isinstance(current, str):
                current = current[:5]
        elif isinstance(current, Decimal):
            current = float(current)
        data[name] = current
    return data


def versions(model, fields):
    today = timezone.localdate()
    current = (policy_for if model is OvertimePolicy else pay_rate_for)(today)
    base_qs = _policy_qs() if model is OvertimePolicy else model.objects.all()
    upcoming = base_qs.filter(effective_from__gt=today).order_by('effective_from') if _tables_ready() else []
    return {
        'current': serialize(current, fields),
        'upcoming': [serialize(row, fields) for row in upcoming],
    }


def history(limit=50, *, include_pay=True):
    if not _tables_ready():
        return []
    rows = OvertimePolicyChange.objects.select_related('changed_by')
    if not include_pay:
        rows = rows.filter(kind=OvertimePolicyChange.KIND_POLICY)
    return [
        {
            'id': row.id,
            'kind': row.kind,
            'kind_label': row.get_kind_display(),
            'effective_from': row.effective_from.isoformat(),
            'action': row.action,
            'changes': row.changes,
            'changed_by': (row.changed_by.full_name or row.changed_by.username) if row.changed_by else '',
            'changed_at': row.changed_at.isoformat(),
        }
        for row in rows[:limit]
    ]
