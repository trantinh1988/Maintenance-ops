"""Kế hoạch gốc & tiến độ (services/work_plan.py) — người dùng chốt 2026-11-14."""
from datetime import date, datetime, timedelta

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import (
    ConstructionWork, ConstructionWorkDailyStaffing, User, WorkPlanBaseline, WorkPlanSettings,
)
from app.services import work_plan as wp
from app.services.staff_assignment_stats_service import StaffAssignmentStatsService


def _dt(d, hour=17):
    return timezone.make_aware(datetime.combine(d, datetime.min.time().replace(hour=hour)))


def _row(kind, start, end, **kw):
    return WorkPlanBaseline(source_type=kind, source_id=1, planned_start=_dt(start, 8), planned_end=_dt(end),
                            original_end=_dt(end), **kw)


class EvaluateTests(SimpleTestCase):
    until = date(2026, 12, 31)

    def test_early_on_time_and_late_tiers(self):
        # 2/11 (T2) → 13/11 (T6) = 11 ngày Thứ 2–7
        row = _row('construction', date(2026, 11, 2), date(2026, 11, 13))
        early = wp.evaluate(row, True, _dt(date(2026, 11, 11)), self.until, set())
        self.assertEqual((early['status'], early['score'], early['planned_days'], early['actual_days']),
                         ('early', 1.0, 11, 9))
        self.assertEqual(early['factor'], 1.222)
        on_time = wp.evaluate(row, True, _dt(date(2026, 11, 13)), self.until, set())
        self.assertEqual((on_time['status'], on_time['factor']), ('on_time', 1.0))
        late1 = wp.evaluate(row, True, _dt(date(2026, 11, 14)), self.until, set())  # trễ 1 ngày (T7)
        self.assertEqual((late1['status'], late1['late_days'], late1['score']), ('late', 1, 0.8))
        late3 = wp.evaluate(row, True, _dt(date(2026, 11, 17)), self.until, set())  # trễ 3 ngày ≈ 27%
        self.assertEqual((late3['late_days'], late3['score']), (3, 0.5))
        late6 = wp.evaluate(row, True, _dt(date(2026, 11, 20)), self.until, set())
        self.assertEqual(late6['score'], 0.0)
        self.assertEqual(late6['factor'], 0.8)  # sàn 0,8

    def test_overdue_not_done_and_not_yet_due(self):
        row = _row('construction', date(2026, 11, 2), date(2026, 11, 6))
        overdue = wp.evaluate(row, False, None, date(2026, 11, 10), set())
        self.assertEqual((overdue['status'], overdue['score']), ('overdue', 0.0))
        pending = wp.evaluate(row, False, None, date(2026, 11, 4), set())
        self.assertEqual((pending['status'], pending['score']), ('open', None))
        # xong sau mốc xem → tại mốc xem coi như chưa xong
        later = wp.evaluate(row, True, _dt(date(2026, 11, 12)), date(2026, 11, 10), set())
        self.assertEqual(later['status'], 'overdue')

    def test_late_start_not_penalized_and_example_30_percent(self):
        # Dự kiến 2/11 → 6/11 = 5 ngày; lưới bắt đầu 5/11, xong 10/11 = 5 ngày thực tế → đúng tiến độ
        row = _row('construction', date(2026, 11, 2), date(2026, 11, 6))
        res = wp.evaluate(row, True, _dt(date(2026, 11, 10)), self.until, set(), actual_start=date(2026, 11, 5))
        self.assertEqual((res['status'], res['actual_days'], res['score']), ('on_time', 5, 1.0))
        # Ví dụ người dùng: dự kiến 10 ngày, xong trong 7 → vượt 3 ngày (30%), hệ số 10/7 → 1,25
        ten = _row('construction', date(2026, 11, 2), date(2026, 11, 12))
        self.assertEqual(wp.evaluate(ten, False, None, self.until, set())['planned_days'], 10)
        fast = wp.evaluate(ten, True, _dt(date(2026, 11, 9)), self.until, set())
        self.assertEqual((fast['status'], fast['early_days'], fast['factor']), ('early', 3, 1.25))

    def test_half_days_follow_shift_bounds(self):
        # 18/11 13:00 (chỉ ca chiều) → 26/11 17:00, bỏ CN 22/11 và lễ 24/11 = 6,5 ngày
        hol = {date(2026, 11, 24)}
        start, end = _dt(date(2026, 11, 18), 13), _dt(date(2026, 11, 26))
        self.assertEqual(wp.plan_days(start, end, hol), 6.5)
        # Thứ 7 vẫn là ngày làm việc
        self.assertEqual(wp.plan_days(_dt(date(2026, 11, 21), 8), _dt(date(2026, 11, 21), 16), set()), 1)
        # Gọn một buổi = 0,5
        self.assertEqual(wp.plan_days(_dt(date(2026, 11, 19), 8), _dt(date(2026, 11, 19), 11), set()), 0.5)
        self.assertEqual(wp.plan_days(_dt(date(2026, 11, 19), 13), _dt(date(2026, 11, 19), 17), set()), 0.5)
        # Chiều ngược: 6,5 ngày từ 18/11 13:00 → 26/11 hết giờ HC
        self.assertEqual(wp.end_for_days(start, 6.5, hol), datetime(2026, 11, 26, 17, 0))
        # 1 ngày từ 13:00 → hết ca sáng hôm sau
        self.assertEqual(wp.end_for_days(start, 1, hol), datetime(2026, 11, 19, 11, 30))
        # 0,5 ngày từ 08:00 → 11:30; ngày kết thúc rơi vào T7 → 16:00
        self.assertEqual(wp.end_for_days(_dt(date(2026, 11, 19), 8), 0.5, set()), datetime(2026, 11, 19, 11, 30))
        self.assertEqual(wp.end_for_days(_dt(date(2026, 11, 19), 8), 3, set()), datetime(2026, 11, 21, 16, 0))

    def test_half_day_actual(self):
        row = _row('repair', date(2026, 11, 19), date(2026, 11, 20))  # 2 ngày
        res = wp.evaluate(row, True, _dt(date(2026, 11, 20), 11), self.until, set())
        self.assertEqual(res['actual_days'], 1.5)
        self.assertEqual(res['early_days'], 0.5)
        half = wp.evaluate(row, True, _dt(date(2026, 11, 20)), self.until, set(), date(2026, 11, 19), True)
        self.assertEqual(half['actual_days'], 1.5)

    def test_add_workdays(self):
        self.assertEqual(wp.add_workdays(date(2026, 11, 2), 10, set()), date(2026, 11, 12))
        self.assertEqual(wp.add_workdays(date(2026, 11, 2), 10, {date(2026, 11, 5)}), date(2026, 11, 13))

    def test_excused_delay(self):
        row = _row('construction', date(2026, 11, 2), date(2026, 11, 6), delay_reason='material')
        res = wp.evaluate(row, True, _dt(date(2026, 11, 20)), self.until, set())
        self.assertEqual((res['score'], res['factor'], res['excused']), (1.0, 1.0, True))
        team = _row('construction', date(2026, 11, 2), date(2026, 11, 6), delay_reason='team')
        self.assertEqual(wp.evaluate(team, True, _dt(date(2026, 11, 20)), self.until, set())['score'], 0.0)

    def test_incident_by_hours(self):
        start = _dt(date(2026, 11, 2), 8)
        row = WorkPlanBaseline(source_type='incident', source_id=1, planned_start=start,
                               planned_end=start + timedelta(hours=8), original_end=start + timedelta(hours=8))
        ok = wp.evaluate(row, True, start + timedelta(hours=7), self.until, set())
        self.assertEqual((ok['score'], ok['factor']), (1.0, 1.0))
        half = wp.evaluate(row, True, start + timedelta(hours=11), self.until, set())  # trễ 3h ≤ 4h
        self.assertEqual((half['score'], half['factor']), (0.5, 1.0))
        bad = wp.evaluate(row, True, start + timedelta(hours=20), self.until, set())
        self.assertEqual(bad['score'], 0.0)


