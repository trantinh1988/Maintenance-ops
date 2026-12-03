"""Cấp mã `SC-<viết tắt>-<YY>-<STT>` cho phiếu Sửa chữa cũ chưa có mã nào (services/repair_code.py).

    python manage.py assign_repair_codes           # chạy thử: liệt kê mã sẽ cấp
    python manage.py assign_repair_codes --apply   # ghi

Bỏ qua phiếu đã có mã gõ tay ở dòng đầu mô tả (`SC26-T11-123E` — giữ nguyên) và phiếu đã có mã. Cấp theo thứ tự
ngày nhận phiếu; STT nối tiếp mã đã cấp của cùng viết tắt + năm. Chạy lại bao nhiêu lần cũng được.
"""
from django.core.management.base import BaseCommand
from django.db import transaction

from app.services import repair_code


class Command(BaseCommand):
    help = 'Cấp mã cho phiếu Sửa chữa cũ chưa có mã'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Ghi (mặc định chỉ chạy thử)')

    def handle(self, *args, **options):
        if not repair_code.table_ready():
            self.stderr.write('Bảng repair_codes chưa có — chạy migrate trước.')
            return
        apply = options['apply']
        with transaction.atomic():
            result = repair_code.backfill(apply=apply)
        for rid, site, title, code in result['samples']:
            self.stdout.write(f'#{rid:<5} {code:<24} {site[:30]:<30} {title}')
        if result['count'] > len(result['samples']):
            self.stdout.write(f'… và {result["count"] - len(result["samples"])} phiếu khác')
        if apply:
            self.stdout.write(self.style.SUCCESS(f'Đã cấp mã cho {result["created"]} phiếu.'))
        else:
            self.stdout.write(self.style.WARNING(
                f'Chạy thử — {result["count"]} phiếu sẽ được cấp mã. Thêm --apply để ghi.'))
