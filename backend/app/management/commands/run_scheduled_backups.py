"""
Django management command để chạy scheduled backups
Chạy định kỳ bằng cron job hoặc task scheduler

Ví dụ cron job (chạy mỗi giờ):
0 * * * * cd /path/to/project && python manage.py run_scheduled_backups

Hoặc Windows Task Scheduler:
python manage.py run_scheduled_backups
"""
import logging
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone
from app.models import BackupSchedule, JobRun
from app.services.job_runs import record_job
from app.backup_views import start_backup
from app.backup_schedule_utils import (
    calculate_next_run,
    get_auto_backup_schedule,
    mark_interrupted_backups,
    refresh_schedule_next_run,
    should_run_schedule,
)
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
        parser.add_argument('--trigger', default=JobRun.TRIGGER_SCHEDULE)

    def handle(self, *args, **options):
        with record_job('backup', options['trigger']) as run:
            ran_count, failures = self._run_schedules(options.get('force', False))
            run['detail'] = f'Đã chạy {ran_count} backup' + (f' · lỗi {len(failures)}' if failures else '')
            if failures:
                raise CommandError('; '.join(failures)[:1500])

    def _run_schedules(self, force):
        failures = []

        self.stdout.write(self.style.SUCCESS('=' * 60))
        self.stdout.write(self.style.SUCCESS('Kiểm tra scheduled backups...'))
        self.stdout.write('=' * 60)
        
        get_auto_backup_schedule()
        interrupted = mark_interrupted_backups()
        if interrupted:
            self.stdout.write(self.style.WARNING(f'Đánh dấu {interrupted} bản backup bị ngắt giữa chừng.'))

        schedules = BackupSchedule.objects.filter(is_active=True)
        
        if not schedules.exists():
            self.stdout.write(self.style.WARNING('Không có scheduled backup nào được kích hoạt.'))
            return 0, failures
        
        self.stdout.write(f'Tìm thấy {schedules.count()} scheduled backup(s) đang active.')
        self.stdout.write('')
        
        now = timezone.now()
        ran_count = 0
        
        for schedule in schedules:
            try:
                if force:
                    should_run = True
                    reason = 'Force mode'
                else:
                    should_run, reason = should_run_schedule(schedule, now)
                
                if not should_run:
                    self.stdout.write(
                        self.style.WARNING(
                            f'⏭️  Bỏ qua: {schedule.name} - {reason}'
                        )
                    )
                    continue
                
                self.stdout.write(f'🔄 Đang chạy: {schedule.name} - {reason}')
                
                try:
                    if schedule.created_by:
                        user = schedule.created_by
                    else:
                        user = User.objects.filter(role='admin', status='active').first()
                    if not user:
                        raise RuntimeError('Không tìm thấy user admin để chạy backup tự động')

                    backup = start_backup(
                        user=user,
                        schedule=schedule,
                        storage_path=schedule.storage_path if schedule.storage_path else None,
                        sync=True,
                    )
                    if backup.status == 'completed':
                        self.stdout.write(
                            self.style.SUCCESS(
                                f'✅ Backup hoàn thành #{backup.id}: {backup.filename} ({backup.file_size} bytes)'
                            )
                        )
                        schedule.last_run = now
                        schedule.save(update_fields=['last_run'])
                        refresh_schedule_next_run(schedule, now)
                        ran_count += 1
                    else:
                        self.stdout.write(
                            self.style.ERROR(
                                f'❌ Backup thất bại #{backup.id}: {backup.description}'
                            )
                        )
                        failures.append(f'{schedule.name}: {backup.description or "backup thất bại"}')

                except Exception as e:
                    self.stdout.write(
                        self.style.ERROR(f'❌ Lỗi khi tạo backup: {schedule.name} - {str(e)}')
                    )
                    logger.error(f"Error running scheduled backup {schedule.id}: {str(e)}", exc_info=True)
                    failures.append(f'{schedule.name}: {e}')

                self.stdout.write('')

            except Exception as e:
                self.stdout.write(
                    self.style.ERROR(f'❌ Lỗi khi xử lý schedule {schedule.name}: {str(e)}')
                )
                logger.error(f"Error processing schedule {schedule.id}: {str(e)}", exc_info=True)
                failures.append(f'{schedule.name}: {e}')

        self.stdout.write('=' * 60)
        self.stdout.write(self.style.SUCCESS(f'Hoàn thành! Đã chạy {ran_count} backup(s).'))
        self.stdout.write('=' * 60)
        return ran_count, failures
