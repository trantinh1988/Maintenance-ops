"""Hỏi bot Telegram và gửi việc khi đến giờ. Chạy mỗi phút cùng worker backup."""
from django.core.management.base import BaseCommand

from app.services.telegram_service import tick


class Command(BaseCommand):
    help = 'Nhận /start từ nhân viên và gửi tin phân công khi đến giờ'

    def handle(self, *args, **options):
        result = tick()
        self.stdout.write(str(result))
