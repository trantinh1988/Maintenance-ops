"""
Backup Views - Sao lưu và khôi phục dữ liệu
"""
import os
import re
import zipfile
import json
import traceback
import logging
import subprocess
import tempfile
import shutil
import threading
from datetime import datetime
from django.conf import settings
from django.utils import timezone
from django.http import FileResponse, StreamingHttpResponse
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.throttling import ScopedRateThrottle
from django.core.management import call_command
from io import StringIO

from .models import Backup, BackupSchedule
from .serializers import BackupSerializer, BackupScheduleSerializer
from .permissions import HasModulePermission, IsAdminUser
from .services.backup_paths import safe_backup_file

logger = logging.getLogger(__name__)

# Thứ tự restore JSON theo dependency (cha trước, con sau) - trùng thứ tự backup
RESTORE_MODEL_ORDER = [
    'Organization', 'Role', 'User', 'Building', 'BuildingSystemType', 'SystemType',
    'Equipment', 'MaintenanceSchedule', 'MaintenancePlan', 'MaintenancePlanItem',
    'MaintenanceCycle', 'MaintenanceHistory', 'MaintenanceReport', 'MaintenanceLog',
    'Incident', 'IncidentAssignment', 'IncidentEquipment', 'IncidentTransfer',
    'Repair', 'Project', 'ProjectPhase', 'ProjectItem', 'ProjectAssignment',
    'ProjectTask', 'ProjectTaskAssignment', 'ProjectTaskDailyStaffing', 'ProjectAcceptance',
    'PersonnelTask', 'UserBuildingAssignment', 'PersonnelTaskDailyStaffing', 'WorkLog', 'EmployeeEvaluation',
    'ConstructionWork', 'ConstructionWorkAssignment', 'ConstructionWorkDailyStaffing', 'WarrantyProject',
    'Alert', 'AuditLog', 'LoginHistory', 'BackupSchedule',
]


def _sort_json_files_by_dependency(json_files):
    """Sắp xếp danh sách tên file JSON theo thứ tự dependency (RESTORE_MODEL_ORDER)."""
    order_map = {name: i for i, name in enumerate(RESTORE_MODEL_ORDER)}
    def sort_key(f):
        model_name = f.replace('.json', '') if f.endswith('.json') else f
        return (order_map.get(model_name, 9999), f)
    return sorted(json_files, key=sort_key)


def _mysql_subprocess_env(password):
    return {**os.environ, 'MYSQL_PWD': password}


def _mysqldump_base_args(host, port, user):
    return [
        'mysqldump',
        f'--host={host}',
        f'--port={port}',
        f'--user={user}',
        '--skip-ssl',
    ]


def _mysql_base_args(host, port, user):
    return [
        'mysql',
        f'--host={host}',
        f'--port={port}',
        f'--user={user}',
        '--skip-ssl',
    ]


_MYSQL_IDENT = re.compile(r'^[A-Za-z0-9_]+$')
_SQL_DUMP_MARKERS = ('create table', 'insert into', 'drop table', 'mysqldump')
_SQL_FORBIDDEN = ('into outfile', 'into dumpfile', 'load_file(', 'load data ')


class SqlDumpRejected(ValueError):
    """Dump chứa câu lệnh không được phép khi import."""


def _assert_mysql_ident(name):
    text = str(name)
    if not _MYSQL_IDENT.match(text):
        raise ValueError('Tên database không hợp lệ')
    return text


def _backup_storage_dir():
    return os.path.join(str(settings.MEDIA_ROOT), 'backups')


def _validate_sql_dump(sql_path):
    """Đọc file SQL trước khi import: không rỗng, có cấu trúc dump, không có outfile/load_file."""
    if not sql_path or not os.path.isfile(sql_path):
        raise ValueError('Không tìm thấy file SQL')
    if os.path.getsize(sql_path) <= 0:
        raise ValueError('File SQL rỗng')

    found_marker = False
    with open(sql_path, 'r', encoding='utf-8', errors='replace') as handle:
        head = handle.read(256 * 1024)
        if '\x00' in head[:512]:
            raise ValueError('File SQL không phải văn bản hợp lệ')
        lowered_head = head.lower()
        found_marker = any(marker in lowered_head for marker in _SQL_DUMP_MARKERS)
        handle.seek(0)
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            lowered = chunk.lower()
            for forbidden in _SQL_FORBIDDEN:
                if forbidden in lowered:
                    raise SqlDumpRejected('File SQL chứa câu lệnh không được phép khi khôi phục')
            if not found_marker and any(marker in lowered for marker in _SQL_DUMP_MARKERS):
                found_marker = True
    if not found_marker:
        raise ValueError('File SQL không có cấu trúc dump MySQL hợp lệ')


def _iter_disk_backup_files(backup_dir=None):
    """Quét media/backups/*.zip và *.sql, không phụ thuộc bảng backups."""
    backup_dir = backup_dir or _backup_storage_dir()
    if not os.path.isdir(backup_dir):
        return []
    found = []
    for name in os.listdir(backup_dir):
        if name.startswith('.'):
            continue
        ext = os.path.splitext(name)[1].lower()
        if ext not in ('.zip', '.sql'):
            continue
        path = os.path.join(backup_dir, name)
        if not os.path.isfile(path):
            continue
        try:
            found.append({
                'filename': name,
                'file_path': path,
                'file_size': os.path.getsize(path),
                'mtime': os.path.getmtime(path),
            })
        except OSError:
            logger.warning('[BACKUP] Cannot stat %s', path)
    found.sort(key=lambda item: item['mtime'], reverse=True)
    return found


