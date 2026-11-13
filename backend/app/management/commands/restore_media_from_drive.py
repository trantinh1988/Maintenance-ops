"""Tải các ảnh / file máy chủ đang thiếu từ Google Drive về MEDIA_ROOT (sau khi khôi phục máy chủ).

Mặc định chạy thử (chỉ đếm). Thêm --apply để tải thật:
    python manage.py restore_media_from_drive --apply
"""
from django.core.management.base import BaseCommand, CommandError

from app.services.gdrive_backup import DriveError
from app.services.gdrive_media import MediaBackupUnavailable, restore_missing


class Command(BaseCommand):
    help = 'Khôi phục ảnh / file thiếu trên máy chủ từ bản sao trên Google Drive'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Tải thật (mặc định chỉ chạy thử)')

    def handle(self, *args, **options):
        apply = options['apply']
        try:
            result = restore_missing(apply=apply, log=lambda rel: self.stdout.write(f'  + {rel}'))
        except (DriveError, MediaBackupUnavailable) as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(
            f"Trên Drive: {result['on_drive']} file · máy chủ thiếu: {result['missing']} · "
            f"đã tải: {result['restored']} · bỏ qua tên không hợp lệ: {result['skipped']}"
        )
        if not apply and result['missing']:
            self.stdout.write('Chạy thử — thêm --apply để tải về.')
        if result['errors']:
            raise CommandError('; '.join(result['errors'][:5])[:1500])
