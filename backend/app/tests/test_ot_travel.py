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
        self.assertTrue(self._as(self.lead).get('/api/staff-tasks/overtime/', self.source).data['travel']['has_outbound'])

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
