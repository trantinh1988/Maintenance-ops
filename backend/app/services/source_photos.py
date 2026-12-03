"""
Ảnh gắn thẳng vào phiếu nguồn (không qua việc đang mở trên Bảng công việc) = `WorkPhoto` cùng (source_type,
source_id) với Bảng công việc / Telegram — nên ảnh thêm từ phiếu hiện ngay ở «Ảnh hiện trường» của việc.

Dùng cho Sửa chữa (`repair_photos.py`, 2026-11-19) và Sự cố bước Ghi nhận (`incident_photos.py`, 2026-12-03).

- Quyền thêm ảnh kiểm ở view (quyền Sửa / Tạo module nguồn) — khác `add_work_photo` (cần việc đang mở).
- Ngày ảnh = hôm nay; tối đa `MAX_PHOTOS_PER_USER_DAY` ảnh / người / ngày / phiếu (cùng luật Bảng công việc).
- Xóa: ô «Xóa ảnh» (`tasks.delete`), hoặc người tải lên / người tạo phiếu (`owner_id`) trong 24 giờ.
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
    prepare_work_image,
    user_can_delete_photos,
)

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


def list_photos(source_type, source_id):
    return (
        WorkPhoto.objects.filter(source_type=source_type, source_id=source_id, deleted_at__isnull=True)
        .select_related('uploaded_by')
        .order_by('taken_at', 'id')
    )


def can_delete(user, photo, owner_id=None) -> bool:
    if user_can_delete_photos(user):
        return True
    if photo.created_at is None or timezone.now() - photo.created_at > timedelta(hours=DELETE_GRACE_HOURS):
        return False
    mine = set(same_person_ids(user))
    return photo.uploaded_by_id in mine or (owner_id is not None and owner_id in mine)


def _latest_task(source_type, source_id):
    return StaffTask.objects.filter(source_type=source_type, source_id=source_id).order_by('-id').first()


def store(source_type, source_id, user, *, phase, work_date, data, thumb, width, height, file_size, checksum,
          taken_at, caption=''):
    """Lưu ảnh đã mã hóa; trùng checksum trên cùng phiếu = trả ảnh cũ. Trả (photo, created)."""
    duplicate = WorkPhoto.objects.filter(
        source_type=source_type, source_id=source_id, checksum=checksum, deleted_at__isnull=True,
    ).first()
    if duplicate is not None:
        return duplicate, False
    token = uuid.uuid4().hex
    photo = WorkPhoto(
        source_type=source_type,
        source_id=source_id,
        staff_task=_latest_task(source_type, source_id),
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


def add_photo(user, source_type, source_id, *, phase, uploaded, caption='', phases=UPLOAD_PHASES):
    if phase not in phases:
        raise StaffTaskError('Giai đoạn ảnh không hợp lệ.')
    today = timezone.localdate()
    count = WorkPhoto.objects.filter(
        source_type=source_type, source_id=source_id, work_date=today, uploaded_by=user, deleted_at__isnull=True,
    ).count()
    if count >= MAX_PHOTOS_PER_USER_DAY:
        raise StaffTaskError(f'Mỗi người tối đa {MAX_PHOTOS_PER_USER_DAY} ảnh một ngày trên một phiếu.')
    data, thumb, width, height, file_size, checksum, taken_at = prepare_work_image(uploaded)
    photo, _ = store(
        source_type, source_id, user, phase=phase, work_date=today, data=data, thumb=thumb, width=width,
        height=height, file_size=file_size, checksum=checksum, taken_at=taken_at, caption=caption,
    )
    return photo


def delete_photo(user, photo, owner_id=None, *, denied=None):
    if photo.deleted_at is not None:
        return photo
    if not can_delete(user, photo, owner_id):
        raise StaffTaskError(denied or 'Chỉ người tải ảnh (trong 24 giờ) hoặc vai trò có quyền «Xóa ảnh» mới xóa được.')
    photo.deleted_at = timezone.now()
    photo.save(update_fields=['deleted_at'])
    return photo
