"""Đẩy ảnh / file mới trong MEDIA_ROOT lên Google Drive. Chạy mỗi phút trong worker backup-cron."""
from django.core.management.base import BaseCommand, CommandError

from app.models import JobRun
from app.services.gdrive_media import sync_media
from app.services.job_runs import record_job

SKIPPED_LABEL = {
    'inactive': 'Đang tắt',
    'drive_off': 'Google Drive chưa bật / chưa cấu hình',
    'not_migrated': 'Chưa migrate',
}


class Command(BaseCommand):
    help = 'Sao lưu ảnh / file (media) lên Google Drive — chỉ file mới hoặc đã đổi'

    def add_arguments(self, parser):
        parser.add_argument('--trigger', default=JobRun.TRIGGER_SCHEDULE)

    def handle(self, *args, **options):
        with record_job('media_sync', options['trigger']) as run:
            result = sync_media()
            if result.get('skipped'):
                run['detail'] = SKIPPED_LABEL.get(result['skipped'], result['skipped'])
            else:
                run['detail'] = (
                    f"Đã đẩy {result['uploaded']} file · còn chờ {result['pending']} · "
                    f"lỗi {result['failed']} · dọn {result['removed']}"
                )
            self.stdout.write(str(result))
            if result.get('errors'):
                raise CommandError('; '.join(result['errors'][:5])[:1500])
