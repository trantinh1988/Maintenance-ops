"""Chủ đề trang Đăng nhập theo ngày lễ — Hệ thống → Cài đặt → Đăng nhập.

- Chủ đề có sẵn: `BUILTIN` (ngày, số ngày trước / sau mặc định, hình trang trí `decor`). Admin sửa được bật / tắt,
  số ngày trước / sau, lời chào, ảnh nền; ngày cố định. Admin thêm được chủ đề riêng (tên, ngày dương / âm,
  hằng năm hoặc một năm, số ngày, hình trang trí, ảnh).
- Chủ đề đang chạy (`active_theme`): chế độ off → không có; manual → chủ đề đã chọn; auto → các chủ đề bật có
  hôm nay nằm trong [ngày lễ − trước, ngày cuối + sau]; đang đúng dịp lễ thắng, rồi ngày lễ gần nhất, rồi thứ tự.
- Âm lịch quy đổi bằng services/lunar_calendar.py (múi giờ VN).
- Ảnh nền: PNG / JPG / WEBP ≤ 6 MB → WebP ≤ 1920×1080, lưu trong CSDL; URL kèm `?v=` để cache lâu.
- Bảng chưa có (chưa migrate) → không chủ đề, không lỗi.
"""
import hashlib
import io
import logging
import re
import secrets
from datetime import date, timedelta
from functools import lru_cache

from django.utils import timezone

from .lunar_calendar import lunar_to_solar

logger = logging.getLogger(__name__)

MODES = ('auto', 'manual', 'off')

# Hình trang trí vẽ sẵn ở frontend (pages/login/themes/) — giữ khớp DECOR_LOADERS
DECORS = [
    ('tet', 'Tết — hoa mai, đèn lồng'),
    ('hung', 'Giỗ Tổ — trống đồng'),
    ('flowers', 'Hoa hồng'),
    ('reunify', 'Cờ đỏ sao vàng, bồ câu'),
    ('national', 'Cờ đỏ, pháo hoa'),
    ('midautumn', 'Trung thu — trăng, đèn ông sao'),
    ('aodai', 'Hoa sen, áo dài'),
    ('halloween', 'Halloween — bí ngô, dơi'),
    ('culture', 'Văn hóa — nón lá, tre'),
    ('noel', 'Giáng sinh — tuyết, cây thông'),
    ('festive', 'Lễ hội — dây cờ, kim tuyến'),
]
DECOR_KEYS = {key for key, _label in DECORS}

BUILTIN = [
    {'key': 'tet', 'name': 'Tết Nguyên đán', 'calendar': 'lunar', 'month': 1, 'day': 1, 'span_days': 3,
     'days_before': 10, 'days_after': 4, 'decor': 'tet',
     'greeting': 'Chúc mừng năm mới — An khang thịnh vượng, vạn sự như ý!'},
    {'key': 'women_intl', 'name': 'Quốc tế Phụ nữ 8/3', 'calendar': 'solar', 'month': 3, 'day': 8, 'span_days': 1,
     'days_before': 2, 'days_after': 0, 'decor': 'flowers',
     'greeting': 'Chúc mừng ngày Quốc tế Phụ nữ 8/3 — luôn xinh đẹp và hạnh phúc!'},
    {'key': 'hung', 'name': 'Giỗ Tổ Hùng Vương', 'calendar': 'lunar', 'month': 3, 'day': 10, 'span_days': 1,
     'days_before': 3, 'days_after': 0, 'decor': 'hung',
     'greeting': 'Dù ai đi ngược về xuôi, nhớ ngày Giỗ Tổ mùng mười tháng ba'},
    {'key': 'reunify', 'name': 'Giải phóng miền Nam 30/4 & Quốc tế Lao động 1/5', 'calendar': 'solar',
     'month': 4, 'day': 30, 'span_days': 2, 'days_before': 3, 'days_after': 1, 'decor': 'reunify',
     'greeting': 'Chào mừng 30/4 – 1/5: Thống nhất đất nước & Quốc tế Lao động'},
    {'key': 'national', 'name': 'Quốc khánh 2/9', 'calendar': 'solar', 'month': 9, 'day': 2, 'span_days': 1,
     'days_before': 3, 'days_after': 1, 'decor': 'national',
     'greeting': 'Chào mừng Quốc khánh nước Cộng hòa Xã hội Chủ nghĩa Việt Nam 2/9'},
    {'key': 'midautumn', 'name': 'Tết Trung thu', 'calendar': 'lunar', 'month': 8, 'day': 15, 'span_days': 1,
     'days_before': 5, 'days_after': 0, 'decor': 'midautumn',
     'greeting': 'Trung thu đoàn viên — chúc mọi nhà ấm áp, vui vẻ!'},
    {'key': 'women_vn', 'name': 'Phụ nữ Việt Nam 20/10', 'calendar': 'solar', 'month': 10, 'day': 20,
     'span_days': 1, 'days_before': 2, 'days_after': 0, 'decor': 'aodai',
     'greeting': 'Chúc mừng ngày Phụ nữ Việt Nam 20/10!'},
    {'key': 'halloween', 'name': 'Halloween', 'calendar': 'solar', 'month': 10, 'day': 31, 'span_days': 1,
     'days_before': 4, 'days_after': 0, 'decor': 'halloween', 'greeting': 'Happy Halloween! 🎃'},
    {'key': 'culture', 'name': 'Ngày Văn hóa Việt Nam 24/11', 'calendar': 'solar', 'month': 11, 'day': 24,
     'span_days': 1, 'days_before': 2, 'days_after': 0, 'decor': 'culture',
     'greeting': 'Tự hào bản sắc văn hóa Việt Nam'},
    {'key': 'noel', 'name': 'Giáng sinh', 'calendar': 'solar', 'month': 12, 'day': 24, 'span_days': 2,
     'days_before': 10, 'days_after': 0, 'decor': 'noel', 'greeting': 'Merry Christmas — Giáng sinh an lành!'},
]
BUILTIN_BY_KEY = {item['key']: item for item in BUILTIN}

