"""Việc «chỉ OT»: ngày lưới không ai có ca (S / C / N) mà có ô Tăng ca vẫn hiện ở Lịch công tác,
Đội kỹ thuật hôm nay (cùng `work_schedule_board.build_board`) và Việc hôm nay (`dashboard_schedule_today`).

Trước 2026-12-17: collect_rows loại phiếu không có ai trên lưới trong khoảng xem nên xem 1 ngày thì việc
mất (xem cả tuần mới hiện); Việc hôm nay không đọc ô Tăng ca.
"""
from datetime import date, datetime, time, timedelta

from django.test import TestCase, override_settings
from django.utils import timezone

from app.constants import UserRole
from app.models import ConstructionWork, ConstructionWorkDailyStaffing, OvertimePlanCell, User
from app.services.dashboard_schedule_today import build_dashboard_schedule_today
from app.services.staff_assignment_stats_service import StaffAssignmentStatsService
from app.services.work_schedule_board import build_board

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'ot-only-today'}}
D1 = date(2026, 12, 14)  # Thứ Hai: có người trên lưới
D2 = D1 + timedelta(days=1)  # Thứ Ba: lưới trống, chỉ ô Tăng ca


def aware(d, h, m=0):
    return timezone.make_aware(datetime.combine(d, time(h, m)))


def staff(username, name, code):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='x', full_name=name,
        role=UserRole.TECHNICIAN, employee_code=code, department='Kỹ thuật',
    )


@override_settings(CACHES=LOCMEM)
class OtOnlyTodayTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username='oto_admin', email='oto_admin@test.com', password='x', full_name='Admin', role=UserRole.ADMIN,
        )
        self.lead = staff('oto_lead', 'Phụ Trách', 'OTO1')
        self.worker = staff('oto_worker', 'Thợ Ngày', 'OTO2')
        self.ot_man = staff('oto_ot', 'Thợ Tăng Ca', 'OTO3')
        self.work = ConstructionWork.objects.create(
            name='OTO-1', building_name='Tòa OT', status='in_progress', leader=self.lead,
            start_date=aware(D1, 8), end_date=aware(D2 + timedelta(days=3), 17),
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work, user=self.worker, work_date=D1, shift='full',
        )
        OvertimePlanCell.objects.create(
            source_type='construction', source_id=self.work.id, user=self.ot_man, work_date=D2,
            planned_start=time(18, 0), planned_end=time(21, 0),
        )

    def _job(self, board, d):
        day = next(x for x in board['days'] if x['date'] == d.isoformat())
        return next((j for j in day['jobs'] if j['source'] == 'construction' and j['source_id'] == self.work.id), None)

    def test_board_single_day_shows_ot_only_job(self):
        board = build_board(date_from=D2, date_to=D2)
        job = self._job(board, D2)
        self.assertIsNotNone(job, 'việc chỉ OT phải hiện khi xem đúng 1 ngày')
        people = {p['user_id']: p for p in job['people']}
        self.assertTrue(people[self.ot_man.id]['ot_only'])
        self.assertEqual(people[self.ot_man.id]['ot_plan'], {'start': '18:00', 'end': '21:00'})
        self.assertTrue(people[self.lead.id]['lead'])  # người phụ trách vẫn hiện «PT»
        self.assertNotIn(self.worker.id, people)
        self.assertTrue(job['ot_only'])
        self.assertEqual(job['time_label'], '18:00–21:00')
        day = board['days'][0]
        self.assertEqual(day['person_days'], 0)  # chỉ Tăng ca không tính ngày công

    def test_board_week_same_as_single_day(self):
        board = build_board(date_from=D1, date_to=D2 + timedelta(days=2))
        self.assertIsNotNone(self._job(board, D2))
        self.assertFalse(self._job(board, D1).get('ot_only'))

    def test_kpi_rows_unchanged(self):
        """Thống kê / KPI không truyền keep_visible → giữ luật cũ (không có dòng nào ngày chỉ OT)."""
        rows = StaffAssignmentStatsService.collect_rows(date_from=D2, date_to=D2)
        self.assertFalse([r for r in rows if r['source'] == 'construction' and r['source_id'] == self.work.id])

    def test_scoped_user_sees_own_ot_only_job(self):
        board = build_board(date_from=D2, date_to=D2, scope_user_ids={self.ot_man.id})
        self.assertIsNotNone(self._job(board, D2))

    def test_dashboard_today_shows_ot_only_job(self):
        payload = build_dashboard_schedule_today(user=self.admin, day=D2)
        item = next(
            (i for i in payload['items']
             if any(r.get('source_id') == self.work.id and r['work_type'] == 'construction' for r in i['task_refs'])),
            None,
        )
        self.assertIsNotNone(item, 'Việc hôm nay phải có việc chỉ OT')
        self.assertTrue(item['ot_only'])
        self.assertEqual(item['incident_execution_datetime'], f'{D2.isoformat()}T18:00:00')
        self.assertEqual(item['incident_end_datetime'], f'{D2.isoformat()}T21:00:00')
        users = {u['user_id']: u for u in item['user_names']}
        self.assertTrue(users[self.ot_man.id]['ot_only'])
        self.assertEqual(payload['people']['total'], 1)

    def test_dashboard_ot_cell_on_worker_with_shift_keeps_shift(self):
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work, user=self.worker, work_date=D2, shift='am',
        )
        payload = build_dashboard_schedule_today(user=self.admin, day=D2)
        item = next(i for i in payload['items'] if i['work_type'] == 'construction')
        self.assertFalse(item['ot_only'])
        users = {u['user_id']: u for u in item['user_names']}
        self.assertEqual(users[self.worker.id]['shift'], 'am')
        self.assertTrue(users[self.ot_man.id]['ot_only'])