class CaptureAndKpiTests(TestCase):
    def setUp(self):
        WorkPlanSettings.objects.update_or_create(pk=1, defaults={'started_on': date(2026, 10, 1)})
        self.lead = User.objects.create_user(
            username='pl_lead', email='pl_lead@test.com', password='x', full_name='PT Kế hoạch',
            role=UserRole.TECHNICIAN, department='Kỹ thuật', status='active', employee_code='PL01',
        )
        self.worker = User.objects.create_user(
            username='pl_worker', email='pl_worker@test.com', password='x', full_name='Thợ Kế hoạch',
            role=UserRole.TECHNICIAN, department='Kỹ thuật', status='active', employee_code='PL02',
        )

    def test_capture_takes_plan_before_edit_and_ignores_later_edits(self):
        today = timezone.localdate()
        cw = ConstructionWork.objects.create(
            name='HM chụp', building_name='Site', leader=self.lead, employee_ids=[self.worker.id],
            start_date=_dt(today, 8), end_date=_dt(today + timedelta(days=5)), status='pending',
        )
        base = WorkPlanBaseline.objects.get(source_type='construction', source_id=cw.id)
        self.assertEqual(timezone.localtime(base.planned_end).date(), today + timedelta(days=5))
        cw.end_date = _dt(today + timedelta(days=12))
        cw.save()
        base.refresh_from_db()
        # sửa hạn sau khi bắt đầu không đổi mốc gốc
        self.assertEqual(timezone.localtime(base.planned_end).date(), today + timedelta(days=5))
        with self.assertRaises(wp.PlanError):
            wp.extend('construction', cw.id, self.lead, (today + timedelta(days=9)).isoformat(), '')
        wp.extend('construction', cw.id, self.lead, (today + timedelta(days=9)).isoformat(), 'Khách đổi thiết kế')
        base.refresh_from_db()
        self.assertEqual(timezone.localtime(base.planned_end).date(), today + timedelta(days=9))
        wp.extend('construction', cw.id, self.lead, None, 'Thêm hạng mục', planned_days=40)
        base.refresh_from_db()
        self.assertGreater(timezone.localtime(base.planned_end).date(), today + timedelta(days=40))
        self.assertEqual(timezone.localtime(base.original_end).date(), today + timedelta(days=5))
        self.assertEqual(len(base.extensions), 2)

    def test_planned_days_saved_without_dates_then_locked_at_start(self):
        """«Số ngày thực hiện» lưu riêng (2026-11-19): lưu được khi chưa có ngày, chốt khi việc bắt đầu,
        KPI dùng số đã chốt chứ không theo ngày trên phiếu."""
        from app.models import WorkPlanTarget
        from app.serializers import ConstructionWorkSerializer

        ser = ConstructionWorkSerializer(data={
            'name': 'HM chưa có ngày', 'building_name': 'Site', 'status': 'pending', 'planned_days': '6,5',
        })
        self.assertTrue(ser.is_valid(), ser.errors)
        cw = ser.save()
        self.assertEqual(float(WorkPlanTarget.objects.get(source_type='construction', source_id=cw.id).planned_days), 6.5)
        info = wp.days_info('construction', cw.id)
        self.assertEqual(info['planned_days'], 6.5)
        self.assertFalse(info['locked'])

        # Thêm ngày (đã bắt đầu) → lần lưu đó chụp kế hoạch nhưng giờ cũ trống → lần lưu sau chụp + chốt 6,5
        today = timezone.localdate()
        upd = ConstructionWorkSerializer(cw, data={'start_date': _dt(today, 8), 'end_date': _dt(today + timedelta(days=20)),
                                                   'planned_days': '6,5'}, partial=True)
        self.assertTrue(upd.is_valid(), upd.errors)
        upd.save()
        cw.refresh_from_db()
        cw.save()
        target = WorkPlanTarget.objects.get(source_type='construction', source_id=cw.id)
        self.assertEqual(float(target.baseline_days), 6.5)
        # Sửa số trên phiếu sau khi bắt đầu không đổi số đã chốt
        upd = ConstructionWorkSerializer(cw, data={'planned_days': '12'}, partial=True)
        self.assertTrue(upd.is_valid(), upd.errors)
        upd.save()
        target.refresh_from_db()
        self.assertEqual(float(target.baseline_days), 6.5)
        res = wp.outcomes([('construction', cw.id)], today + timedelta(days=60))
        self.assertEqual(res[('construction', cw.id)]['planned_days'], 6.5)
        # Gia hạn theo số ngày đổi số đã chốt
        wp.extend('construction', cw.id, self.lead, None, 'Khách thêm việc', planned_days='8')
        self.assertEqual(wp.days_info('construction', cw.id)['locked_days'], 8)

    def test_create_started_work_locks_days_immediately(self):
        from app.models import WorkPlanTarget
        from app.serializers import ConstructionWorkSerializer

        today = timezone.localdate()
        ser = ConstructionWorkSerializer(data={
            'name': 'HM bắt đầu ngay', 'building_name': 'Site', 'status': 'pending', 'planned_days': 3,
            'start_date': _dt(today, 8), 'end_date': _dt(today + timedelta(days=2)),
        })
        self.assertTrue(ser.is_valid(), ser.errors)
        cw = ser.save()
        self.assertEqual(float(WorkPlanTarget.objects.get(source_type='construction', source_id=cw.id).baseline_days), 3)
        bad = ConstructionWorkSerializer(data={'name': 'x', 'building_name': 'S', 'status': 'pending', 'planned_days': 'abc'})
        self.assertFalse(bad.is_valid())

    def test_no_capture_before_cutoff_or_before_start(self):
        old = ConstructionWork.objects.create(
            name='HM cũ', building_name='Site', leader=self.lead, employee_ids=[],
            start_date=_dt(date(2026, 9, 1), 8), end_date=_dt(date(2026, 9, 10)), status='in_progress',
        )
        future = ConstructionWork.objects.create(
            name='HM sắp tới', building_name='Site', leader=self.lead, employee_ids=[],
            start_date=_dt(timezone.localdate() + timedelta(days=10), 8),
            end_date=_dt(timezone.localdate() + timedelta(days=20)), status='pending',
        )
        self.assertFalse(WorkPlanBaseline.objects.filter(source_id__in=[old.id, future.id]).exists())

    def test_kpi_early_finish_factor_and_late_progress(self):
        early = ConstructionWork.objects.create(
            name='HM xong sớm', building_name='Site', leader=self.lead, employee_ids=[self.worker.id],
            start_date=_dt(date(2026, 11, 2), 8), end_date=_dt(date(2026, 11, 11)), status='completed',
        )
        late = ConstructionWork.objects.create(
            name='HM trễ', building_name='Site', leader=self.lead, employee_ids=[],
            start_date=_dt(date(2026, 10, 26), 8), end_date=_dt(date(2026, 11, 2)), status='completed',
        )
        WorkPlanBaseline.objects.filter(source_id__in=[early.id, late.id]).delete()
        WorkPlanBaseline.objects.create(
            source_type='construction', source_id=early.id, planned_start=_dt(date(2026, 11, 2), 8),
            planned_end=_dt(date(2026, 11, 13)), original_end=_dt(date(2026, 11, 13)),
        )
        # kế hoạch 26/10 → 30/10, xong 2/11 (T2)
        WorkPlanBaseline.objects.create(
            source_type='construction', source_id=late.id, planned_start=_dt(date(2026, 10, 26), 8),
            planned_end=_dt(date(2026, 10, 30)), original_end=_dt(date(2026, 10, 30)),
        )
        d = date(2026, 11, 2)
        while d <= date(2026, 11, 11):
            if d.weekday() != 6:
                ConstructionWorkDailyStaffing.objects.create(
                    construction_work=early, user=self.worker, work_date=d, shift='full',
                )
            d += timedelta(days=1)
        data = StaffAssignmentStatsService.build_summary(date_from=date(2026, 11, 1), date_to=date(2026, 11, 13))
        by_name = {e['full_name']: e for e in data['employees']}
        worker = by_name['Thợ Kế hoạch']['kpi_detail']
        # 9 ngày làm × 1,0 × hệ số 11/9 = 11 công (không thiệt vì xong sớm)
        self.assertAlmostEqual(worker['worker_points'], 11.0, places=1)
        self.assertEqual(worker['progress']['early'], 1)
        self.assertEqual(worker['progress']['planned'], 1)
        self.assertEqual(by_name['PT Kế hoạch']['kpi_detail']['progress']['early'], 1)
        october = StaffAssignmentStatsService.build_summary(date_from=date(2026, 10, 1), date_to=date(2026, 10, 31))
        lead_oct = {e['full_name']: e for e in october['employees']}['PT Kế hoạch']['kpi_detail']
        # Hạn 30/10, mốc xem 31/10 mà xong 2/11 → tại mốc đó quá hạn chưa xong
        self.assertEqual(lead_oct['progress']['overdue'], 1)
        self.assertEqual(lead_oct['completion_rate'], 0)
        items = StaffAssignmentStatsService.build_details(
            date_from=date(2026, 11, 1), date_to=date(2026, 11, 13), user_ids=[self.worker.id],
        )['items']
        card = [i for i in items if i['source_id'] == early.id][0]
        self.assertEqual(card['plan']['status'], 'early')
        self.assertEqual(card['plan']['planned_days'], 11)
