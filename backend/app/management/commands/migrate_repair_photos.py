"""Chép ảnh ở 6 cột cũ của phiếu Sửa chữa (before_image… / after_image…) sang WorkPhoto.

Mặc định chạy thử (chỉ đếm). `--apply` = chép rồi gỡ cột + file cũ. Chạy lại an toàn (bỏ ảnh trùng checksum).
"""
from django.core.management.base import BaseCommand
from django.db.models import Q

from app.models import Repair
from app.services.repair_photos import LEGACY_FIELDS, migrate_legacy


class Command(BaseCommand):
    help = 'Chuyển ảnh phiếu Sửa chữa đời cũ sang ảnh hiện trường (WorkPhoto).'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Ghi thật (mặc định chạy thử).')

    def handle(self, *args, apply=False, **options):
        has_image = Q()
        for field, _ in LEGACY_FIELDS:
            has_image |= (Q(**{f'{field}__isnull': False}) & ~Q(**{field: ''}))
        repairs = Repair.objects.filter(has_image).order_by('pk')
        total_repairs = total_photos = 0
        for repair in repairs.iterator():
            copied, failed = migrate_legacy(repair, apply=apply)
            if copied:
                total_repairs += 1
                total_photos += copied
            for err in failed:
                self.stderr.write(f'#{repair.pk} {err}')
        verb = 'Đã chuyển' if apply else 'Sẽ chuyển (chạy thử)'
        self.stdout.write(f'{verb} {total_photos} ảnh của {total_repairs} phiếu.')
