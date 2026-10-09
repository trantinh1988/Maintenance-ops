"""
Bổ sung PersonnelTaskDailyStaffing cho đợt bảo trì còn nhân sự
nhưng chưa có lịch ngày công (tạo trước khi có bảng phân công theo ngày).

Chỉ seed khi task CHƯA có bất kỳ dòng daily staffing nào.
Ca mỗi ngày suy từ giờ bắt đầu/kết thúc, cùng quy tắc với form phân công.
"""
from django.core.management.base import BaseCommand

from app.models import PersonnelTask, PersonnelTaskDailyStaffing, UserBuildingAssignment
from app.services.personnel_task_daily_staffing import sync_task_personnel_pool


def _pool_ids(task: PersonnelTask) -> list[int]:
    return sorted(set(
        UserBuildingAssignment.objects.filter(personnel_task_id=task.id)
        .values_list('user_id', flat=True)
    ))


class Command(BaseCommand):
    help = 'Restore missing maintenance daily staffing from the assigned personnel pool'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Chỉ liệt kê, không ghi DB',
        )
        parser.add_argument(
            '--include-cancelled',
            action='store_true',
            help='Gồm cả công việc đã hủy',
        )
        parser.add_argument(
            '--quiet',
            action='store_true',
            help='Chỉ in tổng kết, không liệt kê từng đợt',
        )

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        quiet = options['quiet']
        qs = PersonnelTask.objects.filter(
            work_type='maintenance',
            from_execution_plan=False,
        ).select_related('building', 'system_type')
        if not options['include_cancelled']:
            qs = qs.exclude(status='cancelled')

        restored = 0
        skipped_has_daily = 0
        skipped_no_pool = 0
        skipped_no_dates = 0
        failed = 0

        for task in qs.iterator():
            if PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task.id).exists():
                skipped_has_daily += 1
                continue
            pool = _pool_ids(task)
            if not pool:
                skipped_no_pool += 1
                continue
            if not task.execution_date:
                skipped_no_dates += 1
                continue

            building = task.building.name if task.building_id else '-'
            system = task.system_type.name if task.system_type_id else '-'
            label = (
                f'Task#{task.id} {building} / {system} / Đợt {task.so_thu_tu_dot} '
                f'pool={pool} {task.execution_date}~{task.end_date}'
            )
            if not quiet:
                self.stdout.write(label)
            if dry_run:
                restored += 1
                continue

            try:
                sync_task_personnel_pool(task, pool, auto_seed_daily=True)
            except Exception as exc:
                failed += 1
                self.stderr.write(f'FAILED {label}: {exc}')
                continue
            restored += 1

        self.stdout.write(self.style.SUCCESS(
            f'done restored={restored} skipped_has_daily={skipped_has_daily} '
            f'skipped_no_pool={skipped_no_pool} skipped_no_dates={skipped_no_dates} '
            f'failed={failed} dry_run={dry_run}'
        ))
