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
        # Không có bảng công → chuyên cần theo ngày có việc: 20/20
        self.assertEqual(res['parts']['attendance'], 20.0)
        self.assertEqual(res['attendance_source'], 'schedule')
        # Không có lưới ca → mỗi phiếu tính trọn ngày: 20 × 1,15 ≥ chuẩn 20
        self.assertEqual(res['parts']['output'], 50.0)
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
        # Phiếu cũ không biết đội: quy mô 1,0 → 1 + 1,1 × 50%
        self.assertAlmostEqual(k.job_points(team, until), 1.55)
        self.assertAlmostEqual(k.job_points(lead_only, until), 0.55)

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


class StaffKpiAttendanceOtTests(SimpleTestCase):
    def _jobs(self):
        return [_job('repair', {'worker'}, date(2026, 9, d)) for d in range(1, 21)]

    def test_absence_on_timesheet_reduces_attendance(self):
        res = k.compute_kpi(
            jobs=self._jobs(), due_jobs={}, leave_days=0, workdays=20, until=date(2026, 9, 30), absent_days=2,
        )
        self.assertEqual(res['attendance_source'], 'timesheet')
        self.assertEqual(res['attendance'], 90)
        self.assertEqual(res['parts']['attendance'], 18.0)

    def test_full_timesheet_attendance_even_with_little_work(self):
        """Đi làm đủ nhưng ít việc: chuyên cần đủ, khối lượng thấp (không trừ hai lần)."""
        jobs = [_job('maintenance', {'worker'}, date(2026, 9, d)) for d in range(1, 6)]
        res = k.compute_kpi(jobs=jobs, due_jobs={}, leave_days=0, workdays=20, until=date(2026, 9, 30), absent_days=0)
        self.assertEqual(res['parts']['attendance'], 20.0)
        self.assertEqual(res['utilization'], 25)
        self.assertLess(res['parts']['output'], 15)

    def test_ot_bonus_capped_and_total_capped_at_100(self):
        worker_only = k.compute_kpi(
            jobs=self._jobs(), due_jobs={}, leave_days=0, workdays=20, until=date(2026, 9, 30),
            absent_days=0, ot_hours=3,
        )
        # mốc = 40 × 20 / 26 = 30,8 giờ → 10 × √(3 / 30,8) = 3,1
        self.assertEqual(worker_only['ot_target'], 30.8)
        self.assertEqual(worker_only['parts']['ot'], 3.1)
        self.assertEqual(worker_only['score'], 93.1)
        lots = k.compute_kpi(
            jobs=self._jobs(), due_jobs={}, leave_days=0, workdays=20, until=date(2026, 9, 30),
            absent_days=0, ot_hours=40,
        )
        self.assertEqual(lots['parts']['ot'], 10.0)
        self.assertEqual(lots['score'], 100.0)

    def _ot_points(self, urgent=0.0, planned=0.0, months=None, workdays=26, leave=0):
        res = k.compute_kpi(
            jobs=self._jobs(), due_jobs={}, leave_days=leave, workdays=workdays, until=date(2026, 9, 30),
            absent_days=0, ot_hours={'urgent': urgent, 'planned': planned, 'months': months or {}},
        )
        return res

    def test_ot_month_of_2_10_50_hours_differ(self):
        """Ví dụ người dùng: tháng đủ 26 ngày, mốc 40 giờ — 2 / 10 / 50 giờ có kế hoạch."""
        self.assertEqual(self._ot_points(planned=2)['parts']['ot'], 2.2)
        self.assertEqual(self._ot_points(planned=10)['parts']['ot'], 5.0)
        self.assertEqual(self._ot_points(planned=50)['parts']['ot'], 10.0)

    def test_urgent_ot_weighs_more_than_planned(self):
        # 10 giờ đột xuất = 15 giờ quy đổi → 10 × √(15 / 40) = 6,1
        res = self._ot_points(urgent=10)
        self.assertEqual(res['ot_weighted'], 15.0)
        self.assertEqual(res['parts']['ot'], 6.1)
        self.assertGreater(res['parts']['ot'], self._ot_points(planned=10)['parts']['ot'])

    def test_ot_target_same_for_everyone_in_period(self):
        """Mốc theo ngày công của kỳ, không trừ phép — nghỉ phép không làm mốc thấp đi."""
        self.assertEqual(self._ot_points(planned=10, leave=4)['ot_target'], 40.0)

    def test_month_over_legal_limit_flagged(self):
        res = self._ot_points(planned=52, months={'2026-09': 52})
        self.assertEqual(res['ot_over_limit'], [{'month': '2026-09', 'hours': 52}])
        self.assertEqual(self._ot_points(planned=30, months={'2026-09': 30})['ot_over_limit'], [])

    def test_no_ot_is_not_penalized(self):
        res = k.compute_kpi(jobs=self._jobs(), due_jobs={}, leave_days=0, workdays=20, until=date(2026, 9, 30))
        self.assertEqual(res['parts']['ot'], 0.0)
        self.assertEqual(res['score'], 90.0)
        self.assertEqual(res['grade'], 'A')