# Phần admin sửa được trên chủ đề có sẵn / chủ đề riêng
EDITABLE_ALL = ('enabled', 'days_before', 'days_after', 'greeting')
EDITABLE_CUSTOM = ('name', 'calendar', 'month', 'day', 'year', 'span_days', 'decor')

MAX_DAYS_AROUND = 60
MAX_SPAN = 15
MAX_CUSTOM = 30
MAX_IMAGE_BYTES = 6 * 1024 * 1024
MAX_SOURCE_PIXELS = 50_000_000
IMAGE_BOX = (1920, 1080)
IMAGE_FORMATS = {'PNG', 'JPEG', 'WEBP'}
IMAGE_PATH = '/api/public/login-theme/image/'
KEY_RE = re.compile(r'^[a-z0-9_]{1,40}$')


class LoginThemeError(ValueError):
    pass


# ---------------------------------------------------------------- đọc dữ liệu

def _tables_ready():
    from django.db import connection
    from app.models import LoginTheme, LoginThemeSettings

    try:
        names = connection.introspection.table_names()
        return LoginTheme._meta.db_table in names and LoginThemeSettings._meta.db_table in names
    except Exception:
        logger.exception('login theme tables unavailable')
        return False


def get_settings():
    """Dòng cài đặt, hoặc None khi chưa migrate."""
    from app.models import LoginThemeSettings

    if not _tables_ready():
        return None
    row, _created = LoginThemeSettings.objects.get_or_create(pk=1)
    return row


def _rows():
    from app.models import LoginTheme

    return {row.key: row for row in LoginTheme.objects.defer('image')}


def themes(rows=None):
    """Danh sách chủ đề (có sẵn + riêng) dạng dict, đã gộp phần admin sửa."""
    if rows is None:
        rows = _rows() if _tables_ready() else {}
    result = []
    for order, base in enumerate(BUILTIN):
        item = {**base, 'builtin': True, 'enabled': True, 'order': order, 'image_version': '', 'year': None}
        row = rows.get(base['key'])
        if row is not None:
            item.update({field: getattr(row, field) for field in EDITABLE_ALL})
            item['greeting'] = row.greeting or base['greeting']
            item['image_version'] = row.image_version
        result.append(item)
    customs = sorted((row for row in rows.values() if not row.builtin), key=lambda row: row.id)
    for index, row in enumerate(customs):
        result.append({
            'key': row.key, 'builtin': False, 'order': len(BUILTIN) + index, 'image_version': row.image_version,
            **{field: getattr(row, field) for field in EDITABLE_ALL + EDITABLE_CUSTOM},
        })
    return result


