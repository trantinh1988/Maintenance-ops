"""OT đột xuất (đặc tả OT v1.0 mục 7, GĐ3): B1 Xử lý ngay ngoài giờ, B2 «Cần ở lại», B3 quản lý yêu cầu."""
from datetime import timedelta
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase

from app.models import OvertimeSession, StaffTask, User
from app.services import ot_requests
from app.services import overtime_sessions as ot
from app.services import telegram_overtime
from app.tests import test_telegram_overtime as tgo
from app.tests.test_telegram_overtime import DAY, LEAD_CHAT, WORKER_CHAT, _at

MANAGER_CHAT = 99001


class OvertimeRequestTests(TestCase):
    """Dùng chung khung của TelegramOvertimeTests (đồng hồ giả, bot giả, hạng mục có lưới hôm nay)."""

    setUp = tgo.TelegramOvertimeTests.setUp
    _update = tgo.TelegramOvertimeTests._update
    _press = tgo.TelegramOvertimeTests._press
    _photo = tgo.TelegramOvertimeTests._photo
    _sent_to = tgo.TelegramOvertimeTests._sent_to
    _buttons = tgo.TelegramOvertimeTests._buttons
    _answers = tgo.TelegramOvertimeTests._answers

    def _manager(self):
        suffix = uuid4().hex[:8]
        return User.objects.create_user(
            username=f'otr_mgr_{suffix}', email=f'otr_{suffix}@t.com', password='x', full_name='Quản lý',
            role=f'otr_mgr_{suffix}', permissions={'hr_attendance': {'view': True, 'edit': True}},
            telegram_chat_id=MANAGER_CHAT,
        )

    def _touch_today(self):
        StaffTask.objects.filter(pk=self.task.pk).update(updated_at=_at(15))

    # ---------------------------------------------------------------- B1

    def test_urgent_after_hours_creates_post_approval_ticket_once(self):
        """Tiêu chí 4: giao «Xử lý ngay» lúc 21:00 → phiếu B1 Duyệt sau, người phụ trách bắt đầu được ngay."""
        self.now = _at(21)
        ticket = ot_requests.urgent_ticket('construction', self.work, self.lead)
        self.assertEqual(ticket.ot_source, OvertimeSession.SOURCE_URGENT)
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_POST)
        self.assertEqual(ticket.status, OvertimeSession.STATUS_PLANNED)
        self.assertIsNone(ot_requests.urgent_ticket('construction', self.work, self.lead), 'Không tạo trùng trong ngày')

        session = ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                                  photo=self._upload(), now=_at(21, 5))
        self.assertEqual(session.id, ticket.id, 'Bắt đầu từ việc = bắt đầu đúng phiếu B1 đã tạo')
        self.assertEqual(session.status, OvertimeSession.STATUS_OPEN)

    def test_urgent_in_business_hours_creates_nothing(self):
        self.now = _at(10)
        self.assertIsNone(ot_requests.urgent_ticket('construction', self.work, self.lead))
        self.assertFalse(OvertimeSession.objects.exists())

    def test_notify_ticket_sends_start_button_to_lead(self):
        self.now = _at(21)
        ticket = ot_requests.urgent_ticket('construction', self.work, self.lead)
        telegram_overtime.notify_ticket(ticket)
        notice = self._sent_to(LEAD_CHAT)[-1]
        self.assertIn('Xử lý ngay ngoài giờ', notice['text'])
        self.assertIn(f'ot:o:{self.task.id}:0', self._buttons(notice))

    # ---------------------------------------------------------------- B2

    def test_b2_candidates_need_window_activity_and_no_ticket(self):
        self.now = _at(16, 40)
        StaffTask.objects.filter(pk=self.task.pk).update(updated_at=_at(15) - timedelta(days=1))
        self.assertEqual(ot_requests.b2_candidates(self.now), {}, 'Chưa có cập nhật / ảnh hôm nay')
        self._touch_today()
        self.assertEqual(list(ot_requests.b2_candidates(self.now)), [self.lead])
        self.assertEqual(ot_requests.b2_candidates(_at(16, 0)), {}, 'Chưa tới khung nhắc')
        self.assertEqual(ot_requests.b2_candidates(_at(17, 5)), {}, 'Đã hết giờ hành chính')
        StaffTask.objects.filter(pk=self.task.pk).update(status=StaffTask.STATUS_ASSIGNED)
        self.assertEqual(ot_requests.b2_candidates(self.now), {}, 'Chỉ việc Đang làm')

    def test_b2_reminder_once_per_day_with_two_choices(self):
        self._touch_today()
        self.now = _at(16, 40)
        telegram_overtime.run_due_and_notify(self.now)
        telegram_overtime.run_due_and_notify(_at(16, 50))
        reminders = [p for p in self._sent_to(LEAD_CHAT) if 'Sắp hết giờ hành chính' in p['text']]
        self.assertEqual(len(reminders), 1)
        self.assertEqual(self._buttons(reminders[0]), [f'ot:f:{self.task.id}:1', f'ot:s:{self.task.id}:1'])

    def test_stay_flow_on_telegram_creates_pending_ticket_for_reviewers(self):
        manager = self._manager()
        self._touch_today()
        self.now = _at(16, 45)
        self._press(f'ot:s:{self.task.id}:1')
        state = cache.get(telegram_overtime._key(LEAD_CHAT))
        self.assertEqual(state['mode'], 'stay_pick')
        flow = state['message_id']
        self._press(f'ot:b:{self.worker2.id}:0', message_id=flow)  # bỏ Thợ B
        self._press('ot:u:0:0', message_id=flow)
        self._press('ot:h:19:0', message_id=flow)
        self._press('ot:w:0:0', message_id=flow)

        ticket = OvertimeSession.objects.get()
        self.assertEqual(ticket.ot_source, OvertimeSession.SOURCE_OVERRUN)
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_PENDING, 'Hạng mục nhỏ: B2 chờ duyệt')
        self.assertEqual(set(ticket.members.values_list('user_id', flat=True)), {self.lead.id, self.worker.id})
        self.assertEqual(ticket.planned_start, _at(17))
        self.assertEqual(ticket.planned_end, _at(19))
        self.assertEqual(ticket.reason, ot_requests.STAY_REASONS[0])
        request = [p for p in self._sent_to(MANAGER_CHAT) if 'Xin OT' in p['text']]
        self.assertEqual(self._buttons(request[-1]), [f'ot:v:{ticket.id}:0', f'ot:j:{ticket.id}:0'])
        self.assertTrue(any('Cùng làm' in p['text'] for p in self._sent_to(WORKER_CHAT)))

        self._press(f'ot:v:{ticket.id}:0', chat_id=MANAGER_CHAT, message_id=1)
        ticket.refresh_from_db()
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_APPROVED)
        self.assertEqual(ticket.approved_by, manager)

    def test_stay_typed_time_and_reason(self):
        self._touch_today()
        self.now = _at(16, 45)
        self._press(f'ot:s:{self.task.id}:1')
        flow = cache.get(telegram_overtime._key(LEAD_CHAT))['message_id']
        self._press('ot:u:0:0', message_id=flow)
        self._press('ot:h:99:0', message_id=flow)
        self._text('19h30')
        self._press('ot:w:9:0', message_id=flow)
        self._text('Chờ khách nghiệm thu')
        ticket = OvertimeSession.objects.get()
        self.assertEqual(ticket.planned_end, _at(19, 30))
        self.assertEqual(ticket.reason, 'Chờ khách nghiệm thu')
        self.assertIsNone(cache.get(telegram_overtime._key(LEAD_CHAT)))

    def test_pending_ticket_blocks_start_until_wait_passes(self):
        """Tiêu chí 8: B2 chờ duyệt — chưa ai duyệt thì sau 30 phút mới được bắt đầu."""
        self._touch_today()
        self.now = _at(16, 45)
        ticket = ot_requests.stay_ticket(self.lead, self.task, member_ids=[self.lead.id], planned_end=_at(19), now=self.now)
        self.assertTrue(ot.start_block_for_ticket(ticket, _at(17, 0)))
        self.assertEqual(ot.start_block_for_ticket(ticket, _at(17, 16)), '')
        with self.assertRaises(ot.OvertimeError):
            ot_requests.stay_ticket(self.lead, self.task, member_ids=[self.lead.id], now=self.now)

    def test_finish_before_hours_removes_row_without_ticket(self):
        self._touch_today()
        self.now = _at(16, 45)
        self._press(f'ot:f:{self.task.id}:1')
        self.assertFalse(OvertimeSession.objects.exists())
        self.assertTrue(any('xong trước giờ' in text for text in self._answers()))

    # ---------------------------------------------------------------- B3

    def test_manager_request_is_pre_approved_and_lead_starts_it(self):
        manager = self._manager()
        self.now = _at(14)
        ticket = ot_requests.request_ticket(
            manager, source_type='construction', source_id=self.work.id, work_date=DAY,
            member_ids=[self.lead.id, self.worker.id], planned_start=_at(18), planned_end=_at(21), must_travel=True,
            note='Khách cần xong trong tối nay',
        )
        self.assertEqual(ticket.ot_source, OvertimeSession.SOURCE_REQUESTED)
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_PRE)
        self.assertEqual(ticket.lead, self.lead)
        self.assertTrue(ticket.must_travel)

        session = ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                                  photo=self._upload(), now=_at(18, 2))
        self.assertEqual(session.id, ticket.id)

    def test_worker_cannot_request(self):
        with self.assertRaises(ot.OvertimeError):
            ot_requests.request_ticket(
                self.worker, source_type='construction', source_id=self.work.id, work_date=DAY,
                member_ids=[self.lead.id], planned_start=_at(18),
            )

    # ---------------------------------------------------------------- helpers

    def _upload(self):
        from app.tests.test_overtime_sessions import _scene, _upload
        self.update_id += 1
        return _upload(_scene(self.update_id))

    def _text(self, text):
        return self._update({'message': {
            'message_id': 300 + self.update_id, 'chat': {'id': LEAD_CHAT, 'type': 'private'}, 'from': {'id': LEAD_CHAT},
            'text': text,
        }})

