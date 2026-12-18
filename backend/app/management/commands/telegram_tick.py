"""Hỏi bot Telegram và gửi việc khi đến giờ. Chạy mỗi phút cùng worker backup."""
from django.core.management.base import BaseCommand, CommandError

from app.models import JobRun
from app.services.job_runs import record_job
from app.services.telegram_service import tick


class Command(BaseCommand):
    help = 'Nhận /start từ nhân viên và gửi tin phân công khi đến giờ'

    def add_arguments(self, parser):
        parser.add_argument('--trigger', default=JobRun.TRIGGER_SCHEDULE)

    def handle(self, *args, **options):
        with record_job('telegram_tick', options['trigger']) as run:
            result = tick()
            digest = result.get('digest') or {}
            run['detail'] = (
                f"Liên kết mới: {(result.get('poll') or {}).get('handled', 0)} · "
                f"gửi việc: {digest.get('sent', 0)} ({digest.get('reason') or digest.get('work_date') or 'đã gửi'})"
                f" · nhắc trả công cụ - dụng cụ: {(result.get('reminders') or {}).get('sent', 0)}"
            )
            self.stdout.write(str(result))
            if result.get('errors'):
                raise CommandError('; '.join(result['errors']))
