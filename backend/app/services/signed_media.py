"""Link ảnh công khai có chữ ký — để bot Zalo gửi được ảnh (người dùng chốt 2026-12-04).

Zalo `sendPhoto` chỉ nhận ảnh qua link https công khai (không tải file lên được như Telegram). Ảnh bản nhân viên
của thông báo không có link công khai (link /tb/<mã> là bản khách hàng), nên mỗi lần gửi Zalo dựng một link riêng:

    <INVITE_PUBLIC_BASE_URL>/api/public/invite/sm/<token>.jpg

- Đi qua tên miền sự kiện (nginx/default.conf đã mở `/api/public/invite/`), không cần cấu hình thêm.
- token = `<loại><id>-<hạn base36>-<chữ ký>`; chữ ký = HMAC-SHA256(SECRET_KEY, loại|id|phiên bản ảnh|hạn), 22 ký tự
  base64url. Đổi ảnh (phiên bản mới) hoặc quá hạn = link cũ hết hiệu lực. Sai / hết hạn / không có ảnh = 404 như nhau.
- Hạn theo thông báo: hết ngày cuối của dịp (ngày đi làm lại / ngày nghỉ cuối / ngày của dịp) + `GRACE_DAYS`,
  ít nhất `MIN_DAYS` kể từ lúc gửi, nhiều nhất `MAX_DAYS`.
- Loại: `a` = ảnh poster bản nhân viên của thông báo (Announcement.image_staff); `g` = ảnh thiệp chúc mừng
  đã gửi (GreetingCard.image, hạn = lúc gửi + `GRACE_DAYS`); `d` = ảnh một trang PDF tài liệu Tài nguyên cho câu trả lời
  của bot tra tài liệu (services/bot_doc_search.py; id = tài liệu × 10000 + trang, phiên bản = file + trang, hạn
  `bot_doc_search.PAGE_LINK_DAYS` ngày).
- Tên miền sự kiện phải là https (Zalo không tải link http) — không thì `photo_url` trả '' và bot gửi chữ.
"""
import base64
import hashlib
import hmac
import re
from datetime import datetime, time as dtime, timedelta

from django.conf import settings
from django.utils import timezone

KIND_ANNOUNCEMENT = 'a'
KIND_GREETING = 'g'
KIND_DOC_PAGE = 'd'
KINDS = (KIND_ANNOUNCEMENT, KIND_GREETING, KIND_DOC_PAGE)
DOC_PAGE_FACTOR = 10000
GRACE_DAYS = 30
MIN_DAYS = 3
MAX_DAYS = 180
TOKEN_RE = re.compile(r'^([a-z])(\d{1,10})-([0-9a-z]{1,10})-([A-Za-z0-9_-]{22})$')


def _sig(kind, obj_id, version, exp):
    key = hashlib.sha256(f'signed-media:{settings.SECRET_KEY}'.encode('utf-8')).digest()
    msg = f'{kind}|{obj_id}|{version}|{exp}'.encode('utf-8')
    digest = hmac.new(key, msg, hashlib.sha256).digest()[:16]
    return base64.urlsafe_b64encode(digest).decode('ascii').rstrip('=')


def _b36(number):
    chars = '0123456789abcdefghijklmnopqrstuvwxyz'
    out = ''
    number = int(number)
    while True:
        number, rest = divmod(number, 36)
        out = chars[rest] + out
        if not number:
            return out


def make_token(kind, obj_id, version, expires_at):
    exp = int(expires_at.timestamp())
    return f'{kind}{int(obj_id)}-{_b36(exp)}-{_sig(kind, int(obj_id), version, exp)}'


def parse_token(token, version_of, now=None):
    """(kind, id) khi token đúng chữ ký, chưa hết hạn và khớp phiên bản ảnh hiện tại; không thì None.
    `version_of(kind, id)` trả phiên bản ảnh hiện tại ('' / None = không có ảnh)."""
    match = TOKEN_RE.match(token or '')
    if not match:
        return None
    kind, raw_id, raw_exp, sig = match.groups()
    if kind not in KINDS:
        return None
    obj_id = int(raw_id)
    try:
        exp = int(raw_exp, 36)
    except ValueError:
        return None
    now = now or timezone.now()
    if exp < int(now.timestamp()):
        return None
    version = version_of(kind, obj_id)
    if not version:
        return None
    if not hmac.compare_digest(sig, _sig(kind, obj_id, version, exp)):
        return None
    return kind, obj_id


