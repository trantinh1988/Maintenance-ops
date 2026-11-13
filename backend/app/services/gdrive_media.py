"""Sao lưu thư mục media (ảnh hiện trường, PDF, tài liệu…) lên Google Drive — 2026-11-12.

Bản backup chỉ chứa database, nên trước đây hỏng ổ đĩa máy chủ là mất toàn bộ ảnh / file đính kèm.
Ở đây mỗi file trong MEDIA_ROOT được đẩy **một lần** (và lại khi đổi kích thước / giờ sửa) vào thư mục
con «media» của thư mục backup trên Drive, tên file trên Drive = đường dẫn tương đối (vd.
`work_photos/2026/11/abc.jpg`). Dùng chung xác thực + thư mục của trang Backup (gdrive_backup).

- `sync_media()`: chạy mỗi phút trong worker backup-cron (command `sync_media_to_drive`, job `media_sync`),
  dừng nhận file mới sau TIME_BUDGET giây để không làm chậm Telegram / backup trong cùng vòng lặp;
  lần đầu nhiều file thì đẩy dần qua các vòng. File mới nhất đẩy trước.
- File lỗi thử lại sau RETRY_AFTER. File đã xóa khỏi máy chủ: bản trên Drive giữ thêm KEEP_DELETED rồi
  vào thùng rác Drive (Google tự xóa hẳn sau 30 ngày).
- `restore_missing()`: tải các file máy chủ đang thiếu từ Drive về đúng chỗ (command
  `restore_media_from_drive`, mặc định chạy thử). Tên file trên Drive được kiểm tra trước khi ghi
  (không ra ngoài MEDIA_ROOT, không ghi vào thư mục bỏ qua).
- Bảng mới (MediaDriveState, MediaDriveFile) đọc qua `_tables_ready()`.
"""
from __future__ import annotations

import logging
import mimetypes
import os
import posixpath
import time
from datetime import timedelta

from django.conf import settings
from django.db import connection
from django.db.models import Count, Q, Sum
from django.utils import timezone

from app.services import gdrive_backup
from app.services.gdrive_backup import API_URL, FOLDER_MIME, DriveError, _call, _q

logger = logging.getLogger(__name__)

FOLDER_NAME = 'media'
FOLDER_PROPERTY = 'maintenance_ops_media_root'
FILE_PROPERTY = 'maintenance_ops_media'
# Thư mục con của MEDIA_ROOT không sao lưu: bản backup database đã có đường riêng lên Drive.
SKIP_TOP_DIRS = {'backups'}
SKIP_SUFFIXES = ('.part', '.tmp')
TIME_BUDGET = 40          # giây cho mỗi lần chạy (worker chạy mỗi phút)
RETRY_AFTER = timedelta(minutes=30)
FAILED_ALERT_ATTEMPTS = 3
KEEP_DELETED = timedelta(days=30)
PURGE_PER_RUN = 50


class MediaBackupUnavailable(RuntimeError):
    """Bảng chưa migrate."""


def _tables_ready() -> bool:
    from app.models import MediaDriveFile, MediaDriveState

    try:
        names = set(connection.introspection.table_names())
    except Exception:
        return False
    return {MediaDriveState._meta.db_table, MediaDriveFile._meta.db_table} <= names


def get_state():
    """Singleton pk=1; None khi bảng chưa có."""
    from app.models import MediaDriveState

    if not _tables_ready():
        return None
    row, _ = MediaDriveState.objects.get_or_create(pk=1)
    return row


def media_root() -> str:
    return str(settings.MEDIA_ROOT)


def clean_rel_path(rel):
    """Đường dẫn tương đối hợp lệ (dấu /) hoặc None — chặn '..', đường tuyệt đối, thư mục bỏ qua."""
    if not rel or not isinstance(rel, str) or '\x00' in rel or '\\' in rel:
        return None
    if rel.startswith('/') or (len(rel) > 1 and rel[1] == ':'):
        return None
    norm = posixpath.normpath(rel)
    if norm != rel or norm in ('.', '') or norm.startswith('../') or norm == '..':
        return None
    parts = norm.split('/')
    if any(part in ('', '.', '..') for part in parts):
        return None
    if parts[0] in SKIP_TOP_DIRS:
        return None
    if any(part.startswith('.') for part in parts) or norm.endswith(SKIP_SUFFIXES):
        return None
    return norm


