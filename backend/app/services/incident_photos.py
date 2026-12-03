"""
Ảnh của phiếu Sự cố thêm từ form (bước 1 · Ghi nhận) = `WorkPhoto` source_type='incident', giai đoạn «Trước»
(2026-12-03). Cùng nơi lưu với Bảng công việc / Telegram → hiện ngay ở «Ảnh hiện trường» của việc, nhóm Trước.

- Thêm: quyền Tạo hoặc Sửa của `incidents` / `assignments_incidents` (kiểm ở view; người tiếp nhận thường chỉ
  có quyền Tạo). Không cần việc đang mở trên Bảng công việc (sự cố mới chưa có ai).
- Form chỉ gửi giai đoạn Trước; API nhận cả Đang làm / Sau cho sau này.
- Xóa: ô «Xóa ảnh» (`tasks.delete`) hoặc người tải ảnh trong 24 giờ (Sự cố không có cột người tạo phiếu).
- Ảnh đã có từ Bảng công việc / Telegram (mọi giai đoạn) cũng trả về, nhóm theo `PHASE_GROUP`.
"""
from __future__ import annotations

from app.services import source_photos
from app.services.source_photos import PHASE_GROUP, UPLOAD_PHASES  # noqa: F401

SOURCE = 'incident'


def list_photos(incident):
    return source_photos.list_photos(SOURCE, incident.pk)


def can_delete(user, photo, incident) -> bool:
    return source_photos.can_delete(user, photo)


def add_photo(user, incident, *, phase, uploaded, caption=''):
    return source_photos.add_photo(user, SOURCE, incident.pk, phase=phase, uploaded=uploaded, caption=caption)


def delete_photo(user, photo, incident):
    return source_photos.delete_photo(user, photo)
