"""
Django management command để chạy scheduled backups
Chạy định kỳ bằng cron job hoặc task scheduler

Ví dụ cron job (chạy mỗi giờ):
0 * * * * cd /path/to/project && python manage.py run_scheduled_backups

Hoặc Windows Task Scheduler:
python manage.py run_scheduled_backups
"""
import logging
from datetime import datetime, timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone
from django.conf import settings
from app.models import BackupSchedule, Backup
from app.backup_views import BackupViewSet
from django.contrib.auth import get_user_model

User = get_user_model()

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = 'Chạy các scheduled backups đã đến hạn'

    def add_arguments(self, parser):
        parser.add_argument(
            '--force',
            action='store_true',
            help='Chạy tất cả các scheduled backups bất kể thời gian',
        )

    def handle(self, *args, **options):
        force = options.get('force', False)
        
        self.stdout.write(self.style.SUCCESS('=' * 60))
        self.stdout.write(self.style.SUCCESS('Kiểm tra scheduled backups...'))
        self.stdout.write('=' * 60)
        
        # Lấy tất cả các schedule đang active
        schedules = BackupSchedule.objects.filter(is_active=True)
        
        if not schedules.exists():
            self.stdout.write(self.style.WARNING('Không có scheduled backup nào được kích hoạt.'))
            return
        
        self.stdout.write(f'Tìm thấy {schedules.count()} scheduled backup(s) đang active.')
        self.stdout.write('')
        
        now = timezone.now()
        backup_viewset = BackupViewSet()
        ran_count = 0
        
        for schedule in schedules:
            try:
                # Kiểm tra xem có đến giờ chạy không
                should_run = False
                
                if force:
                    should_run = True
                    reason = "Force mode"
                elif schedule.next_run and schedule.next_run <= now:
                    should_run = True
                    reason = f"Đã đến giờ (next_run: {schedule.next_run})"
                elif not schedule.next_run:
                    # Nếu chưa có next_run, tính toán lần đầu
                    should_run = True
                    reason = "Lần chạy đầu tiên"
                
                if not should_run:
                    self.stdout.write(
                        self.style.WARNING(
                            f'⏭️  Bỏ qua: {schedule.name} - Chưa đến giờ (next_run: {schedule.next_run})'
                        )
                    )
                    continue
                
                self.stdout.write(f'🔄 Đang chạy: {schedule.name} - {reason}')
                
                # Tạo backup
                try:
                    # Tạo request object giả để gọi create_backup
                    from unittest.mock import Mock
                    mock_request = Mock()
                    # Lấy user từ schedule hoặc tìm admin user đầu tiên
                    if schedule.created_by:
                        mock_request.user = schedule.created_by
                    else:
                        # Tìm admin user đầu tiên
                        admin_user = User.objects.filter(role='admin', status='active').first()
                        mock_request.user = admin_user if admin_user else None
                    mock_request.schedule = schedule  # Gán schedule để create_backup có thể lấy storage_path
                    mock_request.data = {
                        'description': f'Auto backup từ schedule: {schedule.name}',
                        'storage_path': schedule.storage_path if schedule.storage_path else None
                    }
                    
                    # Gọi create_backup
                    response = backup_viewset.create_backup(mock_request)
                    
                    if response.status_code == 201:
                        self.stdout.write(
                            self.style.SUCCESS(f'✅ Backup thành công: {schedule.name}')
                        )
                        
                        # Cập nhật last_run và tính next_run
                        schedule.last_run = now
                        schedule.next_run = self._calculate_next_run(schedule, now)
                        schedule.save()
                        
                        ran_count += 1
                        
                        # Xóa các backup cũ nếu vượt quá max_backups
                        if schedule.max_backups > 0:
                            self._cleanup_old_backups(schedule)
                    else:
                        self.stdout.write(
                            self.style.ERROR(f'❌ Backup thất bại: {schedule.name} - {response.data}')
                        )
                        schedule.last_run = now
                        schedule.next_run = self._calculate_next_run(schedule, now)
                        schedule.save()
                        
                except Exception as e:
                    self.stdout.write(
                        self.style.ERROR(f'❌ Lỗi khi tạo backup: {schedule.name} - {str(e)}')
                    )
                    logger.error(f"Error running scheduled backup {schedule.id}: {str(e)}", exc_info=True)
                    schedule.last_run = now
                    schedule.next_run = self._calculate_next_run(schedule, now)
                    schedule.save()
                
                self.stdout.write('')
                
            except Exception as e:
                self.stdout.write(
                    self.style.ERROR(f'❌ Lỗi khi xử lý schedule {schedule.name}: {str(e)}')
                )
                logger.error(f"Error processing schedule {schedule.id}: {str(e)}", exc_info=True)
        
        self.stdout.write('=' * 60)
        self.stdout.write(self.style.SUCCESS(f'Hoàn thành! Đã chạy {ran_count} backup(s).'))
        self.stdout.write('=' * 60)

    def _calculate_next_run(self, schedule, current_time):
        """Tính toán thời gian chạy tiếp theo"""
        from datetime import date
        
        # Lấy thời gian từ schedule.time
        backup_time = schedule.time
        
        if schedule.frequency == 'daily':
            # Hàng ngày: ngày mai cùng giờ
            next_date = current_time.date() + timedelta(days=1)
            next_run = datetime.combine(next_date, backup_time)
            return timezone.make_aware(next_run)
        
        elif schedule.frequency == 'weekly':
            # Hàng tuần: tuần sau cùng ngày trong tuần
            if schedule.day_of_week is None:
                # Nếu chưa set day_of_week, dùng ngày hiện tại
                day_of_week = current_time.weekday()
            else:
                day_of_week = schedule.day_of_week
            
            days_ahead = day_of_week - current_time.weekday()
            if days_ahead <= 0:  # Nếu đã qua ngày này trong tuần
                days_ahead += 7
            
            next_date = current_time.date() + timedelta(days=days_ahead)
            next_run = datetime.combine(next_date, backup_time)
            return timezone.make_aware(next_run)
        
        elif schedule.frequency == 'monthly':
            # Hàng tháng: tháng sau cùng ngày
            if schedule.day_of_month is None:
                # Nếu chưa set day_of_month, dùng ngày hiện tại
                day_of_month = current_time.day
            else:
                day_of_month = schedule.day_of_month
            
            # Tính tháng tiếp theo
            if current_time.month == 12:
                next_month = 1
                next_year = current_time.year + 1
            else:
                next_month = current_time.month + 1
                next_year = current_time.year
            
            # Đảm bảo day_of_month hợp lệ cho tháng đó
            try:
                next_date = date(next_year, next_month, day_of_month)
            except ValueError:
                # Nếu ngày không hợp lệ (ví dụ: 31/2), dùng ngày cuối tháng
                from calendar import monthrange
                last_day = monthrange(next_year, next_month)[1]
                next_date = date(next_year, next_month, last_day)
            
            next_run = datetime.combine(next_date, backup_time)
            return timezone.make_aware(next_run)
        
        return None

    def _cleanup_old_backups(self, schedule):
        """Xóa các backup cũ nếu vượt quá max_backups (chỉ backup thuộc schedule này)."""
        try:
            import os
            backups = Backup.objects.filter(
                schedule_id=schedule.id,
                status='completed',
            ).order_by('-created_at')
            if backups.count() <= schedule.max_backups:
                return
            backups_to_delete = list(backups[schedule.max_backups:])
            deleted_count = 0
            for backup in backups_to_delete:
                try:
                    if backup.file_path and os.path.exists(backup.file_path):
                        os.remove(backup.file_path)
                    backup.delete()
                    deleted_count += 1
                except Exception as e:
                    logger.warning(f"Error deleting backup {backup.id}: {str(e)}")
            if deleted_count > 0:
                self.stdout.write(
                    self.style.WARNING(f'🗑️  Đã xóa {deleted_count} backup(s) cũ.')
                )
        except Exception as e:
            logger.warning(f"Error cleaning up old backups: {str(e)}")
