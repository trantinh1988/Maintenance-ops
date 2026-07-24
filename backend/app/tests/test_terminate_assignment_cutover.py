"""Tests cutover phân công khi xác nhận nghỉ việc."""
from datetime import date, datetime, timedelta
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from app.models import (
    Building,
    Incident,
    IncidentAssignment,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Project,
    ProjectAssignment,
    SystemType,
    User,
    UserBuildingAssignment,
)
from app.services.terminate_assignment_cutover import (
    apply_termination_assignment_cutover,
    assert_users_assignable,
)


class TerminateAssignmentCutoverTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(
            name=f'Org Term {suffix}',
            code=f'ORG-TERM-{suffix}',
        )
        self.user = User.objects.create_user(
            username=f'tech_term_{suffix}',
            email=f'tech_term_{suffix}@test.com',
            password='test',
            full_name='NV Nghỉ',
            role='technician',
            status='active',
        )
        self.other = User.objects.create_user(
            username=f'tech_keep_{suffix}',
            email=f'tech_keep_{suffix}@test.com',
            password='test',
            full_name='NV Còn',
            role='technician',
            status='active',
        )
        self.building = Building.objects.create(
            organization=self.org,
            name=f'CT Test {suffix}',
            code=f'CT-TERM-{suffix}',
            building_type='building',
            status='active',
        )
        self.term_date = date(2026, 7, 15)

    def test_cutover_keeps_past_staffing_removes_future(self):
        task = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            execution_date=timezone.make_aware(datetime(2026, 7, 10, 8, 0)),
            end_date=timezone.make_aware(datetime(2026, 7, 20, 17, 0)),
            leader=self.other,
            status='active',
        )
        UserBuildingAssignment.objects.create(
            personnel_task=task,
            user=self.user,
            building=self.building,
            status='active',
        )
        past = PersonnelTaskDailyStaffing.objects.create(
            personnel_task=task,
            user=self.user,
            work_date=date(2026, 7, 12),
        )
        future = PersonnelTaskDailyStaffing.objects.create(
            personnel_task=task,
            user=self.user,
            work_date=date(2026, 7, 16),
        )

        apply_termination_assignment_cutover(self.user, self.term_date)

        self.assertTrue(
            PersonnelTaskDailyStaffing.objects.filter(pk=past.pk).exists(),
        )
        self.assertFalse(
            PersonnelTaskDailyStaffing.objects.filter(pk=future.pk).exists(),
        )
        # Task bắt đầu trước ngày nghỉ → giữ pool để hiển thị lịch sử
        self.assertTrue(
            UserBuildingAssignment.objects.filter(
                personnel_task=task, user=self.user,
            ).exists(),
        )

    def test_cutover_deactivates_project_assignment(self):
        project = Project.objects.create(
            organization=self.org,
            name='Dự án test',
            code=f'PRJ-TERM-{uuid4().hex[:6]}',
            status='active',
        )
        pa = ProjectAssignment.objects.create(
            project=project,
            user=self.user,
            role='technician',
            status='active',
            participation_from=date(2026, 1, 1),
        )

        apply_termination_assignment_cutover(self.user, self.term_date)
        pa.refresh_from_db()
        self.assertEqual(pa.status, 'inactive')
        self.assertEqual(pa.participation_to, self.term_date - timedelta(days=1))

    def test_cutover_completes_open_incident_assignment(self):
        system = SystemType.objects.create(name=f'Sys {uuid4().hex[:6]}', code=f'SY-{uuid4().hex[:6]}')
        incident = Incident.objects.create(
            title='SC test',
            building=self.building,
            system_type=system,
            status='in_progress',
            priority='medium',
        )
        ia = IncidentAssignment.objects.create(
            incident=incident,
            user=self.user,
            status='in_progress',
        )
        apply_termination_assignment_cutover(self.user, self.term_date)
        ia.refresh_from_db()
        self.assertEqual(ia.status, 'completed')
        self.assertIsNotNone(ia.completed_at)

    def test_assert_users_assignable_blocks_terminated(self):
        self.user.is_terminated = True
        self.user.termination_date = self.term_date
        self.user.save(update_fields=['is_terminated', 'termination_date'])

        with self.assertRaises(ValidationError):
            assert_users_assignable([self.user.id], on_date=self.term_date)

        # Cho phép gán trên ngày trước nghỉ (sửa lịch sử)
        assert_users_assignable([self.user.id], on_date=date(2026, 7, 10))
