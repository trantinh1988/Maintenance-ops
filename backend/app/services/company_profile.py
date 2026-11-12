"""Thông tin công ty (Hệ thống → Cài đặt → Liên hệ): tên, địa chỉ, hotline, logo, đầu menu, website,
cỡ logo trang Đăng nhập.

- Trang Đăng nhập, favicon và đầu báo cáo đọc qua API công khai `public/company/` (chỉ các trường dưới đây).
- Logo: nhận PNG / JPEG / WEBP ≤ 2 MB, thu nhỏ cạnh dài ≤ 512 px, lưu PNG trong CSDL (nằm trong backup).
  Không nhận SVG (có thể chứa script). URL logo mang `?v=<mã băm>` → trình duyệt cache lâu, đổi logo = URL mới.
- Chưa migrate (bảng chưa có) → trả giá trị mặc định, không lỗi.
"""
import hashlib
import io
import logging

logger = logging.getLogger(__name__)

DEFAULTS = {
    'name': 'Công Ty TNHH TV TM DV Gia Bảo',
    'address': '',
    'hotline': '028 6264 8569',
    'app_title': 'Bảo trì & Dự án - GBC',
    'app_short': 'GBC',
    'website': 'https://giabaosecurity.vn',
}
LIMITS = {'name': 200, 'address': 300, 'hotline': 100, 'app_title': 100, 'app_short': 12, 'website': 200}
# Ô trống = về mặc định; còn lại ô trống = bỏ (không in / không hiện)
DEFAULT_WHEN_EMPTY = ('name', 'hotline', 'app_title', 'app_short')
LOGO_SIZE_DEFAULT = 76
LOGO_SIZE_RANGE = (40, 200)

MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_SOURCE_PIXELS = 40_000_000
LOGO_MAX_SIDE = 512
ALLOWED_FORMATS = {'PNG', 'JPEG', 'WEBP'}
LOGO_PATH = '/api/public/company/logo/'


class CompanyProfileError(ValueError):
    pass


def get_profile():
    """Dòng cài đặt, hoặc None khi CSDL chưa có bảng (chưa chạy migrate)."""
    from django.db import connection
    from app.models import CompanyProfile

    try:
        if CompanyProfile._meta.db_table not in connection.introspection.table_names():
            return None
        row, created = CompanyProfile.objects.get_or_create(pk=1, defaults=dict(DEFAULTS))
        return row
    except Exception:
        logger.exception('company profile unavailable')
        return None


def _value(row, field):
    value = (getattr(row, field, '') or '').strip() if row is not None else ''
    if row is None:
        return DEFAULTS[field]
    return value or (DEFAULTS[field] if field in DEFAULT_WHEN_EMPTY else '')


def _website(row):
    if row is None:
        return DEFAULTS['website']
    return (row.website or '').strip()


def clean_website(value):
    """'giabaosecurity.vn' → 'https://giabaosecurity.vn'; chỉ nhận http(s), có tên miền."""
    from django.core.exceptions import ValidationError
    from django.core.validators import URLValidator

    value = (value or '').strip()
    if not value:
        return ''
    if '://' not in value:
        value = f'https://{value}'
    try:
        URLValidator(schemes=['http', 'https'])(value)
    except ValidationError:
        raise CompanyProfileError('Website không hợp lệ (ví dụ: giabaosecurity.vn).')
    return value


def public_payload(row=None, *, loaded=False):
    """Phần ai cũng xem được (cả trang Đăng nhập chưa có phiên)."""
    if not loaded:
        row = get_profile()
    has_logo = bool(row is not None and row.logo and row.logo_version)
    return {
        'name': _value(row, 'name'),
        'address': _value(row, 'address'),
        'hotline': _value(row, 'hotline'),
        'app_title': _value(row, 'app_title'),
        'app_short': _value(row, 'app_short'),
        'website': _website(row),
        'login_logo_size': getattr(row, 'login_logo_size', None) or LOGO_SIZE_DEFAULT,
        'logo_url': f'{LOGO_PATH}?v={row.logo_version}' if has_logo else None,
        'version': (row.logo_version if has_logo else '') or 'default',
    }


