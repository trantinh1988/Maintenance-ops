"""Gắn công trình / phiếu cũ vào khách hàng theo tên (services/customer_links.py).

    python manage.py link_customers           # chạy thử: chỉ đếm
    python manage.py link_customers --apply   # ghi

Chỉ gắn bản ghi CHƯA có liên kết mà tên khớp đúng một khách hàng (tên hoặc «tên khác»); phần còn lại xử lý ở
trang Khách hàng → «Gắn phiếu cũ». Chạy lại bao nhiêu lần cũng được.
"""
from django.core.management.base import BaseCommand

from app.services import customer_links as cl


class Command(BaseCommand):
    help = 'Gắn công trình / phiếu cũ vào khách hàng theo tên'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Ghi (mặc định chỉ chạy thử)')

    def handle(self, *args, **options):
        result = cl.auto_link_all(apply=options['apply'])
        for kind, row in result.items():
            self.stdout.write(
                f'{cl.KIND_LABEL[kind]:<22} đã gắn trước: {row["linked_before"]:>4} · '
                f'{"gắn" if options["apply"] else "sẽ gắn"}: {row["matched"]:>4} · còn lại: {row["left"]:>4}'
            )
        if not options['apply']:
            self.stdout.write(self.style.WARNING('Chạy thử — thêm --apply để ghi.'))
