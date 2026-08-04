"""Tests for Schedule Engine — FS/SS/FF/SF, lag/lead, constraints, cycle detection."""
from datetime import date

from django.test import TestCase

from app.models import Project, ProjectPhase, ProjectScheduleDependency, ProjectTask
from app.services.project_orchestrator import apply_schedule_change
from app.services.schedule.dependency_graph import validate_no_cycle_for_project
from app.services.schedule.dependency_rules import (
    dependency_bounds,
    fs_required_start,
    resolve_asap_dates,
)
from app.services.schedule.entity_ref import EntityRef
from app.services.schedule.schedule_engine import ManualScheduleModeError, ScheduleEngine
from app.services.schedule.schedule_state import ScheduleState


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


class DependencyRulesUnitTests(TestCase):
    def test_fs_required_start_with_lag_and_lead(self):
        finish = date(2026, 1, 10)
        self.assertEqual(fs_required_start(finish, 0), date(2026, 1, 11))
        self.assertEqual(fs_required_start(finish, 2), date(2026, 1, 13))
        # Lead (negative lag): earlier than day-after-finish
        self.assertEqual(fs_required_start(finish, -2), date(2026, 1, 9))

    def test_ss_ff_sf_bounds(self):
        start = date(2026, 2, 1)
        finish = date(2026, 2, 10)
        ss = dependency_bounds('SS', 0, start, finish)
        self.assertEqual(ss.min_start, date(2026, 2, 1))
        ff = dependency_bounds('FF', 1, start, finish)
        self.assertEqual(ff.min_finish, date(2026, 2, 11))
        sf = dependency_bounds('SF', 0, start, finish)
        self.assertEqual(sf.min_finish, date(2026, 2, 1))

    def test_resolve_asap_pulls_and_pushes(self):
        from app.services.schedule.dependency_rules import DateBounds
        # Push later
        start, finish = resolve_asap_dates(
            date(2026, 1, 1), date(2026, 1, 5),
            DateBounds(min_start=date(2026, 1, 10)),
        )
        self.assertEqual(start, date(2026, 1, 10))
        self.assertEqual(finish, date(2026, 1, 14))
        # Pull earlier (ASAP)
        start, finish = resolve_asap_dates(
            date(2026, 1, 20), date(2026, 1, 24),
            DateBounds(min_start=date(2026, 1, 10)),
        )
        self.assertEqual(start, date(2026, 1, 10))
        self.assertEqual(finish, date(2026, 1, 14))


