"""
Warm (nạp trước) cache Redis cho trang "Kế hoạch bảo trì".

Mục tiêu: lần đầu người dùng vào trang trên VPS không phải chờ backend
recompute endpoint nặng `from_schedules` (~1.4MB) — cache đã sẵn nóng.

Command KHÔNG đổi logic nghiệp vụ: nó gọi lại đúng action `from_schedules`
và `from_schedules/dashboard-summary` qua APIRequestFactory nên cache được ghi
đúng key mà frontend đọc (key = md5 của full_path + version hiện tại).

Chạy định kỳ (ví dụ mỗi 4 phút) bằng worker trong docker-compose, hoặc cron:
    */4 * * * * cd /app && python manage.py warm_from_schedules
"""
import logging
from datetime import date

from django.core.management.base import BaseCommand, CommandError
from django.contrib.auth import get_user_model
from rest_framework.test import APIRequestFactory, force_authenticate

logger = logging.getLogger(__name__)
User = get_user_model()

# Phải khớp CHÍNH XÁC path frontend gọi (qua nginx: /api/... được giữ nguyên).
FROM_SCHEDULES_PATH = '/api/maintenance/plans/from_schedules/'
DASHBOARD_SUMMARY_PATH = '/api/maintenance/plans/from_schedules/dashboard-summary/'


class Command(BaseCommand):
    help = 'Nạp trước cache Redis cho endpoint đợt bảo trì (from_schedules) để lần vào trang đầu nhanh trên VPS.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--years',
            nargs='*',
            type=int,
            default=None,
            help='Danh sách năm vận hành cần warm. Mặc định: các năm có trong DB + năm hiện tại.',
        )
        parser.add_argument(
            '--no-all',
            action='store_true',
            help='Bỏ qua trường hợp không chọn năm (toàn bộ dữ liệu).',
        )
        parser.add_argument('--trigger', default='schedule')

    def _get_admin_user(self):
        user = User.objects.filter(role='admin', status='active').first()
        if user:
            return user
        user = User.objects.filter(is_superuser=True).first()
        if user:
            return user
        return User.objects.order_by('id').first()

    def _resolve_years(self, years_arg):
        if years_arg:
            return sorted({int(y) for y in years_arg})

        # Dùng ĐÚNG logic của endpoint operating-years (frontend lấy năm từ khoảng
        # [Ngày bắt đầu, Ngày kết thúc] của plan/schedule) để warm khớp năm mà
        # frontend thực sự gửi lên — không đụng cột operating_year (tương thích DB cũ).
        years = set()

        def add_range(y1, y2):
            if y1 is None and y2 is None:
                return
            start_y = y1 if y1 is not None else y2
            end_y = y2 if y2 is not None else y1
            if start_y is None:
                return
            if end_y is None:
                end_y = start_y
            if start_y > end_y:
                start_y, end_y = end_y, start_y
            # Chặn khoảng bất thường để không warm hàng trăm năm.
            if end_y - start_y > 20:
                end_y = start_y + 20
            for y in range(start_y, end_y + 1):
                years.add(y)

        try:
            from app.models import MaintenancePlan, MaintenanceSchedule

            for row in MaintenancePlan.objects.values('start_date', 'end_date'):
                y1 = row['start_date'].year if row.get('start_date') else None
                y2 = row['end_date'].year if row.get('end_date') else None
                add_range(y1, y2)

            try:
                for row in MaintenanceSchedule.objects.filter(
                    plan__isnull=True
                ).values('last_maintenance_date', 'next_maintenance_date'):
                    ld = row.get('last_maintenance_date')
                    nd = row.get('next_maintenance_date')
                    add_range(ld.year if ld else None, nd.year if nd else None)
            except Exception:
                logger.debug('[warm_from_schedules] bỏ qua schedules không plan', exc_info=True)
        except Exception:
            logger.debug('[warm_from_schedules] không đọc được năm vận hành từ DB', exc_info=True)

        years.add(date.today().year)
        return sorted(years)

    def _warm_one(self, view, factory, user, path, params, label):
        request = factory.get(path, params or {})
        force_authenticate(request, user=user)
        try:
            response = view(request)
            status = getattr(response, 'status_code', None)
            if status == 200:
                self.stdout.write(self.style.SUCCESS(f'  OK  {label}'))
                return True
            self.stdout.write(self.style.WARNING(f'  {status}  {label}'))
            return False
        except Exception as e:
            self.stdout.write(self.style.ERROR(f'  ERR {label}: {e}'))
            logger.warning('[warm_from_schedules] lỗi warm %s: %s', label, e, exc_info=True)
            return False

    def handle(self, *args, **options):
        from app.services.job_runs import record_job

        with record_job('plan_warm', options['trigger']) as run:
            ok, total = self._warm(options)
            run['detail'] = f'{ok}/{total} endpoint đã nạp cache'
            if total and not ok:
                raise CommandError('Không nạp được endpoint nào')

    def _warm(self, options):
        from app.views import MaintenancePlanViewSet

        user = self._get_admin_user()
        if not user:
            self.stdout.write(self.style.ERROR('Không tìm thấy user nào để warm cache — bỏ qua.'))
            return 0, 0

        years = self._resolve_years(options.get('years'))
        include_all = not options.get('no_all')

        factory = APIRequestFactory()
        from_schedules_view = MaintenancePlanViewSet.as_view({'get': 'from_schedules'})
        summary_view = MaintenancePlanViewSet.as_view({'get': 'from_schedules_dashboard_summary'})

        self.stdout.write('Warm cache Kế hoạch bảo trì — years=%s, include_all=%s' % (years, include_all))

        ok = 0
        total = 0

        combos = []
        if include_all:
            combos.append((None, 'all'))
        for y in years:
            combos.append((y, str(y)))

        for year, label in combos:
            params = {} if year is None else {'operating_year': year}
            # Warm from_schedules trước để dashboard-summary tận dụng lại cache (medium path).
            total += 1
            if self._warm_one(from_schedules_view, factory, user, FROM_SCHEDULES_PATH, params, f'from_schedules[{label}]'):
                ok += 1
            total += 1
            if self._warm_one(summary_view, factory, user, DASHBOARD_SUMMARY_PATH, params, f'dashboard-summary[{label}]'):
                ok += 1

        self.stdout.write(self.style.SUCCESS(f'Hoàn thành warm cache: {ok}/{total} thành công.'))
        return ok, total
