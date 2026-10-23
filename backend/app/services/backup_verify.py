"""Kiểm tra bản backup mới nhất có khôi phục được không (chạy mỗi ngày trong worker).

Không import vào database: chỉ mở file zip, đọc toàn bộ để phát hiện hỏng (CRC),
kiểm tra database.sql qua cùng bộ lọc dùng khi khôi phục, đếm bảng; nếu đã bật
Google Drive thì xác nhận bản đó còn trên Drive.
"""
import os
import re
import tempfile
import zipfile

from app.models import Backup

CREATE_TABLE = re.compile(rb'CREATE TABLE `?(\w+)`?', re.IGNORECASE)
# Dump của hệ thống luôn có các bảng cốt lõi này; thiếu là dump bị cắt dở.
REQUIRED_TABLES = ('users', 'buildings', 'incidents', 'projects')


class BackupVerifyError(RuntimeError):
    pass


def _sql_tables(path):
    tables = set()
    with open(path, 'rb') as handle:
        tail = b''
        while True:
            block = handle.read(1024 * 1024)
            if not block:
                break
            data = tail + block
            tables.update(name.decode('ascii', 'replace') for name in CREATE_TABLE.findall(data))
            tail = data[-200:]
    return tables


def verify_backup_file(path):
    from app.backup_views import _validate_sql_dump

    if not path or not os.path.isfile(path):
        raise BackupVerifyError('File backup không còn trên máy chủ')
    if not zipfile.is_zipfile(path):
        raise BackupVerifyError('File không phải zip hợp lệ')
    with zipfile.ZipFile(path) as archive:
        bad = archive.testzip()
        if bad:
            raise BackupVerifyError(f'File trong zip bị hỏng: {bad}')
        names = archive.namelist()
        json_count = sum(1 for name in names if name.endswith('.json'))
        result = {'entries': len(names), 'json_files': json_count, 'tables': 0, 'kind': ''}
        if 'database.sql' in names:
            with tempfile.TemporaryDirectory() as temp_dir:
                sql_path = archive.extract('database.sql', temp_dir)
                try:
                    _validate_sql_dump(sql_path)
                except ValueError as exc:
                    raise BackupVerifyError(f'database.sql không dùng được: {exc}') from exc
                tables = _sql_tables(sql_path)
                result['sql_bytes'] = os.path.getsize(sql_path)
            missing = [name for name in REQUIRED_TABLES if name not in tables]
            if missing:
                raise BackupVerifyError(f'database.sql thiếu bảng: {", ".join(missing)}')
            result.update(kind='mysql', tables=len(tables))
        elif 'database.sqlite3' in names:
            result['kind'] = 'sqlite'
        elif json_count:
            result['kind'] = 'json'
        else:
            raise BackupVerifyError('Zip không có dữ liệu database')
    return result


def verify_latest():
    backup = Backup.objects.filter(status='completed').order_by('-created_at').first()
    if backup is None:
        raise BackupVerifyError('Chưa có bản backup nào để kiểm tra')
    result = verify_backup_file(backup.file_path)
    result['backup_id'] = backup.id
    result['filename'] = backup.filename or ''

    from app.services import gdrive_backup

    row = gdrive_backup.get_settings()
    result['drive'] = 'off'
    if row.is_active and gdrive_backup.is_configured(row):
        if backup.drive_status != Backup.DRIVE_UPLOADED or not backup.drive_file_id:
            result['drive'] = 'not_uploaded'
        else:
            ids = {item['id'] for item in gdrive_backup.list_backups(row)}
            if backup.drive_file_id not in ids:
                raise BackupVerifyError('Bản mới nhất ghi là đã lên Drive nhưng không thấy trên Drive')
            result['drive'] = 'ok'
    return result