class StaffKpiLeadTeamDaysTests(SimpleTestCase):
    def test_lead_credit_follows_team_days_not_own_grid_days(self):
        until = date(2026, 9, 30)
        team = {f'2026-09-{d:02d}': 1.0 for d in range(1, 11)}
        lead_off_grid = _job('construction', {'lead'}, date(2026, 9, 1), credit_only=True)
        lead_off_grid['lead_days'] = team
        lead_off_grid['lead_team_size'] = {d: 3 for d in team}
        lead_off_grid['worker_days'] = {}
        # 10 ngày đội 3 người làm × 1,0 × 1,1 × 50%
        self.assertAlmostEqual(k.job_points(lead_off_grid, until), 5.5)
        lead_two_days = _job('construction', {'lead', 'worker'}, date(2026, 9, 1), date(2026, 9, 2))
        lead_two_days['worker_days'] = {'2026-09-01': 1.0, '2026-09-02': 1.0}
        lead_two_days['lead_days'] = team
        lead_two_days['lead_team_size'] = {d: 3 for d in team}
        worker, lead = k.job_points_split(lead_two_days, until)
        self.assertAlmostEqual(worker, 2.0)
        self.assertAlmostEqual(lead, 5.5)

    def test_team_size_factor(self):
        self.assertEqual([k.team_factor(n) for n in (0, 1, 2, 3, 4, 10)], [0.0, 0.5, 1.0, 1.0, 1.5, 1.5])

    def test_overlapping_days_split_across_jobs(self):
        until = date(2026, 10, 31)
        a = _job('project', {'worker'}, date(2026, 10, 29))
        a['worker_days'] = {'2026-10-29': 1.0}
        b = _job('construction', {'worker'}, date(2026, 10, 29))
        b['worker_days'] = {'2026-10-29': 1.0}
        k.apportion_days([a, b])
        self.assertAlmostEqual(k.job_worker_days(a, until) + k.job_worker_days(b, until), 1.0)
        # ba việc nửa buổi cùng ngày (30/10) → mỗi việc 1/3
        jobs = []
        for src in ('incident', 'construction', 'construction'):
            j = _job(src, {'worker'}, date(2026, 10, 30))
            j['worker_days'] = {'2026-10-30': 0.5}
            jobs.append(j)
        k.apportion_days(jobs)
        self.assertAlmostEqual(sum(k.job_worker_days(j, until) for j in jobs), 1.0)


class StaffKpiAttendanceByDayTests(SimpleTestCase):
    """Chuyên cần theo từng ngày = bảng công + lưới (N/S/C) + nghỉ phép (chốt 2026-11-14)."""

    days = [date(2026, 10, d) for d in (1, 2, 3, 5, 6, 7)]  # T5 T6 T7 T2 T3 T4
    until = date(2026, 10, 31)

    def _job(self, weights, roles=('worker',)):
        job = _job('construction', set(roles), date(2026, 10, 1), weights=weights)
        return job

    def test_each_day_type(self):
        jobs = [self._job({'2026-10-01': 1.0, '2026-10-02': 0.5, '2026-10-03': 0.5, '2026-10-07': 1.0})]
        sheet = {
            '2026-10-01': 'FULL',       # N + cả ngày trên lưới → 1/1
            '2026-10-02': 'FULL',       # N + chỉ ca sáng → 0,5/1 (thiếu 0,5)
            '2026-10-03': 'MORNING',    # nghỉ phép sáng + ca chiều → 0,5/0,5
            '2026-10-05': 'LEAVE',      # nghỉ phép cả ngày → bỏ
            '2026-10-06': 'FULL',       # N mà không có việc → 0/1
            '2026-10-07': 'ABSENT',     # vắng X (dù lưới có tên) → 0/1
        }
        att = k.attendance_by_day(jobs, self.days, sheet, self.until)
        self.assertEqual(att, {'need': 4.5, 'present': 2.0, 'idle': 1.0, 'short': 0.5, 'absent': 1.0})

    def test_lead_days_count_as_present(self):
        lead = self._job({}, roles=('lead',))
        lead['credit_only'] = True
        lead['lead_days'] = {'2026-10-06': 1.0}
        att = k.attendance_by_day([lead], self.days, {'2026-10-06': 'FULL'}, self.until)
        self.assertEqual(att['present'], 1.0)

    def test_compute_kpi_uses_daily_attendance(self):
        jobs = [self._job({d.isoformat(): 1.0 for d in self.days[:3]})]
        res = k.compute_kpi(
            jobs=jobs, due_jobs={}, leave_days=0, workdays=6, until=self.until,
            workday_list=self.days, sheet_days={d.isoformat(): 'FULL' for d in self.days},
        )
        self.assertEqual((res['attendance_present'], res['attendance_need'], res['idle_days']), (3.0, 6.0, 3.0))
        self.assertEqual(res['attendance'], 50)
        self.assertEqual(res['parts']['attendance'], 10.0)
        # Không có bảng công (Đội ngoài) → mọi ngày phải có mặt 1
        no_sheet = k.compute_kpi(
            jobs=jobs, due_jobs={}, leave_days=0, workdays=6, until=self.until, workday_list=self.days,
        )
        self.assertEqual(no_sheet['attendance_source'], 'schedule')
        self.assertEqual(no_sheet['attendance'], 50)
