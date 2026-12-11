"""
Ảnh thiết bị công trình (người dùng chốt 2026-12-11, phương án A).

- Bảng riêng `EquipmentPhoto` (`equipment_photos`) — không thêm cột vào `equipment`. File + ảnh nhỏ trong
  `media/equipment_photos/` (job `media_sync` đẩy lên Google Drive cùng mọi file media).
- Tối đa `MAX_PHOTOS` = 5 ảnh / thiết bị. Mỗi ảnh một nhãn: Tổng thể · Tem nhãn / serial · Vị trí lắp đặt · Khác.
- Ảnh xử lý như ảnh hiện trường (`staff_task_service.prepare_work_image`: ≤ 8 MB, xoay theo EXIF, cạnh ≤ 2048,
  JPEG + ảnh nhỏ 320). Trùng checksum trên cùng thiết bị = trả ảnh cũ.
- Quyền (kiểm ở view): xem = mọi người đăng nhập (như danh sách thiết bị — Bảng công việc cũng hiện ảnh);
  thêm / đổi nhãn = Sửa Thiết bị; xóa = Xóa Thiết bị, hoặc người tải lên (còn quyền Sửa) trong 24 giờ.
- Ảnh đại diện (`cover_map`): ảnh Tổng thể đầu tiên, không có thì ảnh đầu tiên.
- Xóa thiết bị / ảnh → file trên đĩa xóa theo (`signals.equipment_photo_files_cleanup`).
"""
from __future__ import annotations

import uuid
from datetime import timedelta

from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from app.models import Equipment, EquipmentPhoto
from app.services.staff_task_service import StaffTaskError, prepare_work_image

MAX_PHOTOS = 5
DELETE_GRACE_HOURS = 24
KINDS = {key for key, _label in EquipmentPhoto.KIND_CHOICES}


def list_photos(equipment_id):
    return EquipmentPhoto.objects.filter(equipment_id=equipment_id).select_related('uploaded_by').order_by('id')


def serialize(photo, *, can_delete=False):
    uploader = photo.uploaded_by
    return {
        'id': photo.id,
        'equipment_id': photo.equipment_id,
        'kind': photo.kind,
        'kind_label': photo.get_kind_display(),
        # `group` để dùng chung hook ảnh phiếu của FE (useRepairPhotos)
        'group': photo.kind,
        'width': photo.width,
        'height': photo.height,
        'file_size': photo.file_size,
        'uploaded_by_id': photo.uploaded_by_id,
        'uploaded_by_name': getattr(uploader, 'full_name', '') or '',
        'taken_at': timezone.localtime(photo.created_at).isoformat() if photo.created_at else None,
        'created_at': timezone.localtime(photo.created_at).isoformat() if photo.created_at else None,
        'can_delete': can_delete,
    }


def _clean_kind(kind):
    kind = (kind or EquipmentPhoto.KIND_OVERVIEW).strip()
    if kind not in KINDS:
        raise StaffTaskError('Loại ảnh không hợp lệ.')
    return kind


def add_photo(user, equipment_id, *, kind, uploaded):
    kind = _clean_kind(kind)
    data, thumb, width, height, file_size, checksum, _taken = prepare_work_image(uploaded)
    with transaction.atomic():
        # Khóa dòng thiết bị: hai lần tải cùng lúc không vượt quá 5 ảnh
        if not Equipment.objects.select_for_update().filter(pk=equipment_id).exists():
            raise StaffTaskError('Thiết bị không còn.')
        existing = list_photos(equipment_id)
        duplicate = next((p for p in existing if p.checksum == checksum), None)
        if duplicate is not None:
            return duplicate
        if len(existing) >= MAX_PHOTOS:
            raise StaffTaskError(f'Mỗi thiết bị tối đa {MAX_PHOTOS} ảnh. Xóa bớt ảnh cũ trước khi thêm.')
        token = uuid.uuid4().hex
        photo = EquipmentPhoto(
            equipment_id=equipment_id,
            kind=kind,
            width=width,
            height=height,
            file_size=file_size,
            checksum=checksum,
            uploaded_by=user if getattr(user, 'is_authenticated', False) else None,
        )
        photo.file.save(f'{token}.jpg', ContentFile(data), save=False)
        photo.thumb.save(f'{token}.jpg', ContentFile(thumb), save=False)
        photo.save()
    return photo


def set_kind(photo, kind):
    photo.kind = _clean_kind(kind)
    photo.save(update_fields=['kind'])
    return photo


def can_delete(user, photo, *, has_delete, has_edit) -> bool:
    if has_delete:
        return True
    if not has_edit or photo.created_at is None:
        return False
    if timezone.now() - photo.created_at > timedelta(hours=DELETE_GRACE_HOURS):
        return False
    return photo.uploaded_by_id == getattr(user, 'id', None)


def delete_photo(photo):
    photo.delete()


def cover_map(equipment_ids):
    """{equipment_id: {'count': n, 'cover_id': id}} — một truy vấn cho cả trang danh sách."""
    out = {}
    ids = [i for i in equipment_ids if i]
    if not ids:
        return out
    rows = (
        EquipmentPhoto.objects.filter(equipment_id__in=ids)
        .order_by('equipment_id', 'id')
        .values_list('equipment_id', 'id', 'kind')
    )
    for eq_id, photo_id, kind in rows:
        entry = out.setdefault(eq_id, {'count': 0, 'cover_id': None, 'overview_id': None})
        entry['count'] += 1
        if entry['cover_id'] is None:
            entry['cover_id'] = photo_id
        if kind == EquipmentPhoto.KIND_OVERVIEW and entry['overview_id'] is None:
            entry['overview_id'] = photo_id
    return {
        eq_id: {'count': e['count'], 'cover_id': e['overview_id'] or e['cover_id']}
        for eq_id, e in out.items()
    }


def photos_map(equipment_ids):
    """{equipment_id: [{'id', 'kind', 'kind_label'}]} — cho Bảng công việc (khối Thiết bị)."""
    out = {}
    ids = [i for i in equipment_ids if i]
    if not ids:
        return out
    for photo in EquipmentPhoto.objects.filter(equipment_id__in=ids).order_by('equipment_id', 'id'):
        out.setdefault(photo.equipment_id, []).append({
            'id': photo.id, 'kind': photo.kind, 'kind_label': photo.get_kind_display(),
        })
    return out
