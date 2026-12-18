"""Nhận update Telegram liên tục (long polling) để nút bấm trên tin phản hồi ngay khi chưa đặt webhook.

Chạy trong container telegram-poller (kèm luồng nhận tin bot Zalo — zalo_service.run_poller_loop). Khi tiến trình này sống, telegram_tick không gọi getUpdates nữa
(hai nơi cùng gọi thì Telegram ngắt nhau); dừng quá POLLER_TTL giây thì telegram_tick tự nhận thay.
"""
import logging
import threading
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from app.services.telegram_service import mark_poller_alive, poll_once
from app.services.telegram_photos import close_expired
from app.services.telegram_watch import dispatch_due
from app.services.telegram_cleanup import run_due as cleanup_due

logger = logging.getLogger(__name__)

# Ngắn để kết nối bị mạng cắt ngầm (không RST) được phát hiện sau ~15 giây thay vì 40 giây.
LONG_POLL_SECONDS = 10
IDLE_SECONDS = 30
NETWORK_RETRY_SECONDS = 2


class Command(BaseCommand):
    help = 'Long polling getUpdates cho bot Telegram (nút bấm, /start)'

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true', help='Chạy một vòng rồi thoát (kiểm tra)')

    def handle(self, *args, **options):
        self.stdout.write('Telegram poller starting...')
        if not options['once']:
            # Bot Zalo (services/zalo_service.py): nhận tin bằng getUpdates ở luồng riêng, không chặn Telegram.
            from app.services.zalo_service import run_poller_loop

            threading.Thread(target=run_poller_loop, name='zalo-poller', daemon=True).start()
        network_fails = 0
        while True:
            close_old_connections()
            mark_poller_alive()
            pause = 0
            try:
                result = poll_once(timeout=LONG_POLL_SECONDS, from_poller=True)
                if result.get('handled'):
                    self.stdout.write(str(result))
                # Chưa có token / webhook đang bật / máy khác đang nhận: không cần hỏi dồn dập.
                if result.get('mode') in ('webhook', 'conflict', 'no_token'):
                    pause = IDLE_SECONDS
                elif result.get('mode') == 'network':
                    # Đứt kết nối (Connection reset, hết giờ chờ): nối lại sau 2 giây, tăng dần tới 30 giây nếu đứt liên tục.
                    network_fails += 1
                    pause = min(NETWORK_RETRY_SECONDS * 2 ** (network_fails - 1), IDLE_SECONDS)
                    logger.warning('telegram poller: %s — thử lại sau %ss', result.get('error'), pause)
                if result.get('mode') != 'network':
                    network_fails = 0
            except Exception:
                logger.exception('telegram poller failed')
                pause = 5
            try:
                close_expired()
            except Exception:
                logger.exception('telegram photo session sweep failed')
            try:
                from app.services.telegram_service import flush_groups
                flush_groups()
            except Exception:
                logger.exception('telegram group flush failed')
            try:
                watch = dispatch_due()
                if watch.get('sent'):
                    self.stdout.write(f'watch {watch}')
            except Exception:
                logger.exception('telegram watch dispatch failed')
            try:
                cleaned = cleanup_due()
                if cleaned.get('done') or cleaned.get('failed'):
                    self.stdout.write(f'cleanup {cleaned}')
            except Exception:
                logger.exception('telegram cleanup failed')
            if options['once']:
                return
            if pause:
                mark_poller_alive()
                time.sleep(pause)
