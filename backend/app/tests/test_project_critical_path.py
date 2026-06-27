"""Tests for Critical Path Method (Sprint 6)."""
from datetime import date

from django.test import TestCase

from app.models import Project, ProjectPhase, ProjectScheduleDependency, ProjectTask
from app.services.project_critical_path import compute_critical_path, recalculate_and_persist_critical_path
from app.services.project_wbs_tree import build_wbs_tree


class CriticalPathTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(
            code='CPM01',
            name='CPM Test',
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 2, 28),
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project,
            name='Phase 1',
            order=1,
        )
        self.task_a = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='A',
            start_date=date(2026, 1, 1),
            due_date=date(2026, 1, 5),
        )
        self.task_b = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='B',
            start_date=date(2026, 1, 6),
            due_date=date(2026, 1, 10),
        )
        self.task_c = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='C',
            start_date=date(2026, 1, 6),
            due_date=date(2026, 1, 8),
        )
        ProjectScheduleDependency.objects.create(
            project=self.project,
            predecessor_type='task',
            predecessor_id=self.task_a.id,
            successor_type='task',
            successor_id=self.task_b.id,
            dependency_type='FS',
        )
        ProjectScheduleDependency.objects.create(
            project=self.project,
            predecessor_type='task',
            predecessor_id=self.task_a.id,
            successor_type='task',
            successor_id=self.task_c.id,
            dependency_type='FS',
        )

    def test_critical_path_marks_longest_chain(self):
        result = compute_critical_path(self.project.id)
        self.assertIn(f'task:{self.task_a.id}', result.critical_keys)
        self.assertIn(f'task:{self.task_b.id}', result.critical_keys)
        self.assertNotIn(f'task:{self.task_c.id}', result.critical_keys)

    def test_persist_critical_flags_on_tasks(self):
        recalculate_and_persist_critical_path(self.project.id)
        self.task_a.refresh_from_db()
        self.task_b.refresh_from_db()
        self.task_c.refresh_from_db()
        self.assertTrue(self.task_a.is_critical)
        self.assertTrue(self.task_b.is_critical)
        self.assertFalse(self.task_c.is_critical)

    def test_wbs_tree_marks_critical_nodes(self):
        build_wbs_tree(self.project.id, include_critical=True)

        def find_task(node, task_id):
            if node.get('entity_id') == task_id and node.get('node_type') == 'task':
                return node
            for child in node.get('children') or []:
                found = find_task(child, task_id)
                if found:
                    return found
            return None

        payload = build_wbs_tree(self.project.id, include_critical=True)
        self.assertGreaterEqual(payload['critical_count'], 2)
        self.assertTrue(find_task(payload['tree'], self.task_a.id)['is_critical'])
        self.assertTrue(find_task(payload['tree'], self.task_b.id)['is_critical'])
        self.assertFalse(find_task(payload['tree'], self.task_c.id)['is_critical'])