class ScheduleEngineSprint2Tests(TestCase):
    """SS/FF/SF, pull-back, constraints, A→B→C cascade."""

    def setUp(self):
        self.project = Project.objects.create(
            code='SCHS2', name='Sprint2 Schedule', schedule_mode='auto',
            start_date=date(2026, 1, 1), planned_end_date=date(2026, 3, 31),
        )
        self.phase_a = ProjectPhase.objects.create(
            project=self.project, name='Phase A', order=1,
            start_date=date(2026, 1, 1), planned_end_date=date(2026, 1, 10),
        )
        self.phase_b = ProjectPhase.objects.create(
            project=self.project, name='Phase B', order=2,
            start_date=date(2026, 1, 11), planned_end_date=date(2026, 1, 20),
        )
        self.phase_c = ProjectPhase.objects.create(
            project=self.project, name='Phase C', order=3,
            start_date=date(2026, 1, 21), planned_end_date=date(2026, 1, 30),
        )
        ProjectScheduleDependency.objects.create(
            project=self.project,
            predecessor_type='phase', predecessor_id=self.phase_a.id,
            successor_type='phase', successor_id=self.phase_b.id,
            dependency_type='FS', lag_days=0,
        )
        ProjectScheduleDependency.objects.create(
            project=self.project,
            predecessor_type='phase', predecessor_id=self.phase_b.id,
            successor_type='phase', successor_id=self.phase_c.id,
            dependency_type='FS', lag_days=0,
        )

    def test_fs_chain_push_a_shifts_b_and_c(self):
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-15',
        }
        result = ScheduleEngine.execute(self.project.id, trigger)
        state = ScheduleState.load(self.project.id)
        b_start = state.get_start(EntityRef('phase', self.phase_b.id))
        c_start = state.get_start(EntityRef('phase', self.phase_c.id))
        self.assertEqual(b_start, date(2026, 1, 16))
        self.assertEqual(c_start, date(2026, 1, 26))
        self.assertGreater(result.impact_summary.phases_affected, 0)

    def test_fs_chain_pull_a_earlier_pulls_b_and_c(self):
        """Sprint 2: predecessors finishing earlier pull ASAP successors forward."""
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-05',
        }
        ScheduleEngine.execute(self.project.id, trigger)
        self.phase_b.refresh_from_db()
        self.phase_c.refresh_from_db()
        self.assertEqual(self.phase_b.start_date, date(2026, 1, 6))
        self.assertEqual(self.phase_c.start_date, date(2026, 1, 16))

    def test_ss_dependency_aligns_starts(self):
        ProjectScheduleDependency.objects.all().delete()
        self.phase_b.start_date = date(2026, 1, 20)
        self.phase_b.planned_end_date = date(2026, 1, 29)
        self.phase_b.save()
        ProjectScheduleDependency.objects.create(
            project=self.project,
            predecessor_type='phase', predecessor_id=self.phase_a.id,
            successor_type='phase', successor_id=self.phase_b.id,
            dependency_type='SS', lag_days=0,
        )
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'start_date',
            'new_value': '2026-01-05',
        }
        ScheduleEngine.execute(self.project.id, trigger)
        self.phase_b.refresh_from_db()
        self.assertEqual(self.phase_b.start_date, date(2026, 1, 5))

    def test_lead_negative_lag_fs(self):
        ProjectScheduleDependency.objects.filter(
            successor_type='phase', successor_id=self.phase_b.id,
        ).update(lag_days=-2)
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-10',
        }
        ScheduleEngine.execute(self.project.id, trigger)
        self.phase_b.refresh_from_db()
        # FS + lead -2: start = finish + (-2) + 1 = finish - 1
        self.assertEqual(self.phase_b.start_date, date(2026, 1, 9))

    def test_snet_constraint_blocks_early_start(self):
        self.phase_b.constraint_type = 'SNET'
        self.phase_b.constraint_date = date(2026, 1, 25)
        self.phase_b.save(update_fields=['constraint_type', 'constraint_date'])
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-05',
        }
        ScheduleEngine.execute(self.project.id, trigger)
        self.phase_b.refresh_from_db()
        # FS would want Jan 6, but SNET forces ≥ Jan 25
        self.assertEqual(self.phase_b.start_date, date(2026, 1, 25))

    def test_mso_constraint_on_successor(self):
        self.phase_b.constraint_type = 'MSO'
        self.phase_b.constraint_date = date(2026, 2, 1)
        self.phase_b.save(update_fields=['constraint_type', 'constraint_date'])
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-15',
        }
        ScheduleEngine.execute(self.project.id, trigger)
        self.phase_b.refresh_from_db()
        self.assertEqual(self.phase_b.start_date, date(2026, 2, 1))

    def test_fs_backward_compat_default_dependency_type(self):
        """Existing FS links without type change still cascade."""
        dep = ProjectScheduleDependency.objects.get(
            predecessor_id=self.phase_a.id, successor_id=self.phase_b.id,
        )
        self.assertEqual(dep.dependency_type, 'FS')
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-12',
        }
        ScheduleEngine.preview(self.project.id, trigger)
        # preview must not persist
        self.phase_b.refresh_from_db()
        self.assertEqual(self.phase_b.start_date, date(2026, 1, 11))


class TaskConstraintScheduleTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(
            code='SCHTASK', name='Task Constraints', schedule_mode='auto',
            start_date=date(2026, 3, 1), planned_end_date=date(2026, 4, 30),
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project, name='P1', order=1,
            start_date=date(2026, 3, 1), planned_end_date=date(2026, 3, 31),
        )
        self.task_a = ProjectTask.objects.create(
            project=self.project, phase=self.phase, name='A',
            start_date=date(2026, 3, 1), due_date=date(2026, 3, 5),
        )
        self.task_b = ProjectTask.objects.create(
            project=self.project, phase=self.phase, name='B',
            start_date=date(2026, 3, 6), due_date=date(2026, 3, 10),
        )
        ProjectScheduleDependency.objects.create(
            project=self.project,
            predecessor_type='task', predecessor_id=self.task_a.id,
            successor_type='task', successor_id=self.task_b.id,
            dependency_type='FS',
        )

    def test_task_fs_push(self):
        ScheduleEngine.execute(self.project.id, {
            'entity_type': 'task',
            'entity_id': self.task_a.id,
            'field': 'due_date',
            'new_value': '2026-03-08',
        })
        self.task_b.refresh_from_db()
        self.assertEqual(self.task_b.start_date, date(2026, 3, 9))
