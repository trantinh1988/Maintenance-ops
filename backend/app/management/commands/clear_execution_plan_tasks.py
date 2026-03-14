"""
Xóa tất cả PersonnelTask được tạo từ trang "Kế hoạch thực hiện" (from_execution_plan=True).
Dữ liệu này không hiển thị trên "Lịch công tác"; xóa để dọn sạch bản ghi đồng bộ cũ.

Usage: python manage.py clear_execution_plan_tasks
       python manage.py clear_execution_plan_tasks --dry-run  # Chỉ in số lượng, không xóa
"""
from django.core.management.base import BaseCommand
from app.models import PersonnelTask


class Command(BaseCommand):
    help = 'Xóa tất cả công việc được tạo từ trang Kế hoạch thực hiện (from_execution_plan=True)'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Chỉ hiển thị số bản ghi sẽ xóa, không thực hiện xóa',
        )

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        if not hasattr(PersonnelTask, 'from_execution_plan'):
            self.stdout.write(
                self.style.ERROR('Model PersonnelTask chưa có trường from_execution_plan. Chạy migration: python manage.py migrate app 0051_personneltask_from_execution_plan')
            )
            return
        qs = PersonnelTask.objects.filter(from_execution_plan=True)
        count = qs.count()
        if count == 0:
            self.stdout.write(self.style.SUCCESS('Không có bản ghi nào được tạo từ Kế hoạch thực hiện.'))
            return
        if dry_run:
            self.stdout.write(self.style.WARNING(f'[Dry-run] Sẽ xóa {count} bản ghi PersonnelTask (from_execution_plan=True). Chạy không có --dry-run để xóa thật.'))
            return
        deleted, _ = qs.delete()
        self.stdout.write(self.style.SUCCESS(f'Đã xóa {deleted} bản ghi (công việc tạo từ Kế hoạch thực hiện).'))
