"""Đẩy bản backup mới lên Google Drive và dọn bản cũ. Chạy mỗi phút trong worker backup-cron."""
from django.core.management.base import BaseCommand, CommandError

from app.models import JobRun
from app.services.gdrive_backup import sync
from app.services.job_runs import record_job

SKIPPED_LABEL = {'inactive': 'Đang tắt', 'not_configured': 'Chưa cấu hình'}


class Command(BaseCommand):
    help = 'Đẩy bản backup mới lên Google Drive (Shared Drive) và dọn bản cũ'

    def add_arguments(self, parser):
        parser.add_argument('--trigger', default=JobRun.TRIGGER_SCHEDULE)

    def handle(self, *args, **options):
        with record_job('drive_sync', options['trigger']) as run:
            result = sync()
            if result.get('skipped'):
                run['detail'] = SKIPPED_LABEL.get(result['skipped'], result['skipped'])
            else:
                run['detail'] = (
                    f"Đã đẩy {result['uploaded']} · lỗi {result['failed']} · "
                    f"dọn {result.get('removed', 0)} bản cũ"
                )
            self.stdout.write(str(result))
            if result.get('errors'):
                raise CommandError('; '.join(result['errors'])[:1500])
