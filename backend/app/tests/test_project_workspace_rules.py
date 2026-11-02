"""Workspace dự án: tính lại hằng ngày, chặn xem chéo dự án, đếm việc quá hạn, kiểm tra cấu trúc WBS."""
from datetime import date, timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import JobRun, Project, ProjectItem, ProjectPhase, ProjectTask, User


def _rows(data):
    return data.get('results', data) if isinstance(data, dict) else data


class _Base(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.today = date.today()
        self.admin = User.objects.create_user(
            username='ws_admin', email='ws_admin@test.com', password='x',
            full_name='WS Admin', role=UserRole.ADMIN,
        )
        self.pm = User.objects.create_user(
            username='ws_pm', email='ws_pm@test.com', password='x',
            full_name='WS PM', role=UserRole.PROJECT_MANAGER,
        )
        self.mine = Project.objects.create(
            code='WS-MINE', name='Mine', status='in_progress', project_manager=self.pm,
            start_date=self.today - timedelta(days=10), planned_end_date=self.today + timedelta(days=10),
        )
        self.other = Project.objects.create(
            code='WS-OTHER', name='Other', status='in_progress',
            start_date=self.today - timedelta(days=10), planned_end_date=self.today - timedelta(days=1),
        )
        self.phase = ProjectPhase.objects.create(project=self.mine, name='P1', order=1)
        self.item = ProjectItem.objects.create(phase=self.phase, name='I1', order=1)
        self.other_phase = ProjectPhase.objects.create(project=self.other, name='OP', order=1)


class DailyRecalcTests(_Base):
    def test_recalc_marks_stale_task_overdue_once_per_day(self):
        task = ProjectTask.objects.create(
            project=self.mine, phase=self.phase, item=self.item, name='Stale', status='in_progress',
            progress_percent=10,
            start_date=self.today - timedelta(days=5), due_date=self.today - timedelta(days=1),
        )
        call_command('recalculate_active_projects', stdout=StringIO())
        task.refresh_from_db()
        self.assertEqual(task.status, 'overdue')
        self.assertEqual(JobRun.objects.filter(job='project_recalc', status='ok').count(), 1)
        # Lần gọi thứ hai trong ngày bỏ qua
        call_command('recalculate_active_projects', stdout=StringIO())
        self.assertEqual(JobRun.objects.filter(job='project_recalc').count(), 1)


class ReadScopeTests(_Base):
    def test_pm_cannot_read_other_project_children(self):
        ProjectTask.objects.create(project=self.other, phase=self.other_phase, name='Secret')
        self.client.force_authenticate(user=self.pm)
        res = self.client.get('/api/project-tasks/', {'project': self.other.id})
        self.assertEqual(_rows(res.data), [])
        res = self.client.get('/api/project-phases/')
        self.assertEqual({r['project'] for r in _rows(res.data)}, {self.mine.id})
        res = self.client.get(f'/api/project-phases/{self.other_phase.id}/')
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_admin_sees_all(self):
        self.client.force_authenticate(user=self.admin)
        res = self.client.get('/api/project-phases/')
        self.assertEqual({r['project'] for r in _rows(res.data)}, {self.mine.id, self.other.id})


class DashboardCountTests(_Base):
    def test_overdue_counts_without_rollup_and_negative_days(self):
        ProjectTask.objects.create(
            project=self.other, phase=self.other_phase, name='Late', status='in_progress',
            progress_percent=20, due_date=self.today - timedelta(days=3),
        )
        self.client.force_authenticate(user=self.admin)
        res = self.client.get(f'/api/projects/{self.other.id}/dashboard/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['stats']['tasks_overdue'], 1)
        self.assertEqual(res.data['stats']['days_remaining'], -1)


class StructureValidationTests(_Base):
    def setUp(self):
        super().setUp()
        self.client.force_authenticate(user=self.admin)

    def test_item_sets_phase_and_rejects_mismatch(self):
        res = self.client.post('/api/project-tasks/', {
            'project': self.mine.id, 'item': self.item.id, 'name': 'T',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data['phase'], self.phase.id)

        other_phase_same_project = ProjectPhase.objects.create(project=self.mine, name='P2', order=2)
        res = self.client.post('/api/project-tasks/', {
            'project': self.mine.id, 'phase': other_phase_same_project.id, 'item': self.item.id, 'name': 'T2',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('item', res.data)

    def test_phase_from_other_project_rejected(self):
        res = self.client.post('/api/project-tasks/', {
            'project': self.mine.id, 'phase': self.other_phase.id, 'name': 'X',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('phase', res.data)

    def test_parent_rules(self):
        parent = ProjectTask.objects.create(project=self.mine, name='Parent')
        child = ProjectTask.objects.create(project=self.mine, name='Child', parent_task=parent)
        res = self.client.post('/api/project-tasks/', {
            'project': self.mine.id, 'parent_task': child.id, 'name': 'Grandchild',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        res = self.client.patch(f'/api/project-tasks/{parent.id}/', {'parent_task': parent.id}, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_dates(self):
        res = self.client.post('/api/project-tasks/', {
            'project': self.mine.id, 'name': 'D',
            'start_date': '2026-05-10', 'due_date': '2026-05-01',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        res = self.client.patch(f'/api/project-phases/{self.phase.id}/', {
            'start_date': '2026-05-10', 'planned_end_date': '2026-05-01',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
