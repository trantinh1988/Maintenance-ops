"""Báo cáo tổng hợp cho lãnh đạo (services/work_report.py, GET /api/work-report/)."""
from datetime import datetime, time, timedelta
from decimal import Decimal
from unittest import mock

from dateutil.relativedelta import relativedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    ConstructionWorkProgress,
    Incident,
    Organization,
    Project,
    Repair,
    Role,
    SystemType,
    User,
    WorkPlanBaseline,
    WorkPlanSettings,
)

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'work-report-tests'}}


def _aware(day, hour=8):
    return timezone.make_aware(datetime.combine(day, time(hour, 0)))


@override_settings(CACHES=LOCMEM)
class WorkReportTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.now = timezone.now()
        self.today = timezone.localdate()
        self.first = self.today.replace(day=1)
        self.admin = User.objects.create_user(
            username='wr_admin', email='wr_admin@t.vn', password='x', full_name='WR Admin', role=UserRole.ADMIN,
        )
        self.lead = User.objects.create_user(
            username='wr_tech', email='wr_tech@t.vn', password=None, full_name='Kỹ thuật A',
            role=UserRole.TECHNICIAN, employee_code='WR01',
        )
        org = Organization.objects.create(name='Org WR', code='ORGWR')
        self.building = Building.objects.create(organization=org, name='CT Báo cáo', code='WR-B1',
                                                building_type='building')
        self.system = SystemType.objects.create(code='wr-cam', name='Camera WR')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def _get(self, **params):
        params.setdefault('from', self.first.isoformat())
        params.setdefault('to', self.today.isoformat())
        return self.client.get('/api/work-report/', params)

    # --- quyền / tham số --------------------------------------------------

    def test_requires_work_report_permission(self):
        role = Role.objects.create(code='wr_office', name='Văn phòng WR', permissions={
            'incidents': {'view': True, 'create': False, 'edit': False, 'delete': False},
        })
        office = User.objects.create_user(username='wr_off', email='wr_off@t.vn', password='x',
                                          full_name='VP', role='wr_office')
        self.assertTrue(role)
        client = APIClient()
        client.force_authenticate(user=office)
        self.assertEqual(client.get('/api/work-report/').status_code, 403)

    def test_default_roles(self):
        from app.services.role_permissions import apply_permission_defaults

        self.assertTrue(apply_permission_defaults('manager', {'dashboard': {'view': True}})['work_report']['view'])
        self.assertFalse(apply_permission_defaults('office', {'dashboard': {'view': True}})['work_report']['view'])

    def test_bad_range(self):
        res = self._get(**{'from': '2026-01-01', 'to': '2027-06-01'})
        self.assertEqual(res.status_code, 400)
        res = self._get(**{'from': 'abc'})
        self.assertEqual(res.status_code, 400)

    def test_kinds_filter(self):
        res = self._get(kinds='incident,construction')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['kinds'], ['incident', 'construction'])
        self.assertEqual(set(res.data['blocks']), {'incident', 'construction'})

    # --- Sự cố -------------------------------------------------------------

    def _incident(self, reported, status='open', resolved=None, **kw):
        inc = Incident.objects.create(building=self.building, system_type=self.system,
                                      title=f'SC-WR-{Incident.objects.count() + 1}', priority='medium',
                                      status=status, leader=self.lead, **kw)
        Incident.objects.filter(pk=inc.pk).update(reported_at=reported, resolved_at=resolved)
        return inc

    def test_incident_counts(self):
        start = _aware(self.first, 8)
        self._incident(start, status='resolved', resolved=start + timedelta(hours=2))   # đúng hạn
        self._incident(start, status='resolved', resolved=start + timedelta(hours=30))  # trễ (SLA 24 giờ)
        self._incident(self.now - timedelta(hours=30))                                    # đang mở, quá hạn
        self._incident(_aware(self.first - timedelta(days=40)))                           # ngoài kỳ, quá hạn
        block = self._get(kinds='incident').data['blocks']['incident']
        s = block['summary']
        self.assertEqual(s['received'], 3)
        self.assertEqual(s['done'], 2)
        self.assertEqual(s['on_time'], 1)
        self.assertEqual(s['on_time_rate'], 50)
        self.assertEqual(s['open'], 2)      # tồn đọng hiện tại, mọi thời điểm
        self.assertEqual(s['overdue'], 2)
        # Phạm vi = mới trong kỳ + tồn từ trước chưa xong (chủ app chốt 2026-12-10) → có cả sự cố 40 ngày trước
        self.assertEqual(len(block['rows']), 4)
        self.assertEqual(block['top_sites'][0]['name'], 'CT Báo cáo')
        # Tổng = Lên lịch + Đang làm + Đã xong + Quá hạn (Quá hạn tách riêng)
        st = s['status']
        self.assertEqual((st['total'], st['pending'], st['doing'], st['done'], st['overdue']), (4, 0, 0, 2, 2))
        self.assertEqual((st['carried'], st['new']), (1, 3))

    # --- Sửa chữa ----------------------------------------------------------

    def test_repair_counts_and_revenue_permission(self):
        Repair.objects.create(building_name='CT X', equipment_name='Đầu ghi', status='returned',
                              receive_date=_aware(self.first), expected_return_date=_aware(self.today, 17),
                              actual_return_date=_aware(self.first, 15), is_chargeable=True,
                              estimated_cost=Decimal('1000000'), actual_cost=Decimal('1200000'), leader=self.lead)
        Repair.objects.create(building_name='CT X', equipment_name='Camera', status='in_progress',
                              receive_date=_aware(self.first), expected_return_date=self.now - timedelta(days=2),
                              leader=self.lead)
        res = self._get(kinds='repair')
        block = res.data['blocks']['repair']
        self.assertEqual(block['summary']['received'], 2)
        self.assertEqual(block['summary']['done'], 1)
        self.assertEqual(block['summary']['on_time_rate'], 100)
        self.assertEqual(block['summary']['overdue'], 1)
        self.assertEqual(block['revenue']['total'], 1200000.0)
        self.assertTrue(any(a['kind'] == 'repair' for a in res.data['attention']))

        # Không có quyền Doanh thu → không có khối doanh thu, dòng không mang giá
        perms = {m: {'view': True} for m in ('work_report', 'repairs')}
        Role.objects.create(code='wr_norev', name='Không doanh thu', permissions=perms)
        user = User.objects.create_user(username='wr_nr', email='wr_nr@t.vn', password='x',
                                        full_name='NR', role='wr_norev')
        client = APIClient()
        client.force_authenticate(user=user)
        data = client.get('/api/work-report/', {'kinds': 'repair,incident'}).data
        self.assertIsNone(data['blocks']['repair']['revenue'])
        self.assertNotIn('actual_cost', data['blocks']['repair']['rows'][0])
        self.assertIsNone(data['blocks']['incident'])   # không có quyền Xem Sự cố

    # --- Hạng mục nhỏ ------------------------------------------------------

    def test_construction_steps_and_progress(self):
        behind = ConstructionWork.objects.create(
            name='HM chậm', building_name='CT HM', leader=self.lead, status='in_progress',
            start_date=_aware(self.today - timedelta(days=9)), end_date=_aware(self.today + timedelta(days=10), 17),
        )
        ConstructionWorkProgress.objects.create(work=behind, work_date=self.today, progress_before=0,
                                                progress_after=10)
        ConstructionWork.objects.create(
            name='HM chưa nhập', building_name='CT HM', leader=self.lead, status='in_progress',
            start_date=_aware(self.today), end_date=_aware(self.today + timedelta(days=3), 17),
        )
        ConstructionWork.objects.create(
            name='HM chờ', building_name='CT HM', leader=self.lead, status='pending',
            start_date=_aware(self.today + timedelta(days=1)), end_date=_aware(self.today + timedelta(days=2), 17),
        )
        res = self._get(kinds='construction', to=(self.today + timedelta(days=5)).isoformat())
        block = res.data['blocks']['construction']
        self.assertEqual([s['count'] for s in block['steps']], [1, 0, 2, 0])
        self.assertEqual(block['progress']['tracked'], 2)
        self.assertEqual(block['progress']['updated'], 1)
        self.assertEqual(block['progress']['not_updated'], 1)
        self.assertEqual(block['progress']['behind'], 1)
        row = next(r for r in block['rows'] if r['name'] == 'HM chậm')
        self.assertEqual(row['percent'], 10)
        self.assertGreater(row['planned'], 15)
        self.assertTrue(any(a['kind'] == 'construction' and a['id'] == behind.id for a in res.data['attention']))

    # --- Dự án -------------------------------------------------------------

    def test_project_rows(self):
        p = Project.objects.create(
            code='WR-DA1', name='Dự án báo cáo', status='in_progress', project_manager=self.lead,
            start_date=self.today - timedelta(days=30), planned_end_date=self.today - timedelta(days=2),
        )
        Project.objects.filter(pk=p.pk).update(overall_progress=40, planned_progress=100)
        Project.objects.create(code='WR-DA2', name='Dự án mới', status='planning',
                               start_date=self.today + timedelta(days=3),
                               planned_end_date=self.today + timedelta(days=30))
        res = self._get(kinds='project', to=(self.today + timedelta(days=5)).isoformat())
        block = res.data['blocks']['project']
        self.assertEqual(block['groups']['in_progress'], 1)
        self.assertEqual(block['groups']['planning'], 1)
        self.assertEqual(block['summary']['overdue'], 1)
        row = next(r for r in block['rows'] if r['code'] == 'WR-DA1')
        self.assertEqual(row['percent'], 40)
        self.assertEqual(row['timing'], 'Quá hạn')
        top = res.data['attention'][0]
        self.assertEqual((top['kind'], top['id']), ('project', p.id))

    # --- Bảo trì -----------------------------------------------------------

    def test_maintenance_period_from_batches(self):
        d0 = self.first
        batches = [
            {'id': 1, 'schedule_id': 1, 'building_id': self.building.id, 'building_name': 'CT Báo cáo',
             'system_type_id': self.system.id, 'system_type_name': 'Camera WR', 'so_thu_tu_dot': 1,
             'chu_ky_thang': 3, 'ngay_bat_dau': d0.isoformat(), 'trang_thai': 'done',
             'ngay_thuc_hien': d0.isoformat(), 'start_date_hd': d0.isoformat(),
             'end_date_hd': (d0 + timedelta(days=360)).isoformat()},
            {'id': 2, 'schedule_id': 2, 'building_id': self.building.id, 'building_name': 'CT Báo cáo',
             'system_type_id': self.system.id + 1000, 'system_type_name': 'Báo cháy', 'so_thu_tu_dot': 2,
             'chu_ky_thang': 3, 'ngay_bat_dau': d0.isoformat(), 'trang_thai': 'planned',
             'start_date_hd': (d0 - timedelta(days=95)).isoformat(),
             'end_date_hd': (d0 + timedelta(days=300)).isoformat()},
        ]
        with mock.patch('app.services.maintenance_overview.load_batches', return_value=batches):
            res = self._get(kinds='maintenance')
        block = res.data['blocks']['maintenance']
        # Theo công trình: một công trình, 2 đợt đã đến hạn (1 xong, 1 chưa làm) → Chờ thực hiện, 1/2
        self.assertEqual(block['summary']['unit'], 'công trình')
        self.assertEqual(block['summary']['received'], 1)
        self.assertEqual(block['summary']['done'], 0)
        late = d0 < self.today
        self.assertEqual(block['summary']['status']['pending'], 0 if late else 1)  # quá hạn tách riêng
        self.assertEqual(block['summary']['status']['doing'], 0)
        self.assertEqual(block['period']['total'], 2)
        self.assertEqual(block['period']['missing_report'], 1)
        self.assertEqual(len(block['rows']), 1)
        site = block['rows'][0]
        self.assertEqual((site['site'], site['progress'], site['status']), ('CT Báo cáo', '1/2', 'Quá hạn' if late else 'Lên lịch'))
        self.assertEqual(site['systems'], 'Camera WR, Báo cháy')
        self.assertEqual(len(block['round_rows']), 2)
        self.assertEqual(block['round_rows'][1]['status'], 'Chờ thực hiện')
        if d0 < self.today:
            self.assertEqual(block['summary']['overdue'], 1)
            self.assertEqual(block['summary']['status']['overdue'], 1)


    def test_maintenance_upcoming_rounds_do_not_decide_status(self):
        """Đợt chưa tới hạn = «Sắp tới», không làm công trình thành «Đang làm» (chủ app chốt 2026-12-10)."""
        d0 = self.first
        later = self.today + timedelta(days=10)
        other = Building.objects.create(organization=self.building.organization, name='CT Sắp tới',
                                        code='WR-B2', building_type='building')
        busy = Building.objects.create(organization=self.building.organization, name='CT Đang làm',
                                       code='WR-B3', building_type='building')

        def batch(i, building, name, dot, due, status, done=None):
            return {'id': i, 'schedule_id': i, 'building_id': building.id, 'building_name': name,
                    'system_type_id': self.system.id, 'system_type_name': 'Camera WR', 'so_thu_tu_dot': dot,
                    'chu_ky_thang': 1, 'ngay_bat_dau': due.isoformat(), 'trang_thai': status,
                    'ngay_thuc_hien': done.isoformat() if done else None,
                    'start_date_hd': (d0 - timedelta(days=60)).isoformat(),
                    'end_date_hd': (d0 + timedelta(days=360)).isoformat()}

        batches = [
            batch(1, self.building, 'CT Báo cáo', 3, d0, 'done', d0),  # xong đợt đến hạn
            batch(2, self.building, 'CT Báo cáo', 4, later, 'planned'),  # đợt sau chưa tới hạn
            batch(3, other, 'CT Sắp tới', 2, later, 'planned'),  # chỉ có đợt chưa tới hạn
            # đợt 1 xong tháng trước → hạn đợt 2 = d0, việc bắt đầu d0 = đúng hạn, đã tới ngày làm → Đang làm
            dict(batch(4, busy, 'CT Đang làm', 1, d0 - relativedelta(months=1), 'done', d0 - relativedelta(months=1)),
                 chu_ky_thang=1),
            dict(batch(4, busy, 'CT Đang làm', 2, d0, 'in_progress'), id=5),
        ]
        with mock.patch('app.services.maintenance_overview.load_batches', return_value=batches):
            res = self._get(kinds='maintenance', to=(later + timedelta(days=1)).isoformat())
        block = res.data['blocks']['maintenance']
        sites = {r['site']: r for r in block['rows']}
        self.assertEqual((sites['CT Báo cáo']['status'], sites['CT Báo cáo']['progress']), ('Đã xong', '1/1'))
        self.assertEqual(sites['CT Báo cáo']['upcoming'], 1)
        self.assertEqual(sites['CT Sắp tới']['bucket'], 'upcoming')
        self.assertEqual(sites['CT Đang làm']['status'], 'Đang làm')
        st = block['summary']['status']
        self.assertEqual((st['total'], st['done'], st['doing'], st['upcoming']), (2, 1, 1, 1))
        self.assertEqual(block['summary']['received'], 2)
        self.assertEqual(block['summary']['upcoming_sites'], 1)
        self.assertEqual((block['period']['due'], block['period']['upcoming']), (2, 2))

    def test_maintenance_scheduled_rounds(self):
        """Đợt đã xếp lịch trên Điều phối (chủ app chốt 2026-12-17, cùng luật tab Quá hạn của Kế hoạch).

        Việc chưa tới ngày, không trễ hạn = Lên lịch · việc đã tới ngày, đúng hạn = Đang làm · việc bắt đầu
        sau hạn (chưa / đã tới ngày) = Quá hạn «đã xếp lịch» · chưa có việc mà qua hạn = Quá hạn «chưa điều phối».
        """
        today = self.today
        month = relativedelta(months=1)
        org = self.building.organization

        def site(code):
            return Building.objects.create(organization=org, name=f'CT {code}', code=f'WR-S{code}',
                                           building_type='building')

        def pair(i, b, prev_start, status, start):
            """Đợt 1 xong ngày prev_start, đợt 2 (chu kỳ 1 tháng, hạn = prev_start + 1 tháng) có ngày đợt = start."""
            base = {'schedule_id': i, 'building_id': b.id, 'building_name': b.name, 'system_type_id': self.system.id,
                    'system_type_name': 'Camera WR', 'chu_ky_thang': 1,
                    'start_date_hd': (prev_start - month).isoformat(),
                    'end_date_hd': (today + timedelta(days=300)).isoformat()}
            return [dict(base, id=i * 10 + 1, so_thu_tu_dot=1, ngay_bat_dau=prev_start.isoformat(),
                         trang_thai='done', ngay_thuc_hien=prev_start.isoformat()),
                    dict(base, id=i * 10 + 2, so_thu_tu_dot=2, ngay_bat_dau=start.isoformat(),
                         trang_thai=status, ngay_thuc_hien=None)]

        a, b, c, d, e = site('A'), site('B'), site('C'), site('D'), site('E')
        batches = (
            # A: hạn sau 5 ngày, việc xếp sau 3 ngày → Lên lịch
            pair(1, a, today + timedelta(days=5) - month, 'in_progress', today + timedelta(days=3))
            # B: hạn 10 ngày trước, việc xếp sau 3 ngày → Quá hạn (đã xếp lịch)
            + pair(2, b, today - timedelta(days=10) - month, 'in_progress', today + timedelta(days=3))
            # C: hạn 10 ngày trước, việc bắt đầu 2 ngày trước → Quá hạn (đang làm, bắt đầu trễ)
            + pair(3, c, today - timedelta(days=10) - month, 'in_progress', today - timedelta(days=2))
            # D: hạn 10 ngày trước, việc bắt đầu 12 ngày trước (đúng hạn) → Đang làm
            + pair(4, d, today - timedelta(days=10) - month, 'in_progress', today - timedelta(days=12))
            # E: hạn 10 ngày trước, chưa có việc → Quá hạn (chưa điều phối)
            + pair(5, e, today - timedelta(days=10) - month, 'planned', today - timedelta(days=10))
        )
        to = (today + timedelta(days=10)).isoformat()
        frm = (today - timedelta(days=20)).isoformat()
        with mock.patch('app.services.maintenance_overview.load_batches', return_value=batches):
            block = self.client.get('/api/work-report/', {'from': frm, 'to': to, 'kinds': 'maintenance'}).data['blocks']['maintenance']
        sites = {r['site']: r for r in block['rows']}
        self.assertEqual(sites['CT A']['status'], 'Lên lịch')
        self.assertIn('xếp lịch', sites['CT A']['note'])
        self.assertEqual(sites['CT B']['status'], 'Quá hạn')
        self.assertEqual((sites['CT B']['late_scheduled'], sites['CT B']['late_unplanned']), (1, 0))
        self.assertEqual(sites['CT C']['status'], 'Quá hạn')
        self.assertEqual(sites['CT C']['late_scheduled'], 1)
        self.assertEqual(sites['CT D']['status'], 'Đang làm')
        self.assertEqual(sites['CT E']['status'], 'Quá hạn')
        self.assertEqual(sites['CT E']['late_unplanned'], 1)
        rounds = {(r['site'], r['dot']): r for r in block['round_rows']}
        self.assertEqual(rounds[('CT A', 2)]['state'], 'scheduled')
        self.assertEqual(rounds[('CT A', 2)]['due_date'], (today + timedelta(days=5)).isoformat())
        self.assertTrue(rounds[('CT B', 2)]['late_note'].startswith('đã xếp lịch'))
        self.assertTrue(rounds[('CT C', 2)]['late_note'].startswith('đang làm'))
        self.assertEqual(rounds[('CT E', 2)]['late_note'], 'chưa điều phối')
        st = block['summary']['status']
        self.assertEqual((st['pending'], st['doing'], st['overdue']), (1, 1, 3))
        s = block['summary']
        self.assertEqual((s['overdue_unplanned_sites'], s['overdue_scheduled_sites'], s['scheduled_sites']), (1, 2, 1))

    def test_maintenance_on_time_ignores_waived_only_sites(self):
        """Công trình chỉ có đợt đã duyệt bỏ / gộp không nằm trong mẫu số đúng hạn."""
        d0 = self.first
        other = Building.objects.create(organization=self.building.organization, name='CT Bỏ đợt',
                                        code='WR-B4', building_type='building')

        def batch(i, building, name, status, waived=False):
            return {'id': i, 'schedule_id': i, 'building_id': building.id, 'building_name': name,
                    'system_type_id': self.system.id, 'system_type_name': 'Camera WR', 'so_thu_tu_dot': 1,
                    'chu_ky_thang': 3, 'ngay_bat_dau': d0.isoformat(), 'trang_thai': status, 'waived': waived,
                    'ngay_thuc_hien': d0.isoformat() if status == 'done' else None,
                    'start_date_hd': d0.isoformat(), 'end_date_hd': (d0 + timedelta(days=360)).isoformat()}

        batches = [batch(1, self.building, 'CT Báo cáo', 'done'), batch(2, other, 'CT Bỏ đợt', 'planned', True)]
        with mock.patch('app.services.maintenance_overview.load_batches', return_value=batches):
            s = self._get(kinds='maintenance').data['blocks']['maintenance']['summary']
        self.assertEqual(s['done'], 2)
        self.assertEqual((s['on_time'], s['on_time_base'], s['on_time_rate']), (1, 1, 100))


