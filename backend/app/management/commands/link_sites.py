"""Gắn phiếu Sửa chữa / Hạng mục nhỏ / Dự án cũ vào công trình theo tên (services/customer_sites.py).

    python manage.py link_sites           # chạy thử: chỉ đếm
    python manage.py link_sites --apply   # ghi
    python manage.py link_sites --create [--apply]   # thêm: tạo công trình cho Hạng mục nhỏ / Dự án còn lại

Chỉ gắn phiếu CHƯA có công trình mà tên công trình trên phiếu trùng (không dấu) tên đúng MỘT công trình của cùng
khách hàng. Không tạo công trình mới — tên còn lại tạo ở trang Khách hàng → tab Công trình → «Tạo công trình».
Chạy lại bao nhiêu lần cũng được.
"""
from django.core.management.base import BaseCommand

from app.services import customer_sites as sites

LABEL = {'repair': 'Sửa chữa', 'construction': 'Hạng mục nhỏ', 'project': 'Dự án'}


class Command(BaseCommand):
    help = 'Gắn phiếu cũ vào công trình theo tên'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Ghi (mặc định chỉ chạy thử)')
        parser.add_argument('--create', action='store_true',
                            help='Tạo công trình khách hàng cho Hạng mục nhỏ / Dự án đã có khách hàng mà chưa khớp')

    def handle(self, *args, **options):
        result = sites.link_existing(apply=options['apply'], create=options['create'])
        for kind, row in result.items():
            self.stdout.write(
                f'{LABEL[kind]:<14} đã có công trình: {row["linked_before"]:>4} · '
                f'{"gắn" if options["apply"] else "sẽ gắn"}: {row["matched"]:>4} · '
                f'{"tạo công trình" if options["apply"] else "sẽ tạo công trình"}: {row["created"]:>4} · '
                f'còn lại: {row["left"]:>4}'
            )
        if not options['apply']:
            self.stdout.write(self.style.WARNING('Chạy thử — thêm --apply để ghi.'))
