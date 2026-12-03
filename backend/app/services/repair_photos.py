"""
Ảnh của phiếu Sửa chữa = `WorkPhoto` (source_type='repair') — một nơi lưu chung với Bảng công việc và Telegram
(2026-11-19, thay 6 cột before_image… / after_image… của Repair).

- Thêm ảnh từ phiếu: quyền Sửa module Sửa chữa (kiểm ở view) — không cần có việc đang mở trên Bảng công việc
  như `add_work_photo` (lễ tân / quản lý tiếp nhận phiếu chưa có ai).
- Giai đoạn trên phiếu: Trước (`before`) · Đang làm (`during`) · Sau (`after`). Ảnh Telegram / Bảng công việc
  giai đoạn khác (Phát sinh, Bàn giao, Hoàn thành…) hiện chung, nhóm theo `PHASE_GROUP`.
- Xóa (người dùng chốt 2026-11-19): ô «Xóa ảnh» (`tasks.delete`) như Bảng công việc, hoặc **người tải ảnh lên /
  người tạo phiếu trong 24 giờ sau khi ảnh được tải** (`DELETE_GRACE_HOURS`).
- Luật thêm / xóa dùng chung: `services/source_photos.py`.
- Ảnh cũ ở 6 cột: `python manage.py migrate_repair_photos [--apply]` chép sang WorkPhoto rồi gỡ cột.
"""
from __future__ import annotations

from django.utils import timezone

from app.models import WorkPhoto
from app.services import source_photos
from app.services.source_photos import DELETE_GRACE_HOURS, PHASE_GROUP, UPLOAD_PHASES  # noqa: F401
from app.services.staff_task_service import StaffTaskError, encode_work_image

SOURCE = 'repair'
LEGACY_FIELDS = (
    ('before_image', WorkPhoto.PHASE_BEFORE),
    ('before_image_2', WorkPhoto.PHASE_BEFORE),
    ('before_image_3', WorkPhoto.PHASE_BEFORE),
    ('after_image', WorkPhoto.PHASE_AFTER),
    ('after_image_2', WorkPhoto.PHASE_AFTER),
    ('after_image_3', WorkPhoto.PHASE_AFTER),
)


def list_photos(repair):
    return source_photos.list_photos(SOURCE, repair.pk)


def can_delete(user, photo, repair) -> bool:
    return source_photos.can_delete(user, photo, repair.created_by_id)


def _store(repair, user, **kwargs):
    return source_photos.store(SOURCE, repair.pk, user, **kwargs)


def add_photo(user, repair, *, phase, uploaded, caption=''):
    if phase not in UPLOAD_PHASES:
        raise StaffTaskError('Giai đoạn ảnh không hợp lệ.')
    if repair.status == 'cancelled':
        raise StaffTaskError('Phiếu đã hủy, không thêm ảnh.')
    return source_photos.add_photo(user, SOURCE, repair.pk, phase=phase, uploaded=uploaded, caption=caption)


def delete_photo(user, photo, repair):
    return source_photos.delete_photo(
        user, photo, repair.created_by_id,
        denied='Chỉ người tải ảnh / người tạo phiếu (trong 24 giờ) hoặc vai trò có quyền «Xóa ảnh» mới xóa được.',
    )


def migrate_legacy(repair, *, apply=False):
    """Chép ảnh ở 6 cột cũ sang WorkPhoto; apply=True thì gỡ cột (xóa file cũ). Trả số ảnh chép / lỗi."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    copied, failed = 0, []
    cleared = []
    for field, phase in LEGACY_FIELDS:
        image = getattr(repair, field, None)
        if not image or not getattr(image, 'name', None):
            continue
        try:
            with image.open('rb') as fh:
                pil = Image.open(fh)
                pil.load()
            pil = ImageOps.exif_transpose(pil)
            if pil.mode != 'RGB':
                pil = pil.convert('RGB')
            data, thumb, width, height, file_size, checksum = encode_work_image(pil)
        except (OSError, UnidentifiedImageError, ValueError) as exc:
            failed.append(f'{field}: {exc}')
            continue
        if phase == WorkPhoto.PHASE_AFTER:
            when = repair.actual_return_date or repair.updated_at or repair.receive_date
        else:
            when = repair.receive_date or repair.created_at
        when = when or timezone.now()
        work_date = timezone.localtime(when).date() if timezone.is_aware(when) else when.date()
        if apply:
            _store(
                repair, repair.created_by, phase=phase, work_date=work_date, data=data, thumb=thumb,
                width=width, height=height, file_size=file_size, checksum=checksum, taken_at=when,
                caption='Ảnh phiếu sửa chữa (chuyển từ bản cũ)',
            )
            cleared.append(field)
        copied += 1
    if apply and cleared:
        for field in cleared:
            getattr(repair, field).delete(save=False)
            setattr(repair, field, None)
        type(repair).objects.filter(pk=repair.pk).update(**{f: None for f in cleared})
    return copied, failed
