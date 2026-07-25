"""Tests for dashboard schedule-today slim payload."""
from datetime import date, datetime
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Organization,
    PersonnelTask,
    User,
    UserBuildingAssignment,
)
from app.services.dashboard_schedule_today import build_dashboard_schedule_today


class DashboardScheduleTodayTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org DS {suffix}', code=f'ORG-DS-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name=f'Building DS {suffix}',
            code=f'BLD-DS-{suffix}',
            building_type='building',
        )
        self.admin = User.objects.create_user(
            username=f'ds_admin_{suffix}',
            email=f'ds_admin_{suffix}@test.com',
            password='test',
            full_name='DS Admin',
            role=UserRole.ADMIN,
        )
        self.worker = User.objects.create_user(
            username=f'ds_worker_{suffix}',
            email=f'ds_worker_{suffix}@test.com',
            password='test',
            full_name='DS Worker',
            role=UserRole.TECHNICIAN,
        )
        self.day = date(2026, 7, 23)
        start = timezone.make_aware(datetime(2026, 7, 23, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 7, 23, 17, 0, 0))
        self.task = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            execution_date=start,
            end_date=end,
            description='Dashboard schedule test',
            status='active',
            leader=self.admin,
        )
        UserBuildingAssignment.objects.create(
            personnel_task=self.task,
            user=self.worker,
            building=self.building,
            role='',
        )

    def test_build_includes_maintenance_for_day(self):
        payload = build_dashboard_schedule_today(user=self.admin, day=self.day)
        self.assertEqual(payload['date'], '2026-07-23')
        self.assertGreaterEqual(payload['total'], 1)
        types = {item.get('work_type') for item in payload['items']}
        self.assertIn('maintenance', types)
        maint = next(i for i in payload['items'] if i['work_type'] == 'maintenance')
        self.assertTrue(any(u.get('user_id') == self.worker.id for u in maint['user_names']))

    def test_api_endpoint(self):
        client = APIClient()
        client.force_authenticate(user=self.admin)
        res = client.get('/api/dashboard/schedule-today/', {'date': '2026-07-23', 'cache_ttl': 0})
        self.assertEqual(res.status_code, 200)
        self.assertIn('items', res.data)
        self.assertIn('total', res.data)

    def test_construction_includes_shift_badge(self):
        start = timezone.make_aware(datetime(2026, 7, 23, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 7, 23, 17, 0, 0))
        work = ConstructionWork.objects.create(
            name='CW shift test',
            building_name=self.building.name,
            status='in_progress',
            start_date=start,
            end_date=end,
            employee_ids=[self.worker.id],
            leader=self.admin,
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=work,
            user=self.worker,
            work_date=self.day,
            shift='am',
        )

        payload = build_dashboard_schedule_today(user=self.admin, day=self.day)
        construction = next(
            (i for i in payload['items'] if i.get('work_type') == 'construction'),
            None,
        )
        self.assertIsNotNone(construction)
        worker_row = next(
            (u for u in construction['user_names'] if u.get('user_id') == self.worker.id),
            None,
        )
        self.assertIsNotNone(worker_row)
        self.assertEqual(worker_row.get('shift'), 'am')