def announcement_expiry(row, now=None):
    """Hạn của link ảnh thông báo: hết ngày cuối của dịp + GRACE_DAYS, kẹp trong [MIN_DAYS, MAX_DAYS] từ bây giờ."""
    from app.services import announcements as an

    now = now or timezone.now()
    last = row.return_date or row.end_date or row.start_date
    if last is None and row.theme in an.THEMES:
        occ = an.occurrence(row.theme, row.year)
        last = occ if occ else None
    if last is not None:
        end = timezone.make_aware(datetime.combine(last, dtime(23, 59, 59))) + timedelta(days=GRACE_DAYS)
    else:
        end = now + timedelta(days=GRACE_DAYS)
    return min(max(end, now + timedelta(days=MIN_DAYS)), now + timedelta(days=MAX_DAYS))


def public_https_base():
    from app.services.invite_events import public_base_url

    base = public_base_url()
    return base if base.lower().startswith('https://') else ''


def photo_url(row, now=None):
    """Link ảnh poster bản nhân viên cho Zalo ('' = không có ảnh / tên miền sự kiện không phải https)."""
    base = public_https_base()
    if not base or not row.image_version:
        return ''
    token = make_token(KIND_ANNOUNCEMENT, row.pk, row.image_version, announcement_expiry(row, now))
    return f'{base}/api/public/invite/sm/{token}.jpg'


def greeting_url(card, now=None):
    """Link ảnh thiệp chúc mừng cho Zalo ('' = chưa có ảnh / tên miền sự kiện không phải https)."""
    base = public_https_base()
    if not base or not card.image_version:
        return ''
    now = now or timezone.now()
    token = make_token(KIND_GREETING, card.pk, card.image_version, now + timedelta(days=GRACE_DAYS))
    return f'{base}/api/public/invite/sm/{token}.jpg'


def doc_page_url(file_id, page, now=None):
    """Link ảnh một trang tài liệu cho Zalo ('' = không có trang / tên miền sự kiện không phải https)."""
    from app.services import bot_doc_search

    base = public_https_base()
    if not base or not 0 < int(page) < DOC_PAGE_FACTOR:
        return ''
    version = bot_doc_search.page_version(file_id, page)
    if not version:
        return ''
    now = now or timezone.now()
    token = make_token(KIND_DOC_PAGE, int(file_id) * DOC_PAGE_FACTOR + int(page), version,
                       now + timedelta(days=bot_doc_search.PAGE_LINK_DAYS))
    return f'{base}/api/public/invite/sm/{token}.jpg'


def image_for(token):
    """(bytes, version, content_type) của ảnh theo token, hoặc None."""
    from app.models import Announcement, GreetingCard

    def version_of(kind, obj_id):
        if kind == KIND_ANNOUNCEMENT:
            return Announcement.objects.filter(pk=obj_id).values_list('image_version', flat=True).first()
        if kind == KIND_GREETING:
            return GreetingCard.objects.filter(pk=obj_id).values_list('image_version', flat=True).first()
        if kind == KIND_DOC_PAGE:
            from app.services import bot_doc_search
            return bot_doc_search.page_version(*divmod(obj_id, DOC_PAGE_FACTOR))
        return None

    parsed = parse_token(token, version_of)
    if parsed is None:
        return None
    kind, obj_id = parsed
    if kind == KIND_ANNOUNCEMENT:
        row = Announcement.objects.only('image_staff', 'image_version').filter(pk=obj_id).first()
        if row is None or not row.image_staff:
            return None
        return bytes(row.image_staff), row.image_version, 'image/jpeg'
    if kind == KIND_GREETING:
        card = GreetingCard.objects.only('image', 'image_version').filter(pk=obj_id).first()
        if card is None or not card.image:
            return None
        return bytes(card.image), card.image_version, 'image/jpeg'
    if kind == KIND_DOC_PAGE:
        from app.services import bot_doc_search
        file_id, page = divmod(obj_id, DOC_PAGE_FACTOR)
        data = bot_doc_search.render_page(file_id, page)
        if not data:
            return None
        return data, bot_doc_search.page_version(file_id, page), 'image/jpeg'
    return None
