"""
Backup Schedule Views - Quản lý lịch backup tự động
"""
import logging
from django.utils import timezone
from django.conf import settings
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied, ValidationError
from django.core.management import call_command

from .models import BackupSchedule
from .serializers import BackupScheduleSerializer, AutoBackupSettingsSerializer, BackupSerializer
from .permissions import HasModulePermission
from .backup_schedule_utils import (
    get_auto_backup_schedule,
    calculate_next_run,
    refresh_schedule_next_run,
    AUTO_BACKUP_MAX_FILES,
)

logger = logging.getLogger(__name__)


class BackupScheduleViewSet(viewsets.ModelViewSet):
    queryset = BackupSchedule.objects.all()
    serializer_class = BackupScheduleSerializer
    permission_classes = [HasModulePermission]
    module_key = 'system_backup'
    
    def get_queryset(self):
        try:
            queryset = BackupSchedule.objects.all().order_by('name')
            return queryset
        except Exception as e:
            logger.error(f"Error in get_queryset: {str(e)}", exc_info=True)
            return BackupSchedule.objects.none()
    
    def list(self, request, *args, **kwargs):
        """List all schedules with error handling"""
        try:
            queryset = self.get_queryset()
            logger.info(f"[BACKUP_SCHEDULE] Fetching schedules, count: {queryset.count()}")
            serializer = self.get_serializer(queryset, many=True)
            logger.info(f"[BACKUP_SCHEDULE] Serialized {len(serializer.data)} schedules")
            return Response(serializer.data)
        except Exception as e:
            import traceback
            error_trace = traceback.format_exc()
            logger.error(f"[BACKUP_SCHEDULE] Error listing schedules: {str(e)}\n{error_trace}", exc_info=True)
            if 'storage_path' in str(e) or 'Unknown column' in str(e) or 'days_of_week' in str(e):
                return Response({
                    'detail': 'Vui lòng chạy migration: docker-compose exec backend python manage.py migrate',
                    'error': str(e)
                }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            return Response({
                'detail': f'Lỗi khi tải danh sách lịch backup: {str(e)}',
                'traceback': error_trace if settings.DEBUG else None
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    def create(self, request, *args, **kwargs):
        """Tạo schedule mới và tính toán next_run"""
        try:
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            
            schedule = serializer.save(created_by=request.user)
            refresh_schedule_next_run(schedule)
            
            headers = self.get_success_headers(serializer.data)
            return Response(self.get_serializer(schedule).data, status=status.HTTP_201_CREATED, headers=headers)
        except (ValidationError, PermissionDenied):
            raise
        except Exception as e:
            logger.error(f"Error creating schedule: {str(e)}", exc_info=True)
            return Response({
                'detail': f'Lỗi khi tạo lịch backup: {str(e)}'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    def update(self, request, *args, **kwargs):
        """Cập nhật schedule và tính toán lại next_run"""
        try:
            partial = kwargs.pop('partial', False)
            instance = self.get_object()
            serializer = self.get_serializer(instance, data=request.data, partial=partial)
            serializer.is_valid(raise_exception=True)
            
            schedule = serializer.save()
            refresh_schedule_next_run(schedule)
            
            return Response(self.get_serializer(schedule).data)
        except (ValidationError, PermissionDenied):
            raise
        except Exception as e:
            logger.error(f"Error updating schedule: {str(e)}", exc_info=True)
            return Response({
                'detail': f'Lỗi khi cập nhật lịch backup: {str(e)}'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=False, methods=['get', 'put'], url_path='auto-settings')
    def auto_settings(self, request):
        """Cấu hình backup tự động duy nhất (GET/PUT)."""
        try:
            schedule = get_auto_backup_schedule(created_by=request.user)
            if not schedule.next_run:
                refresh_schedule_next_run(schedule)

            if request.method == 'GET':
                return Response(AutoBackupSettingsSerializer(schedule).data)

            serializer = AutoBackupSettingsSerializer(
                schedule,
                data=request.data,
                partial=True,
            )
            serializer.is_valid(raise_exception=True)
            schedule = serializer.save(max_backups=AUTO_BACKUP_MAX_FILES)
            refresh_schedule_next_run(schedule)
            return Response(AutoBackupSettingsSerializer(schedule).data)
        except Exception as e:
            logger.error(f"Error in auto_settings: {str(e)}", exc_info=True)
            if 'days_of_week' in str(e) or 'Unknown column' in str(e):
                return Response({
                    'detail': 'Vui lòng chạy migration: docker-compose exec backend python manage.py migrate',
                    'error': str(e),
                }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            return Response({
                'detail': f'Lỗi cấu hình backup tự động: {str(e)}',
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    @action(detail=True, methods=['post'])
    def run_now(self, request, pk=None):
        """Chạy backup ngay lập tức theo schedule"""
        schedule = self.get_object()
        
        try:
            from .backup_views import start_backup

            backup = start_backup(
                user=request.user,
                schedule=schedule,
                storage_path=schedule.storage_path if schedule.storage_path else None,
            )
            schedule.last_run = timezone.now()
            refresh_schedule_next_run(schedule, schedule.last_run)

            return Response({
                'detail': 'Backup đang được tạo',
                'backup': BackupSerializer(backup).data,
            }, status=status.HTTP_202_ACCEPTED)
                
        except Exception as e:
            logger.error(f"Error running schedule {schedule.id}: {str(e)}", exc_info=True)
            return Response({
                'detail': f'Lỗi khi chạy backup: {str(e)}'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    @action(detail=False, methods=['post'])
    def run_all(self, request):
        """Chạy tất cả các scheduled backups (admin only)"""
        try:
            call_command('run_scheduled_backups', '--force')
            return Response({
                'detail': 'Đã chạy tất cả scheduled backups'
            }, status=status.HTTP_200_OK)
        except Exception as e:
            logger.error(f"Error running all schedules: {str(e)}", exc_info=True)
            return Response({
                'detail': f'Lỗi khi chạy scheduled backups: {str(e)}'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
