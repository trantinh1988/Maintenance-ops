"""
Tạo MaintenanceSchedule còn thiếu từ BuildingSystemType.

Ví dụ (dry-run):
  python manage.py sync_missing_maintenance_schedules --category-name "Siêu thị coopmart" --system-code pccc

Áp dụng:
  python manage.py sync_missing_maintenance_schedules --category-name "Siêu thị coopmart" --system-code pccc --apply
"""
from django.core.management.base import BaseCommand

from app.maintenance_sync import find_category_by_name, sync_missing_schedules_from_building_systems


class Command(BaseCommand):
    help = 'Tạo MaintenanceSchedule thiếu từ hệ thống đã gán trên công trình (BuildingSystemType).'

    def add_arguments(self, parser):
        parser.add_argument(
            '--apply',
            action='store_true',
            help='Ghi DB. Mặc định chỉ dry-run.',
        )
        parser.add_argument('--category-id', type=int, help='Lọc theo id danh mục')
        parser.add_argument('--category-name', type=str, help='Lọc theo tên danh mục (gần đúng)')
        parser.add_argument('--system-type-id', type=int, help='Lọc theo id hệ thống')
        parser.add_argument('--system-code', type=str, help='Lọc theo mã hệ (vd: pccc)')

    def handle(self, *args, **options):
        apply_changes = bool(options.get('apply'))
        category_id = options.get('category_id')
        category_name = options.get('category_name')
        system_type_id = options.get('system_type_id')
        system_type_code = options.get('system_code')

        if category_name and not category_id:
            cat = find_category_by_name(category_name)
            if not cat:
                self.stderr.write(self.style.ERROR(f'Không tìm thấy danh mục: {category_name!r}'))
                return
            category_id = cat.id
            self.stdout.write(f'Danh mục: {cat.name} (id={cat.id})')

        self.stdout.write(self.style.NOTICE(f'Mode: {"APPLY" if apply_changes else "DRY-RUN"}'))

        result = sync_missing_schedules_from_building_systems(
            category_id=category_id,
            system_type_id=system_type_id,
            system_type_code=system_type_code,
            dry_run=not apply_changes,
        )

        self.stdout.write(
            f"Scanned links: {result['scanned']}, "
            f"missing schedules: {result['missing']}, "
            f"created: {result.get('created', 0)}"
        )
        for row in result.get('preview') or []:
            self.stdout.write(
                f"  - {row['building_name']} / {row['system_type_name']} "
                f"(building_id={row['building_id']}, system_type_id={row['system_type_id']})"
            )
        extra = result['missing'] - len(result.get('preview') or [])
        if extra > 0:
            self.stdout.write(f'  ... và {extra} cặp khác')

        if not apply_changes and result['missing'] > 0:
            self.stdout.write(self.style.WARNING('Chạy lại với --apply để tạo bản ghi.'))
