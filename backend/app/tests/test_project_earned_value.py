"""Tests for Earned Value metrics (Sprint 7)."""
from datetime import date

from django.test import TestCase

from app.models import Project, ProjectPhase, ProjectTask
from app.services.project_earned_value import compute_earned_value


class EarnedValueTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(
            code='EV01',
            name='EV Test',
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 3, 31),
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project, name='Phase 1', order=1,
        )
        self.task_a = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task A',
            planned_effort=100,
            progress_percent=50,
            planned_progress=40,
            start_date=date(2026, 1, 1),
            due_date=date(2026, 1, 31),
        )
        self.task_b = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task B',
            planned_effort=50,
            actual_effort=30,
            progress_percent=80,
            planned_progress=60,
            start_date=date(2026, 2, 1),
            due_date=date(2026, 2, 28),
        )

    def test_compute_bac_from_planned_effort(self):
        evm = compute_earned_value(self.project.id)
        self.assertEqual(evm.bac, 150.0)

    def test_pv_ev_ac(self):
        evm = compute_earned_value(self.project.id)
        # PV = 100*0.4 + 50*0.6 = 70
        self.assertEqual(evm.pv, 70.0)
        # EV = 100*0.5 + 50*0.8 = 90
        self.assertEqual(evm.ev, 90.0)
        # AC = implied(50) + explicit(30) = 80
        self.assertEqual(evm.ac, 80.0)

    def test_spi_and_cpi(self):
        evm = compute_earned_value(self.project.id)
        self.assertEqual(evm.evm_spi, round(90 / 70, 2))
        self.assertEqual(evm.cpi, round(90 / 80, 2))
        self.assertEqual(evm.sv, 20.0)
        self.assertEqual(evm.cv, 10.0)