@override_settings(CACHES=LOCMEM)
class WorkReportPhase2Tests(TestCase):
    """GĐ2: so kỳ trước, kế hoạch gốc, nhân lực, nhận xét tự động."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.today = timezone.localdate()
        self.d_from = self.today - timedelta(days=20)
        self.admin = User.objects.create_user(
            username='wr2_admin', email='wr2_admin@t.vn', password='x', full_name='WR2 Admin', role=UserRole.ADMIN,
        )
        self.lead = User.objects.create_user(
            username='wr2_lead', email='wr2_lead@t.vn', password=None, full_name='PT Hai',
            role=UserRole.TECHNICIAN, employee_code='WR21', status='active',
        )
        self.worker = User.objects.create_user(
            username='wr2_worker', email='wr2_worker@t.vn', password=None, full_name='Thợ Hai',
            role=UserRole.TECHNICIAN, employee_code='WR22', status='active',
        )
        org = Organization.objects.create(name='Org WR2', code='ORGWR2')
        self.building = Building.objects.create(organization=org, name='CT So sánh', code='WR2-B1',
                                                building_type='building')
        self.system = SystemType.objects.create(code='wr2-cam', name='Camera WR2')
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def _get(self, **params):
        params.setdefault('from', self.d_from.isoformat())
        params.setdefault('to', self.today.isoformat())
        return self.client.get('/api/work-report/', params)

    def test_previous_range(self):
        from datetime import date

        from app.services.work_report import previous_range

        self.assertEqual(previous_range(date(2026, 12, 1), date(2026, 12, 31)), (date(2026, 11, 1), date(2026, 11, 30)))
        self.assertEqual(previous_range(date(2026, 10, 1), date(2026, 12, 31)), (date(2026, 7, 1), date(2026, 9, 30)))
        self.assertEqual(previous_range(date(2026, 1, 1), date(2026, 12, 31)), (date(2025, 1, 1), date(2025, 12, 31)))
        self.assertEqual(previous_range(date(2026, 3, 1), date(2026, 3, 31)), (date(2026, 2, 1), date(2026, 2, 28)))
        self.assertEqual(previous_range(date(2026, 12, 7), date(2026, 12, 13)), (date(2026, 11, 30), date(2026, 12, 6)))
        # Kỳ đang chạy → kỳ trước cùng số ngày đã qua
        self.assertEqual(previous_range(date(2026, 12, 1), date(2026, 12, 31), date(2026, 12, 10)),
                         (date(2026, 11, 1), date(2026, 11, 10)))
        self.assertEqual(previous_range(date(2026, 3, 1), date(2026, 3, 31), date(2026, 3, 30)),
                         (date(2026, 2, 1), date(2026, 2, 28)))
        # Kỳ đã qua / hôm nay là ngày cuối → giữ nguyên
        self.assertEqual(previous_range(date(2026, 12, 1), date(2026, 12, 31), date(2026, 12, 31)),
                         (date(2026, 11, 1), date(2026, 11, 30)))

    def test_attention_groups_maintenance_and_keeps_other_kinds(self):
        from app.services.work_report import ATTENTION_LIMIT, _attention

        late = [{'kind': 'maintenance', 'id': i, 'building_id': i // 3 + 1, 'path': None, 'title': f'Đợt 1 · HT{i}',
                 'site': f'CT{i // 3}', 'reason': 'Bảo trì quá hạn 300 ngày', 'leader': '', 'severity': 1,
                 'late_days': 300 - i} for i in range(30)]
        inc = [{'kind': 'incident', 'id': 99, 'title': 'SC-1', 'site': 'X', 'reason': 'Quá hạn xử lý 5 giờ',
                'leader': '', 'severity': 1, 'late_days': 0.2}]
        items, totals = _attention({'maintenance': {'_late': late}, 'incident': {'_late': inc}})
        self.assertEqual(totals, {'maintenance': 10, 'incident': 1})
        self.assertLessEqual(len(items), ATTENTION_LIMIT)
        self.assertTrue(any(a['kind'] == 'incident' for a in items))
        first = next(a for a in items if a['kind'] == 'maintenance')
        self.assertEqual(first['count'], 3)
        self.assertEqual(first['path'], '/buildings/1/activity?kind=maintenance')

    def _incident(self, reported, status='resolved'):
        inc = Incident.objects.create(building=self.building, system_type=self.system, title=f'SC-WR2-{Incident.objects.count() + 1}',
                                      priority='medium', status=status, leader=self.lead)
        resolved = reported + timedelta(hours=1) if status == 'resolved' else None
        Incident.objects.filter(pk=inc.pk).update(reported_at=reported, resolved_at=resolved)
        return inc

    def test_compare_previous_and_insights(self):
        from app.services.work_report import previous_range

        p_from, _ = previous_range(self.d_from, self.today)
        self._incident(_aware(p_from))
        for _ in range(4):
            self._incident(_aware(self.d_from))
        self._incident(timezone.now() - timedelta(hours=40), status='open')   # đang quá hạn
        data = self._get(kinds='incident').data
        prev = data['previous']
        self.assertEqual(prev['from'], p_from.isoformat())
        self.assertEqual(prev['summary']['incident']['total'], 1)
        self.assertEqual(data['blocks']['incident']['summary']['status']['total'], 5)
        texts = [i['text'] for i in data['insights']]
        self.assertTrue(any('tăng 400% so với kỳ trước (1 → 5 việc)' in t for t in texts), texts)
        self.assertEqual(data['insights'][0]['tone'], 'bad')          # quá hạn lên đầu
        self.assertIsNone(self._get(kinds='incident', compare='0').data['previous'])

    def test_plan_block_from_baseline(self):
        WorkPlanSettings.objects.update_or_create(pk=1, defaults={'started_on': self.today - timedelta(days=60)})
        start = self.today - timedelta(days=10)
        cw = ConstructionWork.objects.create(
            name='HM trễ kế hoạch', building_name='CT So sánh', leader=self.lead, employee_ids=[],
            start_date=_aware(start), end_date=_aware(start + timedelta(days=2), 17), status='in_progress',
        )
        WorkPlanBaseline.objects.filter(source_type='construction', source_id=cw.id).delete()
        WorkPlanBaseline.objects.create(
            source_type='construction', source_id=cw.id, planned_start=_aware(start),
            planned_end=_aware(start + timedelta(days=2), 17), original_end=_aware(start + timedelta(days=2), 17),
        )
        plan = self._get(kinds='construction').data['plan']
        c = plan['by_kind']['construction']
        self.assertEqual((c['total'], c['overdue']), (1, 1))
        row = plan['rows'][0]
        self.assertEqual((row['id'], row['status'], row['reason']), (cw.id, 'Đang quá hạn', 'Chưa ghi lý do'))
        # Kỳ chưa tới hạn của việc → không tính
        early = self._get(kinds='construction', **{'from': (start - timedelta(days=30)).isoformat(),
                                                    'to': (start - timedelta(days=1)).isoformat()}).data['plan']
        self.assertEqual(early['by_kind']['construction']['total'], 0)

    def test_manpower_days_and_top_lead(self):
        start = self.today - timedelta(days=3)
        cw = ConstructionWork.objects.create(
            name='HM nhân lực', building_name='CT So sánh', leader=self.lead, employee_ids=[self.worker.id],
            start_date=_aware(start), end_date=_aware(self.today, 17), status='in_progress',
        )
        for i in range(3):
            ConstructionWorkDailyStaffing.objects.create(construction_work=cw, user=self.worker,
                                                         work_date=start + timedelta(days=i), shift='full')
        data = self._get(kinds='construction').data
        self.assertTrue(data['can_manpower'])
        mp = data['manpower']
        row = mp['by_kind'][0]
        self.assertEqual((row['kind'], row['people']), ('construction', 1))
        self.assertGreaterEqual(row['days'], 2)
        self.assertEqual(mp['top_leads'][0]['name'], 'PT Hai')
        self.assertEqual(mp['top_days'][0]['name'], 'Thợ Hai')

    def test_manpower_staff_matches_kpi_page_and_splits_teams(self):
        from app.services.staff_assignment_stats_service import StaffAssignmentStatsService as SAS

        User.objects.filter(pk=self.worker.pk).update(department='Đội ngoài')
        start = self.today - timedelta(days=3)
        cw = ConstructionWork.objects.create(
            name='HM đội ngoài', building_name='CT So sánh', leader=self.lead, employee_ids=[self.worker.id],
            start_date=_aware(start), end_date=_aware(self.today, 17), status='in_progress',
        )
        for i in range(3):
            ConstructionWorkDailyStaffing.objects.create(construction_work=cw, user=self.worker,
                                                         work_date=start + timedelta(days=i), shift='full')
        staff = self._get().data['manpower']['staff']
        self.assertEqual([p['name'] for p in staff['tech']], ['PT Hai'])
        self.assertEqual([p['name'] for p in staff['external']], ['Thợ Hai'])
        kpi = {e['user_id']: e for e in SAS.build_summary(date_from=self.d_from, date_to=self.today)['employees']}
        for p in staff['tech'] + staff['external']:
            e = kpi[p['user_id']]
            d = e['kpi_detail'] or {}
            self.assertEqual(
                (p['lead_jobs'], p['work_jobs'], p['worker_points'], p['lead_points'], p['score']),
                (e['lead_count'], e['worker_count'], d.get('worker_points'), d.get('lead_points'), e['kpi_score']))

    def test_manpower_needs_schedule_permission(self):
        Role.objects.create(code='wr2_boss', name='Lãnh đạo WR2', permissions={
            'work_report': {'view': True}, 'incidents': {'view': True},
        })
        boss = User.objects.create_user(username='wr2_boss', email='wr2_boss@t.vn', password='x',
                                        full_name='Sếp', role='wr2_boss')
        client = APIClient()
        client.force_authenticate(user=boss)
        data = client.get('/api/work-report/', {'kinds': 'incident'}).data
        self.assertFalse(data['can_manpower'])
        self.assertIsNone(data['manpower'])


@override_settings(CACHES=LOCMEM)
class WorkReportCacheTests(TestCase):
    """Báo cáo lưu tạm theo người + tham số; ?cache_ttl=0 (nút Làm mới) dựng lại; dữ liệu đổi = khóa mới."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.admin = User.objects.create_user(
            username='wr_cache', email='wr_cache@t.vn', password='x', full_name='WR Cache', role=UserRole.ADMIN,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_cached_until_refresh_or_data_change(self):
        from app.services import work_report
        from app.services.dashboard_schedule_cache import bump_dashboard_overview_cache_version

        real = work_report.build_work_report
        with mock.patch.object(work_report, 'build_work_report', side_effect=real) as built:
            params = {'kinds': 'incident'}
            self.assertEqual(self.client.get('/api/work-report/', params).status_code, 200)
            self.client.get('/api/work-report/', params)
            self.assertEqual(built.call_count, 1)
            self.client.get('/api/work-report/', {'kinds': 'repair'})
            self.assertEqual(built.call_count, 2)
            self.client.get('/api/work-report/', {**params, 'cache_ttl': 0})
            self.assertEqual(built.call_count, 3)
            bump_dashboard_overview_cache_version()
            self.client.get('/api/work-report/', params)
            self.assertEqual(built.call_count, 4)


