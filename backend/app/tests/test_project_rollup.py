"""Unit tests for project rollup services."""
from datetime import date, timedelta

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from app.models import Project, ProjectItem, ProjectPhase, ProjectTask, User
from app.services.project_effort_weight import distribute_integer_weights, recalculate_sibling_task_weights
from app.services.project_planned_progress import (
    calc_elapsed_days,
    calc_planned_progress,
    calc_remaining_days,
    calc_spi,
    calc_variance,
)
from app.services.project_progress import rollup_progress
from app.services.project_rollup import recalculate_project


class ProjectProgressTests(TestCase):
    def test_rollup_simple_average_when_no_weight(self):
        children = [
            {'progress_percent': 40, 'weight': 0},
            {'progress_percent': 60, 'weight': 0},
        ]
        self.assertEqual(rollup_progress(children), 50)

    def test_rollup_weighted(self):
        children = [
            {'progress_percent': 100, 'weight': 70, 'duration_days': 0},
            {'progress_percent': 0, 'weight': 30, 'duration_days': 0},
        ]
        self.assertEqual(rollup_progress(children), 70)

    def test_rollup_duration_weighted(self):
        from app.services.progress.strategies import rollup_with_strategies
        children = [
            {'progress_percent': 100, 'weight': 0, 'duration_days': 90},
            {'progress_percent': 0, 'weight': 0, 'duration_days': 10},
        ]
        result = rollup_with_strategies(children, strategy_order=['duration', 'average'])
        self.assertEqual(result, 90)

    def test_rollup_effort_priority(self):
        from app.services.progress.strategies import rollup_with_strategies
        children = [
            {'progress_percent': 100, 'planned_effort': 50, 'duration_days': 10},
            {'progress_percent': 0, 'planned_effort': 100, 'duration_days': 90},
        ]
        result = rollup_with_strategies(children)
        self.assertEqual(result, 33)

    def test_elapsed_and_remaining_days(self):
        start = date(2026, 1, 1)
        finish = date(2026, 1, 10)
        mid = date(2026, 1, 5)
        self.assertEqual(calc_elapsed_days(start, finish, mid), 5)
        self.assertEqual(calc_remaining_days(start, finish, mid, 0), 5)
        self.assertEqual(calc_remaining_days(start, finish, mid, 100), 0)

    def test_planned_progress_midpoint(self):
        start = date(2026, 1, 1)
        finish = date(2026, 12, 31)
        mid = date(2026, 6, 30)
        planned = calc_planned_progress(start, finish, mid)
        self.assertGreater(planned, 45)
        self.assertLess(planned, 55)

    def test_planned_progress_single_day_on_due_date(self):
        """One-day task on its scheduled day should be 100% planned, not 0%."""
        task_day = date(2026, 6, 25)
        self.assertEqual(calc_planned_progress(task_day, task_day, task_day), 100)

    def test_planned_progress_single_day_before_start(self):
        task_day = date(2026, 6, 25)
        self.assertEqual(calc_planned_progress(task_day, task_day, date(2026, 6, 24)), 0)

    def test_planned_progress_single_day_after_finish(self):
        task_day = date(2026, 6, 24)
        self.assertEqual(calc_planned_progress(task_day, task_day, date(2026, 6, 25)), 100)

    def test_variance_and_spi(self):
        self.assertEqual(calc_variance(40, 50), -10)
        self.assertEqual(calc_spi(40, 50), 0.8)

    def test_distribute_integer_weights(self):
        weights = distribute_integer_weights([100, 50])
        self.assertEqual(sum(weights), 100)
        self.assertEqual(weights[0], 67)
        self.assertEqual(weights[1], 33)

    def test_distribute_integer_weights_custom_total(self):
        weights = distribute_integer_weights([1, 1], total=70)
        self.assertEqual(sum(weights), 70)
        self.assertEqual(weights, [35, 35])

    def test_sibling_weights_split_remaining_after_override(self):
        tasks = [
            ProjectTask(name='A', weight=40, weight_override=True, planned_effort=0),
            ProjectTask(name='B', weight=0, weight_override=False, planned_effort=0),
            ProjectTask(name='C', weight=0, weight_override=False, planned_effort=0),
        ]
        recalculate_sibling_task_weights(tasks)
        self.assertEqual(tasks[0].weight, 40)
        self.assertEqual(tasks[1].weight + tasks[2].weight, 60)
        self.assertEqual(tasks[1].weight, 30)
        self.assertEqual(tasks[2].weight, 30)


class ProjectRollupIntegrationTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(code='T01', name='Test Project')
        self.phase = ProjectPhase.objects.create(
            project=self.project, name='Phase 1', order=1, weight=100,
        )
        self.item = ProjectItem.objects.create(
            phase=self.phase, name='Item 1', order=1, weight=100,
        )

    def test_recalculate_from_tasks_equal_effort_simple_average(self):
        """Equal planned_effort → equal weights → arithmetic mean of progress."""
        ProjectTask.objects.create(
            project=self.project, phase=self.phase, item=self.item,
            name='Task A', progress_percent=100, planned_effort=100,
            start_date=date.today() - timedelta(days=10),
            due_date=date.today() + timedelta(days=10),
        )
        ProjectTask.objects.create(
            project=self.project, phase=self.phase, item=self.item,
            name='Task B', progress_percent=0, planned_effort=100,
            start_date=date.today() - timedelta(days=5),
            due_date=date.today() + timedelta(days=15),
        )
        result = recalculate_project(self.project.id)
        self.assertEqual(result.overall_progress, 50)
        self.item.refresh_from_db()
        self.assertEqual(self.item.progress_percent, 50)

    def test_recalculate_from_tasks_weighted_by_planned_effort(self):
        """Effort strategy first: 100*50 + 0*100 over 150 effort → 33%."""
        ProjectTask.objects.create(
            project=self.project, phase=self.phase, item=self.item,
            name='Task A', progress_percent=100, planned_effort=50,
            start_date=date.today() - timedelta(days=9),
            due_date=date.today() + timedelta(days=80),
        )
        ProjectTask.objects.create(
            project=self.project, phase=self.phase, item=self.item,
            name='Task B', progress_percent=0, planned_effort=100,
            start_date=date.today() - timedelta(days=4),
            due_date=date.today() + timedelta(days=5),
        )
        result = recalculate_project(self.project.id)
        self.assertEqual(result.overall_progress, 33)
        self.item.refresh_from_db()
        self.assertEqual(self.item.progress_percent, 33)

    def test_subtask_rollup(self):
        parent = ProjectTask.objects.create(
            project=self.project, phase=self.phase, item=self.item,
            name='Parent', progress_percent=0,
        )
        ProjectTask.objects.create(
            project=self.project, phase=self.phase, item=self.item,
            parent_task=parent, name='Sub 1', progress_percent=100,
        )
        result = recalculate_project(self.project.id)
        parent.refresh_from_db()
        self.assertEqual(parent.progress_percent, 100)
        self.assertEqual(result.overall_progress, 100)

    def test_recalculate_single_day_task_planned_progress(self):
        task_day = date(2026, 6, 25)
        task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='Same-day task',
            progress_percent=100,
            start_date=task_day,
            due_date=task_day,
        )
        result = recalculate_project(self.project.id, as_of=task_day)
        task.refresh_from_db()
        self.assertEqual(task.planned_progress, 100)
        self.assertEqual(calc_variance(task.progress_percent, task.planned_progress), 0)
        self.assertEqual(result.planned_progress, 100)

    def test_recalculate_completed_status_forces_100_progress(self):
        task_day = date(2026, 7, 8)
        task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='Completed status only',
            status='completed',
            progress_percent=0,
            start_date=task_day,
            due_date=task_day,
        )

        result = recalculate_project(self.project.id, as_of=task_day)
        task.refresh_from_db()
        self.project.refresh_from_db()

        self.assertEqual(task.progress_percent, 100)
        self.assertEqual(task.planned_progress, 100)
        self.assertEqual(self.project.overall_progress, 100)
        self.assertEqual(result.variance_percent, 0)

    def test_recalculate_after_deleting_all_tasks(self):
        task = ProjectTask.objects.create(
            project=self.project, phase=self.phase, item=self.item,
            name='Task A', progress_percent=100, planned_effort=100,
            start_date=date.today() - timedelta(days=1),
            due_date=date.today() + timedelta(days=1),
        )
        recalculate_project(self.project.id)
        self.project.refresh_from_db()
        self.assertEqual(self.project.overall_progress, 100)

        task.delete()
        result = recalculate_project(self.project.id)
        self.project.refresh_from_db()
        self.assertEqual(result.overall_progress, 0)
        self.assertEqual(self.project.overall_progress, 0)

    def test_recalculate_after_deleting_all_phases(self):
        ProjectTask.objects.create(
            project=self.project, phase=self.phase, item=self.item,
            name='Task A', progress_percent=80,
        )
        recalculate_project(self.project.id)
        self.project.refresh_from_db()
        self.assertEqual(self.project.overall_progress, 80)

        self.phase.delete()
        result = recalculate_project(self.project.id)
        self.project.refresh_from_db()
        self.assertEqual(result.overall_progress, 0)
        self.assertEqual(self.project.overall_progress, 0)

    def test_recalculate_syncs_project_dates_from_item_dates(self):
        self.item.start_date = date(2026, 7, 1)
        self.item.planned_end_date = date(2026, 7, 10)
        self.item.save(update_fields=['start_date', 'planned_end_date'])

        recalculate_project(self.project.id)

        self.phase.refresh_from_db()
        self.project.refresh_from_db()
        self.assertEqual(self.phase.start_date, date(2026, 7, 1))
        self.assertEqual(self.phase.planned_end_date, date(2026, 7, 10))
        self.assertIsNone(self.project.start_date)
        self.assertIsNone(self.project.planned_end_date)

    def test_recalculate_preserves_phase_manual_dates_when_child_items_have_no_dates(self):
        ProjectItem.objects.create(
            phase=self.phase,
            name='Undated Item',
            order=2,
        )
        self.phase.start_date = date(2026, 8, 1)
        self.phase.planned_end_date = date(2026, 8, 15)
        self.phase.save(update_fields=['start_date', 'planned_end_date'])

        recalculate_project(self.project.id)

        self.phase.refresh_from_db()
        self.project.refresh_from_db()
        self.assertEqual(self.phase.start_date, date(2026, 8, 1))
        self.assertEqual(self.phase.planned_end_date, date(2026, 8, 15))
        self.assertIsNone(self.project.start_date)
        self.assertIsNone(self.project.planned_end_date)

    def test_recalculate_preserves_item_manual_dates_when_tasks_have_no_dates(self):
        ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='Undated Task',
        )
        self.item.start_date = date(2026, 9, 1)
        self.item.planned_end_date = date(2026, 9, 12)
        self.item.save(update_fields=['start_date', 'planned_end_date'])

        recalculate_project(self.project.id)

        self.item.refresh_from_db()
        self.phase.refresh_from_db()
        self.project.refresh_from_db()
        self.assertEqual(self.item.start_date, date(2026, 9, 1))
        self.assertEqual(self.item.planned_end_date, date(2026, 9, 12))
        self.assertEqual(self.phase.start_date, date(2026, 9, 1))
        self.assertEqual(self.phase.planned_end_date, date(2026, 9, 12))
        self.assertIsNone(self.project.start_date)
        self.assertIsNone(self.project.planned_end_date)


class ProjectTaskRollupApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username='task_rollup_admin',
            email='task_rollup_admin@test.com',
            password='test',
            full_name='Task Rollup Admin',
            role='admin',
        )
        self.client.force_authenticate(user=self.user)
        self.project = Project.objects.create(
            code='TASKAPI01',
            name='Task Rollup API',
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 1, 31),
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project,
            name='Phase API',
            order=1,
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 1, 31),
        )
        self.item = ProjectItem.objects.create(
            phase=self.phase,
            name='Item API',
            order=1,
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 1, 31),
        )

    def test_task_create_recalculates_parent_dates(self):
        response = self.client.post(
            '/api/project-tasks/',
            {
                'project': self.project.id,
                'phase': self.phase.id,
                'item': self.item.id,
                'name': 'Created Task',
                'priority': 'medium',
                'status': 'pending',
                'start_date': '2026-02-05',
                'due_date': '2026-02-10',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        self.item.refresh_from_db()
        self.phase.refresh_from_db()
        self.project.refresh_from_db()
        self.assertEqual(self.item.start_date, date(2026, 2, 5))
        self.assertEqual(self.item.planned_end_date, date(2026, 2, 10))
        self.assertEqual(self.phase.start_date, date(2026, 2, 5))
        self.assertEqual(self.phase.planned_end_date, date(2026, 2, 10))
        self.assertEqual(self.project.start_date, date(2026, 1, 1))
        self.assertEqual(self.project.planned_end_date, date(2026, 1, 31))

    def test_task_update_recalculates_parent_dates(self):
        task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='Task To Update',
            start_date=date(2026, 2, 5),
            due_date=date(2026, 2, 10),
        )
        recalculate_project(self.project.id)

        response = self.client.patch(
            f'/api/project-tasks/{task.id}/',
            {
                'start_date': '2026-03-01',
                'due_date': '2026-03-15',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.item.refresh_from_db()
        self.phase.refresh_from_db()
        self.project.refresh_from_db()
        self.assertEqual(self.item.start_date, date(2026, 3, 1))
        self.assertEqual(self.item.planned_end_date, date(2026, 3, 15))
        self.assertEqual(self.phase.start_date, date(2026, 3, 1))
        self.assertEqual(self.phase.planned_end_date, date(2026, 3, 15))
        self.assertEqual(self.project.start_date, date(2026, 1, 1))
        self.assertEqual(self.project.planned_end_date, date(2026, 1, 31))

    def test_task_create_completed_status_forces_progress_100(self):
        response = self.client.post(
            '/api/project-tasks/',
            {
                'project': self.project.id,
                'phase': self.phase.id,
                'item': self.item.id,
                'name': 'Completed at create',
                'priority': 'medium',
                'status': 'completed',
                'progress_percent': 0,
                'start_date': '2026-07-08',
                'due_date': '2026-07-08',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        task = ProjectTask.objects.get(id=response.data['id'])
        self.assertEqual(task.status, 'completed')
        self.assertEqual(task.progress_percent, 100)

    def test_task_patch_completed_status_forces_progress_100(self):
        task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='Completed by patch',
            status='in_progress',
            progress_percent=15,
            start_date=date(2026, 7, 8),
            due_date=date(2026, 7, 8),
        )

        response = self.client.patch(
            f'/api/project-tasks/{task.id}/',
            {
                'status': 'completed',
                'progress_percent': 15,
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        task.refresh_from_db()
        self.assertEqual(task.status, 'completed')
        self.assertEqual(task.progress_percent, 100)

    def test_task_delete_recalculates_parent_dates_from_remaining_tasks(self):
        task_to_keep = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='Keep Task',
            start_date=date(2026, 4, 5),
            due_date=date(2026, 4, 10),
        )
        task_to_delete = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='Delete Task',
            start_date=date(2026, 4, 1),
            due_date=date(2026, 4, 20),
        )
        recalculate_project(self.project.id)

        response = self.client.delete(f'/api/project-tasks/{task_to_delete.id}/')
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)

        self.item.refresh_from_db()
        self.phase.refresh_from_db()
        self.project.refresh_from_db()
        self.assertEqual(self.item.start_date, task_to_keep.start_date)
        self.assertEqual(self.item.planned_end_date, task_to_keep.due_date)
        self.assertEqual(self.phase.start_date, task_to_keep.start_date)
        self.assertEqual(self.phase.planned_end_date, task_to_keep.due_date)
        self.assertEqual(self.project.start_date, date(2026, 1, 1))
        self.assertEqual(self.project.planned_end_date, date(2026, 1, 31))

    def test_project_list_falls_back_to_child_dates_when_project_dates_missing(self):
        project = Project.objects.create(code='TASKAPI02', name='List Fallback Project')
        phase = ProjectPhase.objects.create(project=project, name='Phase Fallback', order=1)
        item = ProjectItem.objects.create(phase=phase, name='Item Fallback', order=1)
        ProjectTask.objects.create(
            project=project,
            phase=phase,
            item=item,
            name='Fallback Task',
            start_date=date(2026, 5, 1),
            due_date=date(2026, 5, 20),
        )
        recalculate_project(project.id)

        response = self.client.get('/api/projects/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.data.get('results', response.data)
        project_row = next(row for row in rows if row['code'] == 'TASKAPI02')
        self.assertEqual(project_row['start_date'], '2026-05-01')
        self.assertEqual(project_row['planned_end_date'], '2026-05-20')

    def test_project_list_schedule_status_on_track_when_all_tasks_completed(self):
        project = Project.objects.create(
            code='TASKAPI03',
            name='Schedule Status Fallback',
            status='in_progress',
            overall_progress=0,
            planned_progress=100,
        )
        phase = ProjectPhase.objects.create(project=project, name='Phase 1', order=1)
        item = ProjectItem.objects.create(phase=phase, name='Item 1', order=1)
        ProjectTask.objects.create(
            project=project,
            phase=phase,
            item=item,
            name='Done task',
            status='completed',
            progress_percent=0,
            start_date=date(2026, 7, 8),
            due_date=date(2026, 7, 8),
        )

        response = self.client.get('/api/projects/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.data.get('results', response.data)
        project_row = next(row for row in rows if row['code'] == 'TASKAPI03')
        self.assertEqual(project_row['schedule_status'], 'on_track')

    def test_project_list_schedule_status_not_behind_when_no_overdue_open_tasks(self):
        project = Project.objects.create(
            code='TASKAPI04',
            name='No Overdue Open Tasks',
            status='in_progress',
            overall_progress=14,
            planned_progress=100,
            start_date=date(2026, 7, 8),
            planned_end_date=date(2026, 7, 14),
        )
        phase = ProjectPhase.objects.create(project=project, name='Phase 1', order=1)
        item = ProjectItem.objects.create(phase=phase, name='Item 1', order=1)
        ProjectTask.objects.create(
            project=project,
            phase=phase,
            item=item,
            name='Done day 1',
            status='completed',
            progress_percent=100,
            start_date=date(2026, 7, 8),
            due_date=date(2026, 7, 8),
        )
        ProjectTask.objects.create(
            project=project,
            phase=phase,
            item=item,
            name='Upcoming task',
            status='pending',
            progress_percent=0,
            start_date=date(2026, 7, 9),
            due_date=date(2026, 7, 14),
        )

        response = self.client.get('/api/projects/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.data.get('results', response.data)
        project_row = next(row for row in rows if row['code'] == 'TASKAPI04')
        self.assertEqual(project_row['schedule_status'], 'on_track')

    def test_kpi_summary_behind_schedule_count_matches_schedule_logic(self):
        project = Project.objects.create(
            code='TASKAPI05',
            name='KPI No Overdue Open',
            status='in_progress',
            overall_progress=14,
            planned_progress=100,
            start_date=date(2026, 7, 8),
            planned_end_date=date(2026, 7, 14),
        )
        phase = ProjectPhase.objects.create(project=project, name='Phase KPI', order=1)
        item = ProjectItem.objects.create(phase=phase, name='Item KPI', order=1)
        ProjectTask.objects.create(
            project=project,
            phase=phase,
            item=item,
            name='Done day 1',
            status='completed',
            progress_percent=100,
            start_date=date(2026, 7, 8),
            due_date=date(2026, 7, 8),
        )
        ProjectTask.objects.create(
            project=project,
            phase=phase,
            item=item,
            name='Not due yet',
            status='pending',
            progress_percent=0,
            start_date=date(2026, 7, 9),
            due_date=date(2026, 7, 14),
        )

        response = self.client.get('/api/projects/kpi-summary/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data.get('behind_schedule_count'), 0)

    def test_project_list_behind_schedule_filter_requires_overdue_open_tasks(self):
        # Not actually behind by new rule: no overdue open tasks.
        on_track_project = Project.objects.create(
            code='TASKAPI06',
            name='Filter On Track',
            status='in_progress',
            overall_progress=14,
            planned_progress=100,
            start_date=date(2026, 7, 8),
            planned_end_date=date(2026, 7, 14),
        )
        on_track_phase = ProjectPhase.objects.create(project=on_track_project, name='Phase A', order=1)
        on_track_item = ProjectItem.objects.create(phase=on_track_phase, name='Item A', order=1)
        ProjectTask.objects.create(
            project=on_track_project,
            phase=on_track_phase,
            item=on_track_item,
            name='Completed day 1',
            status='completed',
            progress_percent=100,
            start_date=date(2026, 7, 8),
            due_date=date(2026, 7, 8),
        )
        ProjectTask.objects.create(
            project=on_track_project,
            phase=on_track_phase,
            item=on_track_item,
            name='Pending not due',
            status='pending',
            progress_percent=0,
            start_date=date(2026, 7, 9),
            due_date=date(2026, 7, 14),
        )

        # True behind: has overdue open task and negative variance.
        behind_project = Project.objects.create(
            code='TASKAPI07',
            name='Filter Behind',
            status='in_progress',
            overall_progress=10,
            planned_progress=60,
            start_date=date(2026, 7, 1),
            planned_end_date=date(2026, 7, 10),
        )
        behind_phase = ProjectPhase.objects.create(project=behind_project, name='Phase B', order=1)
        behind_item = ProjectItem.objects.create(phase=behind_phase, name='Item B', order=1)
        ProjectTask.objects.create(
            project=behind_project,
            phase=behind_phase,
            item=behind_item,
            name='Overdue open',
            status='in_progress',
            progress_percent=20,
            start_date=date(2026, 7, 1),
            due_date=date(2026, 7, 7),
        )

        response = self.client.get('/api/projects/?behind_schedule=true')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.data.get('results', response.data)
        codes = {row['code'] for row in rows}
        self.assertIn('TASKAPI07', codes)
        self.assertNotIn('TASKAPI06', codes)
