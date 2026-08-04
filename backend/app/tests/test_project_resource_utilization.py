"""Tests for resource utilization heatmap + overload / leveling (Sprint 5)."""
from datetime import date
from unittest import mock

from django.test import TestCase

from app.models import (
    Project,
    ProjectPhase,
    ProjectTask,
    ProjectTaskAssignment,
    ProjectTaskDailyStaffing,
    User,
)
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
        self.assertIn('overload_count', data)
        self.assertIn('overloads', data)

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

    def test_capacity_configurable_via_env(self):
        with mock.patch.dict('os.environ', {'PM_WEEKLY_CAPACITY_HOURS': '20'}):
            data = compute_resource_utilization(self.project.id)
        self.assertEqual(data['weekly_capacity_hours'], 20.0)

    def test_detects_overload_when_hours_exceed_capacity(self):
        # 80h effort over 5 days = 16h/day → 80h in one week >> 40h capacity
        self.task.planned_effort = 80
        self.task.save(update_fields=['planned_effort'])

        data = compute_resource_utilization(self.project.id)
        self.assertGreaterEqual(data['overload_count'], 1)
        self.assertTrue(any(c['is_overloaded'] for u in data['users'] for c in u['cells']))
        self.assertTrue(data['users'][0]['has_overload'])
        ov = data['overloads'][0]
        self.assertEqual(ov['user_id'], self.user.id)
        self.assertGreater(ov['excess_hours'], 0)

    def test_leveling_suggestions_for_non_critical_float(self):
        self.task.planned_effort = 80
        self.task.total_float = 5
        self.task.free_float = 5
        self.task.is_critical = False
        self.task.save(update_fields=['planned_effort', 'total_float', 'free_float', 'is_critical'])

        data = compute_resource_utilization(self.project.id, include_leveling=True)
        self.assertGreaterEqual(data['overload_count'], 1)
        self.assertGreaterEqual(len(data['leveling_suggestions']), 1)
        sug = data['leveling_suggestions'][0]
        self.assertEqual(sug['task_id'], self.task.id)
        self.assertGreaterEqual(sug['suggested_delay_days'], 1)
        self.assertFalse(sug['apply'])

    def test_leveling_skipped_for_critical_zero_float(self):
        self.task.planned_effort = 80
        self.task.total_float = 0
        self.task.free_float = 0
        self.task.is_critical = True
        self.task.save(update_fields=['planned_effort', 'total_float', 'free_float', 'is_critical'])

        data = compute_resource_utilization(self.project.id, include_leveling=True)
        self.assertGreaterEqual(data['overload_count'], 1)
        self.assertEqual(data['leveling_suggestions'], [])

    def test_prefers_daily_staffing_over_planned_effort(self):
        # Effort would allocate 40h over 5 days; staffing only 1 full day → 8h
        self.task.planned_effort = 40
        self.task.save(update_fields=['planned_effort'])
        ProjectTaskDailyStaffing.objects.create(
            task=self.task,
            user=self.user,
            work_date=date(2026, 1, 6),
            shift='full',
        )

        data = compute_resource_utilization(self.project.id)
        self.assertEqual(data['allocation_source'], 'daily_staffing')
        user_row = data['users'][0]
        total_hours = sum(c['allocated_hours'] for c in user_row['cells'])
        self.assertAlmostEqual(total_hours, 8.0, places=1)

    def test_detects_same_day_conflict_across_tasks(self):
        task_b = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task B',
            planned_effort=8,
            start_date=date(2026, 1, 6),
            due_date=date(2026, 1, 6),
            status='pending',
        )
        ProjectTaskAssignment.objects.create(task=task_b, user=self.user)
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.user, work_date=date(2026, 1, 6), shift='full',
        )
        ProjectTaskDailyStaffing.objects.create(
            task=task_b, user=self.user, work_date=date(2026, 1, 6), shift='full',
        )

        data = compute_resource_utilization(self.project.id)
        self.assertGreaterEqual(data['conflict_count'], 1)
        conflict = data['conflicts'][0]
        self.assertEqual(conflict['user_id'], self.user.id)
        self.assertEqual(conflict['work_date'], '2026-01-06')
        self.assertGreater(conflict['person_day_weight'], 1.0)