def _serialize_disk_only(files):
    rows = []
    for item in files:
        created = datetime.fromtimestamp(item['mtime'], tz=timezone.get_current_timezone()).isoformat()
        rows.append({
            'id': None,
            'filename': item['filename'],
            'file_path': item['file_path'],
            'file_size': item['file_size'],
            'status': 'completed',
            'description': 'File trên đĩa (media/backups) — cơ sở dữ liệu chưa có bản ghi',
            'created_by': None,
            'schedule': None,
            'created_at': created,
            'updated_at': created,
            'source': 'disk',
        })
    return rows


def _merge_db_and_disk():
    """
    Danh sách backup = bản ghi DB + file .zip/.sql trên đĩa.
    Khi bảng backups trống sau reset, file trên đĩa được đăng ký lại để UI không còn 0 B.
    """
    disk_files = _iter_disk_backup_files()
    try:
        existing = list(Backup.objects.all())
    except Exception:
        logger.exception('[BACKUP] DB unavailable while listing; returning disk scan')
        return _serialize_disk_only(disk_files)

    by_name = {}
    for obj in existing:
        if obj.filename and obj.filename not in by_name:
            by_name[obj.filename] = obj

    for item in disk_files:
        obj = by_name.get(item['filename'])
        if obj is None:
            norm = os.path.normcase(os.path.normpath(item['file_path']))
            obj = next(
                (
                    row for row in existing
                    if row.file_path and os.path.normcase(os.path.normpath(row.file_path)) == norm
                ),
                None,
            )
        if obj is None:
            try:
                obj = Backup.objects.create(
                    filename=item['filename'],
                    file_path=item['file_path'],
                    file_size=item['file_size'],
                    status='completed',
                    description='Đồng bộ từ thư mục media/backups',
                )
                mtime = datetime.fromtimestamp(item['mtime'], tz=timezone.get_current_timezone())
                Backup.objects.filter(pk=obj.pk).update(created_at=mtime, updated_at=mtime)
                existing.append(obj)
                by_name[item['filename']] = obj
            except Exception:
                logger.exception('[BACKUP] Could not register disk file %s', item['filename'])
            continue

        changed = []
        if obj.file_path != item['file_path']:
            obj.file_path = item['file_path']
            changed.append('file_path')
        if obj.file_size != item['file_size']:
            obj.file_size = item['file_size']
            changed.append('file_size')
        if obj.status != 'completed':
            obj.status = 'completed'
            changed.append('status')
        if changed:
            try:
                obj.save(update_fields=changed)
            except Exception:
                logger.exception('[BACKUP] Could not refresh metadata for %s', item['filename'])

    try:
        data = list(BackupSerializer(Backup.objects.all().order_by('-created_at'), many=True).data)
    except Exception:
        logger.exception('[BACKUP] Serialize failed; returning disk scan')
        return _serialize_disk_only(disk_files)

    known = {row.get('filename') for row in data}
    extras = [item for item in disk_files if item['filename'] not in known]
    if extras:
        data.extend(_serialize_disk_only(extras))
    return data