def scan(root=None):
    """{đường dẫn tương đối: (kích thước, giờ sửa)} của mọi file cần sao lưu."""
    root = root or media_root()
    out = {}
    if not os.path.isdir(root):
        return out
    for dirpath, dirnames, filenames in os.walk(root):
        rel_dir = os.path.relpath(dirpath, root).replace(os.sep, '/')
        if rel_dir == '.':
            dirnames[:] = [d for d in dirnames if d not in SKIP_TOP_DIRS and not d.startswith('.')]
        else:
            dirnames[:] = [d for d in dirnames if not d.startswith('.')]
        for name in filenames:
            full = os.path.join(dirpath, name)
            if os.path.islink(full):
                continue
            rel = name if rel_dir == '.' else f'{rel_dir}/{name}'
            if clean_rel_path(rel) is None:
                continue
            try:
                info = os.stat(full)
            except OSError:
                continue
            out[rel] = (info.st_size, info.st_mtime)
    return out


def _ensure_folder(row, state, token):
    """Thư mục con «media» trong thư mục backup (tìm theo dấu, không có thì tạo)."""
    if state.folder_id and state.parent_folder_id == row.folder_id:
        return state.folder_id
    query = (
        f"'{row.folder_id}' in parents and trashed = false and mimeType = '{FOLDER_MIME}' "
        f"and appProperties has {{ key='{FOLDER_PROPERTY}' and value='1' }}"
    )
    params = {'q': query, 'fields': 'files(id,name)', 'pageSize': '10', 'includeItemsFromAllDrives': 'true'}
    if row.drive_id:
        params.update(corpora='drive', driveId=row.drive_id)
    found = (_call('GET', f'{API_URL}/files?' + _q(params), token).get('files') or [])
    if found:
        folder_id = found[0]['id']
    else:
        created = _call('POST', f'{API_URL}/files?' + _q({'fields': 'id'}), token, body={
            'name': FOLDER_NAME,
            'mimeType': FOLDER_MIME,
            'parents': [row.folder_id],
            'appProperties': {FOLDER_PROPERTY: '1'},
        })
        folder_id = created.get('id')
        if not folder_id:
            raise DriveError('Google không trả id thư mục «media»')
    state.folder_id = folder_id
    state.parent_folder_id = row.folder_id
    state.save(update_fields=['folder_id', 'parent_folder_id', 'updated_at'])
    return folder_id


def _mime(rel):
    return mimetypes.guess_type(rel)[0] or 'application/octet-stream'


def _changed(record, size, mtime):
    return record.size != size or abs((record.mtime or 0) - mtime) > 1


def _skip(state, reason):
    return {'skipped': reason, 'uploaded': 0, 'failed': 0, 'pending': 0, 'removed': 0, 'errors': []}