@override_settings(CACHES=LOCMEM)
class WorkReportScopeTests(TestCase):
    """Phạm vi = mới + tồn từ trước; trạng thái tại cuối kỳ (chủ app chốt 2026-12-10)."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.admin = User.objects.create_user(
            username='wr_scope', email='wr_scope@t.vn', password='x', full_name='WR Scope', role=UserRole.ADMIN,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        # Kỳ = tháng trước trọn vẹn (đã qua) → trạng thái tính tại hết ngày cuối tháng đó
        first_this = timezone.localdate().replace(day=1)
        self.p_to = first_this - timedelta(days=1)
        self.p_from = self.p_to.replace(day=1)

    def _get(self, kinds):
        return self.client.get('/api/work-report/', {
            'from': self.p_from.isoformat(), 'to': self.p_to.isoformat(), 'kinds': kinds, 'compare': 0,
        }).data['blocks'][kinds]

    def test_project_accepted_after_period_counts_overdue_at_period_end(self):
        Project.objects.create(code='SC-1', name='Nghiệm thu trong kỳ, trễ', status='closed',
                               start_date=self.p_from - timedelta(days=60), planned_end_date=self.p_from + timedelta(days=5),
                               acceptance_date=self.p_from + timedelta(days=7))
        Project.objects.create(code='SC-2', name='Nghiệm thu sau kỳ', status='closed',
                               start_date=self.p_from - timedelta(days=60), planned_end_date=self.p_to - timedelta(days=1),
                               acceptance_date=self.p_to + timedelta(days=1))
        Project.objects.create(code='SC-3', name='Xong trước kỳ', status='closed',
                               start_date=self.p_from - timedelta(days=90), planned_end_date=self.p_from - timedelta(days=20),
                               acceptance_date=self.p_from - timedelta(days=10))
        Project.objects.create(code='SC-4', name='Bắt đầu sau kỳ', status='in_progress',
                               start_date=self.p_to + timedelta(days=3), planned_end_date=self.p_to + timedelta(days=90))
        Project.objects.create(code='SC-5', name='Lập kế hoạch đã trễ', status='planning',
                               start_date=self.p_from - timedelta(days=40), planned_end_date=self.p_from - timedelta(days=5))
        block = self._get('project')
        codes = sorted(r['code'] for r in block['rows'])
        self.assertEqual(codes, ['SC-1', 'SC-2', 'SC-5'])
        st = block['summary']['status']
        self.assertEqual((st['total'], st['pending'], st['doing'], st['done'], st['overdue']), (3, 0, 0, 1, 2))
        self.assertEqual(st['carried'], 3)
        row = next(r for r in block['rows'] if r['code'] == 'SC-2')
        self.assertEqual((row['bucket'], row['overdue'], row['timing']), ('doing', True, 'Quá hạn'))

    def test_construction_carried_backlog_and_end_state(self):
        def cw(name, status, start, end):
            return ConstructionWork.objects.create(
                name=name, building_name='CT', status=status,
                start_date=timezone.make_aware(datetime.combine(start, time(8))),
                end_date=timezone.make_aware(datetime.combine(end, time(17))))

        cw('Tồn chưa bắt đầu', 'pending', self.p_from - timedelta(days=20), self.p_from - timedelta(days=10))
        cw('Lên lịch trong kỳ', 'pending', self.p_to, self.p_to + timedelta(days=5))
        cw('Xong trước kỳ', 'completed', self.p_from - timedelta(days=20), self.p_from - timedelta(days=15))
        cw('Hủy', 'cancelled', self.p_from, self.p_from + timedelta(days=2))
        block = self._get('construction')
        st = block['summary']['status']
        self.assertEqual((st['total'], st['pending'], st['overdue'], st['carried']), (2, 1, 1, 1))


@override_settings(CACHES=LOCMEM)
class ProjectWorkDoneTests(TestCase):
    """Dự án «xong» theo ngày THI CÔNG XONG, không theo ngày nghiệm thu (chủ app chốt 2026-12-10)."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.admin = User.objects.create_user(
            username='wr_done', email='wr_done@t.vn', password='x', full_name='WR Done', role=UserRole.ADMIN,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_task_completed_date_stamped_at_100(self):
        from app.models import ProjectTask

        p = Project.objects.create(code='WD-0', name='DA', status='in_progress', start_date=timezone.localdate())
        t = ProjectTask.objects.create(project=p, name='CV', progress_percent=40)
        self.assertIsNone(t.completed_date)
        t.progress_percent = 100
        t.save()
        t.refresh_from_db()
        self.assertEqual(t.completed_date, timezone.localdate())
        t.progress_percent = 60
        t.save()
        t.refresh_from_db()
        self.assertIsNone(t.completed_date)

    def test_done_on_work_finish_not_acceptance(self):
        from app.models import ProjectTask
        from app.services.work_report import project_work_done_dates

        first_this = timezone.localdate().replace(day=1)
        p_to = first_this - timedelta(days=1)
        p_from = p_to.replace(day=1)
        p = Project.objects.create(code='WD-1', name='Thi công xong cuối kỳ', status='closed',
                                   start_date=p_from - timedelta(days=60), planned_end_date=p_to - timedelta(days=1),
                                   acceptance_date=p_to + timedelta(days=1))
        t = ProjectTask.objects.create(project=p, name='CV', progress_percent=100)
        ProjectTask.objects.filter(pk=t.pk).update(completed_date=p_to - timedelta(days=1))
        Project.objects.filter(pk=p.pk).update(overall_progress=100)
        p.refresh_from_db()
        self.assertEqual(project_work_done_dates([p]), {p.id: p_to - timedelta(days=1)})
        block = self.client.get('/api/work-report/', {
            'from': p_from.isoformat(), 'to': p_to.isoformat(), 'kinds': 'project', 'compare': 0,
        }).data['blocks']['project']
        st = block['summary']['status']
        self.assertEqual((st['done'], st['overdue']), (1, 0))
        self.assertEqual(block['summary']['on_time_rate'], 100)


