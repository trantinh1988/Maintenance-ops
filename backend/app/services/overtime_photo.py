"""Ảnh mở / đóng phiên ngoài giờ: in dấu giờ máy chủ lên ảnh và nhận ra ảnh cũ gửi lại.

- Giờ trên ảnh là giờ máy chủ nhận ảnh, không phải giờ chụp: Telegram nén ảnh và xóa EXIF, còn EXIF
  của file thì sửa được. taken_at của WorkPhoto cũng ghi giờ máy chủ.
- Mã băm hình ảnh (dHash 64 bit, 16 ký tự hex) tính trên ảnh gốc trước khi in dấu, nên cùng một ảnh gửi lại
  (kể cả bị nén / thu nhỏ lại) vẫn ra mã gần giống: lệch ≤ MAX_DISTANCE bit = nghi ảnh cũ.
- Font: cần font có dấu tiếng Việt (Docker: gói fonts-dejavu-core). Không có thì dùng font mặc định của
  Pillow và ghi cảnh báo (chữ có dấu có thể lỗi).

Hàm ở đây không kiểm quyền: services phiên OT kiểm người phụ trách / việc / ngày trước khi gọi.
"""
from __future__ import annotations

import logging
import uuid
from datetime import timedelta
from functools import lru_cache

from django.core.files.base import ContentFile
from django.utils import timezone
from PIL import Image, ImageDraw, ImageFont

from app.models import OvertimeSession, WorkPhoto
from app.services.staff_task_service import StaffTaskError, encode_work_image, load_work_image

logger = logging.getLogger(__name__)

FONT_PATHS = (
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    'C:/Windows/Fonts/arialbd.ttf',
    'C:/Windows/Fonts/arial.ttf',
)
PHASE_TITLE = {
    WorkPhoto.PHASE_OT_START: 'BẮT ĐẦU OT',
    WorkPhoto.PHASE_OT_END: 'KẾT THÚC OT',
}
MAX_DISTANCE = 6
SIMILAR_DAYS = 60
# Ảnh gần như một màu (trời tối, che ống kính) cho mã băm toàn 0 / toàn 1 → không dùng để so.
MIN_BITS = 4


# ---------------------------------------------------------------- mã băm hình ảnh

def dhash(image) -> str:
    """dHash 64 bit: so độ sáng hai điểm kề nhau trên ảnh xám 9×8."""
    small = image.convert('L').resize((9, 8), Image.Resampling.LANCZOS)
    pixels = list(small.getdata())
    bits = 0
    for row in range(8):
        for col in range(8):
            left = pixels[row * 9 + col]
            right = pixels[row * 9 + col + 1]
            bits = (bits << 1) | (1 if left > right else 0)
    return f'{bits:016x}'


def hash_distance(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count('1')


def _usable(phash: str) -> bool:
    if not phash or len(phash) != 16:
        return False
    ones = bin(int(phash, 16)).count('1')
    return MIN_BITS <= ones <= 64 - MIN_BITS


def find_similar_session(phash: str, *, exclude_session_id=None, days=SIMILAR_DAYS):
    """Phiên OT gần đây có ảnh bắt đầu / kết thúc giống ảnh này (nghi gửi lại ảnh cũ), hoặc None."""
    if not _usable(phash):
        return None
    since = timezone.now() - timedelta(days=days)
    rows = OvertimeSession.objects.filter(started_at__gte=since).values_list(
        'id', 'start_photo_hash', 'end_photo_hash',
    )
    if exclude_session_id:
        rows = rows.exclude(pk=exclude_session_id)
    for session_id, start_hash, end_hash in rows:
        for other in (start_hash, end_hash):
            if _usable(other) and hash_distance(phash, other) <= MAX_DISTANCE:
                return OvertimeSession.objects.filter(pk=session_id).first()
    return None


# ---------------------------------------------------------------- in dấu giờ

@lru_cache(maxsize=16)
def _font(size: int):
    for path in FONT_PATHS:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    logger.warning('Không tìm thấy font có dấu tiếng Việt cho ảnh OT (cài fonts-dejavu-core).')
    return ImageFont.load_default(size=size)


def _fit(draw, text, font, max_width):
    if draw.textlength(text, font=font) <= max_width:
        return text
    while text and draw.textlength(text + '…', font=font) > max_width:
        text = text[:-1]
    return text + '…'


def stamp_image(image, lines):
    """In các dòng chữ trên dải tối ở đáy ảnh. Trả ảnh RGB mới."""
    lines = [str(line).strip() for line in lines if str(line or '').strip()]
    if not lines:
        return image
    width, height = image.size
    size = max(14, min(width, height) // 24)
    pad = max(6, size // 2)
    gap = max(2, size // 4)
    band = pad * 2 + size * len(lines) + gap * (len(lines) - 1)

    base = image.convert('RGBA')
    overlay = Image.new('RGBA', base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    draw.rectangle((0, height - band, width, height), fill=(0, 0, 0, 165))
    y = height - band + pad
    for index, line in enumerate(lines):
        font = _font(size if index == 0 else max(12, int(size * 0.85)))
        draw.text((pad, y), _fit(draw, line, font, width - pad * 2), font=font, fill=(255, 255, 255, 255))
        y += size + gap
    return Image.alpha_composite(base, overlay).convert('RGB')


def stamp_lines(phase, at, person_name, label):
    moment = timezone.localtime(at)
    return [
        f'{PHASE_TITLE.get(phase, "OT")} · {moment:%d/%m/%Y %H:%M:%S}',
        person_name or '',
        label or '',
    ]


# ---------------------------------------------------------------- lưu ảnh

def save_ot_photo(user, *, source_type, source_id, staff_task, work_date, phase, uploaded, label, at=None):
    """
    Lưu ảnh bắt đầu / kết thúc OT (đã in dấu giờ máy chủ). Trả (WorkPhoto, mã băm ảnh gốc).

    Không kiểm quyền và không giới hạn số ảnh / ngày: services phiên OT đã kiểm trước khi gọi.
    Không gộp ảnh trùng theo checksum như ảnh thường — mỗi lần mở / đóng phiên phải có ảnh riêng.
    """
    if phase not in WorkPhoto.OT_PHASES:
        raise StaffTaskError('Giai đoạn ảnh OT không hợp lệ.')
    at = at or timezone.now()
    image, _exif_taken_at = load_work_image(uploaded)
    phash = dhash(image)
    stamped = stamp_image(image, stamp_lines(phase, at, getattr(user, 'full_name', '') or user.username, label))
    data, thumb, width, height, file_size, checksum = encode_work_image(stamped)
    token = uuid.uuid4().hex
    photo = WorkPhoto(
        source_type=source_type,
        source_id=source_id,
        staff_task=staff_task,
        work_date=work_date,
        phase=phase,
        caption=f'{PHASE_TITLE[phase]} {timezone.localtime(at):%H:%M}',
        taken_at=at,
        uploaded_by=user,
        checksum=checksum,
        width=width,
        height=height,
        file_size=file_size,
    )
    photo.file.save(f'{token}.jpg', ContentFile(data), save=False)
    photo.thumb.save(f'{token}.jpg', ContentFile(thumb), save=False)
    photo.save()
    return photo, phash
