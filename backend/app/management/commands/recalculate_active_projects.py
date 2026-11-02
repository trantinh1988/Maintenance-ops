"""Tính lại tiến độ các dự án đang chạy mỗi ngày một lần.

Tiến độ kế hoạch (theo ngày hôm nay), SPI và trạng thái "Quá hạn" của công việc chỉ
được tính khi rollup chạy. Không có job này thì dự án không ai sửa sẽ đứng số cũ:
kế hoạch không trôi, công việc quá hạn vẫn ghi "Đang làm", Tổng quan báo sai.

Worker gọi mỗi phút; lệnh tự bỏ qua nếu hôm nay (giờ địa phương) đã chạy thành công.
"""
from django.core.management.base import BaseCommand
from django.utils import timezone

from app.models import JobRun, Project
from app.services.job_runs import record_job
from app.services.project_lifecycle import PROJECT_ACTIVE_STATUSES
from app.services.project_rollup import recalculate_project

JOB = 'project_recalc'


class Command(BaseCommand):
    help = 'Tính lại tiến độ (thực tế, kế hoạch, công việc quá hạn) cho dự án đang chạy — mỗi ngày một lần'

    def add_arguments(self, parser):
        parser.add_argument('--trigger', default=JobRun.TRIGGER_SCHEDULE)
        parser.add_argument('--force', action='store_true')

    def handle(self, *args, **options):
        manual = options['trigger'] == JobRun.TRIGGER_MANUAL or options['force']
        # Nửa đêm giờ địa phương — so sánh datetime, không dùng __date (MySQL thiếu bảng múi giờ)
        midnight = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
        if not manual and JobRun.objects.filter(
            job=JOB, status=JobRun.STATUS_OK, started_at__gte=midnight,
        ).exists():
            return

        with record_job(JOB, options['trigger']) as run:
            ids = list(
                Project.objects.filter(status__in=PROJECT_ACTIVE_STATUSES)
                .order_by('id')
                .values_list('id', flat=True)
            )
            failed = []
            for pid in ids:
                try:
                    recalculate_project(pid)
                except Exception as exc:  # một dự án lỗi không chặn các dự án khác
                    failed.append(f'#{pid}: {exc}')
            run['detail'] = f'{len(ids) - len(failed)}/{len(ids)} dự án đang chạy đã tính lại'
            if failed:
                run['detail'] += ' · lỗi ' + '; '.join(failed[:5])
                if len(failed) == len(ids):
                    raise RuntimeError(run['detail'])
            self.stdout.write(run['detail'])
