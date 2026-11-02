"""Công thức KPI 0–100 (services/staff_kpi.py) — không cần DB."""
from datetime import date

from django.test import SimpleTestCase

from app.services import staff_kpi as k


def _job(source, roles, start, end=None, weights=None, credit_only=False):
    return {
        'source': source, 'roles': set(roles), 'start': start, 'end': end or start,
        'day_weights': weights or {}, 'credit_only': credit_only,
    }


class StaffKpiFormulaTests(SimpleTestCase):
    def test_each_job_counts_at_least_one_shift(self):
        self.assertEqual(k.job_workload_days(0), 0)
        self.assertEqual(k.job_workload_days(0.25), 0.5)
        self.assertEqual(k.job_workload_days(23), 23)

    def test_two_short_jobs_same_day_equal_one_day_not_two(self):
        until = date(2026, 9, 30)
        half = {'2026-09-02': 0.5}
        jobs = [_job('incident', {'worker'}, date(2026, 9, 2), weights=half) for _ in range(2)]
        self.assertAlmostEqual(sum(k.job_points(j, until) for j in jobs), 1.3)

    def test_full_month_project_and_many_short_jobs_both_reach_standard(self):
        """Làm cả tháng trên một dự án hay nhiều việc ngắn mỗi ngày đều đạt đủ khối lượng."""
        until = date(2026, 10, 26)
        workdays = len(k.available_days(date(2026, 10, 1), until, set()))
        project = [_job('project', {'worker'}, date(2026, 10, 1), date(2026, 10, 26))]
        short = [_job('maintenance', {'worker'}, d) for d in k.available_days(date(2026, 10, 1), until, set())]
        for jobs in (project, short):
            res = k.compute_kpi(jobs=jobs, due_jobs={}, leave_days=0, workdays=workdays, until=until)
            self.assertEqual(res['utilization'], 100)
            self.assertGreaterEqual(res['output_rate'], 85)

    def test_field_days_capped_one_per_day(self):
        day = date(2026, 9, 2)
        jobs = [
            _job('maintenance', {'worker'}, day),
            _job('incident', {'worker'}, day),
            _job('repair', {'worker'}, day, weights={'2026-09-03': 0.5}),
            _job('construction', {'worker'}, day, weights={'2026-09-03': 0.5}),
        ]
        days = k.field_day_map(jobs)
        self.assertEqual(days, {'2026-09-02': 1.0, '2026-09-03': 1.0})

    def test_lead_credit_without_grid_is_not_a_field_day(self):
        jobs = [_job('construction', {'lead'}, date(2026, 9, 2), credit_only=True)]
        self.assertEqual(k.field_day_map(jobs), {})
        self.assertEqual(k.job_days_elapsed(jobs[0], date(2026, 9, 30)), 1.0)

    def test_future_days_not_counted(self):
        job = _job('construction', {'worker'}, date(2026, 9, 20), date(2026, 9, 30))
        self.assertEqual(k.job_days_elapsed(job, date(2026, 9, 24)), 5.0)
        self.assertEqual(len(k.field_day_map([job], date(2026, 9, 24))), 5)

    def test_leave_is_not_penalized(self):
        jobs = [_job('maintenance', {'worker'}, date(2026, 9, d)) for d in range(1, 11)]
        full = k.compute_kpi(jobs=jobs, due_jobs={}, leave_days=0, workdays=20, until=date(2026, 9, 30))
        on_leave = k.compute_kpi(jobs=jobs, due_jobs={}, leave_days=10, workdays=20, until=date(2026, 9, 30))
        self.assertGreater(on_leave['score'], full['score'])
        self.assertEqual(on_leave['utilization'], 100)

    def test_completion_rate_and_grade(self):
        jobs = [_job('repair', {'worker'}, date(2026, 9, d)) for d in range(1, 21)]
        due = {('repair', 1): True, ('repair', 2): False}
        res = k.compute_kpi(jobs=jobs, due_jobs=due, leave_days=0, workdays=20, until=date(2026, 9, 30))
        self.assertEqual(res['completion_rate'], 50)
        self.assertEqual(res['parts']['completion'], 10.0)
        self.assertEqual(res['parts']['utilization'], 30.0)
        # Không có lưới ca → mỗi phiếu tính trọn ngày: 20 × 1,15 ≥ chuẩn 20
        self.assertEqual(res['parts']['output'], 40.0)
        self.assertEqual(res['parts']['lead'], 0.0)
        self.assertEqual(res['score'], 80.0)
        self.assertEqual(res['grade'], 'B')

    def test_no_available_days_gives_no_score(self):
        res = k.compute_kpi(jobs=[], due_jobs={}, leave_days=0, workdays=0, until=date(2026, 9, 30))
        self.assertIsNone(res['score'])
        self.assertIsNone(res['grade'])

    def test_available_days_skip_sunday_and_holiday(self):
        days = k.available_days(date(2026, 9, 1), date(2026, 9, 7), {date(2026, 9, 2)})
        # 1–7/9/2026: CN 6/9, lễ 2/9
        self.assertEqual(len(days), 5)


class StaffKpiLeadRuleTests(SimpleTestCase):
    def test_solo_lead_worker_gets_no_lead_bonus(self):
        until = date(2026, 9, 30)
        solo = _job('construction', {'lead', 'worker'}, date(2026, 9, 2))
        solo['solo'] = True
        team = _job('construction', {'lead', 'worker'}, date(2026, 9, 2))
        team['solo'] = False
        lead_only = _job('construction', {'lead'}, date(2026, 9, 2))
        self.assertEqual(k.job_points(solo, until), 1.0)
        self.assertEqual(k.job_points(team, until), 1.75)
        self.assertEqual(k.job_points(lead_only, until), 0.75)

    def test_period_shorter_than_a_week_is_not_scored(self):
        jobs = [_job('repair', {'worker'}, date(2026, 9, 2))]
        res = k.compute_kpi(jobs=jobs, due_jobs={}, leave_days=0, workdays=1, until=date(2026, 9, 2))
        self.assertIsNone(res['score'])
        self.assertTrue(res['too_short'])
        # Phiếu không có lưới ca → trọn 1 ngày × 1,15
        self.assertEqual(res['output_points'], 1.15)


class StaffKpiLeadershipTests(SimpleTestCase):
    def test_lead_and_worker_with_team_outranks_worker_only(self):
        """Trường hợp 9/2026: Nam vừa PT vừa TH dự án (đội 8 người) > Liêu chỉ TH, cùng đủ ngày công."""
        until = date(2026, 9, 30)
        start, end = date(2026, 9, 1), date(2026, 9, 26)
        nam = _job('project', {'lead', 'worker'}, start, end)
        nam['solo'] = False
        lieu = _job('project', {'worker'}, start, end)
        res_nam = k.compute_kpi(jobs=[nam], due_jobs={}, leave_days=0, workdays=23, until=until)
        res_lieu = k.compute_kpi(jobs=[lieu], due_jobs={}, leave_days=0, workdays=23, until=until)
        self.assertEqual(res_nam['score'], 100.0)
        self.assertEqual(res_lieu['score'], 90.0)
        self.assertEqual(res_lieu['grade'], 'A')
        self.assertGreater(res_nam['lead_points'], 0)
        self.assertEqual(res_lieu['lead_points'], 0)
