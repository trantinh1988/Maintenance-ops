"""Production stability — transaction, concurrency, events, engine interface."""
from datetime import date
from unittest.mock import patch

from django.test import TestCase

from app.models import Project, ProjectPhase, ProjectScheduleDependency, ProjectScheduleLog
from app.services.engines.registry import get_engine, list_engines
from app.services.project_concurrency import ProjectVersionConflictError, bump_project_version
from app.services.project_events import ProjectUpdatedEvent, dispatch_project_updated
from app.services.project_orchestrator import apply_schedule_change, preview_schedule_change
from app.services.project_recalc_executor import RecalculateExecutor


class EngineInterfaceTests(TestCase):
    def test_all_engines_expose_validate_preview_execute(self):
        for name in list_engines():
            engine = get_engine(name)
            self.assertTrue(hasattr(engine, 'validate'))
            self.assertTrue(hasattr(engine, 'preview'))
            self.assertTrue(hasattr(engine, 'execute'))
            self.assertEqual(engine.name, name)

    def test_schedule_engine_validate_rejects_manual_mode(self):
        project = Project.objects.create(code='ENG01', name='Engine Test', schedule_mode='manual')
        engine = get_engine('schedule')
        result = engine.validate({
            'project_id': project.id,
            'trigger': {
                'entity_type': 'phase',
                'entity_id': 1,
                'field': 'planned_end_date',
                'new_value': '2026-01-01',
            },
        })
        self.assertFalse(result.valid)


class ConcurrencyTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(code='VER01', name='Version Test', schedule_mode='auto')

    def test_version_conflict_on_stale_client(self):
        with self.assertRaises(ProjectVersionConflictError):
            preview_schedule_change(
                self.project.id,
                {
                    'entity_type': 'phase',
                    'entity_id': 999,
                    'field': 'planned_end_date',
                    'new_value': '2026-01-01',
                },
                expected_version=99,
            )

    def test_bump_version_increments(self):
        v1 = bump_project_version(self.project.id)
        self.assertEqual(v1, 2)
        v2 = bump_project_version(self.project.id)
        self.assertEqual(v2, 3)


class TransactionRollbackTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(
            code='TX01', name='Transaction Test', schedule_mode='auto',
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

    @patch('app.services.project_orchestrator.RecalculateExecutor.execute_for_apply')
    def test_apply_rolls_back_schedule_and_log_on_recalc_failure(self, mock_recalc):
        mock_recalc.return_value = type('R', (), {'result': None, 'to_dict': lambda s: {}})()
        old_end = self.phase_a.planned_end_date
        trigger = {
            'entity_type': 'phase',
            'entity_id': self.phase_a.id,
            'field': 'planned_end_date',
            'new_value': '2026-01-20',
        }
        with self.assertRaises(RuntimeError):
            apply_schedule_change(self.project.id, trigger)
        self.phase_a.refresh_from_db()
        self.assertEqual(self.phase_a.planned_end_date, old_end)
        self.assertEqual(ProjectScheduleLog.objects.filter(committed=True).count(), 0)


class DomainEventTests(TestCase):
    def test_dispatch_project_updated_event(self):
        received = []

        def handler(event):
            received.append(event)

        from app.services import project_events
        project_events.register_project_updated_handler(handler)
        try:
            dispatch_project_updated(ProjectUpdatedEvent(
                project_id=1, version=2, source='test',
            ))
        finally:
            project_events._handlers.remove(handler)

        self.assertEqual(len(received), 1)
        self.assertEqual(received[0].project_id, 1)


class RecalculateExecutorTests(TestCase):
    def test_small_project_plans_sync(self):
        project = Project.objects.create(code='RC01', name='Recalc Small')
        plan = RecalculateExecutor.plan(project.id)
        self.assertEqual(plan.mode, 'sync')
