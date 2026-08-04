"""Tests for project baseline snapshot / activate (Sprint 6)."""
from datetime import date

from django.test import TestCase

from app.models import Project, ProjectPhase, ProjectTask
from app.services.project_baseline import (
    activate_baseline,
    create_baseline,
    list_baselines,
    load_baseline_map,
    restore_baseline,
)
from app.services.project_wbs_tree import build_wbs_tree


class ProjectBaselineTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(
            code='BL01',
            name='Baseline Test',
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 6, 30),
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project,
            name='Phase 1',
            order=1,
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 3, 31),
        )
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task A',
            start_date=date(2026, 1, 5),
            due_date=date(2026, 1, 20),
        )

    def test_create_baseline_snapshots_entities_and_activates(self):
        baseline = create_baseline(self.project.id, 'BL v1')
        self.project.refresh_from_db()
        self.assertEqual(self.project.active_baseline_id, baseline.id)
        self.assertGreaterEqual(baseline.items.count(), 3)

        bl_map = load_baseline_map(baseline.id)
        self.assertIn(f'task:{self.task.id}', bl_map)
        self.assertEqual(bl_map[f'task:{self.task.id}']['start_date'], '2026-01-05')

    def test_activate_existing_baseline(self):
        bl1 = create_baseline(self.project.id, 'BL 1', set_active=True)
        bl2 = create_baseline(self.project.id, 'BL 2', set_active=False)
        activate_baseline(self.project.id, bl2.id)
        self.project.refresh_from_db()
        self.assertEqual(self.project.active_baseline_id, bl2.id)

        summaries = list_baselines(self.project.id)
        active = [s for s in summaries if s.is_active]
        self.assertEqual(len(active), 1)
        self.assertEqual(active[0].id, bl2.id)
        self.assertNotEqual(active[0].id, bl1.id)

    def test_wbs_tree_includes_baseline_dates_when_active(self):
        baseline = create_baseline(self.project.id, 'BL WBS')
        tree_payload = build_wbs_tree(self.project.id, include_baseline=True)
        self.assertEqual(tree_payload['active_baseline_id'], baseline.id)

        def find_task(node):
            if node.get('entity_id') == self.task.id and node.get('node_type') == 'task':
                return node
            for child in node.get('children') or []:
                found = find_task(child)
                if found:
                    return found
            return None

        task_node = find_task(tree_payload['tree'])
        self.assertIsNotNone(task_node)
        self.assertEqual(task_node['baseline_start'], '2026-01-05')
        self.assertEqual(task_node['baseline_finish'], '2026-01-20')

    def test_wbs_tree_rolls_up_project_dates_from_children_when_project_dates_missing(self):
        project = Project.objects.create(
            code='BL02',
            name='Missing Project Dates',
        )
        phase = ProjectPhase.objects.create(
            project=project,
            name='Phase Missing Dates',
            order=1,
            start_date=date(2026, 2, 1),
            planned_end_date=date(2026, 2, 10),
        )
        ProjectTask.objects.create(
            project=project,
            phase=phase,
            name='Task Missing Dates',
            start_date=date(2026, 2, 2),
            due_date=date(2026, 2, 8),
        )

        tree_payload = build_wbs_tree(project.id)

        self.assertEqual(tree_payload['tree']['start_date'], '2026-02-01')
        self.assertEqual(tree_payload['tree']['finish_date'], '2026-02-10')

    def test_restore_baseline_dates_and_dry_run(self):
        baseline = create_baseline(self.project.id, 'BL restore')
        self.task.start_date = date(2026, 2, 1)
        self.task.due_date = date(2026, 2, 15)
        self.task.progress_percent = 40
        self.task.save(update_fields=['start_date', 'due_date', 'progress_percent'])

        dry = restore_baseline(
            self.project.id, baseline.id, restore_dates=True, restore_progress=False, dry_run=True,
        )
        self.assertTrue(dry.dry_run)
        self.assertGreaterEqual(len(dry.changes), 1)
        self.task.refresh_from_db()
        self.assertEqual(self.task.start_date, date(2026, 2, 1))

        result = restore_baseline(
            self.project.id, baseline.id, restore_dates=True, restore_progress=False,
        )
        self.assertFalse(result.dry_run)
        self.task.refresh_from_db()
        self.assertEqual(self.task.start_date, date(2026, 1, 5))
        self.assertEqual(self.task.due_date, date(2026, 1, 20))
        self.assertEqual(self.task.progress_percent, 40)

        tree_payload = build_wbs_tree(self.project.id, include_baseline=True)

        def find_task(node):
            if node.get('entity_id') == self.task.id and node.get('node_type') == 'task':
                return node
            for child in node.get('children') or []:
                found = find_task(child)
                if found:
                    return found
            return None

        task_node = find_task(tree_payload['tree'])
        self.assertIsNotNone(task_node)
        self.assertEqual(task_node.get('baseline_finish_variance_days'), 0)
