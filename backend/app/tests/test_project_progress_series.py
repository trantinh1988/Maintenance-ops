"""Tests for progress series S-curve / burndown (Sprint 6)."""
from datetime import date

from django.test import TestCase

from app.models import Project, ProjectPhase, ProjectTask
from app.services.project_earned_value import compute_earned_value
from app.services.project_progress_series import compute_progress_series


class ProgressSeriesTests(TestCase):
    def setUp(self):
        self.project = Project.objects.create(
            code='PS01',
            name='Series Test',
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 2, 28),
            overall_progress=40,
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project, name='Phase 1', order=1,
        )
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task A',
            planned_effort=100,
            progress_percent=40,
            start_date=date(2026, 1, 1),
            due_date=date(2026, 2, 28),
            status='in_progress',
        )
        self.as_of = date(2026, 1, 31)

    def test_series_has_pv_ev_remaining(self):
        data = compute_progress_series(self.project.id, as_of=self.as_of, points=12)
        self.assertEqual(data['project_id'], self.project.id)
        self.assertEqual(data['bac'], 100.0)
        self.assertGreaterEqual(len(data['series']), 2)
        first = data['series'][0]
        self.assertIn('pv', first)
        self.assertIn('ev', first)
        self.assertIn('remaining', first)
        self.assertIn('is_forecast', first)

    def test_pv_monotone_non_decreasing(self):
        data = compute_progress_series(self.project.id, as_of=self.as_of, points=16)
        pvs = [p['pv'] for p in data['series']]
        for i in range(1, len(pvs)):
            self.assertGreaterEqual(pvs[i] + 1e-6, pvs[i - 1])

    def test_point_near_as_of_matches_earned_value_ev(self):
        evm = compute_earned_value(self.project.id, as_of=self.as_of)
        data = compute_progress_series(self.project.id, as_of=self.as_of, points=24)
        # Find sample on/before as_of closest to as_of
        past = [p for p in data['series'] if p['date'] <= self.as_of.isoformat()]
        self.assertTrue(past)
        nearest = past[-1]
        # At as_of, back-cast EV should equal current EV (elapsed_sample == elapsed_today)
        self.assertAlmostEqual(nearest['ev'], evm.ev, places=1)

    def test_forecast_flags_after_as_of(self):
        data = compute_progress_series(self.project.id, as_of=self.as_of, points=20)
        forecasts = [p for p in data['series'] if p['is_forecast']]
        actuals = [p for p in data['series'] if not p['is_forecast']]
        self.assertTrue(actuals)
        self.assertTrue(forecasts)
