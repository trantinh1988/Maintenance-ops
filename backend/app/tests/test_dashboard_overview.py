"""Dashboard trang chủ: GET /api/dashboard/overview/ (services/dashboard_overview.py) —
khối theo quyền, số khớp `kpi-summary` / `?attention=` của module nguồn, gợi ý cần xử lý."""
from datetime import timedelta
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Building, Incident, Organization, Repair, SystemType, User

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'dash-overview-tests'}}
BLOCKS = ('maintenance', 'incidents', 'repairs', 'projects', 'construction', 'hr')
NO_BATCHES = mock.patch('app.services.maintenance_overview.load_batches', return_value=[])


@override_settings(CACHES=LOCMEM)
class DashboardOverviewTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.now = timezone.now()
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='dash_admin', email='dash_admin@test.com', password='x', full_name='Dash Admin',
            role=UserRole.ADMIN,
        )
        self.leader = User.objects.create_user(
            username='dash_tech', email='dash_tech@test.com', password='x', full_name='Dash Tech',
            role=UserRole.TECHNICIAN, employee_code='DSH01',
        )
        self.client.force_authenticate(user=self.admin)
        org = Organization.objects.create(name='Org Dash', code='ORGDASH')
        self.building = Building.objects.create(organization=org, name='CT Dash', code='DASH-B1', building_type='building')
        self.system = SystemType.objects.create(code='dash-pccc', name='PCCC Dash')

    def _incident(self, hours_ago, leader=True, status='open'):
        inc = Incident.objects.create(
            building=self.building, system_type=self.system, title=f'SC-{Incident.objects.count() + 1}',
            priority='medium', status=status, leader=self.leader if leader else None,
        )
        Incident.objects.filter(pk=inc.pk).update(reported_at=self.now - timedelta(hours=hours_ago))
        return inc

    def _get(self, **params):
        with NO_BATCHES:
            return self.client.get('/api/dashboard/overview/', params)

    def test_admin_sees_every_block(self):
        res = self._get()
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['errors'], [])
        for block in BLOCKS:
            self.assertTrue(res.data['can_view'][block], block)
            self.assertIsNotNone(res.data[block], block)

    def test_counts_match_module_kpi(self):
        overdue = self._incident(30)                 # Trung bình 24 giờ → quá hạn
        self._incident(1, leader=False)              # mới, chưa phân công
        self._incident(80, status='resolved')        # đã xong không tính
        Repair.objects.create(
            building_name='CT Dash', equipment_name='Bơm', status='received',
            receive_date=self.now - timedelta(days=3), expected_return_date=self.now - timedelta(days=1),
            leader=self.leader,
        )
        res = self._get()
        inc = res.data['incidents']
        kpi = self.client.get('/api/incidents/kpi-summary/').data['attention']
        self.assertEqual(inc['attention'], kpi)
        self.assertEqual(inc['attention']['open'], 2)
        # Quá hạn lên đầu danh sách đang mở
        self.assertEqual(inc['open_list'][0]['id'], overdue.id)
        self.assertTrue(inc['open_list'][0]['overdue'])
        self.assertEqual(
            res.data['repairs']['attention'],
            self.client.get('/api/repairs/kpi-summary/').data['attention'],
        )
        self.assertTrue(res.data['repairs']['open_list'][0]['overdue'])

    def test_company_leave_list_matches_count(self):
        from app.models import Timesheet

        today = timezone.localdate()
        office = User.objects.create_user(
            username='dash_office', email='dash_office@test.com', password='x', full_name='Kế Toán A',
            role=UserRole.TECHNICIAN, employee_code='DSHO1', department='Kế toán',
        )
        tech = User.objects.create_user(
            username='dash_kt', email='dash_kt@test.com', password='x', full_name='Kỹ Thuật B',
            role=UserRole.TECHNICIAN, employee_code='DSHK1', department='Kỹ thuật',
        )
        Timesheet.objects.create(employee=office, year=today.year, month=today.month, day=today.day, status='LEAVE')
        Timesheet.objects.create(employee=tech, year=today.year, month=today.month, day=today.day, status='MORNING')
        hr = self._get().data['hr']
        att = hr['attendance']
        self.assertEqual(len(hr['leave_list']), att['leave'] + att['leave_morning'] + att['leave_afternoon'])
        by_name = {r['full_name']: r for r in hr['leave_list']}
        self.assertEqual(by_name['Kế Toán A']['leave_type'], 'FULL_DAY')
        self.assertEqual(by_name['Kế Toán A']['department'], 'Kế toán')
        self.assertEqual(by_name['Kỹ Thuật B']['leave_type'], 'MORNING')

    def test_external_team_on_site(self):
        from app.models import PersonnelTask, PersonnelTaskDailyStaffing

        crew = User.objects.create_user(
            username='dash_ext', email='dash_ext@test.com', password='x', full_name='Đội Ngoài A',
            role=UserRole.TECHNICIAN, employee_code='DSHX1', department='Đội ngoài',
        )
        User.objects.create_user(
            username='dash_ext2', email='dash_ext2@test.com', password='x', full_name='Đội Ngoài B',
            role=UserRole.TECHNICIAN, employee_code='DSHX2', department='Đội ngoài',
        )
        start = timezone.localtime(self.now).replace(hour=8, minute=0, second=0, microsecond=0)
        task = PersonnelTask.objects.create(
            building=self.building, work_type='maintenance', execution_date=start,
            end_date=start + timedelta(hours=9), status='active', leader=self.leader,
        )
        PersonnelTaskDailyStaffing.objects.create(
            personnel_task=task, user=crew, work_date=timezone.localdate(), shift='full',
        )
        ext = self._get().data['hr']['doi_ngoai']
        self.assertEqual(ext['total'], 2)
        if not ext['after_hours']:
            self.assertEqual(ext['on_site'], 1)
            self.assertEqual(ext['idle'], 1)
            self.assertEqual(ext['on_site_list'][0]['building'], 'CT Dash')
            self.assertEqual(ext['on_site_list'][0]['count'], 1)

    def test_cache_hit_until_data_changes(self):
        self._get()
        # Ghi thẳng DB không qua signal → cache vẫn trả bản cũ (TTL chống tải lặp)
        Incident.objects.bulk_create([Incident(
            building=self.building, system_type=self.system, title='SC-bulk', priority='medium',
            status='open', leader=self.leader,
        )])
        self.assertEqual(self._get().data['incidents']['attention']['open'], 0)
        # Nút Làm mới bỏ qua cache
        self.assertEqual(self._get(cache_ttl=0).data['incidents']['attention']['open'], 1)

    def test_cache_invalidated_when_data_changes(self):
        self.assertEqual(self._get().data['incidents']['attention']['open'], 0)
        with self.captureOnCommitCallbacks(execute=True):
            self._incident(30)
        self.assertEqual(self._get().data['incidents']['attention']['open'], 1)
        with self.captureOnCommitCallbacks(execute=True):
            Repair.objects.create(
                building_name='CT Dash', equipment_name='Quạt', status='received',
                receive_date=self.now, leader=self.leader,
            )
        self.assertEqual(self._get().data['repairs']['attention']['open'], 1)

    def test_staffing_save_marks_dashboard_changed(self):
        from app.models import PersonnelTask
        from app.services.dashboard_schedule_cache import dashboard_overview_cache_version
        from app.services.personnel_task_daily_staffing import bulk_set_task_daily_staffing

        start = timezone.localtime(self.now).replace(hour=8, minute=0, second=0, microsecond=0)
        task = PersonnelTask.objects.create(
            building=self.building, work_type='maintenance', execution_date=start,
            end_date=start + timedelta(hours=9), status='active', leader=self.leader,
        )
        before = dashboard_overview_cache_version()
        with self.captureOnCommitCallbacks(execute=True):
            bulk_set_task_daily_staffing(task, days=[{
                'work_date': timezone.localdate().isoformat(),
                'assignments': [{'user_id': self.leader.id, 'shift': 'full'}],
            }])
        self.assertGreater(dashboard_overview_cache_version(), before)

    def test_block_error_does_not_break_page(self):
        with mock.patch('app.services.dashboard_overview._hr_block', side_effect=RuntimeError('boom')):
            res = self._get(cache_ttl=0)
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.data['hr'])
        self.assertEqual(res.data['errors'], ['hr'])
        self.assertIsNotNone(res.data['incidents'])

    def test_blocks_follow_permissions(self):
        keeper = User.objects.create_user(
            username='dash_keeper', email='dash_keeper@test.com', password='x', role='warehouse_keeper',
        )
        self.client.force_authenticate(user=keeper)
        res = self._get()
        self.assertEqual(res.status_code, 200)
        self.assertNotIn('warehouse', res.data)  # Dashboard không còn khối Vật tư
        for block in BLOCKS:
            self.assertEqual(res.data[block] is not None, res.data['can_view'][block], block)
