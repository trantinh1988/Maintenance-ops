"""Kiểm tra mỗi ngày bản backup mới nhất có khôi phục được không.

Worker gọi mỗi phút; lệnh tự bỏ qua nếu đã kiểm tra thành công trong DUE_AFTER.
"""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from app.models import JobRun
from app.services.backup_verify import verify_latest
from app.services.job_runs import record_job

DUE_AFTER = timedelta(hours=20)
DRIVE_LABEL = {'off': 'Drive: tắt', 'ok': 'Drive: có bản sao', 'not_uploaded': 'Drive: chưa đẩy'}


class Command(BaseCommand):
    help = 'Kiểm tra bản backup mới nhất mở được, database.sql hợp lệ, có bản sao trên Drive'

    def add_arguments(self, parser):
        parser.add_argument('--trigger', default=JobRun.TRIGGER_SCHEDULE)
        parser.add_argument('--force', action='store_true')

    def handle(self, *args, **options):
        manual = options['trigger'] == JobRun.TRIGGER_MANUAL or options['force']
        last = JobRun.objects.filter(job='restore_check').exclude(status=JobRun.STATUS_RUNNING).first()
        if not manual and last and timezone.now() - last.started_at < DUE_AFTER:
            return
        with record_job('restore_check', options['trigger']) as run:
            result = verify_latest()
            run['detail'] = (
                f"{result['filename']}: {result['entries']} mục, {result.get('tables', 0)} bảng · "
                f"{DRIVE_LABEL.get(result['drive'], result['drive'])}"
            )
            self.stdout.write(str(result))
