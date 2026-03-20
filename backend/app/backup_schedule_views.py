"""
Backup Schedule Views - Quản lý lịch backup tự động
"""
import logging
from datetime import datetime, timedelta
from django.utils import timezone
from django.conf import settings
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from django.core.management import call_command

from .models import BackupSchedule
from .serializers import BackupScheduleSerializer
from .permissions import IsAdminUser

logger = logging.getLogger(__name__)


class BackupScheduleViewSet(viewsets.ModelViewSet):
    queryset = BackupSchedule.objects.all()
    serializer_class = BackupScheduleSerializer
    permission_classes = [IsAdminUser]
    
    def get_queryset(self):
        try:
            # Chỉ lấy các fields cần thiết để tránh lỗi nếu migration chưa được apply
            queryset = BackupSchedule.objects.all().order_by('name')
            return queryset
        except Exception as e:
            logger.error(f"Error in get_queryset: {str(e)}", exc_info=True)
            # Nếu có lỗi (có thể do migration chưa apply), trả về queryset rỗng
            return BackupSchedule.objects.none()
    
    def list(self, request, *args, **kwargs):
        """List all schedules with error handling"""
        try:
            queryset = self.get_queryset()
            # Log để debug
            logger.info(f"[BACKUP_SCHEDULE] Fetching schedules, count: {queryset.count()}")
            serializer = self.get_serializer(queryset, many=True)
            logger.info(f"[BACKUP_SCHEDULE] Serialized {len(serializer.data)} schedules")
            return Response(serializer.data)
        except Exception as e:
            import traceback
            error_trace = traceback.format_exc()
            logger.error(f"[BACKUP_SCHEDULE] Error listing schedules: {str(e)}\n{error_trace}", exc_info=True)
            print(f"[BACKUP_SCHEDULE ERROR] {str(e)}\n{error_trace}")  # Also print to console
            # Kiểm tra xem có phải lỗi do migration chưa apply không
            if 'storage_path' in str(e) or 'Unknown column' in str(e):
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
            
            # Tính toán next_run
            schedule.next_run = self._calculate_next_run(schedule, timezone.now())
            schedule.save()
            
            headers = self.get_success_headers(serializer.data)
            return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)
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
            
            # Tính toán lại next_run nếu schedule thay đổi
            schedule.next_run = self._calculate_next_run(schedule, timezone.now())
            schedule.save()
            
            return Response(serializer.data)
        except Exception as e:
            logger.error(f"Error updating schedule: {str(e)}", exc_info=True)
            return Response({
                'detail': f'Lỗi khi cập nhật lịch backup: {str(e)}'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    @action(detail=True, methods=['post'])
    def run_now(self, request, pk=None):
        """Chạy backup ngay lập tức theo schedule"""
        schedule = self.get_object()
        
        try:
            from .backup_views import BackupViewSet
            backup_viewset = BackupViewSet()
            
            # Tạo request object giả
            from unittest.mock import Mock
            mock_request = Mock()
            mock_request.user = request.user
            mock_request.schedule = schedule  # Gán schedule để create_backup có thể lấy storage_path
            mock_request.data = {
                'description': f'Manual run từ schedule: {schedule.name}',
                'storage_path': schedule.storage_path if schedule.storage_path else None
            }
            
            response = backup_viewset.create_backup(mock_request)
            
            if response.status_code == 201:
                # Cập nhật last_run và next_run
                schedule.last_run = timezone.now()
                schedule.next_run = self._calculate_next_run(schedule, timezone.now())
                schedule.save()
                
                return Response({
                    'detail': 'Backup đã được chạy thành công',
                    'backup': response.data
                }, status=status.HTTP_200_OK)
            else:
                return Response({
                    'detail': 'Lỗi khi chạy backup',
                    'error': response.data
                }, status=response.status_code)
                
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
    
    def _calculate_next_run(self, schedule, current_time):
        """Tính toán thời gian chạy tiếp theo"""
        from datetime import date
        
        backup_time = schedule.time
        
        if schedule.frequency == 'daily':
            # Hàng ngày: ngày mai cùng giờ
            next_date = current_time.date() + timedelta(days=1)
            next_run = datetime.combine(next_date, backup_time)
            return timezone.make_aware(next_run)
        
        elif schedule.frequency == 'weekly':
            # Hàng tuần: tuần sau cùng ngày trong tuần
            if schedule.day_of_week is None:
                day_of_week = current_time.weekday()
            else:
                day_of_week = schedule.day_of_week
            
            days_ahead = day_of_week - current_time.weekday()
            if days_ahead <= 0:
                days_ahead += 7
            
            next_date = current_time.date() + timedelta(days=days_ahead)
            next_run = datetime.combine(next_date, backup_time)
            return timezone.make_aware(next_run)
        
        elif schedule.frequency == 'monthly':
            # Hàng tháng: tháng sau cùng ngày
            if schedule.day_of_month is None:
                day_of_month = current_time.day
            else:
                day_of_month = schedule.day_of_month
            
            if current_time.month == 12:
                next_month = 1
                next_year = current_time.year + 1
            else:
                next_month = current_time.month + 1
                next_year = current_time.year
            
            try:
                next_date = date(next_year, next_month, day_of_month)
            except ValueError:
                from calendar import monthrange
                last_day = monthrange(next_year, next_month)[1]
                next_date = date(next_year, next_month, last_day)
            
            next_run = datetime.combine(next_date, backup_time)
            return timezone.make_aware(next_run)
        
        return None