@override_settings(CACHES=LOCMEM)
class RepairDurationTests(TestCase):
    """Thời gian sửa = trung vị trên phiếu có «Hoàn thành lúc» thật (chủ app hỏi 2026-12-10: «25,7 ngày» sai)."""

    def test_median_ignores_phieu_without_completion_time(self):
        from django.core.cache import cache

        cache.clear()
        admin = User.objects.create_user(username='wr_rd', email='wr_rd@t.vn', password='x', full_name='RD',
                                         role=UserRole.ADMIN)
        today = timezone.localdate()
        start = _aware(today - timedelta(days=1), 8)
        for hour in (8, 9, 20):  # xong hôm nay: 1 ngày, ~1,04 ngày, 1,5 ngày
            Repair.objects.create(building_name='CT', equipment_name='TB', status='completed', receive_date=start,
                                  actual_return_date=_aware(today, hour))
        old = Repair.objects.create(building_name='CT', equipment_name='TB cũ', status='completed',
                                    receive_date=start - timedelta(days=120))  # không nhập «Hoàn thành lúc»
        client = APIClient()
        client.force_authenticate(user=admin)
        block = client.get('/api/work-report/', {'from': today.isoformat(), 'to': today.isoformat(),
                                                 'kinds': 'repair', 'compare': 0}).data['blocks']['repair']
        self.assertEqual(block['duration_count'], 3)
        self.assertEqual(block['median_days'], 1.0)
        self.assertTrue(any(r['id'] == old.id for r in block['rows']))  # vẫn là phiếu xong trong kỳ
