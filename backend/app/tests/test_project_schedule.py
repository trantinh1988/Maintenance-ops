"""Tests for Schedule Engine — FS, cycle detection, multi-level shift."""
from datetime import date

from django.test import TestCase

from app.models import Project, ProjectPhase, ProjectScheduleDependency
from app.services.project_orchestrator import apply_schedule_change
from app.services.schedule.dependency_graph import validate_no_cycle_for_project
from app.services.schedule.entity_ref import EntityRef
from app.services.schedule.schedule_engine import ManualScheduleModeError, ScheduleEngine


class DependencyGraphTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(code='SCH01', name='Schedule Test')
        self.phase_a = ProjectPhase.objects.create(
            project=self.project, name='Phase A', order=1,
            start_date=date(2026, 1, 1), planned_end_date=date(2026, 1, 31),
        )
        self.phase_b = ProjectPhase.objects.create(
            project=self.project, name='Phase B', order=2,
            start_date=date(2026, 2, 1), planned_end_date=date(2026, 2, 28),
        )

    def test_reject_circular_dependency(self):
        ProjectScheduleDependency.objects.create(
            project=self.project,
            predecessor_type='phase', predecessor_id=self.phase_a.id,
            successor_type='phase', successor_id=self.phase_b.id,
            dependency_type='FS',
        )
        cycle = validate_no_cycle_for_project(
            self.project.id,
            EntityRef('phase', self.phase_b.id),
            EntityRef('phase', self.phase_a.id),
        )
        self.assertIsNotNone(cycle)

    def test_allow_valid_dependency(self):
        cycle = validate_no_cycle_for_project(
            self.project.id,
            EntityRef('phase', self.phase_a.id),
            EntityRef('phase', self.phase_b.id),
        )
        self.assertIsNone(cycle)


class ScheduleEngineTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(
            code='SCH02', name='Auto Schedule', schedule_mode='auto',
            start_date=date(2026, 1, 1), planned_end_date=date(2026, 3, 31),
        )
        self.phase_a = ProjectPhase.objects.create(
            project=self.project, name='Phase A', order=1,
            start_date=date(2026, 1, 1), planned_end_date=date(2026, 1, 15),
        )
        self.phase_b = ProjectPhase.objects.create(
            project=self.project, name='Phase B', order=2,
            start_date=date(2026, 1, 16), planned_end_date=date(2026, 1, 31),
        )
        ProjectScheduleDependency.objects.create(
            project=self.project,
            predecessor_type='phase', predecessor_id=self.phase_a.id,
            successor_type='phase', successor_id=self.phase_b.id,
            dependency_type='FS', lag_days=0,
        )

    def test_preview_shifts_fs_successor_phase(self):
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-20',
            'old_value': '2026-01-15',
        }
        result = ScheduleEngine.preview(self.project.id, trigger)
        self.assertTrue(result.preview)
        self.assertGreater(result.impact_summary.phases_affected, 0)

        phase_b_change = next(
            (c for c in result.changes if c['entity_type'] == 'phase' and c['entity_id'] == self.phase_b.id),
            None,
        )
        self.assertIsNotNone(phase_b_change)

    def test_manual_mode_rejects_preview(self):
        self.project.schedule_mode = 'manual'
        self.project.save()
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-20',
        }
        with self.assertRaises(ManualScheduleModeError):
            ScheduleEngine.preview(self.project.id, trigger)

    def test_apply_persists_and_orchestrator_recalculates(self):
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-20',
        }
        result = apply_schedule_change(self.project.id, trigger, user=None)
        self.assertNotIn('error', result)
        self.assertIn('rollup', result)
        self.phase_b.refresh_from_db()
        self.assertGreaterEqual(self.phase_b.start_date, date(2026, 1, 21))
