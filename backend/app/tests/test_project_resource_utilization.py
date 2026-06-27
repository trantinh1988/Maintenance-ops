"""Tests for resource utilization heatmap (Sprint 7)."""
from datetime import date

from django.test import TestCase

from app.models import Project, ProjectPhase, ProjectTask, ProjectTaskAssignment, User
from app.services.project_resource_utilization import compute_resource_utilization


class ResourceUtilizationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='worker1', email='worker1@test.com', password='test', full_name='Worker One',
        )
        self.project = Project.objects.create(
            code='RU01',
            name='Resource Test',
            start_date=date(2026, 1, 6),
            planned_end_date=date(2026, 2, 28),
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project, name='Phase 1', order=1,
        )
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task 1',
            planned_effort=40,
            start_date=date(2026, 1, 6),
            due_date=date(2026, 1, 10),
            status='in_progress',
        )
        ProjectTaskAssignment.objects.create(task=self.task, user=self.user)

    def test_returns_user_weekly_cells(self):
        data = compute_resource_utilization(self.project.id)
        self.assertEqual(data['project_id'], self.project.id)
        self.assertGreater(len(data['weeks']), 0)
        self.assertEqual(len(data['users']), 1)
        user_row = data['users'][0]
        self.assertEqual(user_row['user_id'], self.user.id)
        self.assertEqual(len(user_row['cells']), len(data['weeks']))
        total_hours = sum(c['allocated_hours'] for c in user_row['cells'])
        self.assertGreater(total_hours, 0)

    def test_utilization_percent_against_capacity(self):
        data = compute_resource_utilization(self.project.id)
        cell_with_hours = next(
            (c for u in data['users'] for c in u['cells'] if c['allocated_hours'] > 0),
            None,
        )
        self.assertIsNotNone(cell_with_hours)
        expected = round(
            cell_with_hours['allocated_hours'] / data['weekly_capacity_hours'] * 100,
            1,
        )
        self.assertEqual(cell_with_hours['utilization_percent'], expected)
