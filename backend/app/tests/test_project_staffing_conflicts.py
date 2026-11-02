"""Trùng lịch nhân sự dự án và xóa thành viên còn lịch."""
from datetime import date, timedelta
from unittest.mock import patch

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Project,
    ProjectAssignment,
    ProjectTask,
    ProjectTaskDailyStaffing,
    User,
)
from app.services.project_staffing_conflicts import shifts_overlap


class ShiftOverlapTests(TestCase):
    def test_rules(self):
        self.assertTrue(shifts_overlap('full', 'am'))
        self.assertTrue(shifts_overlap('pm', 'pm'))
        self.assertFalse(shifts_overlap('am', 'pm'))


class StaffingConflictApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.today = date.today()
        self.day = self.today + timedelta(days=2)
        self.admin = User.objects.create_user(
            username='sc_admin', email='sc_admin@test.com', password='x',
            full_name='SC Admin', role=UserRole.ADMIN,
        )
        self.worker = User.objects.create_user(
            username='sc_worker', email='sc_worker@test.com', password='x',
            full_name='SC Worker', role=UserRole.TECHNICIAN, employee_code='SC01',
        )
        self.client.force_authenticate(user=self.admin)
        self.project = Project.objects.create(code='SC-P', name='SC', status='in_progress')
        self.task = ProjectTask.objects.create(
            project=self.project, name='Đổ bê tông',
            start_date=self.today, due_date=self.today + timedelta(days=10),
        )
        ProjectTaskDailyStaffing.objects.create(task=self.task, user=self.worker, work_date=self.day, shift='full')

    def test_conflict_with_construction_work(self):
        cw = ConstructionWork.objects.create(name='CW-SC', building_name='Tòa B', status='in_progress')
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=cw, user=self.worker, work_date=self.day, shift='am',
        )
        res = self.client.get(f'/api/projects/{self.project.id}/staffing-conflicts/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['users'], 1)
        conflict = res.data['conflicts'][0]
        self.assertEqual(conflict['task_id'], self.task.id)
        self.assertEqual(conflict['others'][0]['kind'], 'construction')

    def test_closed_work_and_other_half_day_ignored(self):
        cw = ConstructionWork.objects.create(name='CW-DONE', building_name='Tòa C', status='completed')
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=cw, user=self.worker, work_date=self.day, shift='full',
        )
        ProjectTaskDailyStaffing.objects.filter(task=self.task).update(shift='am')
        other = Project.objects.create(code='SC-O', name='Other', status='in_progress')
        other_task = ProjectTask.objects.create(project=other, name='Khác')
        ProjectTaskDailyStaffing.objects.create(task=other_task, user=self.worker, work_date=self.day, shift='pm')
        res = self.client.get(f'/api/projects/{self.project.id}/staffing-conflicts/')
        self.assertEqual(res.data['conflicts'], [])

    @patch('app.services.telegram_service.queue_staffing_delta')
    def test_delete_member_with_schedule(self, _queue):
        member = ProjectAssignment.objects.create(project=self.project, user=self.worker, role='technician')
        res = self.client.delete(f'/api/project-assignments/{member.id}/')
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(res.data['code'], 'has_future_schedule')
        self.assertTrue(ProjectAssignment.objects.filter(id=member.id).exists())

        res = self.client.delete(f'/api/project-assignments/{member.id}/?cut_schedule=1')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(ProjectAssignment.objects.filter(id=member.id).exists())
        self.assertFalse(ProjectTaskDailyStaffing.objects.filter(user=self.worker).exists())

    def test_delete_member_without_schedule(self):
        ProjectTaskDailyStaffing.objects.all().delete()
        member = ProjectAssignment.objects.create(project=self.project, user=self.worker, role='technician')
        res = self.client.delete(f'/api/project-assignments/{member.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
