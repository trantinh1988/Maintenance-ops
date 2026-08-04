"""Tests for daily task staffing (Phase 1)."""
from datetime import date

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from app.models import (
    Project,
    ProjectPhase,
    ProjectTask,
    ProjectTaskAssignment,
    ProjectTaskDailyStaffing,
    User,
)
from app.services.project_task_daily_staffing import (
    build_project_staffing_plan,
    bulk_set_task_daily_staffing,
    compute_task_staffing_summary,
    get_task_daily_staffing,
    sync_task_personnel_pool,
)
from app.services.project_wbs_tree import build_wbs_tree
from app.views import ProjectTaskViewSet, ProjectViewSet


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

    def test_bulk_set_respects_shift_weights(self):
        payload = bulk_set_task_daily_staffing(
            self.task,
            days=[{
                'work_date': '2026-06-28',
                'assignments': [
                    {'user_id': self.user1.id, 'shift': 'full'},
                    {'user_id': self.user2.id, 'shift': 'am'},
                    {'user_id': self.user3.id, 'shift': 'pm'},
                ],
            }],
        )
        summary = payload['staffing_summary']
        self.assertEqual(summary['min_headcount'], 3)
        self.assertEqual(summary['max_headcount'], 3)
        self.assertEqual(summary['total_person_days'], 2.0)
        self.assertEqual(summary['by_date_person_days']['2026-06-28'], 2.0)
        day = payload['days'][0]
        self.assertEqual(day['person_days'], 2.0)
        shifts = {a['user_id']: a['shift'] for a in day['assignments']}
        self.assertEqual(shifts[self.user1.id], 'full')
        self.assertEqual(shifts[self.user2.id], 'am')
        self.assertEqual(shifts[self.user3.id], 'pm')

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
        self.factory = APIRequestFactory()
        self.user = User.objects.create_user(
            username='pm1', email='pm1@test.com', password='test', full_name='PM User', role='admin',
        )
        self.worker = User.objects.create_user(
            username='w1', email='w1@test.com', password='test', full_name='Worker',
        )
        self.project = Project.objects.create(code='DSAPI', name='API Test')
        self.phase = ProjectPhase.objects.create(project=self.project, name='P1', order=1)
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task API',
            start_date=date(2026, 6, 28),
            due_date=date(2026, 6, 30),
        )

    def _task_action(self, method, action, data=None):
        url = f'/api/project-tasks/{self.task.id}/{action}/'
        req_factory = getattr(self.factory, method)
        request = req_factory(url, data or {}, format='json')
        force_authenticate(request, user=self.user)
        view = ProjectTaskViewSet.as_view({method: action})
        return view(request, pk=self.task.id)

    def _project_staffing_plan(self, query=''):
        request = self.factory.get(f'/api/projects/{self.project.id}/staffing-plan/{query}')
        force_authenticate(request, user=self.user)
        view = ProjectViewSet.as_view({'get': 'staffing_plan'})
        return view(request, pk=self.project.id)

    def test_get_and_put_daily_staffing(self):
        put_res = self._task_action('put', 'daily_staffing', {
            'from_date': '2026-06-28',
            'to_date': '2026-06-30',
            'replace_range': True,
            'days': [
                {'work_date': '2026-06-28', 'user_ids': [self.worker.id]},
                {'work_date': '2026-06-29', 'user_ids': [self.worker.id]},
            ],
        })
        self.assertEqual(put_res.status_code, 200, put_res.data)
        self.assertEqual(put_res.data['staffing_summary']['total_person_days'], 2)

        get_res = self._task_action('get', 'daily_staffing')
        self.assertEqual(get_res.status_code, 200)
        self.assertEqual(len(get_res.data['days']), 2)

    def test_personnel_pool_endpoint(self):
        ProjectTaskAssignment.objects.create(task=self.task, user=self.worker)
        res = self._task_action('put', 'personnel_pool', {'user_ids': []})
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(ProjectTaskAssignment.objects.filter(task=self.task).exists())

    def test_personnel_pool_endpoint_auto_seeds_daily_staffing(self):
        res = self._task_action('put', 'personnel_pool', {'user_ids': [self.worker.id]})
        self.assertEqual(res.status_code, 200, res.data)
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
        res = self._project_staffing_plan()
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['summary']['total_person_days'], 1)
        self.assertEqual(len(res.data['tasks']), 1)

    def test_staffing_plan_with_task_id_query_does_not_404(self):
        """task_id is a task filter — must not be treated as project pk (FAB deep-link)."""
        res = self._project_staffing_plan(f'?task_id={self.task.id}')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn('tasks', res.data)
        self.assertIn('summary', res.data)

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

        plan = build_project_staffing_plan(self.project.id)
        task_data = plan['tasks'][0]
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

        plan = build_project_staffing_plan(self.project.id)
        self.assertEqual(plan['summary']['total_person_days'], 4)
        self.assertEqual(plan['daily_totals']['2026-06-29'], 2)
        self.assertEqual(plan['daily_totals']['2026-06-30'], 2)
        self.assertEqual(plan['summary']['peak_headcount'], 2)

    def test_get_task_daily_staffing_includes_shift_assignments(self):
        bulk_set_task_daily_staffing(
            self.task,
            days=[{
                'work_date': '2026-06-28',
                'assignments': [{'user_id': self.worker.id, 'shift': 'pm'}],
            }],
        )
        payload = get_task_daily_staffing(self.task)
        self.assertEqual(payload['days'][0]['assignments'][0]['shift'], 'pm')
        self.assertEqual(payload['staffing_summary']['total_person_days'], 0.5)
