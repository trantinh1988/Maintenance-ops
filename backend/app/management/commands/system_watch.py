"""Kiểm tra backup, tác vụ nền, ổ đĩa, Redis và gửi cảnh báo Telegram.

Chạy mỗi vòng ở cả worker backup-cron và plan-cache-warmer để hai worker canh nhau.
"""
from django.core.management.base import BaseCommand

from app.models import JobRun
from app.services.job_runs import record_job
from app.services.system_alerts import run_watch


class Command(BaseCommand):
    help = 'Theo dõi hệ thống và gửi cảnh báo qua Telegram'

    def add_arguments(self, parser):
        parser.add_argument('--trigger', default=JobRun.TRIGGER_SCHEDULE)

    def handle(self, *args, **options):
        with record_job('system_watch', options['trigger']) as run:
            result = run_watch()
            run['detail'] = (
                f"Sự cố đang có: {len(result['active'])} · báo mới: {len(result['raised'])} · "
                f"đã ổn: {len(result['resolved'])} · tin gửi: {result['sent']}"
            )
            self.stdout.write(str(result))