def sync_media(now=None, *, budget=TIME_BUDGET, clock=time.monotonic):
    """Đẩy file mới / đã đổi lên Drive trong `budget` giây, đánh dấu file đã xóa, dọn bản quá hạn."""
    from app.models import MediaDriveFile

    now = now or timezone.now()
    state = get_state()
    if state is None:
        return _skip(state, 'not_migrated')
    if not state.is_active:
        return _skip(state, 'inactive')
    row = gdrive_backup.get_settings()
    if not (row.is_active and gdrive_backup.is_configured(row)):
        return _skip(state, 'drive_off')

    files = scan()
    records = {r.path: r for r in MediaDriveFile.objects.all()}

    # File đã xóa khỏi máy chủ / xuất hiện lại
    gone = [path for path, r in records.items() if path not in files and r.missing_since is None]
    if gone:
        MediaDriveFile.objects.filter(path__in=gone).update(missing_since=now)
    back = [path for path, r in records.items() if path in files and r.missing_since is not None]
    if back:
        MediaDriveFile.objects.filter(path__in=back).update(missing_since=None)

    retry_before = now - RETRY_AFTER
    todo = []
    for path, (size, mtime) in files.items():
        record = records.get(path)
        if record is not None and record.drive_file_id and not _changed(record, size, mtime):
            continue
        if record is not None and record.error and record.last_attempt_at and record.last_attempt_at > retry_before:
            continue  # lỗi gần đây: chờ RETRY_AFTER (kể cả khi file vừa đổi)
        todo.append((mtime, path, size))
    todo.sort(reverse=True)  # file mới nhất trước

    uploaded = failed = 0
    errors = []
    started = clock()
    token = None
    folder_id = None
    root = media_root()
    done = 0
    for mtime, path, size in todo:
        if done and clock() - started > budget:
            break
        done += 1
        record = records.get(path) or MediaDriveFile(path=path)
        record.attempts = (record.attempts or 0) + 1
        record.last_attempt_at = now
        old_id = record.drive_file_id if record.pk and _changed(record, size, mtime) else ''
        try:
            if token is None:
                token = gdrive_backup._session(row)
                folder_id = _ensure_folder(row, state, token)
            file_id = gdrive_backup.upload_file(
                row, os.path.join(root, *path.split('/')), path,
                parent=folder_id, mime=_mime(path), app_properties={FILE_PROPERTY: '1'}, token=token,
            )
        except Exception as exc:  # lỗi một file không dừng cả lượt (trừ lỗi xác thực ở dưới)
            record.error = str(exc)[:1000]
            record.save()
            failed += 1
            errors.append(f'{path}: {record.error}')
            if token is None:  # chưa lấy được token / thư mục: các file sau cũng sẽ lỗi
                break
            continue
        record.drive_file_id = file_id
        record.size = size
        record.mtime = mtime
        record.uploaded_at = timezone.now()
        record.error = ''
        record.attempts = 0
        record.missing_since = None
        record.save()
        uploaded += 1
        if old_id and old_id != file_id:
            try:
                gdrive_backup.trash_file(row, old_id)
            except DriveError as exc:
                logger.info('[MEDIA] Không bỏ được bản cũ %s: %s', old_id, exc)

    removed = _purge_deleted(row, now) if token is not None or not todo else 0

    state.last_run_at = now
    state.last_ok = not errors
    state.last_error = errors[0][:1000] if errors else ''
    state.scan_files = len(files)
    state.scan_bytes = sum(size for size, _ in files.values())
    state.save(update_fields=['last_run_at', 'last_ok', 'last_error', 'scan_files', 'scan_bytes', 'updated_at'])
    return {
        'uploaded': uploaded,
        'failed': failed,
        'pending': max(len(todo) - uploaded, 0),
        'removed': removed,
        'errors': errors,
    }


def _purge_deleted(row, now):
    """File đã xóa khỏi máy chủ quá KEEP_DELETED: bỏ bản trên Drive vào thùng rác."""
    from app.models import MediaDriveFile

    removed = 0
    stale = MediaDriveFile.objects.filter(missing_since__lt=now - KEEP_DELETED)[:PURGE_PER_RUN]
    for record in stale:
        if record.drive_file_id:
            try:
                gdrive_backup.trash_file(row, record.drive_file_id)
            except DriveError as exc:
                if 'không tìm thấy' not in str(exc).lower() and '404' not in str(exc):
                    logger.info('[MEDIA] Không dọn được %s: %s', record.path, exc)
                    continue
        record.delete()
        removed += 1
    return removed


def summary():
    """Số liệu cho trang Backup."""
    from app.models import MediaDriveFile

    state = get_state()
    if state is None:
        return {'available': False}
    present = MediaDriveFile.objects.filter(missing_since__isnull=True)
    agg = present.aggregate(
        synced=Count('id', filter=Q(drive_file_id__gt='', error='')),
        synced_bytes=Sum('size', filter=Q(drive_file_id__gt='', error='')),
        failed=Count('id', filter=~Q(error='')),
    )
    synced = agg['synced'] or 0
    return {
        'available': True,
        'is_active': state.is_active,
        'folder_id': state.folder_id,
        'last_run_at': state.last_run_at,
        'last_ok': state.last_ok,
        'last_error': state.last_error,
        'server_files': state.scan_files,
        'server_bytes': state.scan_bytes,
        'synced_files': synced,
        'synced_bytes': agg['synced_bytes'] or 0,
        'pending_files': max(state.scan_files - synced, 0) if state.last_run_at else None,
        'failed_files': agg['failed'] or 0,
        'deleted_kept': MediaDriveFile.objects.filter(missing_since__isnull=False).count(),
        'skip_dirs': sorted(SKIP_TOP_DIRS),
    }


