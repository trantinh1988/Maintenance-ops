"""Cấp mã `SC-<viết tắt>-<YY>-<STT>` cho phiếu Sửa chữa cũ chưa có mã nào (services/repair_code.py).

    python manage.py assign_repair_codes           # chạy thử: liệt kê mã sẽ cấp
    python manage.py assign_repair_codes --apply   # ghi
    python manage.py assign_repair_codes --rebuild [--apply]   # cấp lại MỌI mã máy đã cấp theo luật hiện tại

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
        parser.add_argument('--rebuild', action='store_true',
                            help='Cấp lại mọi mã máy đã cấp (mỗi công trình một viết tắt) — chỉ khi mã chưa gửi ra ngoài')

    def handle(self, *args, **options):
        if not repair_code.table_ready():
            self.stderr.write('Bảng repair_codes chưa có — chạy migrate trước.')
            return
        apply, rebuild = options['apply'], options['rebuild']
        with transaction.atomic():
            result = repair_code.backfill(apply=apply, rebuild=rebuild)
        for rid, site, title, code, old in result['samples']:
            change = f'{old} → ' if old else ''
            self.stdout.write(f'#{rid:<5} {change}{code:<24} {site[:30]:<30} {title}')
        shown = len(result['samples'])
        if result['changed'] > shown:
            self.stdout.write(f'… và {result["changed"] - shown} phiếu khác')
        what = f'{result["changed"]} mã đổi / {result["count"]} phiếu' if rebuild else f'{result["count"]} phiếu'
        if apply:
            self.stdout.write(self.style.SUCCESS(f'Đã ghi: {what}.'))
        else:
            self.stdout.write(self.style.WARNING(f'Chạy thử — {what}. Thêm --apply để ghi.'))
