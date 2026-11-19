"""
Ảnh của phiếu Sửa chữa = `WorkPhoto` (source_type='repair') — một nơi lưu chung với Bảng công việc và Telegram
(2026-11-19, thay 6 cột before_image… / after_image… của Repair).

- Thêm ảnh từ phiếu: quyền Sửa module Sửa chữa (kiểm ở view) — không cần có việc đang mở trên Bảng công việc
  như `add_work_photo` (lễ tân / quản lý tiếp nhận phiếu chưa có ai).
- Giai đoạn trên phiếu: Trước (`before`) · Đang làm (`during`) · Sau (`after`). Ảnh Telegram / Bảng công việc
  giai đoạn khác (Phát sinh, Bàn giao, Hoàn thành…) hiện chung, nhóm theo `PHASE_GROUP`.
- Xóa (người dùng chốt 2026-11-19): ô «Xóa ảnh» (`tasks.delete`) như Bảng công việc, hoặc **người tải ảnh lên /
  người tạo phiếu trong 24 giờ sau khi ảnh được tải** (`DELETE_GRACE_HOURS`).
- Ảnh cũ ở 6 cột: `python manage.py migrate_repair_photos [--apply]` chép sang WorkPhoto rồi gỡ cột.
"""
from __future__ import annotations

import uuid
from datetime import timedelta

from django.core.files.base import ContentFile
from django.utils import timezone

from app.models import StaffTask, WorkPhoto
from app.services.people import same_person_ids
from app.services.staff_task_service import (
    MAX_PHOTOS_PER_USER_DAY,
    StaffTaskError,
    encode_work_image,
    prepare_work_image,
    user_can_delete_photos,
)

SOURCE = 'repair'
UPLOAD_PHASES = (WorkPhoto.PHASE_BEFORE, WorkPhoto.PHASE_DURING, WorkPhoto.PHASE_AFTER)
DELETE_GRACE_HOURS = 24
# Giai đoạn WorkPhoto → nhóm hiển thị trên phiếu
PHASE_GROUP = {
    WorkPhoto.PHASE_BEFORE: 'before',
    WorkPhoto.PHASE_DURING: 'during',
    WorkPhoto.PHASE_ISSUE: 'during',
    WorkPhoto.PHASE_OT_START: 'during',
    WorkPhoto.PHASE_OT_END: 'during',
    WorkPhoto.PHASE_AFTER: 'after',
    WorkPhoto.PHASE_HANDOVER: 'after',
    WorkPhoto.PHASE_COMPLETE: 'after',
}
LEGACY_FIELDS = (
    ('before_image', WorkPhoto.PHASE_BEFORE),
    ('before_image_2', WorkPhoto.PHASE_BEFORE),
    ('before_image_3', WorkPhoto.PHASE_BEFORE),
    ('after_image', WorkPhoto.PHASE_AFTER),
    ('after_image_2', WorkPhoto.PHASE_AFTER),
    ('after_image_3', WorkPhoto.PHASE_AFTER),
)


def list_photos(repair):
    return (
        WorkPhoto.objects.filter(source_type=SOURCE, source_id=repair.pk, deleted_at__isnull=True)
        .select_related('uploaded_by')
        .order_by('taken_at', 'id')
    )


def can_delete(user, photo, repair) -> bool:
    if user_can_delete_photos(user):
        return True
    if photo.created_at is None or timezone.now() - photo.created_at > timedelta(hours=DELETE_GRACE_HOURS):
        return False
    mine = set(same_person_ids(user))
    return photo.uploaded_by_id in mine or (repair.created_by_id is not None and repair.created_by_id in mine)


def _open_task(repair):
    return (
        StaffTask.objects.filter(source_type=SOURCE, source_id=repair.pk)
        .order_by('-id')
        .first()
    )


def _store(repair, user, *, phase, work_date, data, thumb, width, height, file_size, checksum, taken_at, caption=''):
    duplicate = WorkPhoto.objects.filter(
        source_type=SOURCE, source_id=repair.pk, checksum=checksum, deleted_at__isnull=True,
    ).first()
    if duplicate is not None:
        return duplicate, False
    token = uuid.uuid4().hex
    photo = WorkPhoto(
        source_type=SOURCE,
        source_id=repair.pk,
        staff_task=_open_task(repair),
        work_date=work_date,
        phase=phase,
        caption=(caption or '')[:300],
        taken_at=taken_at or timezone.now(),
        uploaded_by=user,
        checksum=checksum,
        width=width,
        height=height,
        file_size=file_size,
    )
    photo.file.save(f'{token}.jpg', ContentFile(data), save=False)
    photo.thumb.save(f'{token}.jpg', ContentFile(thumb), save=False)
    photo.save()
    return photo, True


def add_photo(user, repair, *, phase, uploaded, caption=''):
    if phase not in UPLOAD_PHASES:
        raise StaffTaskError('Giai đoạn ảnh không hợp lệ.')
    if repair.status == 'cancelled':
        raise StaffTaskError('Phiếu đã hủy, không thêm ảnh.')
    today = timezone.localdate()
    count = WorkPhoto.objects.filter(
        source_type=SOURCE, source_id=repair.pk, work_date=today, uploaded_by=user, deleted_at__isnull=True,
    ).count()
    if count >= MAX_PHOTOS_PER_USER_DAY:
        raise StaffTaskError(f'Mỗi người tối đa {MAX_PHOTOS_PER_USER_DAY} ảnh một ngày trên một phiếu.')
    data, thumb, width, height, file_size, checksum, taken_at = prepare_work_image(uploaded)
    photo, _ = _store(
        repair, user, phase=phase, work_date=today, data=data, thumb=thumb, width=width, height=height,
        file_size=file_size, checksum=checksum, taken_at=taken_at, caption=caption,
    )
    return photo


def delete_photo(user, photo, repair):
    if photo.deleted_at is not None:
        return photo
    if not can_delete(user, photo, repair):
        raise StaffTaskError(
            'Chỉ người tải ảnh / người tạo phiếu (trong 24 giờ) hoặc vai trò có quyền «Xóa ảnh» mới xóa được.'
        )
    photo.deleted_at = timezone.now()
    photo.save(update_fields=['deleted_at'])
    return photo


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