def _mysql_drop_all_tables(db_host, db_port, db_user, db_password, db_name):
    """
    Xóa toàn bộ bảng/view trong database hiện tại.
    User ứng dụng không có quyền DROP DATABASE / CREATE DATABASE.
    """
    from django.db import connections

    db_name = _assert_mysql_ident(db_name)
    connections.close_all()
    list_cmd = _mysql_base_args(db_host, db_port, db_user) + [
        '--batch', '--skip-column-names', db_name,
        '-e',
        'SELECT table_name, table_type FROM information_schema.tables WHERE table_schema = DATABASE()',
    ]
    listed = subprocess.run(
        list_cmd,
        env=_mysql_subprocess_env(db_password),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if listed.returncode != 0:
        raise RuntimeError(f'Failed to list tables in `{db_name}`: {listed.stderr}')

    tables, views = [], []
    for line in listed.stdout.splitlines():
        parts = line.split('\t')
        if len(parts) < 2 or not _MYSQL_IDENT.match(parts[0]):
            continue
        if parts[1].upper() == 'VIEW':
            views.append(parts[0])
        else:
            tables.append(parts[0])
    if not tables and not views:
        logger.info('[RESTORE] Database `%s` already has no tables', db_name)
        return

    statements = ['SET FOREIGN_KEY_CHECKS=0']
    if views:
        statements.append('DROP VIEW IF EXISTS ' + ', '.join(f'`{name}`' for name in views))
    if tables:
        statements.append('DROP TABLE IF EXISTS ' + ', '.join(f'`{name}`' for name in tables))
    statements.append('SET FOREIGN_KEY_CHECKS=1')
    drop_cmd = _mysql_base_args(db_host, db_port, db_user) + [
        db_name, '-e', '; '.join(statements) + ';',
    ]
    dropped = subprocess.run(
        drop_cmd,
        env=_mysql_subprocess_env(db_password),
        stderr=subprocess.PIPE,
        text=True,
    )
    if dropped.returncode != 0:
        raise RuntimeError(f'Failed to drop tables in `{db_name}`: {dropped.stderr}')
    logger.info('[RESTORE] Dropped %s tables and %s views in `%s`', len(tables), len(views), db_name)


def _snapshot_mysql_to_file(db_host, db_port, db_user, db_password, db_name):
    """Lưu bản SQL hiện tại ra media/backups/pre_restore trước khi ghi đè. Best-effort."""
    db_name = _assert_mysql_ident(db_name)
    dest_dir = os.path.join(_backup_storage_dir(), 'pre_restore')
    os.makedirs(dest_dir, exist_ok=True)
    dest = os.path.join(dest_dir, f'pre_restore_{datetime.now().strftime("%Y%m%d_%H%M%S")}.sql')
    dump_cmd = _mysqldump_base_args(db_host, db_port, db_user) + [
        '--single-transaction', '--routines', '--triggers', '--add-drop-table', db_name,
    ]
    with open(dest, 'w', encoding='utf-8') as dump_file:
        result = subprocess.run(
            dump_cmd,
            stdout=dump_file,
            stderr=subprocess.PIPE,
            text=True,
            env=_mysql_subprocess_env(db_password),
        )
    if result.returncode != 0 or os.path.getsize(dest) <= 0:
        logger.warning('[RESTORE] Could not snapshot current DB: %s', (result.stderr or '').strip())
        try:
            os.remove(dest)
        except OSError:
            pass
        return None
    logger.info('[RESTORE] Snapshotted current DB to %s', dest)
    return dest


def _try_restore_mysql_sql(sql_file_path, log_prefix):
    """
    Validate SQL, snapshot, drop tables, import, migrate.
    Returns ('ok', detail) | ('fallback', None) | ('error', message).
    """
    db_config = settings.DATABASES['default']
    if 'mysql' not in db_config.get('ENGINE', ''):
        return 'fallback', None

    try:
        _validate_sql_dump(sql_file_path)
    except SqlDumpRejected as exc:
        logger.error('%s rejected SQL dump: %s', log_prefix, exc)
        return 'error', str(exc)
    except ValueError as exc:
        logger.warning('%s SQL dump not usable, fallback if JSON exists: %s', log_prefix, exc)
        return 'fallback', None

    db_name = db_config['NAME']
    db_user = db_config['USER']
    db_password = db_config['PASSWORD']
    db_host = db_config.get('HOST', 'localhost')
    db_port = db_config.get('PORT', '3306')

    snapshot_path = _snapshot_mysql_to_file(db_host, db_port, db_user, db_password, db_name)
    _mysql_drop_all_tables(db_host, db_port, db_user, db_password, db_name)

    mysql_cmd = _mysql_base_args(db_host, db_port, db_user) + [db_name]
    with open(sql_file_path, 'r', encoding='utf-8') as sql_file:
        result = subprocess.run(
            mysql_cmd,
            stdin=sql_file,
            stderr=subprocess.PIPE,
            text=True,
            env=_mysql_subprocess_env(db_password),
        )
    if result.returncode != 0:
        logger.error('%s MySQL import failed: %s', log_prefix, (result.stderr or '').strip())
        return (
            'error',
            'Import SQL thất bại sau khi đã xóa dữ liệu hiện tại. '
            'Nếu có snapshot, file nằm trong media/backups/pre_restore.',
        )

    migrated, migrate_err = _post_mysql_restore_migrate(log_prefix)
    detail = 'Khôi phục database MySQL thành công.'
    if snapshot_path:
        detail += f' Bản sao trước khi ghi đè: {snapshot_path}.'
    if migrated:
        detail += ' Đã chạy migrate để cập nhật schema.'
    else:
        detail += (
            f' Cảnh báo: migrate thất bại ({migrate_err}). '
            'Chạy: docker compose exec backend python manage.py migrate'
        )
    logger.info('%s MySQL restore finished', log_prefix)
    return 'ok', detail


def _post_mysql_restore_migrate(log_prefix='[RESTORE]'):
    """
    Sau khi import SQL cũ, chạy migrate để schema khớp code hiện tại,
    rồi đóng connection pool để worker dùng schema mới.
    """
    from django.db import connections

    connections.close_all()
    try:
        call_command('migrate', '--noinput', verbosity=1)
        logger.info(f'{log_prefix} ✓ Applied pending migrations after restore')
        return True, None
    except Exception as e:
        logger.exception(f'{log_prefix} migrate after restore failed: {e}')
        return False, str(e)
    finally:
        connections.close_all()


def _run_backup_sync(backup_id, storage_path):
    """
    Chạy backup thực tế (zip + DB) trong thread. Cập nhật bản ghi Backup khi xong.
    """
    from django.db import close_old_connections

    close_old_connections()
    try:
        backup = Backup.objects.get(pk=backup_id)
    except Backup.DoesNotExist:
        logger.error(f"[BACKUP] Backup {backup_id} not found")
        return
    # storage_path ngoài thư mục cho phép (dữ liệu cũ) → thư mục mặc định (services/backup_paths.py)
    from app.services.backup_paths import runtime_storage_dir

    backup_dir = runtime_storage_dir(storage_path)
    os.makedirs(backup_dir, exist_ok=True)
    logger.info(f"[BACKUP] Using storage path: {backup_dir}")
    timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    filename = f'backup_{timestamp}.zip'
    file_path = os.path.join(backup_dir, filename)
    models_to_backup = [
        'app.Organization', 'app.Role', 'app.User',
        'app.Building', 'app.BuildingSystemType', 'app.SystemType',
        'app.Equipment',
        'app.MaintenanceSchedule', 'app.MaintenancePlan', 'app.MaintenancePlanItem',
        'app.MaintenanceCycle', 'app.MaintenanceHistory', 'app.MaintenanceReport', 'app.MaintenanceLog',
        'app.Incident', 'app.IncidentAssignment', 'app.IncidentEquipment', 'app.IncidentTransfer',
        'app.Repair',
        'app.Project', 'app.ProjectPhase', 'app.ProjectItem', 'app.ProjectAssignment',
        'app.ProjectTask', 'app.ProjectTaskAssignment', 'app.ProjectTaskDailyStaffing', 'app.ProjectAcceptance',
        'app.PersonnelTask', 'app.UserBuildingAssignment', 'app.PersonnelTaskDailyStaffing',
        'app.WorkLog', 'app.EmployeeEvaluation',
        'app.ConstructionWork', 'app.ConstructionWorkAssignment', 'app.ConstructionWorkDailyStaffing',
        'app.ResourceBrand',
        'app.ResourceFile',
        'app.SystemDeviceConfig',
        'app.WarrantyProject',
        'app.Alert', 'app.AuditLog', 'app.LoginHistory', 'app.BackupSchedule',
    ]
    try:
        with zipfile.ZipFile(file_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
            logger.info(f"[BACKUP] Starting backup of {len(models_to_backup)} models")
            for model_name in models_to_backup:
                try:
                    with StringIO() as output:
                        call_command('dumpdata', model_name, format='json', stdout=output, indent=2, verbosity=0)
                        json_data = output.getvalue()
                    if json_data.strip() and json_data.strip() != '[]':
                        zipf.writestr(f'{model_name.replace("app.", "")}.json', json_data)
                        logger.info(f"[BACKUP] ✓ Backed up {model_name}")
                    else:
                        logger.info(f"[BACKUP] - Skipped {model_name} (no data)")
                except Exception as e:
                    logger.warning(f"[BACKUP] Could not backup {model_name}: {str(e)}")
                    continue
                finally:
                    from django.db import close_old_connections
                    close_old_connections()
            if settings.DATABASES['default']['ENGINE'] == 'django.db.backends.sqlite3':
                db_path = settings.DATABASES['default']['NAME']
                if os.path.exists(db_path):
                    zipf.write(db_path, 'database.sqlite3')
                    logger.info(f"[BACKUP] ✓ Backed up SQLite database")
            elif 'mysql' in settings.DATABASES['default'].get('ENGINE', ''):
                try:
                    db_config = settings.DATABASES['default']
                    db_name, db_user, db_password = db_config['NAME'], db_config['USER'], db_config['PASSWORD']
                    db_host, db_port = db_config.get('HOST', 'localhost'), db_config.get('PORT', '3306')
                    temp_sql_file = os.path.join(tempfile.gettempdir(), f'mysql_backup_{timestamp}.sql')
                    mysqldump_cmd = _mysqldump_base_args(db_host, db_port, db_user) + [
                        '--single-transaction', '--routines', '--triggers', '--events', '--add-drop-table', db_name
                    ]
                    with open(temp_sql_file, 'w', encoding='utf-8') as sql_file:
                        result = subprocess.run(
                            mysqldump_cmd, stdout=sql_file, stderr=subprocess.PIPE, text=True,
                            env=_mysql_subprocess_env(db_password),
                        )
                    if result.returncode == 0:
                        zipf.write(temp_sql_file, 'database.sql')
                        logger.info(f"[BACKUP] ✓ Backed up MySQL database")
                    else:
                        logger.warning(f"[BACKUP] MySQL dump failed: {result.stderr.strip()}")
                    try:
                        os.remove(temp_sql_file)
                    except Exception:
                        pass
                except Exception as e:
                    logger.warning(f"[BACKUP] MySQL dump failed: {e}")
            logger.info("[BACKUP] Skipping uploaded media files (PDF and other attachments)")
        file_size = os.path.getsize(file_path)
        backup.filename = filename
        backup.file_path = file_path
        backup.file_size = file_size
        backup.status = 'completed'
        backup.save()
        logger.info(f"[BACKUP] ✓ Backup completed: {filename} ({file_size} bytes)")
        try:
            from .backup_schedule_utils import cleanup_old_backups
            deleted = cleanup_old_backups()
            if deleted:
                logger.info(f"[BACKUP] Cleaned up {deleted} old backup(s)")
        except Exception as e:
            logger.warning(f"[BACKUP] Cleanup failed: {e}")
    except Exception as e:
        logger.error(f"[BACKUP] Error: {str(e)}\n{traceback.format_exc()}")
        try:
            backup.status = 'failed'
            backup.description = f"Lỗi: {str(e)}"
            backup.save()
        except Exception:
            pass
    finally:
        close_old_connections()


def start_backup(*, user, description='', schedule=None, storage_path=None, sync=False):
    """Tạo bản ghi backup và chạy xử lý trong thread nền (hoặc đồng bộ nếu sync=True)."""
    if not description:
        description = 'Auto backup' if schedule else 'Manual backup'
    backup = Backup.objects.create(
        status='in_progress',
        created_by=user,
        description=description,
        schedule=schedule,
    )
    logger.info(f"[BACKUP] Created backup record: {backup.id}")
    if not storage_path and schedule and getattr(schedule, 'storage_path', None):
        storage_path = schedule.storage_path
    if sync:
        _run_backup_sync(backup.id, storage_path)
        backup.refresh_from_db()
        return backup
    thread = threading.Thread(
        target=_run_backup_sync,
        args=(backup.id, storage_path),
        daemon=True,
    )
    thread.start()
    return backup


def _restore_media_from_zip(zipf):
    """Giải nén các file trong zip có path bắt đầu bằng 'media/' ra MEDIA_ROOT."""
    media_root = getattr(settings, 'MEDIA_ROOT', None)
    if not media_root:
        return 0
    media_path = os.path.normpath(str(media_root))
    os.makedirs(media_path, exist_ok=True)
    count = 0
    for name in zipf.namelist():
        if not name.startswith('media/') or name.endswith('/'):
            continue
        # Chặn '..' VÀ đường dẫn tuyệt đối ('media//app/x' → os.path.join bỏ media_path → ghi đè mã nguồn)
        from app.services.gdrive_media import clean_rel_path

        rel = clean_rel_path(name[6:])  # bỏ 'media/'
        if not rel:
            continue
        target = os.path.realpath(os.path.join(media_path, rel))
        if not target.startswith(os.path.realpath(media_path) + os.sep):
            continue
        try:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with zipf.open(name) as src, open(target, 'wb') as dst:
                dst.write(src.read())
            count += 1
        except Exception as e:
            logger.warning(f"[RESTORE] Skip media file {name}: {e}")
    if count > 0:
        logger.info(f"[RESTORE] ✓ Restored {count} media files")
    return count


class BackupViewSet(viewsets.ModelViewSet):
    queryset = Backup.objects.all()
    serializer_class = BackupSerializer
    # Quyền system_backup theo ma trận. Khôi phục (ghi đè toàn bộ DB) giữ riêng cho admin;
    # tải bản backup (chứa toàn bộ dữ liệu, kể cả mật khẩu đã băm) cần quyền Sửa.
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'
    module_action_map = {
        'test': 'view',
        'create_backup': 'create',
        'download': 'edit',
        'restore': 'edit',
        'restore_from_file': 'edit',
    }
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'backup'
    # Không PUT / PATCH: bản ghi backup do máy chủ ghi (file_path sửa được = đọc / xóa file bất kỳ, 2026-11-28).
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def create(self, request, *args, **kwargs):
        # POST /backups/ mặc định của ModelViewSet nhận file_path tùy ý — tạo bản backup dùng create_backup/.
        return Response({'detail': 'Dùng /api/backups/create_backup/ để tạo bản backup.'},
                        status=status.HTTP_405_METHOD_NOT_ALLOWED)
    
    @action(detail=False, methods=['get'])
    def test(self, request):
        """Test endpoint để kiểm tra kết nối"""
        try:
            count = Backup.objects.count()
            return Response({
                'status': 'ok',
                'backup_count': count,
                'user': str(request.user) if request.user.is_authenticated else 'Anonymous',
                'is_admin': request.user.role == 'admin' if request.user.is_authenticated else False
            })
        except Exception as e:
            error_trace = traceback.format_exc()
            logger.error(f"[BACKUP TEST] Error: {str(e)}\n{error_trace}")
            return Response({
                'status': 'error',
                'detail': 'Không kiểm tra được backup.',
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    def get_queryset(self):
        try:
            return Backup.objects.all().order_by('-created_at')
        except Exception as e:
            error_trace = traceback.format_exc()
            logger.error(f"[BACKUP] Error in get_queryset: {str(e)}\n{error_trace}")
            return Backup.objects.none()
    
    def list(self, request, *args, **kwargs):
        logger.info('[BACKUP] Listing backups - User: %s', request.user)
        try:
            return Response(_merge_db_and_disk(), status=status.HTTP_200_OK)
        except Exception:
            logger.exception('[BACKUP] Error listing backups')
            try:
                return Response(_serialize_disk_only(_iter_disk_backup_files()), status=status.HTTP_200_OK)
            except Exception:
                logger.exception('[BACKUP] Disk scan failed')
                return Response(
                    {'detail': 'Không tải được danh sách backup. Vui lòng thử lại sau.'},
                    status=status.HTTP_500_INTERNAL_SERVER_ERROR,
                )
    
    @action(detail=False, methods=['post'])
    def create_backup(self, request):
        """
        Tạo backup dữ liệu hệ thống. Chạy trong nền, trả về 202 Accepted.
        Client nên poll GET /backups/{id}/ để kiểm tra status (completed / failed).
        """
        try:
            logger.info(f"[BACKUP] Creating backup - User: {request.user}")
            from app.services.backup_paths import StoragePathError, clean_storage_path

            schedule = getattr(request, 'schedule', None)
            try:
                storage_path = clean_storage_path(request.data.get('storage_path'), request.user) or None
            except StoragePathError as exc:
                return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
            backup = start_backup(
                user=request.user,
                description=request.data.get('description', ''),
                schedule=schedule,
                storage_path=storage_path,
            )
            serializer = BackupSerializer(backup)
            return Response(
                serializer.data,
                status=status.HTTP_202_ACCEPTED,
                headers={'Location': f'/api/backups/{backup.id}/'}
            )
        except Exception as e:
            logger.error(f"Error creating backup: {str(e)}\n{traceback.format_exc()}")
            return Response(
                {'detail': 'Không tạo được backup. Vui lòng thử lại sau.'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    @action(detail=True, methods=['post'], permission_classes=[HasModulePermission, IsAdminUser])
    def restore(self, request, pk=None):
        """
        Khôi phục dữ liệu từ backup
        """
        
        try:
            backup = self.get_object()
            logger.info(f"[RESTORE] Starting restore from backup {backup.id}: {backup.filename}")
            
            if backup.status != 'completed':
                return Response(
                    {'detail': 'Backup chưa hoàn thành hoặc đã bị lỗi'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Chỉ file .zip / .sql trong thư mục backup cho phép (services/backup_paths.py)
            if not safe_backup_file(backup.file_path):
                return Response(
                    {'detail': 'File backup không tồn tại'},
                    status=status.HTTP_404_NOT_FOUND
                )

            if backup.file_path.lower().endswith('.sql'):
                outcome, detail = _try_restore_mysql_sql(backup.file_path, '[RESTORE]')
                if outcome == 'ok':
                    return Response({'detail': detail}, status=status.HTTP_200_OK)
                if outcome == 'error':
                    return Response({'detail': detail}, status=status.HTTP_400_BAD_REQUEST)
                return Response(
                    {'detail': 'Không khôi phục được file SQL.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            
            # Tạo thư mục temp để giải nén file JSON
            temp_dir = tempfile.mkdtemp()
            restored_models = []
            
            try:
                # Giải nén và restore dữ liệu
                with zipfile.ZipFile(backup.file_path, 'r') as zipf:
                    # Restore database SQLite nếu có và đang dùng SQLite
                    if 'database.sqlite3' in zipf.namelist():
                        db_path = settings.DATABASES['default']['NAME']
                        if settings.DATABASES['default']['ENGINE'] == 'django.db.backends.sqlite3':
                            logger.info(f"[RESTORE] Restoring SQLite database from backup")
                            # Backup database hiện tại trước khi restore
                            backup_db_path = f"{db_path}.backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
                            if os.path.exists(db_path):
                                shutil.copy2(db_path, backup_db_path)
                                logger.info(f"[RESTORE] Created backup of current database: {backup_db_path}")
                            
                            # Đóng kết nối database trước khi restore
                            from django.db import connection
                            connection.close()
                            
                            # Restore database
                            with zipf.open('database.sqlite3') as source, open(db_path, 'wb') as target:
                                target.write(source.read())
                            
                            _restore_media_from_zip(zipf)
                            logger.info(f"[RESTORE] ✓ SQLite database restored successfully")
                            return Response({
                                'detail': 'Khôi phục database SQLite thành công. Vui lòng khởi động lại server để áp dụng thay đổi.'
                            }, status=status.HTTP_200_OK)
                    
                    # Restore MySQL database nếu có file database.sql
                    if 'database.sql' in zipf.namelist() and 'mysql' in settings.DATABASES['default'].get('ENGINE', ''):
                        logger.info('[RESTORE] Restoring MySQL database from backup')
                        try:
                            zipf.extract('database.sql', temp_dir)
                            sql_file_path = os.path.join(temp_dir, 'database.sql')
                            outcome, detail = _try_restore_mysql_sql(sql_file_path, '[RESTORE]')
                            if outcome == 'ok':
                                _restore_media_from_zip(zipf)
                                return Response({'detail': detail}, status=status.HTTP_200_OK)
                            if outcome == 'error':
                                return Response({'detail': detail}, status=status.HTTP_400_BAD_REQUEST)
                            logger.info('[RESTORE] Falling back to JSON restore')
                        except FileNotFoundError:
                            logger.warning('[RESTORE] mysql command not found. Falling back to JSON restore.')
                        except Exception:
                            logger.exception('[RESTORE] MySQL restore failed, falling back to JSON')
                    
                    # Restore JSON data (cho MySQL hoặc khi không có database.sqlite3 hoặc database.sql)
                    json_files = [f for f in zipf.namelist() if f.endswith('.json')]
                    json_files = _sort_json_files_by_dependency(json_files)
                    logger.info(f"[RESTORE] Found {len(json_files)} JSON files to restore (sorted by dependency)")
                    
                    for json_file in json_files:
                        try:
                            # Extract JSON file to temp directory
                            zipf.extract(json_file, temp_dir)
                            json_path = os.path.join(temp_dir, json_file)
                            
                            # Get model name (remove .json extension)
                            model_name = json_file.replace('.json', '')
                            
                            # Add app prefix if not present
                            if not model_name.startswith('app.'):
                                model_name = f'app.{model_name}'
                            
                            # Read and validate JSON data
                            with open(json_path, 'r', encoding='utf-8') as f:
                                json_data = f.read()
                            
                            data = json.loads(json_data)
                            if data and len(data) > 0:
                                # Use loaddata command with file path
                                call_command('loaddata', json_path, verbosity=0)
                                restored_models.append(model_name)
                                logger.info(f"[RESTORE] ✓ Restored {model_name} ({len(data)} objects)")
                            else:
                                logger.info(f"[RESTORE] - Skipped {model_name} (empty data)")
                        except Exception as e:
                            error_msg = f"Warning: Could not restore {json_file}: {str(e)}"
                            logger.warning(f"[RESTORE] {error_msg}")
                            print(error_msg)
                            continue
                    
                    _restore_media_from_zip(zipf)
                    if 'mysql' in settings.DATABASES['default'].get('ENGINE', ''):
                        _post_mysql_restore_migrate('[RESTORE]')
                    logger.info(f"[RESTORE] ✓ Restore completed. Restored {len(restored_models)} models: {', '.join(restored_models)}")
                    return Response({
                        'detail': f'Khôi phục dữ liệu thành công. Đã khôi phục {len(restored_models)} models.',
                        'restored_models': restored_models
                    }, status=status.HTTP_200_OK)
                
            finally:
                # Cleanup temp directory
                try:
                    shutil.rmtree(temp_dir)
                except:
                    pass
            
        except Exception as e:
            error_trace = traceback.format_exc()
            logger.error(f"[RESTORE] Error restoring backup: {str(e)}\n{error_trace}")
            return Response(
                {'detail': 'Không khôi phục được backup. Vui lòng thử lại sau.'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    @action(detail=True, methods=['get'])
    def download(self, request, pk=None):
        """
        Tải file backup
        """
        try:
            backup = self.get_object()
            
            if backup.status != 'completed':
                return Response(
                    {'detail': 'Backup chưa hoàn thành'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Chỉ file .zip / .sql trong thư mục backup cho phép (services/backup_paths.py)
            if not safe_backup_file(backup.file_path):
                return Response(
                    {'detail': 'File backup không tồn tại'},
                    status=status.HTTP_404_NOT_FOUND
                )
            
            def file_chunks(path, chunk_size=8192):
                with open(path, 'rb') as f:
                    while True:
                        chunk = f.read(chunk_size)
                        if not chunk:
                            break
                        yield chunk
            response = StreamingHttpResponse(
                file_chunks(backup.file_path),
                content_type='application/zip'
            )
            response['Content-Disposition'] = f'attachment; filename="{backup.filename}"'
            return response
            
        except Exception as e:
            return Response(
                {'detail': 'Không tải được file backup.'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    @action(
        detail=False, methods=['post'], parser_classes=[MultiPartParser, FormParser],
        permission_classes=[HasModulePermission, IsAdminUser],
    )
    def restore_from_file(self, request):
        """
        Khôi phục dữ liệu từ file backup được upload
        """
        
        try:
            # Truy cập Django request gốc để kiểm tra file
            django_request = getattr(request, '_request', request)
            
            logger.info(f"[RESTORE FROM FILE] Request received. Method: {request.method}")
            logger.info(f"[RESTORE FROM FILE] Content-Type: {request.content_type}")
            logger.info(f"[RESTORE FROM FILE] request.FILES keys: {list(request.FILES.keys())}")
            logger.info(f"[RESTORE FROM FILE] django_request.FILES keys: {list(django_request.FILES.keys())}")
            logger.info(f"[RESTORE FROM FILE] request.data type: {type(request.data)}")
            logger.info(f"[RESTORE FROM FILE] request.data keys: {list(request.data.keys()) if hasattr(request.data, 'keys') else 'N/A'}")
            
            # Thử lấy file từ nhiều nguồn
            uploaded_file = None
            
            # 1. Kiểm tra trong request.FILES (DRF)
            if 'file' in request.FILES:
                uploaded_file = request.FILES['file']
                logger.info(f"[RESTORE FROM FILE] File found in request.FILES")
            # 2. Kiểm tra trong django_request.FILES (Django gốc)
            elif 'file' in django_request.FILES:
                uploaded_file = django_request.FILES['file']
                logger.info(f"[RESTORE FROM FILE] File found in django_request.FILES")
            # 3. Kiểm tra trong request.data (một số parser có thể đặt ở đây)
            elif isinstance(request.data, dict) and 'file' in request.data:
                uploaded_file = request.data['file']
                logger.info(f"[RESTORE FROM FILE] File found in request.data dict")
            # 4. Kiểm tra tất cả keys trong FILES (có thể tên khác)
            elif request.FILES:
                # Lấy file đầu tiên nếu có
                first_key = list(request.FILES.keys())[0]
                uploaded_file = request.FILES[first_key]
                logger.info(f"[RESTORE FROM FILE] File found with key '{first_key}' in request.FILES")
            elif django_request.FILES:
                first_key = list(django_request.FILES.keys())[0]
                uploaded_file = django_request.FILES[first_key]
                logger.info(f"[RESTORE FROM FILE] File found with key '{first_key}' in django_request.FILES")
            
            if not uploaded_file:
                logger.warning(f"[RESTORE FROM FILE] No file found. request.FILES keys: {list(request.FILES.keys())}")
                logger.warning(f"[RESTORE FROM FILE] django_request.FILES keys: {list(django_request.FILES.keys())}")
                logger.warning(f"[RESTORE FROM FILE] request.data type: {type(request.data)}")
                if isinstance(request.data, dict):
                    logger.warning(f"[RESTORE FROM FILE] request.data keys: {list(request.data.keys())}")
                else:
                    logger.warning(f"[RESTORE FROM FILE] request.data: {str(request.data)[:500]}")
                return Response(
                    {'detail': 'Vui lòng chọn file backup để khôi phục. Không tìm thấy file trong request.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            logger.info(f"[RESTORE FROM FILE] File received: {uploaded_file.name if hasattr(uploaded_file, 'name') else 'N/A'}, size: {uploaded_file.size if hasattr(uploaded_file, 'size') else 'N/A'}")
            
            # Kiểm tra file có tồn tại không
            if not uploaded_file:
                logger.error("[RESTORE FROM FILE] uploaded_file is None or empty")
                return Response(
                    {'detail': 'File không hợp lệ. Vui lòng chọn file backup (.zip)'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Kiểm tra định dạng file (phải là .zip)
            file_name = uploaded_file.name if hasattr(uploaded_file, 'name') else 'unknown'
            logger.info(f"[RESTORE FROM FILE] File name: {file_name}")
            if not file_name.lower().endswith('.zip'):
                logger.warning(f"[RESTORE FROM FILE] Invalid file format: {file_name}")
                return Response(
                    {'detail': f'File phải có định dạng .zip. File được chọn: {file_name}'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            logger.info(f"[RESTORE FROM FILE] Starting restore from uploaded file: {uploaded_file.name}")
            
            # Tạo thư mục temp để lưu file upload
            temp_dir = tempfile.mkdtemp()
            temp_file_path = os.path.join(temp_dir, uploaded_file.name)
            
            try:
                # Lưu file upload vào temp directory
                with open(temp_file_path, 'wb+') as destination:
                    for chunk in uploaded_file.chunks():
                        destination.write(chunk)
                
                logger.info(f"[RESTORE FROM FILE] File saved to: {temp_file_path}")
                
                # Kiểm tra file có phải là zip hợp lệ không
                if not zipfile.is_zipfile(temp_file_path):
                    return Response(
                        {'detail': 'File không phải là file zip hợp lệ'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                
                restored_models = []
                extract_dir = os.path.join(temp_dir, 'extracted')
                os.makedirs(extract_dir, exist_ok=True)
                
                # Giải nén và restore dữ liệu
                with zipfile.ZipFile(temp_file_path, 'r') as zipf:
                    # Restore database SQLite nếu có và đang dùng SQLite
                    if 'database.sqlite3' in zipf.namelist():
                        db_path = settings.DATABASES['default']['NAME']
                        if settings.DATABASES['default']['ENGINE'] == 'django.db.backends.sqlite3':
                            logger.info(f"[RESTORE FROM FILE] Restoring SQLite database from uploaded file")
                            # Backup database hiện tại trước khi restore
                            backup_db_path = f"{db_path}.backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
                            if os.path.exists(db_path):
                                shutil.copy2(db_path, backup_db_path)
                                logger.info(f"[RESTORE FROM FILE] Created backup of current database: {backup_db_path}")
                            
                            # Đóng kết nối database trước khi restore
                            from django.db import connection
                            connection.close()
                            
                            # Restore database
                            with zipf.open('database.sqlite3') as source, open(db_path, 'wb') as target:
                                target.write(source.read())
                            
                            _restore_media_from_zip(zipf)
                            logger.info(f"[RESTORE FROM FILE] ✓ SQLite database restored successfully")
                            return Response({
                                'detail': 'Khôi phục database SQLite thành công. Vui lòng khởi động lại server để áp dụng thay đổi.'
                            }, status=status.HTTP_200_OK)
                    
                    # Restore MySQL database nếu có file database.sql
                    if 'database.sql' in zipf.namelist() and 'mysql' in settings.DATABASES['default'].get('ENGINE', ''):
                        logger.info('[RESTORE FROM FILE] Restoring MySQL database from uploaded file')
                        try:
                            zipf.extract('database.sql', extract_dir)
                            sql_file_path = os.path.join(extract_dir, 'database.sql')
                            outcome, detail = _try_restore_mysql_sql(sql_file_path, '[RESTORE FROM FILE]')
                            if outcome == 'ok':
                                _restore_media_from_zip(zipf)
                                return Response({'detail': detail}, status=status.HTTP_200_OK)
                            if outcome == 'error':
                                return Response({'detail': detail}, status=status.HTTP_400_BAD_REQUEST)
                            logger.info('[RESTORE FROM FILE] Falling back to JSON restore')
                        except FileNotFoundError:
                            logger.warning('[RESTORE FROM FILE] mysql command not found. Falling back to JSON restore.')
                        except Exception:
                            logger.exception('[RESTORE FROM FILE] MySQL restore failed, falling back to JSON')
                    
                    # Restore JSON data (cho MySQL hoặc khi không có database.sqlite3 hoặc database.sql)
                    json_files = [f for f in zipf.namelist() if f.endswith('.json')]
                    json_files = _sort_json_files_by_dependency(json_files)
                    logger.info(f"[RESTORE FROM FILE] Found {len(json_files)} JSON files to restore (sorted by dependency)")
                    
                    # Extract tất cả files vào extract_dir
                    zipf.extractall(extract_dir)
                    
                    for json_file in json_files:
                        try:
                            json_path = os.path.join(extract_dir, json_file)
                            
                            # Get model name (remove .json extension)
                            model_name = json_file.replace('.json', '')
                            
                            # Add app prefix if not present
                            if not model_name.startswith('app.'):
                                model_name = f'app.{model_name}'
                            
                            # Read and validate JSON data
                            with open(json_path, 'r', encoding='utf-8') as f:
                                json_data = f.read()
                            
                            data = json.loads(json_data)
                            if data and len(data) > 0:
                                # Use loaddata command with file path
                                call_command('loaddata', json_path, verbosity=0)
                                restored_models.append(model_name)
                                logger.info(f"[RESTORE FROM FILE] ✓ Restored {model_name} ({len(data)} objects)")
                            else:
                                logger.info(f"[RESTORE FROM FILE] - Skipped {model_name} (empty data)")
                        except Exception as e:
                            error_msg = f"Warning: Could not restore {json_file}: {str(e)}"
                            logger.warning(f"[RESTORE FROM FILE] {error_msg}")
                            print(error_msg)
                            continue
                
                    _restore_media_from_zip(zipf)
                    if 'mysql' in settings.DATABASES['default'].get('ENGINE', ''):
                        _post_mysql_restore_migrate('[RESTORE FROM FILE]')
                    logger.info(f"[RESTORE FROM FILE] ✓ Restore completed. Restored {len(restored_models)} models: {', '.join(restored_models)}")
                    return Response({
                        'detail': f'Khôi phục dữ liệu từ file thành công. Đã khôi phục {len(restored_models)} models.',
                        'restored_models': restored_models
                    }, status=status.HTTP_200_OK)
                
            finally:
                # Cleanup temp directory
                try:
                    shutil.rmtree(temp_dir)
                except:
                    pass
            
        except Exception as e:
            error_trace = traceback.format_exc()
            logger.error(f"[RESTORE FROM FILE] Error restoring from file: {str(e)}\n{error_trace}")
            return Response(
                {'detail': 'Không khôi phục được từ file. Vui lòng thử lại sau.'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    def destroy(self, request, *args, **kwargs):
        """
        Xóa backup và file
        """
        backup = self.get_object()
        
        # Xóa file nếu tồn tại — chỉ file nằm trong thư mục backup cho phép
        safe_path = safe_backup_file(backup.file_path)
        if safe_path:
            try:
                os.remove(safe_path)
            except Exception as e:
                print(f"Warning: Could not delete file: {str(e)}")
        
        return super().destroy(request, *args, **kwargs)
