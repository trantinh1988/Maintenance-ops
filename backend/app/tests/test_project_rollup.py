"""Unit tests for project rollup services."""
from datetime import date, timedelta

from django.test import TestCase

from app.models import Project, ProjectItem, ProjectPhase, ProjectTask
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
