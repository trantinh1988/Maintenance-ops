"""
Khôi phục ConstructionWorkDailyStaffing cho hạng mục còn pool NV
nhưng mất / chưa có phân công theo ngày (sau khi FE seed ô trống khiến lưu days=[]).

Chỉ seed khi work CHƯA có bất kỳ dòng daily staffing nào.
"""
from django.core.management.base import BaseCommand

from app.models import ConstructionWork, ConstructionWorkAssignment, ConstructionWorkDailyStaffing
from app.services.construction_work_daily_staffing import sync_work_personnel_pool


def _pool_ids(work: ConstructionWork) -> list[int]:
    ids: list[int] = []
    raw = work.employee_ids or []
    if isinstance(raw, list):
        for item in raw:
            try:
                if isinstance(item, dict):
                    ids.append(int(item.get('id')))
                else:
                    ids.append(int(item))
            except (TypeError, ValueError):
                continue
    if work.employee_id and work.employee_id not in ids:
        ids.append(work.employee_id)
    for uid in ConstructionWorkAssignment.objects.filter(
        construction_work_id=work.id,
    ).values_list('user_id', flat=True):
        if uid not in ids:
            ids.append(uid)
    return sorted(set(ids))


class Command(BaseCommand):
    help = 'Restore missing ConstructionWork daily staffing from employee pool'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Chỉ liệt kê, không ghi DB',
        )
        parser.add_argument(
            '--include-cancelled',
            action='store_true',
            help='Gồm cả phiếu đã hủy',
        )

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        qs = ConstructionWork.objects.all()
        if not options['include_cancelled']:
            qs = qs.exclude(status='cancelled')

        restored = 0
        skipped_has_daily = 0
        skipped_no_pool = 0

        for work in qs.iterator():
            if ConstructionWorkDailyStaffing.objects.filter(construction_work_id=work.id).exists():
                skipped_has_daily += 1
                continue
            pool = _pool_ids(work)
            if not pool:
                skipped_no_pool += 1
                continue

            label = f'CW#{work.id} pool={pool} dates={work.start_date}~{work.end_date}'
            self.stdout.write(label)
            if dry_run:
                restored += 1
                continue

            sync_work_personnel_pool(work, pool, auto_seed_daily=True)
            restored += 1

        self.stdout.write(self.style.SUCCESS(
            f'done restored={restored} skipped_has_daily={skipped_has_daily} '
            f'skipped_no_pool={skipped_no_pool} dry_run={dry_run}'
        ))