# ---------------------------------------------------------------- ngày

@lru_cache(maxsize=512)
def _event_date(calendar, month, day, year):
    try:
        if calendar == 'lunar':
            return lunar_to_solar(day, month, year)
        return date(year, month, day)
    except ValueError:
        return None  # 29/2 năm không nhuận…


def occurrences(theme, around_year):
    """Các lần diễn ra quanh năm `around_year`: [(ngày lễ, ngày cuối, bắt đầu hiện, kết thúc hiện)]."""
    years = [theme['year']] if theme.get('year') else [around_year - 1, around_year, around_year + 1]
    span = max(1, int(theme['span_days'] or 1))
    result = []
    for year in years:
        event = _event_date(theme['calendar'], theme['month'], theme['day'], year)
        if event is None:
            continue
        last = event + timedelta(days=span - 1)
        result.append((event, last, event - timedelta(days=theme['days_before']),
                       last + timedelta(days=theme['days_after'])))
    return result


def window_for(theme, today):
    """Lần diễn ra đang chạy hoặc sắp tới (để hiện ở trang Cài đặt), None nếu đã qua hẳn."""
    upcoming = [occ for occ in occurrences(theme, today.year) if occ[3] >= today]
    return min(upcoming, key=lambda occ: occ[2]) if upcoming else None


def _distance(occ, today):
    event, last, start, end = occ
    if not (start <= today <= end):
        return None
    if event <= today <= last:
        return 0
    return (event - today).days if today < event else (today - last).days


def today_local():
    return timezone.localdate()


def pick_active(items, settings, today):
    mode = settings.mode if settings is not None else 'auto'
    if mode == 'off':
        return None, None
    if mode == 'manual':
        chosen = next((item for item in items if item['key'] == settings.manual_key), None)
        if chosen is None:
            return None, None
        return chosen, window_for(chosen, today)
    best = None
    for item in items:
        if not item['enabled']:
            continue
        for occ in occurrences(item, today.year):
            dist = _distance(occ, today)
            if dist is None:
                continue
            rank = (dist, item['order'])
            if best is None or rank < best[0]:
                best = (rank, item, occ)
    return (best[1], best[2]) if best else (None, None)


def _image_url(item):
    return f"{IMAGE_PATH}{item['key']}/?v={item['image_version']}" if item.get('image_version') else None


def _iso(value):
    return value.isoformat() if value else None


def public_theme(item, occ):
    if item is None:
        return None
    return {
        'key': item['key'],
        'name': item['name'],
        'decor': item['decor'] if item['decor'] in DECOR_KEYS else 'festive',
        'greeting': item['greeting'] or '',
        'image_url': _image_url(item),
        'event_date': _iso(occ[0]) if occ else None,
        'until': _iso(occ[3]) if occ else None,
    }


def active_payload(today=None):
    """Phần công khai cho trang Đăng nhập."""
    today = today or today_local()
    settings = get_settings()
    if settings is None:
        return {'theme': None, 'date': today.isoformat()}
    item, occ = pick_active(themes(), settings, today)
    theme = public_theme(item, occ)
    if theme is not None and occ:
        # Thông báo nghỉ lễ «Đã chốt» của dịp này (trang Thông báo GĐ4): lời chúc + dòng lịch nghỉ
        try:
            from app.services.announcements import login_overlay
            overlay = login_overlay(item['key'], occ[0])
        except Exception:
            overlay = None
        if overlay:
            if overlay['greeting']:
                theme['greeting'] = overlay['greeting']
            theme['notice'] = overlay['notice']
    return {'theme': theme, 'date': today.isoformat()}