def set_active(value: bool):
    state = get_state()
    if state is None:
        raise MediaBackupUnavailable('Chưa cập nhật cơ sở dữ liệu (migrate) cho sao lưu ảnh / file')
    state.is_active = bool(value)
    state.save(update_fields=['is_active', 'updated_at'])
    return state


def failed_records(limit=5):
    from app.models import MediaDriveFile

    if not _tables_ready():
        return []
    return list(
        MediaDriveFile.objects.filter(missing_since__isnull=True, attempts__gte=FAILED_ALERT_ATTEMPTS)
        .exclude(error='').order_by('-last_attempt_at')[:limit]
    )


def _list_drive_files(row, token, folder_id):
    query = (
        f"'{folder_id}' in parents and trashed = false "
        f"and appProperties has {{ key='{FILE_PROPERTY}' and value='1' }}"
    )
    page_token = None
    while True:
        params = {
            'q': query,
            'fields': 'nextPageToken,files(id,name,size,createdTime)',
            'orderBy': 'createdTime',
            'pageSize': '1000',
            'includeItemsFromAllDrives': 'true',
        }
        if row.drive_id:
            params.update(corpora='drive', driveId=row.drive_id)
        if page_token:
            params['pageToken'] = page_token
        data = _call('GET', f'{API_URL}/files?' + _q(params), token)
        yield from data.get('files') or []
        page_token = data.get('nextPageToken')
        if not page_token:
            return


def _download(token, file_id, target):
    os.makedirs(os.path.dirname(target), exist_ok=True)
    temp_path = f'{target}.part'
    response = _call('GET', f'{API_URL}/files/{file_id}?' + _q({'alt': 'media'}), token, timeout=300, raw=True)
    try:
        with response, open(temp_path, 'wb') as handle:
            while True:
                block = response.read(1024 * 1024)
                if not block:
                    break
                handle.write(block)
        os.replace(temp_path, target)
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


def restore_missing(*, apply=False, log=None):
    """Tải về các file máy chủ đang thiếu. Trả {on_drive, missing, restored, skipped, errors}.

    Nhiều bản cùng tên (file đổi rồi đẩy lại trước khi bản cũ vào thùng rác) → lấy bản mới nhất.
    """
    state = get_state()
    if state is None:
        raise MediaBackupUnavailable('Chưa cập nhật cơ sở dữ liệu (migrate) cho sao lưu ảnh / file')
    row = gdrive_backup.get_settings()
    token = gdrive_backup._session(row)
    folder_id = _ensure_folder(row, state, token)
    root = media_root()
    newest = {}
    skipped = 0
    for item in _list_drive_files(row, token, folder_id):
        rel = clean_rel_path(item.get('name') or '')
        if rel is None:
            skipped += 1
            continue
        newest[rel] = item  # orderBy createdTime: bản sau đè bản trước
    missing = [rel for rel in newest if not os.path.exists(os.path.join(root, *rel.split('/')))]
    restored = 0
    errors = []
    for rel in missing:
        if not apply:
            continue
        target = os.path.realpath(os.path.join(root, *rel.split('/')))
        if not target.startswith(os.path.realpath(root) + os.sep):
            skipped += 1
            continue
        try:
            _download(token, newest[rel]['id'], target)
            restored += 1
            if log:
                log(rel)
        except (DriveError, OSError) as exc:
            errors.append(f'{rel}: {exc}')
    return {
        'on_drive': len(newest),
        'missing': len(missing),
        'restored': restored,
        'skipped': skipped,
        'errors': errors,
    }
