"""Đọc nội dung tài liệu Tài nguyên (Hướng dẫn vận hành, Tài liệu kỹ thuật) cho Trợ lý tra cứu.

Chạy mỗi phút trong worker backup-cron, mỗi vòng tối đa `TIME_BUDGET` giây (PDF dài đọc dần).
"""
from django.core.management.base import BaseCommand

from app.models import JobRun
from app.services import resource_index
from app.services.job_runs import record_job

SKIPPED_LABEL = {
    'not_migrated': 'Chưa migrate',
    'busy': 'Vòng trước còn đang chạy',
}


EMBED_STOPPED = {
    'no_key': 'chưa có Gemini key',
    'quota_day': 'hết lượt embedding hôm nay',
    'daily_budget': 'đủ phần dành cho job hôm nay, còn lại để câu hỏi',
    'quota': 'giới hạn theo phút, tiếp vòng sau',
    'network': 'lỗi mạng',
    'auth': 'Gemini key không hợp lệ',
    'error': 'lỗi',
}


class Command(BaseCommand):
    help = 'Đọc nội dung tài liệu Tài nguyên (trích chữ / OCR) để Trợ lý tra cứu tìm được'

    def add_arguments(self, parser):
        parser.add_argument('--trigger', default=JobRun.TRIGGER_SCHEDULE)
        parser.add_argument('--budget', type=int, default=resource_index.TIME_BUDGET)

    def handle(self, *args, **options):
        if not resource_index.tables_ready():
            # Code mới chạy trước migrate: không ghi JobRun lỗi mỗi phút.
            self.stdout.write('resource_index: chưa migrate')
            return
        with record_job('resource_index', options['trigger']) as run:
            result = resource_index.run(time_budget=max(5, options['budget']))
            if result.get('skipped'):
                run['detail'] = SKIPPED_LABEL.get(result['skipped'], result['skipped'])
            else:
                run['detail'] = (
                    f"Xong {result['files']} file · đã đọc {result.get('ready', 0)} · "
                    f"chờ {result.get('pending', 0) + result.get('indexing', 0)} · "
                    f"lỗi {result.get('failed', 0)} · không hỗ trợ {result.get('skipped', 0)}"
                )
                embed = result.get('embed') or {}
                if embed:
                    stopped = EMBED_STOPPED.get(embed.get('stopped'), embed.get('stopped') or '')
                    run['detail'] += (
                        f" · vector +{embed.get('embedded', 0)}"
                        + (f", còn {embed['pending']}" if embed.get('pending') is not None else '')
                        + (f" ({stopped})" if stopped else '')
                    )
            self.stdout.write(str(result))
