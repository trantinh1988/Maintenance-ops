"""Slim list payload for PersonnelTask (no daily_staffing unless ?full=1)."""
from datetime import date, datetime
from unittest.mock import MagicMock
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import (
    Building,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    User,
    UserBuildingAssignment,
)
from app.serializers import PersonnelTaskListSerializer, PersonnelTaskSerializer
from app.views import PersonnelTaskViewSet


class PersonnelTaskListSerializerTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org PT {suffix}', code=f'ORG-PT-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name=f'Building PT {suffix}',
            code=f'BLD-PT-{suffix}',
            building_type='building',
        )
        self.user = User.objects.create_user(
            username=f'pt_admin_{suffix}',
            email=f'pt_admin_{suffix}@test.com',
            password='test',
            full_name='PT Admin',
            role=UserRole.ADMIN,
        )
        self.worker = User.objects.create_user(
            username=f'pt_worker_{suffix}',
            email=f'pt_worker_{suffix}@test.com',
            password='test',
            full_name='PT Worker',
            role=UserRole.TECHNICIAN,
        )
        start = timezone.make_aware(datetime(2026, 7, 1, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 7, 2, 17, 0, 0))
        self.task = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            execution_date=start,
            end_date=end,
            description='Slim list test',
            status='active',
            leader=self.user,
        )
        UserBuildingAssignment.objects.create(
            personnel_task=self.task,
            user=self.worker,
            building=self.building,
            role='',
        )
        PersonnelTaskDailyStaffing.objects.create(
            personnel_task=self.task,
            user=self.worker,
            work_date=date(2026, 7, 1),
        )

    def test_list_serializer_omits_daily_staffing(self):
        data = PersonnelTaskListSerializer(self.task).data
        self.assertNotIn('daily_staffing', data)
        self.assertTrue(any(a.get('user_id') == self.worker.id for a in data.get('assignments') or []))

    def test_detail_serializer_includes_daily_staffing(self):
        data = PersonnelTaskSerializer(self.task).data
        self.assertIn('daily_staffing', data)
        days = (data.get('daily_staffing') or {}).get('days') or []
        self.assertTrue(any((d.get('user_ids') or []) for d in days))

    def test_viewset_picks_list_vs_full_serializer(self):
        view = PersonnelTaskViewSet()
        view.action = 'list'

        slim_request = MagicMock()
        slim_request.query_params = {}
        view.request = slim_request
        self.assertIs(view.get_serializer_class(), PersonnelTaskListSerializer)

        full_request = MagicMock()
        full_request.query_params = {'full': '1'}
        view.request = full_request
        self.assertIs(view.get_serializer_class(), PersonnelTaskSerializer)

        view.action = 'retrieve'
        view.request = slim_request
        self.assertIs(view.get_serializer_class(), PersonnelTaskSerializer)

    def test_building_ids_limits_list_queryset(self):
        other = Building.objects.create(
            organization=self.org,
            name=f'Other PT {self.building.id}',
            code=f'BLD-PT-O-{self.building.id}',
            building_type='building',
        )
        other_task = PersonnelTask.objects.create(
            building=other,
            work_type='maintenance',
            execution_date=self.task.execution_date,
            end_date=self.task.end_date,
            description='Other building',
            status='completed',
            leader=self.user,
        )
        view = PersonnelTaskViewSet()
        view.action = 'list'
        request = MagicMock()
        request.query_params = {'building_ids': str(self.building.id)}
        view.request = request
        ids = set(view.get_queryset().values_list('id', flat=True))
        self.assertIn(self.task.id, ids)
        self.assertNotIn(other_task.id, ids)

    def test_check_duplicate_helper_finds_existing_task(self):
        from app.models import SystemType

        st = SystemType.objects.create(name=f'ST-{self.task.id}', code=f'st-{self.task.id}')
        self.task.system_type = st
        self.task.so_thu_tu_dot = 2
        self.task.status = 'active'
        self.task.save(update_fields=['system_type', 'so_thu_tu_dot', 'status'])

        view = PersonnelTaskViewSet()
        found = view._find_duplicate_maintenance_task(
            self.building.id, st.id, 2, exclude_id=None,
        )
        self.assertIsNotNone(found)
        self.assertEqual(found.id, self.task.id)

        missing = view._find_duplicate_maintenance_task(
            self.building.id, st.id, 99, exclude_id=None,
        )
        self.assertIsNone(missing)

        excluded = view._find_duplicate_maintenance_task(
            self.building.id, st.id, 2, exclude_id=self.task.id,
        )
        self.assertIsNone(excluded)