def admin_payload(row):
    data = public_payload(row, loaded=True)
    data.update({
        'available': row is not None,
        'has_logo': data['logo_url'] is not None,
        'logo_size_range': list(LOGO_SIZE_RANGE),
        'logo_size_default': LOGO_SIZE_DEFAULT,
        'defaults': DEFAULTS,
        'updated_by': row.updated_by if row is not None else '',
        'updated_at': row.updated_at.isoformat() if row is not None and row.updated_at else None,
    })
    return data


def _actor(user):
    return (getattr(user, 'full_name', '') or getattr(user, 'username', '') or '')[:150]


def apply_text(row, data, user):
    """Lưu chữ + cỡ logo. Ô trống = về mặc định (tên, hotline, tên menu) hoặc bỏ (địa chỉ, website)."""
    changed = []
    for field, limit in LIMITS.items():
        if field not in data:
            continue
        value = ' '.join(str(data.get(field) or '').split())
        if len(value) > limit:
            raise CompanyProfileError(f'Tối đa {limit} ký tự.')
        if field == 'website':
            value = clean_website(value)
        if value != (getattr(row, field) or ''):
            setattr(row, field, value)
            changed.append(field)
    if 'login_logo_size' in data:
        low, high = LOGO_SIZE_RANGE
        try:
            size = int(data.get('login_logo_size'))
        except (TypeError, ValueError):
            raise CompanyProfileError('Cỡ logo phải là số.')
        if not low <= size <= high:
            raise CompanyProfileError(f'Cỡ logo từ {low} đến {high} px.')
        if size != row.login_logo_size:
            row.login_logo_size = size
            changed.append('login_logo_size')
    if changed:
        row.updated_by = _actor(user)
        row.save(update_fields=[*changed, 'updated_by', 'updated_at'])
    return changed


def normalize_logo(raw):
    """Ảnh tải lên → PNG đã thu nhỏ. Lỗi = CompanyProfileError (thông báo tiếng Việt)."""
    from PIL import Image, UnidentifiedImageError

    if not raw:
        raise CompanyProfileError('Chưa chọn ảnh logo.')
    if len(raw) > MAX_UPLOAD_BYTES:
        raise CompanyProfileError('Ảnh logo tối đa 2 MB.')
    try:
        probe = Image.open(io.BytesIO(raw))
        fmt = probe.format
        width, height = probe.size
        probe.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise CompanyProfileError('File không phải ảnh PNG / JPG / WEBP hợp lệ.')
    if fmt not in ALLOWED_FORMATS:
        raise CompanyProfileError('Chỉ nhận ảnh PNG, JPG hoặc WEBP.')
    if width * height > MAX_SOURCE_PIXELS:
        raise CompanyProfileError('Ảnh quá lớn (tối đa 40 megapixel).')

    image = Image.open(io.BytesIO(raw))
    image.load()
    has_alpha = image.mode in ('RGBA', 'LA', 'PA') or (image.mode == 'P' and 'transparency' in image.info)
    image = image.convert('RGBA' if has_alpha else 'RGB')
    image.thumbnail((LOGO_MAX_SIDE, LOGO_MAX_SIDE), Image.LANCZOS)
    out = io.BytesIO()
    image.save(out, format='PNG', optimize=True)
    return out.getvalue()


def set_logo(row, raw, user):
    data = normalize_logo(raw)
    row.logo = data
    row.logo_version = hashlib.sha256(data).hexdigest()[:16]
    row.updated_by = _actor(user)
    row.save(update_fields=['logo', 'logo_version', 'updated_by', 'updated_at'])


def clear_logo(row, user):
    row.logo = None
    row.logo_version = ''
    row.updated_by = _actor(user)
    row.save(update_fields=['logo', 'logo_version', 'updated_by', 'updated_at'])


def logo_bytes():
    """(bytes, version) của logo đã tải lên, hoặc (None, '') khi dùng logo mặc định."""
    row = get_profile()
    if row is None or not row.logo or not row.logo_version:
        return None, ''
    return bytes(row.logo), row.logo_version