def admin_payload(settings, today=None):
    today = today or today_local()
    if settings is None:
        return {'available': False, 'mode': 'auto', 'manual_key': '', 'themes': [], 'active': None,
                'decors': [{'value': k, 'label': v} for k, v in DECORS], 'today': today.isoformat()}
    items = themes()
    active, occ = pick_active(items, settings, today)
    rows = []
    for item in items:
        window = window_for(item, today)
        rows.append({
            **{field: item.get(field) for field in (
                'key', 'builtin', 'name', 'calendar', 'month', 'day', 'year', 'span_days', 'days_before',
                'days_after', 'enabled', 'greeting', 'decor')},
            'default_greeting': BUILTIN_BY_KEY.get(item['key'], {}).get('greeting', ''),
            'image_url': _image_url(item),
            'event_date': _iso(window[0]) if window else None,
            'show_from': _iso(window[2]) if window else None,
            'show_until': _iso(window[3]) if window else None,
        })
    return {
        'available': True,
        'mode': settings.mode,
        'manual_key': settings.manual_key,
        'themes': rows,
        'active': public_theme(active, occ),
        'decors': [{'value': k, 'label': v} for k, v in DECORS],
        'today': today.isoformat(),
        'updated_by': settings.updated_by,
        'updated_at': settings.updated_at.isoformat() if settings.updated_at else None,
    }


# ---------------------------------------------------------------- ghi

def _actor(user):
    return (getattr(user, 'full_name', '') or getattr(user, 'username', '') or '')[:150]


def _int(value, label, low, high):
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise LoginThemeError(f'{label} phải là số.')
    if not low <= number <= high:
        raise LoginThemeError(f'{label} từ {low} đến {high}.')
    return number


def _text(value, label, limit, required=False):
    text = ' '.join(str(value or '').split())
    if required and not text:
        raise LoginThemeError(f'Nhập {label}.')
    if len(text) > limit:
        raise LoginThemeError(f'{label} tối đa {limit} ký tự.')
    return text


def _clean_common(data, current):
    out = {}
    if 'enabled' in data:
        out['enabled'] = bool(data['enabled'])
    if 'days_before' in data:
        out['days_before'] = _int(data['days_before'], 'Số ngày trước', 0, MAX_DAYS_AROUND)
    if 'days_after' in data:
        out['days_after'] = _int(data['days_after'], 'Số ngày sau', 0, MAX_DAYS_AROUND)
    if 'greeting' in data:
        out['greeting'] = _text(data['greeting'], 'Lời chào', 150)
    return out


def _clean_custom(data, current):
    out = {}
    if 'name' in data or current is None:
        out['name'] = _text(data.get('name'), 'tên chủ đề', 100, required=True)
    calendar = data.get('calendar', current.calendar if current else 'solar')
    if calendar not in ('solar', 'lunar'):
        raise LoginThemeError('Loại lịch không hợp lệ.')
    out['calendar'] = calendar
    month = _int(data.get('month', current.month if current else None), 'Tháng', 1, 12)
    day = _int(data.get('day', current.day if current else None), 'Ngày', 1, 30 if calendar == 'lunar' else 31)
    if calendar == 'solar':
        try:
            date(2024, month, day)  # 2024 nhuận: nhận 29/2
        except ValueError:
            raise LoginThemeError(f'Ngày {day}/{month} không có thật.')
    out['month'], out['day'] = month, day
    year = data.get('year', current.year if current else None)
    out['year'] = _int(year, 'Năm', 2000, 2100) if year not in (None, '') else None
    out['span_days'] = _int(data.get('span_days', current.span_days if current else 1), 'Số ngày lễ', 1, MAX_SPAN)
    decor = data.get('decor', current.decor if current else 'festive')
    if decor not in DECOR_KEYS:
        raise LoginThemeError('Hình trang trí không hợp lệ.')
    out['decor'] = decor
    return out


def save_all(settings, data, user):
    """PUT: chế độ, chủ đề chọn tay, phần sửa của từng chủ đề (một giao dịch)."""
    from django.db import transaction
    from app.models import LoginTheme

    rows = _rows()
    known = {item['key'] for item in themes(rows)}
    with transaction.atomic():
        if 'mode' in data:
            if data['mode'] not in MODES:
                raise LoginThemeError('Chế độ không hợp lệ.')
            settings.mode = data['mode']
        if 'manual_key' in data:
            settings.manual_key = str(data['manual_key'] or '')
        if settings.mode == 'manual' and settings.manual_key not in known:
            raise LoginThemeError('Chọn chủ đề cho chế độ Chọn tay.')
        for patch in data.get('themes') or []:
            if not isinstance(patch, dict):
                continue
            key = patch.get('key')
            if key not in known:
                raise LoginThemeError('Chủ đề không tồn tại (có thể vừa bị xóa) — tải lại trang.')
            row = rows.get(key)
            fields = _clean_common(patch, row)
            if key in BUILTIN_BY_KEY:
                if fields.get('greeting') == BUILTIN_BY_KEY[key]['greeting']:
                    fields['greeting'] = ''  # trùng mặc định = theo mặc định
                if row is None:
                    if not fields:
                        continue
                    base = BUILTIN_BY_KEY[key]
                    row = LoginTheme(key=key, builtin=True, days_before=base['days_before'],
                                     days_after=base['days_after'])
            else:
                fields.update(_clean_custom(patch, row))
            for field, value in fields.items():
                setattr(row, field, value)
            row.save()
        settings.updated_by = _actor(user)
        settings.save()


