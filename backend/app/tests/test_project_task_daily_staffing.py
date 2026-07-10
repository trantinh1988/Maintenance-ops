"""Tests for daily task staffing (Phase 1)."""
from datetime import date

from django.test import TestCase
from rest_framework.test import APIClient

from app.models import (
    Project,
    ProjectPhase,
    ProjectTask,
    ProjectTaskAssignment,
    ProjectTaskDailyStaffing,
    User,
)
from app.services.project_task_daily_staffing import (
    bulk_set_task_daily_staffing,
    compute_task_staffing_summary,
    sync_task_personnel_pool,
)
from app.services.project_wbs_tree import build_wbs_tree


class DailyStaffingServiceTests(TestCase):
    def setUp(self):
        self.user1 = User.objects.create_user(
            username='u1', email='u1@test.com', password='test', full_name='User One',
        )
        self.user2 = User.objects.create_user(
            username='u2', email='u2@test.com', password='test', full_name='User Two',
        )
        self.user3 = User.objects.create_user(
            username='u3', email='u3@test.com', password='test', full_name='User Three',
        )
        self.project = Project.objects.create(code='DS01', name='Daily Staffing Test')
        self.phase = ProjectPhase.objects.create(project=self.project, name='Phase 1', order=1)
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Pour concrete',
            start_date=date(2026, 6, 28),
            due_date=date(2026, 6, 30),
        )

    def test_bulk_set_creates_summary(self):
        payload = bulk_set_task_daily_staffing(
            self.task,
            days=[
                {'work_date': '2026-06-28', 'user_ids': [self.user1.id, self.user2.id, self.user3.id]},
                {'work_date': '2026-06-29', 'user_ids': [self.user1.id, self.user2.id]},
                {'work_date': '2026-06-30', 'user_ids': [self.user1.id, self.user3.id]},
            ],
        )
        summary = payload['staffing_summary']
        self.assertEqual(summary['staffing_mode'], 'daily')
        self.assertEqual(summary['min_headcount'], 2)
        self.assertEqual(summary['max_headcount'], 3)
        self.assertEqual(summary['total_person_days'], 7)
        self.assertEqual(summary['by_date']['2026-06-28'], 3)
        self.assertEqual(summary['by_date']['2026-06-29'], 2)

    def test_sync_creates_task_assignments(self):
        bulk_set_task_daily_staffing(
            self.task,
            days=[{'work_date': '2026-06-28', 'user_ids': [self.user1.id, self.user2.id]}],
        )
        assigned = set(
            ProjectTaskAssignment.objects.filter(task=self.task).values_list('user_id', flat=True)
        )
        self.assertEqual(assigned, {self.user1.id, self.user2.id})

    def test_personnel_ids_syncs_assignments_and_prunes_staffing(self):
        ProjectTaskAssignment.objects.create(task=self.task, user=self.user1)
        ProjectTaskAssignment.objects.create(task=self.task, user=self.user2)
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.user1, work_date=date(2026, 6, 28),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.user2, work_date=date(2026, 6, 28),
        )

        bulk_set_task_daily_staffing(
            self.task,
            days=[{'work_date': '2026-06-28', 'user_ids': [self.user1.id]}],
            personnel_ids=[self.user1.id],
        )

        assigned = set(
            ProjectTaskAssignment.objects.filter(task=self.task).values_list('user_id', flat=True)
        )
        self.assertEqual(assigned, {self.user1.id})
        staffed = set(
            ProjectTaskDailyStaffing.objects.filter(task=self.task).values_list('user_id', flat=True)
        )
        self.assertEqual(staffed, {self.user1.id})

    def test_sync_task_personnel_pool_from_workspace(self):
        ProjectTaskAssignment.objects.create(task=self.task, user=self.user1)
        ProjectTaskAssignment.objects.create(task=self.task, user=self.user2)
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.user2, work_date=date(2026, 6, 29),
        )

        sync_task_personnel_pool(self.task.id, [self.user3.id])

        assigned = set(
            ProjectTaskAssignment.objects.filter(task=self.task).values_list('user_id', flat=True)
        )
        self.assertEqual(assigned, {self.user3.id})
        self.assertFalse(
            ProjectTaskDailyStaffing.objects.filter(task=self.task).exists()
        )

    def test_wbs_tree_includes_staffing_summary(self):
        bulk_set_task_daily_staffing(
            self.task,
            days=[{'work_date': '2026-06-28', 'user_ids': [self.user1.id, self.user2.id]}],
        )
        tree = build_wbs_tree(self.project.id)
        task_nodes = []

        def walk(node):
            if node.get('node_type') in ('task', 'subtask'):
                task_nodes.append(node)
            for child in node.get('children') or []:
                walk(child)

        walk(tree['tree'])
        self.assertEqual(len(task_nodes), 1)
        summary = task_nodes[0]['staffing_summary']
        self.assertEqual(summary['staffing_mode'], 'daily')
        self.assertEqual(summary['max_headcount'], 2)

    def test_compute_summary_empty(self):
        summary = compute_task_staffing_summary(self.task.id)
        self.assertEqual(summary['staffing_mode'], 'assignment_only')
        self.assertEqual(summary['total_person_days'], 0)


class DailyStaffingApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username='pm1', email='pm1@test.com', password='test', full_name='PM User', role='admin',
        )
        self.worker = User.objects.create_user(
            username='w1', email='w1@test.com', password='test', full_name='Worker',
        )
        self.client.force_authenticate(user=self.user)
        self.project = Project.objects.create(code='DSAPI', name='API Test')
        self.phase = ProjectPhase.objects.create(project=self.project, name='P1', order=1)
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task API',
            start_date=date(2026, 6, 28),
            due_date=date(2026, 6, 30),
        )

    def test_get_and_put_daily_staffing(self):
        put_res = self.client.put(
            f'/api/project-tasks/{self.task.id}/daily-staffing/',
            {
                'from_date': '2026-06-28',
                'to_date': '2026-06-30',
                'replace_range': True,
                'days': [
                    {'work_date': '2026-06-28', 'user_ids': [self.worker.id]},
                    {'work_date': '2026-06-29', 'user_ids': [self.worker.id]},
                ],
            },
            format='json',
        )
        self.assertEqual(put_res.status_code, 200)
        self.assertEqual(put_res.data['staffing_summary']['total_person_days'], 2)

        get_res = self.client.get(f'/api/project-tasks/{self.task.id}/daily-staffing/')
        self.assertEqual(get_res.status_code, 200)
        self.assertEqual(len(get_res.data['days']), 2)

    def test_personnel_pool_endpoint(self):
        ProjectTaskAssignment.objects.create(task=self.task, user=self.worker)
        res = self.client.put(
            f'/api/project-tasks/{self.task.id}/personnel-pool/',
            {'user_ids': []},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        self.assertFalse(ProjectTaskAssignment.objects.filter(task=self.task).exists())

    def test_personnel_pool_endpoint_auto_seeds_daily_staffing(self):
        res = self.client.put(
            f'/api/project-tasks/{self.task.id}/personnel-pool/',
            {'user_ids': [self.worker.id]},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        days = list(
            ProjectTaskDailyStaffing.objects.filter(task=self.task, user=self.worker)
            .values_list('work_date', flat=True)
            .order_by('work_date')
        )
        self.assertEqual(len(days), 3)
        self.assertEqual(days[0], date(2026, 6, 28))
        self.assertEqual(days[-1], date(2026, 6, 30))

    def test_staffing_plan_endpoint(self):
        ProjectTaskAssignment.objects.create(task=self.task, user=self.worker)
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.worker, work_date=date(2026, 6, 28),
        )
        res = self.client.get(f'/api/projects/{self.project.id}/staffing-plan/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['summary']['total_person_days'], 1)
        self.assertEqual(len(res.data['tasks']), 1)

    def test_staffing_plan_excludes_orphan_daily_rows(self):
        huy = User.objects.create_user(
            username='huy', email='huy@test.com', password='test', full_name='Nguyen Quoc Huy',
        )
        ProjectTaskAssignment.objects.create(task=self.task, user=self.worker)
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.worker, work_date=date(2026, 6, 30),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=huy, work_date=date(2026, 6, 30),
        )

        res = self.client.get(f'/api/projects/{self.project.id}/staffing-plan/')
        self.assertEqual(res.status_code, 200)
        task_data = res.data['tasks'][0]
        user_ids = set()
        for day in task_data['days']:
            user_ids.update(day['user_ids'])
        self.assertEqual(user_ids, {self.worker.id})
        self.assertEqual(task_data['assignee_ids'], [self.worker.id])
        self.assertFalse(
            ProjectTaskDailyStaffing.objects.filter(task=self.task, user=huy).exists()
        )

    def test_staffing_plan_dedupes_person_days_across_tasks(self):
        worker2 = User.objects.create_user(
            username='w2', email='w2@test.com', password='test', full_name='Worker Two',
        )
        task2 = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task API 2',
            start_date=date(2026, 6, 28),
            due_date=date(2026, 6, 30),
        )
        for task, worker in (
            (self.task, self.worker),
            (self.task, worker2),
            (task2, self.worker),
            (task2, worker2),
        ):
            ProjectTaskAssignment.objects.create(task=task, user=worker)
        for task, work_date in (
            (self.task, date(2026, 6, 29)),
            (task2, date(2026, 6, 29)),
            (self.task, date(2026, 6, 30)),
            (task2, date(2026, 6, 30)),
        ):
            for worker in (self.worker, worker2):
                ProjectTaskDailyStaffing.objects.create(
                    task=task, user=worker, work_date=work_date,
                )

        res = self.client.get(f'/api/projects/{self.project.id}/staffing-plan/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['summary']['total_person_days'], 4)
        self.assertEqual(res.data['daily_totals']['2026-06-29'], 2)
        self.assertEqual(res.data['daily_totals']['2026-06-30'], 2)
        self.assertEqual(res.data['summary']['peak_headcount'], 2)
