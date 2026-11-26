"""Thiệp mời GĐ3 + GĐ4: ảnh nền riêng, album sau sự kiện, «Mẫu của công ty», check-in bằng mã QR.

- Ảnh (nền, album) nhận PNG / JPG / WEBP ≤ 10 MB, ≤ 50 megapixel → WebP trong CSDL (nằm trong backup;
  `media/` không có trong backup). Nền ≤ 1920 px; album: bản xem ≤ 1600 px + ảnh nhỏ ≤ 480 px,
  tối đa MAX_ALBUM ảnh / sự kiện. Cột ảnh luôn `defer` khi đọc danh sách (ảnh nặng).
- URL ảnh công khai đi qua /api/public/invite/<mã>/… (tên miền thiệp chặn /media/), kèm `?v=` để cache lâu;
  bản xem thử kèm `preview=` để ảnh của sự kiện đang tắt vẫn hiện.
- Check-in: nội dung QR là link riêng `…/<mã khách>` → lấy mã cuối đường dẫn; khách VIP check-in →
  báo người nhận báo cáo qua Telegram (invite_telegram.notify_vip_checkin).
"""
import hashlib
import io
import re
from urllib.parse import quote

from django.utils import timezone

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_SOURCE_PIXELS = 50_000_000
FORMATS = {'PNG', 'JPEG', 'WEBP', 'MPO'}
BACKGROUND_BOX = (1920, 1920)
ALBUM_BOX = (1600, 1600)
THUMB_BOX = (480, 480)
MAX_ALBUM = 40
MAX_TEMPLATES = 50


class MediaError(ValueError):
    pass


def _webp(raw, box, quality):
    from PIL import Image, ImageOps, UnidentifiedImageError

    if not raw:
        raise MediaError('Chưa chọn ảnh.')
    if len(raw) > MAX_UPLOAD_BYTES:
        raise MediaError('Ảnh tối đa 10 MB.')
    try:
        probe = Image.open(io.BytesIO(raw))
        fmt = probe.format
        width, height = probe.size
        probe.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise MediaError('File không phải ảnh PNG / JPG / WEBP hợp lệ.')
    if fmt not in FORMATS:
        raise MediaError('Chỉ nhận ảnh PNG, JPG hoặc WEBP.')
    if width * height > MAX_SOURCE_PIXELS:
        raise MediaError('Ảnh quá lớn (tối đa 50 megapixel).')
    image = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert('RGB')
    out = []
    for b, q in (box if isinstance(box, list) else [(box, quality)]):
        img = image.copy()
        img.thumbnail(b, Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format='WEBP', quality=q, method=4)
        out.append(buf.getvalue())
    return out


def _version(data):
    return hashlib.sha256(data).hexdigest()[:16]


# ---------------------------------------------------------------- ảnh nền
def set_background(obj, raw):
    (data,) = _webp(raw, BACKGROUND_BOX, 74)
    obj.background = data
    obj.background_version = _version(data)
    obj.save(update_fields=['background', 'background_version'])


def clear_background(obj):
    obj.background = None
    obj.background_version = ''
    obj.save(update_fields=['background', 'background_version'])


def clean_dim(value):
    try:
        dim = int(value)
    except (TypeError, ValueError):
        raise MediaError('Độ tối không hợp lệ.')
    return max(0, min(90, dim))


def _q(preview):
    return f'&preview={quote(preview)}' if preview else ''


def background_url(event, code, preview=None):
    if not event.background_version:
        return None
    return f'/api/public/invite/{code}/background/?v={event.background_version}{_q(preview)}'


# ---------------------------------------------------------------- album
def add_album_photo(event, raw, caption=''):
    from app.models import InviteAlbumPhoto

    if InviteAlbumPhoto.objects.filter(event=event).count() >= MAX_ALBUM:
        raise MediaError(f'Album tối đa {MAX_ALBUM} ảnh.')
    image, thumb = _webp(raw, [(ALBUM_BOX, 78), (THUMB_BOX, 70)], None)
    last = InviteAlbumPhoto.objects.filter(event=event).order_by('-position').values_list('position', flat=True).first() or 0
    return InviteAlbumPhoto.objects.create(
        event=event, image=image, thumb=thumb, version=_version(image), caption=(caption or '').strip()[:200], position=last + 1,
    )


def album_payload(event, code, preview=None):
    from app.models import InviteAlbumPhoto

    rows = InviteAlbumPhoto.objects.filter(event=event).defer('image', 'thumb').order_by('position', 'id')
    q = _q(preview)
    return [
        {
            'id': p.id, 'caption': p.caption,
            'thumb_url': f'/api/public/invite/{code}/album/{p.id}/?size=thumb&v={p.version}{q}',
            'url': f'/api/public/invite/{code}/album/{p.id}/?v={p.version}{q}',
        }
        for p in rows
    ]


# ---------------------------------------------------------------- mẫu của công ty
TEMPLATE_FIELDS = ('layout', 'palette', 'effects', 'content', 'background', 'background_version', 'background_dim')


def save_template(event, name, user, template=None):
    from app.models import InviteTemplate

    name = ' '.join((name or '').split())[:100]
    if not name:
        raise MediaError('Nhập tên mẫu.')
    if template is None and InviteTemplate.objects.count() >= MAX_TEMPLATES:
        raise MediaError(f'Tối đa {MAX_TEMPLATES} mẫu của công ty. Xóa bớt mẫu cũ.')
    src = type(event).objects.get(pk=event.pk)  # đọc kèm ảnh nền (danh sách đã defer)
    obj = template or InviteTemplate(created_by=user if getattr(user, 'pk', None) else None)
    obj.name = name
    for f in TEMPLATE_FIELDS:
        setattr(obj, f, getattr(src, f))
    obj.save()
    return obj


def apply_template(template, data):
    """Điền khung / màu / nội dung / ảnh nền của mẫu vào dữ liệu tạo sự kiện (các ô người dùng gửi vẫn giữ)."""
    out = dict(data)
    for f in ('layout', 'palette', 'effects', 'content', 'background_dim'):
        out.setdefault(f, getattr(template, f))
    return out


# ---------------------------------------------------------------- check-in bằng mã
CODE_RE = re.compile(r'([a-z0-9]{10})/?(?:[?#].*)?$', re.IGNORECASE)


def code_from_scan(text):
    text = (text or '').strip()
    m = CODE_RE.search(text)
    return m.group(1).lower() if m else ''


def checkin_by_code(event, text, user):
    """('ok' | 'already' | 'declined' | 'not_found', guest|None). 'declined' = khách đã báo không tham dự (vẫn check-in)."""
    from app.models import InviteGuest

    code = code_from_scan(text)
    guest = InviteGuest.objects.filter(event=event, code=code).first() if code else None
    if guest is None:
        return 'not_found', None
    if guest.checkin_at:
        return 'already', guest
    guest.checkin_at, guest.checkin_by = timezone.now(), user
    guest.save(update_fields=['checkin_at', 'checkin_by'])
    if guest.group == 'vip':
        from app.services import invite_telegram

        invite_telegram.notify_vip_checkin(guest)
    return ('declined' if guest.rsvp == 'no' else 'ok'), guest
