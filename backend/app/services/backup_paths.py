"""Thư mục / file backup được phép (2026-11-28, BAO_CAO_KIEM_TRA_LAI_2026-11-28.md N1 + N4).

- N1: API `/backups/<id>/` từng cho PATCH `file_path` → `download` / `destroy` đọc / xóa file bất kỳ trên máy chủ
  (vd. /proc/self/environ chứa SECRET_KEY). Giờ API không sửa bản ghi, và mọi thao tác trên file đều qua
  `safe_backup_file`: file .zip / .sql nằm trong thư mục backup mặc định hoặc thư mục `storage_path` hợp lệ của
  một lịch backup.
- N4: `storage_path` (thư mục lưu bản backup) từng nhận mọi đường dẫn → ghi bản backup CSDL vào media công khai.
  Giờ chỉ admin đặt, phải là đường dẫn tuyệt đối, không nằm trong thư mục ứng dụng (BASE_DIR, gồm MEDIA_ROOT)
  trừ chính thư mục backup mặc định.
"""
import logging
import os

from django.conf import settings

logger = logging.getLogger(__name__)

BACKUP_EXTENSIONS = ('.zip', '.sql')


class StoragePathError(ValueError):
    pass


def default_backup_dir():
    return os.path.join(str(settings.MEDIA_ROOT), 'backups')


def _inside(path, root):
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


def check_storage_path(raw):
    """Thư mục (realpath) hợp lệ cho bản backup, '' nếu để trống; sai thì StoragePathError."""
    raw = (raw or '').strip()
    if not raw:
        return ''
    if not os.path.isabs(raw):
        raise StoragePathError('Thư mục lưu backup phải là đường dẫn tuyệt đối.')
    path = os.path.realpath(raw)
    backups = os.path.realpath(default_backup_dir())
    if _inside(path, backups):
        return path
    for root in (os.path.realpath(str(settings.MEDIA_ROOT)), os.path.realpath(str(settings.BASE_DIR))):
        if _inside(path, root):
            raise StoragePathError(
                'Không lưu backup trong thư mục ứng dụng hoặc thư mục ảnh / file (media) — nginx phục vụ công khai.'
            )
    return path


def clean_storage_path(raw, user):
    """`storage_path` người dùng gửi lên: chỉ admin được đặt. Trả realpath hoặc ''."""
    if not (raw or '').strip():
        return ''
    if getattr(user, 'role', None) != 'admin':
        raise StoragePathError('Chỉ quản trị viên được đặt thư mục lưu backup.')
    return check_storage_path(raw)


def runtime_storage_dir(raw):
    """Thư mục ghi bản backup khi chạy: storage_path không hợp lệ (dữ liệu cũ) → thư mục mặc định."""
    try:
        path = check_storage_path(raw)
    except StoragePathError as exc:
        logger.warning('[BACKUP] storage_path %r bị bỏ qua: %s', raw, exc)
        path = ''
    return path or default_backup_dir()


def allowed_backup_roots():
    roots = [os.path.realpath(default_backup_dir())]
    try:
        from app.models import BackupSchedule

        for raw in BackupSchedule.objects.exclude(storage_path__isnull=True).exclude(storage_path='') \
                .values_list('storage_path', flat=True):
            try:
                path = check_storage_path(raw)
            except StoragePathError:
                continue
            if path and path not in roots:
                roots.append(path)
    except Exception:
        logger.debug('allowed_backup_roots: không đọc được BackupSchedule', exc_info=True)
    return roots


def safe_backup_file(path):
    """realpath của file backup nếu nằm trong thư mục backup cho phép và là .zip / .sql, không thì None."""
    if not path:
        return None
    real = os.path.realpath(str(path))
    if not real.lower().endswith(BACKUP_EXTENSIONS) or not os.path.isfile(real):
        return None
    for root in allowed_backup_roots():
        if _inside(real, root) and real != root:
            return real
    return None
