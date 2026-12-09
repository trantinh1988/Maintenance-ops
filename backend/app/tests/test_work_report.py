"""Báo cáo tổng hợp cho lãnh đạo (services/work_report.py, GET /api/work-report/)."""
from datetime import datetime, time, timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkProgress,
    Incident,
    Organization,
    Project,
    Repair,
    Role,
    SystemType,
    User,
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
        self.assertEqual(len(block['rows']), 3)
        self.assertEqual(block['top_sites'][0]['name'], 'CT Báo cáo')
        # Bảng Tóm tắt: trạng thái của việc trong kỳ, tên giống trang
        st = s['status']
        self.assertEqual((st['total'], st['pending'], st['doing'], st['done'], st['overdue']), (3, 1, 0, 2, 1))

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
        # Theo công trình: một công trình, 2 đợt (1 xong, 1 chưa làm) → Đang làm, 1/2
        self.assertEqual(block['summary']['unit'], 'công trình')
        self.assertEqual(block['summary']['received'], 1)
        self.assertEqual(block['summary']['done'], 0)
        self.assertEqual(block['summary']['status']['doing'], 1)
        self.assertEqual(block['period']['total'], 2)
        self.assertEqual(block['period']['missing_report'], 1)
        self.assertEqual(len(block['rows']), 1)
        site = block['rows'][0]
        self.assertEqual((site['site'], site['progress'], site['status']), ('CT Báo cáo', '1/2', 'Đang làm'))
        self.assertEqual(site['systems'], 'Camera WR, Báo cháy')
        self.assertEqual(len(block['round_rows']), 2)
        self.assertEqual(block['round_rows'][1]['status'], 'Chờ thực hiện')
        if d0 < self.today:
            self.assertEqual(block['summary']['overdue'], 1)
            self.assertEqual(block['summary']['status']['overdue'], 1)
