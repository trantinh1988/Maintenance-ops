"""
Backup Views - Sao lưu và khôi phục dữ liệu
"""
import os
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
from .permissions import IsAdminUser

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


def _mysql_recreate_empty_database(db_host, db_port, db_user, db_password, db_name):
    """
    Drop + recreate DB so restore không để lại bảng mới hơn bản backup
    (mysqldump --add-drop-table chỉ DROP bảng có trong dump).
    """
    from django.db import connections

    connections.close_all()
    recreate_cmd = _mysql_base_args(db_host, db_port, db_user) + [
        '-e',
        (
            f'DROP DATABASE IF EXISTS `{db_name}`; '
            f'CREATE DATABASE `{db_name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;'
        ),
    ]
    result = subprocess.run(
        recreate_cmd,
        env=_mysql_subprocess_env(db_password),
        stderr=subprocess.PIPE,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f'Failed to recreate database `{db_name}`: {result.stderr}')
    logger.info(f'[RESTORE] Recreated empty database `{db_name}` before SQL import')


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
    if storage_path and storage_path.strip():
        backup_dir = storage_path.strip()
        os.makedirs(backup_dir, exist_ok=True)
        logger.info(f"[BACKUP] Using custom storage path: {backup_dir}")
    else:
        backup_dir = os.path.join(settings.MEDIA_ROOT, 'backups')
        os.makedirs(backup_dir, exist_ok=True)
        logger.info(f"[BACKUP] Using default storage path: {backup_dir}")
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
            elif settings.DATABASES['default']['ENGINE'] == 'django.db.backends.mysql':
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
            logger.info("[BACKUP] Skipping media files to keep backup lightweight")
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
        rel = name[6:]  # bỏ 'media/'
        if not rel or '..' in rel:
            continue
        target = os.path.join(media_path, rel)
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
    permission_classes = [IsAdminUser]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'backup'
    
    @action(detail=False, methods=['get'], permission_classes=[IsAdminUser])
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
                'error': str(e),
                'traceback': error_trace
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    def get_queryset(self):
        try:
            return Backup.objects.all().order_by('-created_at')
        except Exception as e:
            error_trace = traceback.format_exc()
            logger.error(f"[BACKUP] Error in get_queryset: {str(e)}\n{error_trace}")
            return Backup.objects.none()
    
    def list(self, request, *args, **kwargs):
        try:
            logger.info(f"[BACKUP] Listing backups - User: {request.user}")
            queryset = self.get_queryset()
            serializer = self.get_serializer(queryset, many=True)
            return Response(serializer.data, status=status.HTTP_200_OK)
        except Exception as e:
            error_trace = traceback.format_exc()
            logger.error(f"[BACKUP] Error listing backups: {str(e)}\n{error_trace}")
            return Response(
                {'detail': f'Lỗi khi tải danh sách backup: {str(e)}', 'traceback': error_trace if settings.DEBUG else None},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    @action(detail=False, methods=['post'])
    def create_backup(self, request):
        """
        Tạo backup dữ liệu hệ thống. Chạy trong nền, trả về 202 Accepted.
        Client nên poll GET /backups/{id}/ để kiểm tra status (completed / failed).
        """
        try:
            logger.info(f"[BACKUP] Creating backup - User: {request.user}")
            schedule = getattr(request, 'schedule', None)
            backup = start_backup(
                user=request.user,
                description=request.data.get('description', ''),
                schedule=schedule,
                storage_path=request.data.get('storage_path', None),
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
                {'detail': f'Lỗi khi tạo backup: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    @action(detail=True, methods=['post'])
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
            
            if not backup.file_path or not os.path.exists(backup.file_path):
                return Response(
                    {'detail': 'File backup không tồn tại'},
                    status=status.HTTP_404_NOT_FOUND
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
                    if 'database.sql' in zipf.namelist():
                        db_config = settings.DATABASES['default']
                        if db_config['ENGINE'] == 'django.db.backends.mysql':
                            logger.info(f"[RESTORE] Restoring MySQL database from backup")
                            try:
                                # Extract SQL file
                                zipf.extract('database.sql', temp_dir)
                                sql_file_path = os.path.join(temp_dir, 'database.sql')
                                
                                db_name = db_config['NAME']
                                db_user = db_config['USER']
                                db_password = db_config['PASSWORD']
                                db_host = db_config.get('HOST', 'localhost')
                                db_port = db_config.get('PORT', '3306')
                                
                                backup_db_name = f"{db_name}_backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
                                
                                # Tạo database mới và dump toàn bộ DB hiện tại vào đó (bản sao thật trước khi ghi đè)
                                create_backup_db_cmd = _mysql_base_args(db_host, db_port, db_user) + [
                                    '-e', f'CREATE DATABASE IF NOT EXISTS `{backup_db_name}`;'
                                ]
                                subprocess.run(
                                    create_backup_db_cmd,
                                    env=_mysql_subprocess_env(db_password),
                                    stderr=subprocess.PIPE,
                                    check=False
                                )
                                dump_current = os.path.join(temp_dir, 'current_db_dump.sql')
                                mysqldump_cmd = _mysqldump_base_args(db_host, db_port, db_user) + [
                                    '--single-transaction', '--routines', '--triggers', '--events',
                                    db_name
                                ]
                                with open(dump_current, 'w', encoding='utf-8') as dump_file:
                                    r = subprocess.run(
                                        mysqldump_cmd,
                                        stdout=dump_file,
                                        stderr=subprocess.PIPE,
                                        text=True,
                                        env=_mysql_subprocess_env(db_password),
                                    )
                                if r.returncode == 0 and os.path.getsize(dump_current) > 0:
                                    import_cmd = _mysql_base_args(db_host, db_port, db_user) + [backup_db_name]
                                    with open(dump_current, 'r', encoding='utf-8') as dump_file:
                                        subprocess.run(
                                            import_cmd,
                                            stdin=dump_file,
                                            stderr=subprocess.PIPE,
                                            text=True,
                                            env=_mysql_subprocess_env(db_password),
                                        )
                                    logger.info(f"[RESTORE] Current DB dumped to {backup_db_name}")
                                else:
                                    logger.warning(f"[RESTORE] Could not dump current DB to {backup_db_name}: {r.stderr}")
                                
                                # Xóa sạch DB trước khi import để không còn bảng/schema mới hơn backup
                                _mysql_recreate_empty_database(
                                    db_host, db_port, db_user, db_password, db_name
                                )

                                # Restore từ SQL file (từ backup zip) vào db chính
                                mysql_cmd = _mysql_base_args(db_host, db_port, db_user) + [db_name]
                                
                                with open(sql_file_path, 'r', encoding='utf-8') as sql_file:
                                    result = subprocess.run(
                                        mysql_cmd,
                                        stdin=sql_file,
                                        stderr=subprocess.PIPE,
                                        text=True,
                                        env=_mysql_subprocess_env(db_password),
                                    )
                                
                                if result.returncode == 0:
                                    _restore_media_from_zip(zipf)
                                    migrated, migrate_err = _post_mysql_restore_migrate('[RESTORE]')
                                    logger.info(f"[RESTORE] ✓ MySQL database restored successfully")
                                    detail = (
                                        f'Khôi phục database MySQL thành công. '
                                        f'Database backup hiện tại: {backup_db_name}.'
                                    )
                                    if migrated:
                                        detail += ' Đã chạy migrate để cập nhật schema.'
                                    else:
                                        detail += (
                                            f' Cảnh báo: migrate thất bại ({migrate_err}). '
                                            'Chạy: docker-compose exec backend python manage.py migrate'
                                        )
                                    return Response({'detail': detail}, status=status.HTTP_200_OK)
                                else:
                                    error_msg = f"MySQL restore failed: {result.stderr}"
                                    logger.error(f"[RESTORE] {error_msg}")
                                    # Fallback to JSON restore
                                    logger.info(f"[RESTORE] Falling back to JSON restore")
                            except FileNotFoundError:
                                logger.warning("[RESTORE] mysql command not found. Falling back to JSON restore.")
                            except Exception as e:
                                error_msg = f"Error restoring MySQL database: {str(e)}"
                                logger.error(f"[RESTORE] {error_msg}")
                                # Fallback to JSON restore
                                logger.info(f"[RESTORE] Falling back to JSON restore")
                    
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
                {'detail': f'Lỗi khi khôi phục: {str(e)}'},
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
            
            if not backup.file_path or not os.path.exists(backup.file_path):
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
                {'detail': f'Lỗi khi tải file: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    @action(detail=False, methods=['post'], parser_classes=[MultiPartParser, FormParser])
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
                    if 'database.sql' in zipf.namelist():
                        db_config = settings.DATABASES['default']
                        if db_config['ENGINE'] == 'django.db.backends.mysql':
                            logger.info(f"[RESTORE FROM FILE] Restoring MySQL database from uploaded file")
                            try:
                                zipf.extract('database.sql', extract_dir)
                                sql_file_path = os.path.join(extract_dir, 'database.sql')
                                
                                db_name = db_config['NAME']
                                db_user = db_config['USER']
                                db_password = db_config['PASSWORD']
                                db_host = db_config.get('HOST', 'localhost')
                                db_port = db_config.get('PORT', '3306')
                                
                                backup_db_name = f"{db_name}_backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
                                
                                # Tạo database mới và dump toàn bộ DB hiện tại vào đó (bản sao thật trước khi ghi đè)
                                create_backup_db_cmd = _mysql_base_args(db_host, db_port, db_user) + [
                                    '-e', f'CREATE DATABASE IF NOT EXISTS `{backup_db_name}`;'
                                ]
                                subprocess.run(
                                    create_backup_db_cmd,
                                    env=_mysql_subprocess_env(db_password),
                                    stderr=subprocess.PIPE,
                                    check=False
                                )
                                dump_current = os.path.join(temp_dir, 'current_db_dump.sql')
                                mysqldump_cmd = _mysqldump_base_args(db_host, db_port, db_user) + [
                                    '--single-transaction', '--routines', '--triggers', '--events',
                                    db_name
                                ]
                                with open(dump_current, 'w', encoding='utf-8') as dump_file:
                                    r = subprocess.run(
                                        mysqldump_cmd,
                                        stdout=dump_file,
                                        stderr=subprocess.PIPE,
                                        text=True,
                                        env=_mysql_subprocess_env(db_password),
                                    )
                                if r.returncode == 0 and os.path.getsize(dump_current) > 0:
                                    import_cmd = _mysql_base_args(db_host, db_port, db_user) + [backup_db_name]
                                    with open(dump_current, 'r', encoding='utf-8') as dump_file:
                                        subprocess.run(
                                            import_cmd,
                                            stdin=dump_file,
                                            stderr=subprocess.PIPE,
                                            text=True,
                                            env=_mysql_subprocess_env(db_password),
                                        )
                                    logger.info(f"[RESTORE FROM FILE] Current DB dumped to {backup_db_name}")
                                else:
                                    logger.warning(f"[RESTORE FROM FILE] Could not dump current DB to {backup_db_name}: {r.stderr}")
                                
                                # Xóa sạch DB trước khi import để không còn bảng/schema mới hơn backup
                                _mysql_recreate_empty_database(
                                    db_host, db_port, db_user, db_password, db_name
                                )

                                # Restore từ SQL file (từ backup zip) vào db chính
                                mysql_cmd = _mysql_base_args(db_host, db_port, db_user) + [db_name]
                                
                                with open(sql_file_path, 'r', encoding='utf-8') as sql_file:
                                    result = subprocess.run(
                                        mysql_cmd,
                                        stdin=sql_file,
                                        stderr=subprocess.PIPE,
                                        text=True,
                                        env=_mysql_subprocess_env(db_password),
                                    )
                                
                                if result.returncode == 0:
                                    _restore_media_from_zip(zipf)
                                    migrated, migrate_err = _post_mysql_restore_migrate('[RESTORE FROM FILE]')
                                    logger.info(f"[RESTORE FROM FILE] ✓ MySQL database restored successfully")
                                    detail = (
                                        f'Khôi phục database MySQL thành công. '
                                        f'Database backup hiện tại: {backup_db_name}.'
                                    )
                                    if migrated:
                                        detail += ' Đã chạy migrate để cập nhật schema.'
                                    else:
                                        detail += (
                                            f' Cảnh báo: migrate thất bại ({migrate_err}). '
                                            'Chạy: docker-compose exec backend python manage.py migrate'
                                        )
                                    return Response({'detail': detail}, status=status.HTTP_200_OK)
                                else:
                                    error_msg = f"MySQL restore failed: {result.stderr}"
                                    logger.error(f"[RESTORE FROM FILE] {error_msg}")
                                    # Fallback to JSON restore
                                    logger.info(f"[RESTORE FROM FILE] Falling back to JSON restore")
                            except FileNotFoundError:
                                logger.warning("[RESTORE FROM FILE] mysql command not found. Falling back to JSON restore.")
                            except Exception as e:
                                error_msg = f"Error restoring MySQL database: {str(e)}"
                                logger.error(f"[RESTORE FROM FILE] {error_msg}")
                                # Fallback to JSON restore
                                logger.info(f"[RESTORE FROM FILE] Falling back to JSON restore")
                    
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
                {'detail': f'Lỗi khi khôi phục từ file: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    def destroy(self, request, *args, **kwargs):
        """
        Xóa backup và file
        """
        backup = self.get_object()
        
        # Xóa file nếu tồn tại
        if backup.file_path and os.path.exists(backup.file_path):
            try:
                os.remove(backup.file_path)
            except Exception as e:
                print(f"Warning: Could not delete file: {str(e)}")
        
        return super().destroy(request, *args, **kwargs)
