"""Trang Điều phối bảo trì: GET /api/maintenance-overview/dispatch/ và ?attention= của personnel/tasks."""
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import User

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'mo-dispatch-tests'}}


@override_settings(CACHES=LOCMEM)
class DispatchApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='mdp_admin', email='mdp_admin@test.com', password='x',
            full_name='MDP Admin', role=UserRole.ADMIN,
        )
        self.client.force_authenticate(user=self.admin)

    def test_dispatch_summary(self):
        res = self.client.get('/api/maintenance-overview/dispatch/', {'cache_ttl': 0})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        for key in ('today', 'tasks', 'need'):
            self.assertIn(key, res.data)

    def test_dispatch_requires_login(self):
        self.client.force_authenticate(user=None)
        res = self.client.get('/api/maintenance-overview/dispatch/')
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_task_attention_filters(self):
        for key in ('active', 'today', 'upcoming', 'late', 'no_staff'):
            res = self.client.get('/api/personnel/tasks/', {'work_type': 'maintenance', 'attention': key})
            self.assertEqual(res.status_code, status.HTTP_200_OK, key)


@override_settings(CACHES=LOCMEM)
class DispatchStepTests(TestCase):
    """4 bước Lên lịch → Có người làm → Đang làm → Hoàn thành (maintenance_dispatch, đầu file)."""

    def setUp(self):
        from datetime import timedelta

        from django.utils import timezone

        from app.models import Building, Organization, PersonnelTask, PersonnelTaskDailyStaffing, SystemType

        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='mds_admin', email='mds_admin@test.com', password='x',
            full_name='MDS Admin', role=UserRole.ADMIN,
        )
        self.client.force_authenticate(user=self.admin)
        worker = User.objects.create_user(
            username='mds_tech', email='mds_tech@test.com', password='x', full_name='MDS Tech',
            role=UserRole.TECHNICIAN, employee_code='MDS1',
        )
        org = Organization.objects.create(name='MDS Org', code='MDS-ORG')
        building = Building.objects.create(organization=org, name='MDS Tòa', code='MDS-B', building_type='building')
        system = SystemType.objects.create(name='MDS Cam', code='MDS-CAM')
        now = timezone.now()

        def task(start, status='in_progress', staff_day=None, end=None):
            t = PersonnelTask.objects.create(
                building=building, system_type=system, work_type='maintenance',
                execution_date=start, end_date=end, status=status, leader=worker,
            )
            if staff_day is not None:
                PersonnelTaskDailyStaffing.objects.create(
                    personnel_task=t, user=worker, work_date=staff_day.date(), shift='full',
                )
            return t

        future = now + timedelta(days=5)
        # Đã tới ngày nhưng lưới trống → vẫn Lên lịch (trước đây hiện «Đang làm»)
        self.scheduled = task(now - timedelta(days=1))
        self.staffed = task(future, staff_day=future)
        self.working = task(now, staff_day=now)
        self.done = task(now - timedelta(days=1), status='completed', end=now)

    def ids(self, attention):
        res = self.client.get('/api/personnel/tasks/', {
            'work_type': 'maintenance', 'attention': attention, 'page_size': 100,
        })
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        rows = res.data['results'] if isinstance(res.data, dict) else res.data
        return {r['id'] for r in rows}, {r['id']: r.get('has_staff') for r in rows}

    def test_step_filters_and_counts(self):
        self.assertEqual(self.ids('step_scheduled')[0], {self.scheduled.id})
        self.assertEqual(self.ids('step_staffed')[0], {self.staffed.id})
        self.assertEqual(self.ids('step_working')[0], {self.working.id})
        self.assertIn(self.done.id, self.ids('step_done')[0])

        res = self.client.get('/api/maintenance-overview/dispatch/', {'cache_ttl': 0})
        tasks = res.data['tasks']
        self.assertEqual(tasks['step_scheduled'], 1)
        self.assertEqual(tasks['step_staffed'], 1)
        self.assertEqual(tasks['step_working'], 1)
        self.assertEqual(tasks['step_done'], 1)
        # Cùng một công trình → mỗi thẻ có việc đếm 1 công trình
        buildings = res.data['task_buildings']
        self.assertEqual(
            (buildings['step_scheduled'], buildings['step_staffed'], buildings['step_working'], buildings['active']),
            (1, 1, 1, 1),
        )

    def test_list_returns_has_staff(self):
        _, staff = self.ids('active')
        self.assertIs(staff[self.scheduled.id], False)
        self.assertIs(staff[self.working.id], True)


class WorkStepRuleTests(TestCase):
    def test_work_step(self):
        from datetime import date

        from app.services.maintenance_overview import work_step

        today = date(2027, 1, 10)
        self.assertIsNone(work_step(False, True, today, today))
        self.assertEqual(work_step(True, False, date(2027, 1, 1), today), 'scheduled')
        self.assertEqual(work_step(True, True, date(2027, 1, 20), today), 'staffed')
        self.assertEqual(work_step(True, True, today, today), 'working')
