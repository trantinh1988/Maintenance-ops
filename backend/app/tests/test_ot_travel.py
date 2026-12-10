"""Phiếu di chuyển (services/ot_travel.py, người dùng chốt 2026-11-19).

Ví dụ của người dùng: công trình ở tỉnh bắt đầu 20/11/2026, đội đi từ 22:00 tối 19/11 tới 06:00 sáng 20/11
→ 8 giờ di chuyển × 1. Chỉ tính phần ngoài giờ hành chính; có chiều đi mới có chiều về; đi ngay rồi duyệt sau;
không quy đổi nghỉ bù, không tính KPI (không ghi OvertimeRecord).
"""
import tempfile
from datetime import date, datetime, timedelta
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone

from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    OvertimeRecord,
    OvertimeSession,
    OvertimeSessionMember,
    StaffTask,
    User,
)
from app.services import ot_calc, ot_policy, ot_travel
from app.services import overtime_sessions as ot
from app.tests import test_telegram_overtime as tg_tests
from app.tests.test_overtime_api import OvertimeApiBase
from app.tests.test_overtime_api import _at as at_api
from app.tests.test_overtime_api import _photo as _api_photo
from app.tests.test_overtime_sessions import _scene, _upload, enable_ot

TG_LOCMEM = tg_tests.LOCMEM
TG_LEAD_CHAT, TG_WORKER_CHAT = tg_tests.LEAD_CHAT, tg_tests.WORKER_CHAT

EVE = date(2026, 11, 19)    # Thứ Năm — tối đi
FIRST = date(2026, 11, 20)  # Thứ Sáu — ngày đầu thi công


def at(day, hh, mm=0):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hh, mm), timezone.get_current_timezone())


class TravelEquivalentTests(TestCase):
    """Ví dụ người dùng: HCM → Cà Mau 6h hệ số 1 = 4h hệ số 1,5 (theo hệ số ngày thường của Cài đặt OT)."""

    def setUp(self):
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)

    def test_six_hours_become_four_at_weekday_rate(self):
        from app.services.overtime_board import travel_equivalent
        self.assertEqual(travel_equivalent(360, EVE), (240, 1.5))
        self.assertEqual(travel_equivalent(300, EVE)[0], 200)  # 5h ÷ 1,5 = 3h20


class TravelSplitTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        self.policy = ot_policy.default_policy()

    def test_overnight_trip_counts_fully(self):
        split = ot_calc.travel_split(at(EVE, 22), at(FIRST, 6), self.policy)
        self.assertEqual(split.total, 8 * 60)
        self.assertEqual(split.night, 0, 'Không tách phút đêm — không phụ cấp đêm')

    def test_weekday_only_after_business_hours(self):
        """Khởi hành 13:00 Thứ Năm, tới 20:00 → chỉ 17:00 → 20:00 (giờ trong ca, kể cả nghỉ trưa, không tính)."""
        self.assertEqual(ot_calc.travel_split(at(EVE, 10), at(EVE, 20), self.policy).total, 3 * 60)
        self.assertEqual(ot_calc.travel_split(at(EVE, 6), at(EVE, 9), self.policy).total, 2 * 60)

    def test_sunday_and_holiday_full_without_lunch(self):
        sunday = date(2026, 11, 22)
        self.assertEqual(ot_calc.travel_split(at(sunday, 8), at(sunday, 14), self.policy).total, 6 * 60)
        holiday = date(2026, 11, 18)  # Thứ Tư, giả lập ngày lễ
        split = ot_calc.travel_split(at(holiday, 9), at(holiday, 12), self.policy, {holiday})
        self.assertEqual((split.holiday, split.total), (180, 180))


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class TravelTicketTests(TestCase):
    def _person(self, name, **extra):
        suffix = uuid4().hex[:8]
        fields = dict(role='technician', employee_code=f'TV{suffix}', department='Kỹ thuật')
        fields.update(extra)
        return User.objects.create_user(username=f'tv_{suffix}', email=f'tv_{suffix}@t.com', password='x',
                                        full_name=name, **fields)

    def setUp(self):
        enable_ot(self)
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        self.lead = self._person('Trưởng nhóm')
        self.worker = self._person('Thợ A')
        self.other = self._person('Thợ B')
        self.manager = self._person('Quản lý', role=f'tv_mgr_{uuid4().hex[:6]}', employee_code='',
                                    permissions={'hr_attendance': {'view': True, 'edit': True}})
        self.work = ConstructionWork.objects.create(
            name='Lắp tủ điện', building_name='CT Thái Bình', leader=self.lead,
            start_date=FIRST, end_date=FIRST + timedelta(days=4), status='pending',
        )
        for person in (self.lead, self.worker):
            ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=person, work_date=FIRST)
        ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=self.other,
                                                     work_date=FIRST + timedelta(days=2))
        StaffTask.objects.create(
            source_type='construction', source_id=self.work.id, assignee=self.lead, role=StaffTask.ROLE_LEAD,
            status=StaffTask.STATUS_ASSIGNED, title='Lắp tủ điện', site_name='CT Thái Bình',
        )
        self.seed = 500

    def _photo(self):
        self.seed += 1
        return _upload(_scene(self.seed))

    def _go_now(self, start, **extra):
        return ot_travel.create_trip(self.lead, source_type='construction', source_id=self.work.id, direction='out',
                                     member_ids=[], start_now=True, photo=self._photo(), now=start, **extra)

    # ---------------------------------------------------------------- ví dụ của người dùng

    def test_user_example_lead_goes_now_and_arrives(self):
        trip = self._go_now(at(EVE, 22, 0))
        self.assertEqual(trip.status, OvertimeSession.STATUS_OPEN)
        self.assertEqual(trip.ot_source, OvertimeSession.SOURCE_TRAVEL_OUT)
        self.assertEqual(trip.approval, OvertimeSession.APPROVAL_POST, 'Đi ngay, duyệt sau')
        self.assertEqual(trip.work_date, EVE)
        # Mặc định người đi = người ngày đầu có lịch (20/11), không gồm Thợ B (ngày 22/11)
        self.assertEqual(set(trip.members.values_list('user_id', flat=True)), {self.lead.id, self.worker.id})

        trip = ot.close_session(self.lead, trip.id, photo=self._photo(), now=at(FIRST, 6, 10))
        self.assertEqual(trip.status, OvertimeSession.STATUS_CLOSED)
        row = trip.members.get(user=self.lead)
        self.assertEqual(row.ot_minutes, 8 * 60, '8 giờ 10 phút làm tròn xuống 15 phút = 8 giờ')
        self.assertEqual((row.night_minutes, row.bonus_minutes), (0, 0))

        for member in trip.members.all():
            ot.confirm(member.user, member.id, agreed=True)
        ot.approve_ticket(self.manager, trip.id, approve=True)
        row.refresh_from_db()
        self.assertIn(row.review_status, ot.APPROVED)
        self.assertFalse(OvertimeRecord.objects.exists(), 'Không ghi OvertimeRecord → không nghỉ bù, không KPI')

        from app.services.overtime_board import build_board
        board = build_board(2026, 11)
        self.assertEqual(board['totals']['travel'], 2 * 8 * 60)
        self.assertEqual(board['totals']['ot'], 0)
        self.assertEqual(board['totals']['travel_count'], 2)
        lead_entry = next(e for e in board['employees'] if e['employee_id'] == self.lead.id)
        travel_row = lead_entry['rows'][0]
        self.assertEqual((travel_row['origin'], travel_row['travel_minutes'], travel_row['ot_minutes']),
                         ('travel', 480, 0))
        # Quy về hệ số ngày thường 1,5: 8h ÷ 1,5 = 5h20; Tổng tính lương = OT còn lại thường (0) + quy đổi
        self.assertEqual(travel_row['travel_equiv_minutes'], 320)
        self.assertEqual(lead_entry['totals']['travel_equiv'], 320)
        self.assertEqual(lead_entry['totals']['paid_weekday'], 320)
        self.assertEqual(board['totals']['paid_weekday'], 640)
        self.assertFalse(board['show_bonus'])

    def test_pending_travel_not_counted_as_ot(self):
        trip = self._go_now(at(EVE, 22, 0))
        ot.close_session(self.lead, trip.id, photo=self._photo(), now=at(FIRST, 6, 0))
        from app.services.overtime_board import build_board
        board = build_board(2026, 11)
        self.assertEqual(board['pending']['ot'], 0)
        self.assertEqual(board['pending']['travel'], 2 * 480)

    def test_trip_inside_business_hours_is_cancelled(self):
        trip = self._go_now(at(EVE, 9, 0))
        trip = ot.close_session(self.lead, trip.id, photo=self._photo(), now=at(EVE, 11, 0))
        self.assertEqual(trip.status, OvertimeSession.STATUS_CANCELLED)
        self.assertEqual(trip.cancel_reason, ot.TRAVEL_NONE_REASON)

    # ---------------------------------------------------------------- luật lập phiếu

    def test_return_needs_outbound(self):
        with self.assertRaises(ot.OvertimeError):
            ot_travel.create_trip(self.lead, source_type='construction', source_id=self.work.id, direction='back',
                                  member_ids=[], planned_start=at(FIRST + timedelta(days=4), 17, 30),
                                  now=at(EVE, 10))
        self._go_now(at(EVE, 22))
        back = ot_travel.create_trip(self.lead, source_type='construction', source_id=self.work.id, direction='back',
                                     member_ids=[], planned_start=at(FIRST + timedelta(days=4), 17, 30),
                                     now=at(EVE, 23))
        self.assertEqual(back.ot_source, OvertimeSession.SOURCE_TRAVEL_BACK)
        # Chiều về chọn sẵn người của chiều đi
        self.assertEqual(set(back.members.values_list('user_id', flat=True)), {self.lead.id, self.worker.id})

    def test_manager_plans_pre_approved_and_lead_starts_by_ticket(self):
        trip = ot_travel.create_trip(self.manager, source_type='construction', source_id=self.work.id,
                                     direction='out', member_ids=[self.lead.id, self.worker.id, self.other.id],
                                     planned_start=at(EVE, 22), planned_end=at(FIRST, 6), now=at(EVE, 9))
        self.assertEqual((trip.status, trip.approval), (OvertimeSession.STATUS_PLANNED, OvertimeSession.APPROVAL_PRE))
        self.assertEqual(trip.lead_id, self.lead.id)
        # Khởi hành trong giờ hành chính vẫn bắt đầu được (phần trong giờ không tính)
        self.assertEqual(ot.start_block_for_ticket(trip, at(EVE, 15)), '')
        # Phiếu di chuyển không lẫn vào phiếu OT chưa bắt đầu của việc
        self.assertIsNone(ot._planned_ticket(self.lead, 'construction', self.work.id, None, EVE))

        from app.services.ot_flow import next_step
        step = next_step(self.lead, 'construction', self.work.id, now=at(EVE, 21, 30))
        self.assertEqual((step['step'], step['ticket'].id), ('travel', trip.id))

        from app.services.telegram_travel import start_from_photo
        started = start_from_photo(self.lead, {'ticket_id': trip.id}, self._photo(), at(EVE, 22, 5))
        self.assertEqual(started.status, OvertimeSession.STATUS_OPEN)
        step = next_step(self.lead, 'construction', self.work.id, now=at(EVE, 23))
        self.assertEqual((step['step'], step['label']), ('end', '📍 Đã đến nơi – gửi ảnh'))

    def test_only_lead_or_manager_and_grid_people(self):
        with self.assertRaises(ot.OvertimeError):
            ot_travel.create_trip(self.worker, source_type='construction', source_id=self.work.id, direction='out',
                                  member_ids=[], planned_start=at(EVE, 22), now=at(EVE, 9))
        outsider = self._person('Người ngoài')
        with self.assertRaises(ot.OvertimeError):
            ot_travel.create_trip(self.lead, source_type='construction', source_id=self.work.id, direction='out',
                                  member_ids=[self.lead.id, outsider.id], planned_start=at(EVE, 22), now=at(EVE, 9))
        with self.assertRaises(ot.OvertimeError):  # quản lý không bấm đi thay người phụ trách
            ot_travel.create_trip(self.manager, source_type='construction', source_id=self.work.id, direction='out',
                                  member_ids=[], start_now=True, photo=self._photo(), now=at(EVE, 22))

    def test_travel_does_not_suppress_schedule_ot_or_count_in_sync_rules(self):
        trip = self._go_now(at(EVE, 22))
        ot.close_session(self.lead, trip.id, photo=self._photo(), now=at(FIRST, 6))
        from app.services.ot_sync_rules import SyncRules
        rules = SyncRules.__new__(SyncRules)
        rules.first, rules.last = EVE, FIRST
        self.assertEqual(rules._load_session_days(), set())


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class TravelChainTests(TravelTicketTests):
    """Chuyến nhiều chặng (người dùng chốt 2026-11-25).
    Ví dụ 1: Công ty → A → (xong A) → B → (xong B) → Về. Ví dụ 2: Công ty → A → (xong A) → Về.
    Lỗi 1: đi đêm 22:00 → 06:30 không bị tự đóng lúc 06:00. Lỗi 2: xong việc rồi vẫn ghi được chặng về (trong ngày)."""

    # Không chạy lại các test của lớp cha
    test_user_example_lead_goes_now_and_arrives = None
    test_pending_travel_not_counted_as_ot = None
    test_trip_inside_business_hours_is_cancelled = None
    test_return_needs_outbound = None
    test_manager_plans_pre_approved_and_lead_starts_by_ticket = None
    test_only_lead_or_manager_and_grid_people = None
    test_travel_does_not_suppress_schedule_ot_or_count_in_sync_rules = None

    def setUp(self):
        super().setUp()
        self.task_a = StaffTask.objects.get(source_type='construction', source_id=self.work.id)
        self.work_b = ConstructionWork.objects.create(
            name='Lắp camera', building_name='CT Nam Định', leader=self.lead,
            start_date=FIRST + timedelta(days=1), end_date=FIRST + timedelta(days=1), status='pending',
        )
        for person in (self.lead, self.worker):
            ConstructionWorkDailyStaffing.objects.create(construction_work=self.work_b, user=person,
                                                         work_date=FIRST + timedelta(days=1))
        self.task_b = StaffTask.objects.create(
            source_type='construction', source_id=self.work_b.id, assignee=self.lead, role=StaffTask.ROLE_LEAD,
            status=StaffTask.STATUS_ASSIGNED, title='Lắp camera', site_name='CT Nam Định',
        )

    def _trip(self, work, direction, start, **extra):
        return ot_travel.create_trip(self.lead, source_type='construction', source_id=work.id, direction=direction,
                                     member_ids=[], start_now=True, photo=self._photo(), now=start, **extra)

    def _arrive(self, trip, end):
        return ot.close_session(self.lead, trip.id, photo=self._photo(), now=end)

    def _done(self, task, when):
        task.status = StaffTask.STATUS_DONE
        task.completed_at = when
        task.save(update_fields=['status', 'completed_at', 'updated_at'])

    def _members(self, trip):
        return set(trip.members.values_list('user_id', flat=True))

    def test_overnight_trip_not_auto_closed_at_six(self):
        trip = self._trip(self.work, 'out', at(EVE, 22, 0))
        self.assertEqual(ot._missing_end(at(FIRST, 6, 5)), [], 'Đi đêm chưa tới nơi lúc 06:00 — không tự đóng')
        trip = self._arrive(trip, at(FIRST, 6, 30))
        self.assertEqual(trip.status, OvertimeSession.STATUS_CLOSED)
        self.assertEqual(trip.members.get(user=self.lead).ot_minutes, 8 * 60 + 30)

    def test_travel_without_arrival_closes_after_a_day(self):
        trip = self._trip(self.work, 'out', at(EVE, 22, 0))
        self.assertEqual(ot._missing_end(at(FIRST, 21, 59)), [])
        self.assertEqual(ot._missing_end(at(FIRST, 22, 1)), [trip.id])
        planned = ot_travel.create_trip(self.manager, source_type='construction', source_id=self.work_b.id,
                                        direction='out', member_ids=[self.lead.id], planned_start=at(FIRST, 23),
                                        planned_end=at(FIRST + timedelta(days=1), 3), now=at(FIRST, 22, 30))
        ot._start_ticket(self.lead, planned.id, photo=self._photo(), channel='web', now=at(FIRST, 23))
        self.assertEqual(ot._missing_end(at(FIRST + timedelta(days=1), 14, 59)), [], 'Giờ đến dự kiến 03:00 + 12h')
        self.assertEqual(ot._missing_end(at(FIRST + timedelta(days=1), 15, 1)), [planned.id])

    def test_example_2_return_after_job_done_same_day_only(self):
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        self._done(self.task_a, at(FIRST, 16))
        with self.assertRaises(ot.OvertimeError):  # việc đã xong → không đi tới được nữa
            self._trip(self.work, 'out', at(FIRST, 17))
        back = self._trip(self.work, 'back', at(FIRST, 17, 30))
        self.assertEqual(back.ot_source, OvertimeSession.SOURCE_TRAVEL_BACK)
        self.assertEqual(self._members(back), {self.lead.id, self.worker.id}, 'Người đang ở A')
        back = self._arrive(back, at(FIRST, 20, 30))
        self.assertEqual(back.members.get(user=self.lead).ot_minutes, 3 * 60, '17:30 → 20:30, sau giờ hành chính')
        # Đã về → không ghi chặng về lần nữa
        with self.assertRaises(ot.OvertimeError):
            self._trip(self.work, 'back', at(FIRST, 21))

    def test_example_2_next_day_return_blocked(self):
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        self._done(self.task_a, at(FIRST, 16))
        with self.assertRaises(ot.OvertimeError):
            self._trip(self.work, 'back', at(FIRST + timedelta(days=1), 7))

    def test_example_1_chain_a_then_b_then_home(self):
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        self._done(self.task_a, at(FIRST, 16))
        state = ot_travel.panel_state(self.lead, 'construction', self.work_b.id, now=at(FIRST, 16, 30))
        self.assertEqual(state['origin'], 'CT Thái Bình')
        self.assertEqual(set(state['defaults']['out']), {self.lead.id, self.worker.id}, 'Cả nhóm đang ở A đi tiếp')

        leg2 = self._arrive(self._trip(self.work_b, 'out', at(FIRST, 17)), at(FIRST, 19))
        self.assertEqual(leg2.members.get(user=self.lead).ot_minutes, 2 * 60)
        self._done(self.task_b, at(FIRST + timedelta(days=1), 16))
        home = self._arrive(self._trip(self.work_b, 'back', at(FIRST + timedelta(days=1), 17)),
                            at(FIRST + timedelta(days=1), 20))
        self.assertEqual(self._members(home), {self.lead.id, self.worker.id})

        routes = ot_travel.routes_for(OvertimeSessionMember.objects.filter(user=self.lead).select_related('session'))
        self.assertEqual(sorted(routes.values()), sorted([
            ('Công ty', 'CT Thái Bình'), ('CT Thái Bình', 'CT Nam Định'), ('CT Nam Định', 'Công ty'),
        ]))
        for trip in OvertimeSession.objects.filter(ot_source__in=ot.TRAVEL_SOURCES):
            for member in trip.members.all():
                ot.confirm(member.user, member.id, agreed=True)
            ot.approve_ticket(self.manager, trip.id, approve=True)
        from app.services.overtime_board import build_board
        lead_rows = next(e for e in build_board(2026, 11)['employees'] if e['employee_id'] == self.lead.id)['rows']
        self.assertEqual({row['building_name'] for row in lead_rows},
                         {'Công ty → CT Thái Bình', 'CT Thái Bình → CT Nam Định', 'CT Nam Định → Công ty'})

    def test_job_worked_without_leg_becomes_next_origin(self):
        """Lỗi 2026-12-10: Phan Rí Cửa → (đi trong giờ, không lập chặng) Phan Thiết → Lagi; chặng cuối phải ghi
        «Phan Thiết → Lagi», không phải «Phan Rí Cửa → Lagi»."""
        day2 = FIRST + timedelta(days=1)
        work_c = ConstructionWork.objects.create(
            name='Bảo trì', building_name='CT Phan Thiết', leader=self.lead,
            start_date=day2, end_date=day2, status='pending',
        )
        for person in (self.lead, self.worker):
            ConstructionWorkDailyStaffing.objects.create(construction_work=work_c, user=person, work_date=day2)
        task_c = StaffTask.objects.create(
            source_type='construction', source_id=work_c.id, assignee=self.lead, role=StaffTask.ROLE_LEAD,
            status=StaffTask.STATUS_ASSIGNED, title='Bảo trì', site_name='CT Phan Thiết',
        )
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        self._done(self.task_a, at(FIRST, 16))
        self._done(task_c, at(day2, 16, 30))
        state = ot_travel.panel_state(self.lead, 'construction', self.work_b.id, now=at(day2, 16, 50))
        self.assertEqual(state['origin'], 'CT Phan Thiết')

        leg = self._arrive(self._trip(self.work_b, 'out', at(day2, 17)), at(day2, 19, 40))
        routes = ot_travel.routes_for(list(leg.members.select_related('session', 'user')))
        self.assertEqual(set(routes.values()), {('CT Phan Thiết', 'CT Nam Định')}, 'Cả người làm theo lưới')
        # Chặng về sau đó vẫn từ nơi đến của chặng trước
        self._done(self.task_b, at(day2 + timedelta(days=1), 16))
        home = self._arrive(self._trip(self.work_b, 'back', at(day2 + timedelta(days=1), 17)),
                            at(day2 + timedelta(days=1), 20))
        routes = ot_travel.routes_for(list(home.members.select_related('session', 'user')))
        self.assertEqual(set(routes.values()), {('CT Nam Định', 'Công ty')})

    def test_day_job_from_office_becomes_origin(self):
        """Người dùng báo 2026-12-10: Công ty → A trong giờ hành chính (không lập chặng), tối A → B phải ghi «A → B»,
        không phải «Công ty → B»."""
        self.assertEqual(ot_travel.origin_of(self.lead, at(FIRST, 17, 30)), 'CT Thái Bình')
        leg = self._arrive(self._trip(self.work_b, 'out', at(FIRST, 18)), at(FIRST, 20))
        routes = ot_travel.routes_for(list(leg.members.select_related('session', 'user')))
        self.assertEqual(set(routes.values()), {('CT Thái Bình', 'CT Nam Định')})

    def test_office_origin_kept_before_work_hours_or_after_return(self):
        """Đi trước giờ vào ca (đi thẳng từ công ty / nhà) hoặc đã về công ty trong ngày → vẫn từ Công ty."""
        early = self._arrive(self._trip(self.work_b, 'out', at(FIRST, 6)), at(FIRST, 7))
        routes = ot_travel.routes_for(list(early.members.select_related('session', 'user')))
        self.assertEqual(set(routes.values()), {('Công ty', 'CT Nam Định')})

    def test_office_origin_after_return_same_day(self):
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        self._done(self.task_a, at(FIRST, 16))
        self._arrive(self._trip(self.work, 'back', at(FIRST, 17)), at(FIRST, 19))
        leg = self._arrive(self._trip(self.work_b, 'out', at(FIRST, 20)), at(FIRST, 22))
        routes = ot_travel.routes_for(list(leg.members.select_related('session', 'user')))
        self.assertEqual(set(routes.values()), {('Công ty', 'CT Nam Định')})

    def test_leg_inside_business_hours_still_counts_as_arrived(self):
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        leg = self._arrive(self._trip(self.work_b, 'out', at(FIRST, 9)), at(FIRST, 11))
        self.assertEqual((leg.status, leg.cancel_reason), (OvertimeSession.STATUS_CANCELLED, ot.TRAVEL_NONE_REASON))
        back = self._trip(self.work_b, 'back', at(FIRST, 17))
        self.assertEqual(self._members(back), {self.lead.id, self.worker.id}, 'Đội đang ở B dù chặng A → B 0 giờ')

    def test_return_needs_person_outside(self):
        with self.assertRaises(ot.OvertimeError):
            self._trip(self.work, 'back', at(FIRST, 17))
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        with self.assertRaises(ot.OvertimeError):  # quá STALE_DAYS ngày = coi như đã về
            self._trip(self.work, 'back', at(FIRST + timedelta(days=ot_travel.STALE_DAYS + 1), 17))

    def test_route_and_no_return_for_review(self):
        leg1 = self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        info = ot_travel.trip_fields(leg1, now=at(FIRST, 15))
        self.assertEqual(info['travel_route'], 'Công ty → CT Thái Bình')
        self.assertEqual(info['no_return'], [], 'Việc còn mở → chưa nhắc chiều về')
        self._done(self.task_a, at(FIRST, 16))
        info = ot_travel.trip_fields(leg1, now=at(FIRST, 18))
        self.assertEqual(set(info['no_return']), {'Trưởng nhóm', 'Thợ A'})

        options = ot_travel.next_options(self.lead, 'construction', self.work.id, now=at(FIRST, 16, 5))
        self.assertEqual(set(options['here']), {'Trưởng nhóm', 'Thợ A'})
        self.assertEqual([j['source_id'] for j in options['next_jobs']], [self.work_b.id])
        self.assertEqual(ot_travel.next_options(self.worker, 'construction', self.work.id, now=at(FIRST, 16, 5))['here'],
                         [], 'Chỉ người phụ trách')

        leg2 = self._arrive(self._trip(self.work_b, 'out', at(FIRST, 17)), at(FIRST, 19))
        self.assertEqual(ot_travel.trip_fields(leg2, now=at(FIRST, 19, 5))['travel_route'],
                         'CT Thái Bình → CT Nam Định')
        self.assertEqual(ot_travel.trip_fields(leg1, now=at(FIRST, 19, 5))['no_return'], [], 'Đã đi tiếp sang B')

    # ---------------------------------------------------------------- sửa chặng chọn nhầm (Duyệt OT, 2026-12-10)

    def test_fix_leg_wrong_direction_out_instead_of_back(self):
        """Đội ở A bấm nhầm «Đi tới B» thay vì «Về công ty»: người duyệt sửa thành Về (việc A) — giờ giữ nguyên,
        chặng đổi thành «CT Thái Bình → Công ty», nhật ký ghi trước → sau + lý do."""
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        wrong = self._arrive(self._trip(self.work_b, 'out', at(FIRST, 17)), at(FIRST, 19))
        minutes = wrong.members.get(user=self.lead).ot_minutes
        self.assertEqual(ot_travel.trip_fields(wrong)['travel_route'], 'CT Thái Bình → CT Nam Định')

        fixed = ot_travel.fix_leg(self.manager, wrong.id, direction='back', source_type='construction',
                                  source_id=self.work.id, reason='Đội về công ty, bấm nhầm đi tiếp')
        fixed.refresh_from_db()
        self.assertEqual(fixed.ot_source, OvertimeSession.SOURCE_TRAVEL_BACK)
        self.assertEqual((fixed.source_id, fixed.staff_task_id), (self.work.id, self.task_a.id))
        self.assertIsNone(fixed.project_task_id)
        self.assertEqual(ot_travel.trip_fields(fixed)['travel_route'], 'CT Thái Bình → Công ty')
        self.assertEqual(fixed.members.get(user=self.lead).ot_minutes, minutes, 'Không đổi giờ')
        event = fixed.events.order_by('-id').first()
        self.assertEqual(event.kind, 'replan')
        self.assertTrue(event.data['leg'])
        self.assertIn('Di chuyển đi', event.data['before']['text'])
        self.assertIn('CT Thái Bình → Công ty', event.data['after']['text'])
        self.assertEqual(event.data['reason'], 'Đội về công ty, bấm nhầm đi tiếp')
        # Đã về → không còn ai ở ngoài
        self.assertFalse(ot_travel.is_outside(ot_travel.last_legs([self.lead.id])[self.lead.id]))

    def test_fix_leg_wrong_job_and_next_leg_follows(self):
        """Chặng 1 chọn nhầm việc B (đi thẳng tới A): sửa việc → chặng 1 «Công ty → CT Thái Bình»,
        chặng sau tự đổi xuất phát theo."""
        first = self._arrive(self._trip(self.work_b, 'out', at(EVE, 22)), at(FIRST, 6))
        self._done(self.task_b, at(FIRST, 16))
        back = self._trip(self.work_b, 'back', at(FIRST, 17))
        self.assertEqual(ot_travel.trip_fields(back)['travel_route'], 'CT Nam Định → Công ty')

        jobs = ot_travel.leg_jobs(first)
        self.assertEqual(jobs[0]['key'], f'construction:{self.work_b.id}', 'Việc hiện tại đứng đầu')
        self.assertTrue(jobs[0]['current'])
        self.assertIn(f'construction:{self.work.id}', [job['key'] for job in jobs])
        by_key = {job['key']: job for job in jobs}
        self.assertTrue(by_key[f'construction:{self.work.id}']['suggest_out'], 'Từ công ty: gợi ý công trình kế tiếp A')
        self.assertFalse(by_key[f'construction:{self.work_b.id}']['suggest_out'], 'B có lịch sau A')

        ot_travel.fix_leg(self.manager, first.id, direction='out', source_type='construction',
                          source_id=self.work.id, reason='Đi CT Thái Bình, chọn nhầm việc')
        first.refresh_from_db()
        self.assertEqual(first.staff_task_id, self.task_a.id)
        self.assertEqual(ot_travel.trip_fields(first)['travel_route'], 'Công ty → CT Thái Bình')
        self.assertEqual(ot_travel.trip_fields(back)['travel_route'], 'CT Thái Bình → Công ty')

    def test_leg_jobs_one_row_per_site_and_adjacent_suggestions(self):
        """Người dùng chốt 2026-12-10: mỗi công trình một dòng (bảo trì nhiều hệ thống / nhiều người không lặp);
        ở A chỉ gợi ý B (lịch liền kề), Về công ty gợi ý nơi đang đứng."""
        twin = StaffTask.objects.create(
            source_type='construction', source_id=self.work.id, assignee=self.worker, role=StaffTask.ROLE_WORKER,
            status=StaffTask.STATUS_ASSIGNED, title=self.task_a.title, site_name=self.task_a.site_name,
        )
        self.assertTrue(twin.pk)
        self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        self._done(self.task_a, at(FIRST, 16))
        leg = self._arrive(self._trip(self.work_b, 'out', at(FIRST, 17)), at(FIRST, 19))
        jobs = ot_travel.leg_jobs(leg)
        keys = [job['key'] for job in jobs]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual(sum(1 for job in jobs if 'CT Thái Bình' in job['label']), 1, 'Một dòng / công trình')
        by_key = {job['key']: job for job in jobs}
        a, b = by_key[f'construction:{self.work.id}'], by_key[f'construction:{self.work_b.id}']
        self.assertTrue(b['current'] and b['suggest_out'], 'Ở A → chỉ gợi ý B')
        self.assertFalse(a['suggest_out'], 'Không đi tới nơi đang đứng')
        self.assertTrue(a['suggest_back'], 'Về công ty từ A')
        self.assertFalse(b['suggest_back'])

    def test_fix_leg_rules(self):
        trip = self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        args = dict(direction='out', source_type='construction', source_id=self.work_b.id)
        with self.assertRaisesMessage(ot.OvertimeError, 'quyền Duyệt OT'):
            ot_travel.fix_leg(self.lead, trip.id, reason='x', **args)
        with self.assertRaisesMessage(ot.OvertimeError, 'lý do'):
            ot_travel.fix_leg(self.manager, trip.id, reason='  ', **args)
        with self.assertRaisesMessage(ot.OvertimeError, 'không đổi'):
            ot_travel.fix_leg(self.manager, trip.id, direction='out', source_type='construction',
                              source_id=self.work.id, reason='x')
        with self.assertRaisesMessage(ot.OvertimeError, 'Bảng công việc'):
            ot_travel.fix_leg(self.manager, trip.id, direction='out', source_type='construction',
                              source_id=999999, reason='x')
        ot.cancel_session(self.manager, trip.id, reason='Lập nhầm')
        with self.assertRaisesMessage(ot.OvertimeError, 'đã hủy'):
            ot_travel.fix_leg(self.manager, trip.id, reason='x', **args)

    def test_fix_leg_api(self):
        from rest_framework.test import APIClient

        trip = self._arrive(self._trip(self.work, 'out', at(EVE, 22)), at(FIRST, 6))
        client = APIClient()
        client.force_authenticate(self.lead)
        self.assertEqual(client.get(f'/api/hr/overtime-review/tickets/{trip.id}/leg/').status_code, 403)
        client.force_authenticate(self.manager)
        data = client.get(f'/api/hr/overtime-review/tickets/{trip.id}/leg/').data
        self.assertEqual((data['direction'], data['current'], data['route']),
                         ('out', f'construction:{self.work.id}', 'Công ty → CT Thái Bình'))
        response = client.post(f'/api/hr/overtime-review/tickets/{trip.id}/leg/', {
            'direction': 'out', 'source_type': 'construction', 'source_id': self.work_b.id, 'reason': 'Chọn nhầm',
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['travel_route'], 'Công ty → CT Nam Định')
        bad = client.post(f'/api/hr/overtime-review/tickets/{trip.id}/leg/', {
            'direction': 'out', 'source_type': 'construction', 'source_id': self.work_b.id, 'reason': 'x',
        }, format='json')
        self.assertEqual(bad.status_code, 400)

    def test_go_now_reuses_planned_ticket(self):
        planned = ot_travel.create_trip(self.manager, source_type='construction', source_id=self.work.id,
                                        direction='out', member_ids=[self.lead.id, self.worker.id],
                                        planned_start=at(EVE, 22), now=at(EVE, 9))
        started = self._trip(self.work, 'out', at(EVE, 22, 5))
        self.assertEqual(started.id, planned.id)
        self.assertEqual(started.approval, OvertimeSession.APPROVAL_PRE)
        self.assertEqual(OvertimeSession.objects.filter(ot_source=OvertimeSession.SOURCE_TRAVEL_OUT).count(), 1)

    def test_web_lead_must_be_in_pilot_list(self):
        from unittest.mock import patch
        with patch('app.services.overtime_settings.lead_allowed', return_value=False):
            with self.assertRaises(ot.OvertimeError):
                self._trip(self.work, 'out', at(EVE, 22))

    @override_settings(CACHES=TG_LOCMEM)
    def test_after_done_prompt_offers_return_and_next_job(self):
        from unittest.mock import patch
        from app.services import telegram_overtime as tgo
        from app.services.telegram_travel import prompt_after_done

        now = timezone.now()
        self._arrive(self._trip(self.work, 'out', now - timedelta(hours=10)), now - timedelta(hours=4))
        self._done(self.task_a, now)
        sent = []
        with patch.object(tgo, 'enabled', return_value=True), patch.object(tgo, '_bot', return_value='tok'), \
                patch.object(tgo, '_chat_of', return_value=(self.lead, 111)), \
                patch.object(tgo, '_send', side_effect=lambda *a, **k: sent.append(a)), \
                patch.object(tgo, '_log'):
            self.assertTrue(prompt_after_done(self.task_a.id))
            self.assertFalse(prompt_after_done(self.task_a.id), 'Một lần / việc')
        buttons = [b['callback_data'] for row in sent[0][3]['inline_keyboard'] for b in row]
        self.assertIn(f'tv:v:{self.task_a.id}:0', buttons)
        self.assertIn(f'tv:n:{self.task_a.id}:0', buttons)


class TravelTelegramRoutingTests(TestCase):
    def test_callback_and_command_patterns(self):
        from app.services.telegram_actions import CALLBACK_RE
        from app.services.telegram_travel import is_command

        self.assertTrue(CALLBACK_RE.match('tv:s:12:0'))
        self.assertTrue(is_command('/dichuyen'))
        self.assertTrue(is_command('/dichuyen@my_bot'))
        self.assertFalse(is_command('/start abc'))
        self.assertFalse(is_command('đi chuyển'))


class TravelApiTests(OvertimeApiBase):
    """Web / mobile: khối «Di chuyển» trong chi tiết việc (GET overtime) + lập / khởi hành / đến nơi."""

    def test_lead_goes_now_then_arrives(self):
        data = self._as(self.lead).get('/api/staff-tasks/overtime/', self.source).data
        self.assertTrue(data['travel']['can_start'])
        self.assertFalse(data['travel']['has_outbound'])
        self.assertEqual(set(data['travel']['defaults']['out']), {self.lead.id, self.worker.id})

        self.now = at_api(18, 30)
        response = self._as(self.lead).post('/api/staff-tasks/overtime/travel/', {
            **self.source, 'direction': 'out', 'member_ids': f'{self.lead.id},{self.worker.id}', 'photo': _api_photo(3),
        })
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(response.data['is_travel'])
        self.assertEqual(response.data['status'], 'open')

        self.now = at_api(21, 0)
        ended = self._as(self.lead).post(f'/api/staff-tasks/overtime/{response.data["id"]}/end/', {'photo': _api_photo(4)})
        self.assertEqual(ended.status_code, 200, ended.data)
        self.assertEqual(ended.data['members'][0]['ot_minutes'], 150)
        self.assertTrue(ended.data['members'][0]['is_travel'])
        state = self._as(self.lead).get('/api/staff-tasks/overtime/', self.source).data
        self.assertTrue(state['travel']['has_outbound'])
        self.assertTrue(state['recent'][0]['travel_route'].startswith('Công ty → '))
        nxt = self._as(self.lead).get('/api/staff-tasks/overtime/travel-next/', self.source)
        self.assertEqual(nxt.status_code, 200, nxt.data)
        self.assertTrue(nxt.data['here'], 'Đội đang ở công trình → gợi ý Về / Đi tiếp')
        key = uuid4().hex[:6]
        reviewer = User.objects.create_user(
            username=f'tvrev_{key}', email=f'r{key}@t.com', password='x', full_name='Quản lý',
            role=f'tvrev_{key}', permissions={'hr_attendance': {'view': True, 'edit': True}},
        )
        local = timezone.localtime(self.now)
        queue = self._as(reviewer).get('/api/hr/overtime-review/queue/', {'year': local.year, 'month': local.month})
        self.assertEqual(queue.status_code, 200, queue.data)
        travel = [t for t in queue.data['tickets'] if t['is_travel']]
        self.assertTrue(travel and travel[0]['travel_route'].startswith('Công ty → '))
        self.assertEqual(travel[0]['no_return'], [], 'Việc còn mở')

    def test_stranger_cannot_create(self):
        response = self._as(self.stranger).post('/api/staff-tasks/overtime/travel/', {
            **self.source, 'direction': 'out', 'planned_start': at_api(22).isoformat(),
        })
        self.assertIn(response.status_code, (400, 404))


@override_settings(CACHES=TG_LOCMEM)
class TravelTelegramFlowTests(TestCase):
    """Lệnh /dichuyen → chọn việc → chiều đi → chọn người → ảnh khởi hành → 📍 Đã đến nơi → ảnh."""

    # Mượn setUp / helper của test Telegram OT (không kế thừa để không chạy lại test của lớp đó)
    setUp = tg_tests.TelegramOvertimeTests.setUp
    _update = tg_tests.TelegramOvertimeTests._update
    _press = tg_tests.TelegramOvertimeTests._press
    _photo = tg_tests.TelegramOvertimeTests._photo
    _answers = tg_tests.TelegramOvertimeTests._answers
    _sent_to = tg_tests.TelegramOvertimeTests._sent_to
    _buttons = tg_tests.TelegramOvertimeTests._buttons

    def _last_id(self):
        return 700 + max(index for index, (method, _p) in enumerate(self.sent, 1) if method == 'sendMessage')

    def test_command_flow_start_and_arrive(self):
        self._update({'message': {'message_id': 11, 'chat': {'id': TG_LEAD_CHAT, 'type': 'private'},
                                  'from': {'id': TG_LEAD_CHAT}, 'text': '/dichuyen'}})
        menu = self._sent_to(TG_LEAD_CHAT)[-1]
        self.assertIn(f'tv:j:{self.task.id}:0', self._buttons(menu))
        menu_id = self._last_id()

        self._press(f'tv:j:{self.task.id}:0', message_id=menu_id)
        edits = [p for m, p in self.sent if m == 'editMessageText']
        self.assertIn(f'tv:o:{self.task.id}:0', self._buttons(edits[-1]))
        self.assertNotIn(f'tv:v:{self.task.id}:0', self._buttons(edits[-1]), 'Chưa có chiều đi → không có nút Về')

        self._press(f'tv:o:{self.task.id}:0', message_id=menu_id)
        self._press('tv:a:0:0', message_id=menu_id)
        self.assertTrue(self._photo())
        trip = OvertimeSession.objects.get(ot_source=OvertimeSession.SOURCE_TRAVEL_OUT)
        self.assertEqual(trip.status, OvertimeSession.STATUS_OPEN)
        self.assertEqual(trip.approval, OvertimeSession.APPROVAL_POST)
        # Người đi cùng nhận tin 👍 Có mặt
        self.assertTrue(any('ot:i:' in ''.join(self._buttons(p)) for p in self._sent_to(TG_WORKER_CHAT)))

        self.now = self.now + timedelta(hours=2)
        self._press(f'ot:e:{trip.id}:0', message_id=menu_id)
        self.assertTrue(self._photo())
        trip.refresh_from_db()
        self.assertEqual(trip.status, OvertimeSession.STATUS_CLOSED)
        self.assertTrue(any('giờ di chuyển' in p.get('text', '') for p in self._sent_to(TG_LEAD_CHAT)))