def create_custom(data, user):
    from app.models import LoginTheme

    if LoginTheme.objects.filter(builtin=False).count() >= MAX_CUSTOM:
        raise LoginThemeError(f'Tối đa {MAX_CUSTOM} chủ đề riêng.')
    fields = {**_clean_custom(data, None), **_clean_common(data, None)}
    row = LoginTheme(key=f'c_{secrets.token_hex(4)}', builtin=False, **fields)
    row.save()
    settings = get_settings()
    if settings is not None:
        settings.updated_by = _actor(user)
        settings.save(update_fields=['updated_by', 'updated_at'])
    return row


def delete_custom(key):
    from app.models import LoginTheme

    if key in BUILTIN_BY_KEY:
        raise LoginThemeError('Không xóa được chủ đề có sẵn — chỉ tắt.')
    deleted, _ = LoginTheme.objects.filter(key=key, builtin=False).delete()
    if not deleted:
        raise LoginThemeError('Chủ đề không tồn tại.')
    settings = get_settings()
    if settings is not None and settings.manual_key == key:
        settings.mode, settings.manual_key = 'auto', ''
        settings.save(update_fields=['mode', 'manual_key', 'updated_at'])


def _row_for_image(key):
    from app.models import LoginTheme

    if not KEY_RE.match(key or ''):
        raise LoginThemeError('Chủ đề không tồn tại.')
    row = LoginTheme.objects.filter(key=key).first()
    if row is None:
        if key not in BUILTIN_BY_KEY:
            raise LoginThemeError('Chủ đề không tồn tại.')
        base = BUILTIN_BY_KEY[key]
        row = LoginTheme(key=key, builtin=True, days_before=base['days_before'], days_after=base['days_after'])
    return row


def normalize_image(raw):
    from PIL import Image, ImageOps, UnidentifiedImageError

    if not raw:
        raise LoginThemeError('Chưa chọn ảnh.')
    if len(raw) > MAX_IMAGE_BYTES:
        raise LoginThemeError('Ảnh nền tối đa 6 MB.')
    try:
        probe = Image.open(io.BytesIO(raw))
        fmt = probe.format
        width, height = probe.size
        probe.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise LoginThemeError('File không phải ảnh PNG / JPG / WEBP hợp lệ.')
    if fmt not in IMAGE_FORMATS:
        raise LoginThemeError('Chỉ nhận ảnh PNG, JPG hoặc WEBP.')
    if width * height > MAX_SOURCE_PIXELS:
        raise LoginThemeError('Ảnh quá lớn (tối đa 50 megapixel).')
    image = Image.open(io.BytesIO(raw))
    image = ImageOps.exif_transpose(image).convert('RGB')
    image.thumbnail(IMAGE_BOX, Image.LANCZOS)
    out = io.BytesIO()
    image.save(out, format='WEBP', quality=72, method=4)
    return out.getvalue()


def set_image(key, raw):
    data = normalize_image(raw)
    row = _row_for_image(key)
    row.image = data
    row.image_version = hashlib.sha256(data).hexdigest()[:16]
    row.save()


def clear_image(key):
    from app.models import LoginTheme

    row = LoginTheme.objects.filter(key=key).first()
    if row is not None:
        row.image = None
        row.image_version = ''
        row.save(update_fields=['image', 'image_version', 'updated_at'])


def image_bytes(key):
    from app.models import LoginTheme

    if not KEY_RE.match(key or '') or not _tables_ready():
        return None, ''
    row = LoginTheme.objects.filter(key=key).only('image', 'image_version').first()
    if row is None or not row.image or not row.image_version:
        return None, ''
    return bytes(row.image), row.image_version
