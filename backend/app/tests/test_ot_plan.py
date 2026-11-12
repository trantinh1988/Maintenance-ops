"""OT có kế hoạch trên lưới phân công — Luồng A (đặc tả OT v1.0 mục 6, tiêu chí nghiệm thu 2 và 3)."""
from datetime import time, timedelta
from uuid import uuid4

from django.test import TestCase

from app.models import OvertimePlanCell, OvertimeSession, User
from app.services import ot_plan
from app.services import overtime_sessions as ot
from app.tests import test_telegram_overtime as tgo
from app.tests.test_telegram_overtime import DAY, LEAD_CHAT, OTHER_CHAT, WORKER_CHAT, _at


class OvertimePlanTests(TestCase):
    setUp_base = tgo.TelegramOvertimeTests.setUp
    _update = tgo.TelegramOvertimeTests._update
    _press = tgo.TelegramOvertimeTests._press
    _sent_to = tgo.TelegramOvertimeTests._sent_to
    _buttons = tgo.TelegramOvertimeTests._buttons

    def setUp(self):
        self.setUp_base()
        self.now = _at(9)
        suffix = uuid4().hex[:8]
        self.planner = User.objects.create_user(
            username=f'otp_{suffix}', email=f'otp_{suffix}@t.com', password='x', full_name='Điều phối',
            # Người lập ô Tăng ca có quyền duyệt OT → phiếu A Duyệt trước (người chỉ Sửa lưới → Chờ duyệt,
            # test_ot_tickets.test_plan_cell_by_non_reviewer_needs_approval)
            role=f'otp_{suffix}', permissions={
                'assignments_construction': {'view': True, 'edit': True},
                'tasks': {'view': True, 'view_all': True},
                'ot_review': {'view': True, 'edit': True},
            },
        )

    def _save(self, *changes, actor=None):
        with self.captureOnCommitCallbacks(execute=True):
            return ot_plan.save_cells(actor or self.planner, source_type='construction', source_id=self.work.id,
                                      changes=list(changes))

    def _cell(self, user, start='19:00', day=DAY, **extra):
        return {'user_id': user.id, 'work_date': day.isoformat(), 'planned_start': start, **extra}

    def _ticket(self):
        return OvertimeSession.objects.exclude(status=OvertimeSession.STATUS_CANCELLED).get()

    # ---------------------------------------------------------------- lưu ô → phiếu A

    def test_cells_of_a_day_make_one_pre_approved_ticket(self):
        self._save(self._cell(self.worker, '19:00', note='Đổ bê tông'))
        ticket = self._ticket()
        self.assertEqual(ticket.ot_source, OvertimeSession.SOURCE_PLANNED)
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_PRE)
        self.assertEqual(ticket.lead, self.lead)
        self.assertEqual(ticket.planned_start, _at(19))
        self.assertEqual(ticket.reason, 'Đổ bê tông')

        self._save(self._cell(self.worker2, '18:00', planned_end='21:00'))
        ticket = self._ticket()
        self.assertEqual(set(ticket.members.values_list('user_id', flat=True)), {self.worker.id, self.worker2.id})
        self.assertEqual(ticket.planned_start, _at(18))
        self.assertIsNone(ticket.planned_end, 'Chỉ có giờ xong khi mọi ô đều có')
        self.assertEqual(OvertimePlanCell.objects.filter(ticket=ticket).count(), 2)

    def test_removing_all_cells_cancels_ticket_and_notifies(self):
        self.now = _at(15)
        self._save(self._cell(self.worker))
        ticket = self._ticket()
        self._save({'user_id': self.worker.id, 'work_date': DAY.isoformat(), 'remove': True})
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, OvertimeSession.STATUS_CANCELLED)
        self.assertFalse(OvertimePlanCell.objects.exists())
        self.assertTrue(any('Đã hủy tăng ca' in p['text'] for p in self._sent_to(WORKER_CHAT)))
        self.assertTrue(any('Đã hủy tăng ca' in p['text'] for p in self._sent_to(LEAD_CHAT)))

    def test_past_days_and_started_tickets_are_locked(self):
        with self.assertRaises(ot.OvertimeError):
            self._save(self._cell(self.worker, day=DAY - timedelta(days=1)))
        self._save(self._cell(self.worker))
        ticket = self._ticket()
        OvertimeSession.objects.filter(pk=ticket.pk).update(status=OvertimeSession.STATUS_OPEN)
        with self.assertRaises(ot.OvertimeError):
            self._save(self._cell(self.worker, '20:00'))

    def test_only_editors_of_the_grid_can_plan(self):
        with self.assertRaises(ot.OvertimeError):
            self._save(self._cell(self.worker), actor=self.worker)

    def test_ot_only_cell_for_person_without_shift(self):
        """Ô «20h» (chỉ làm OT): người không có ca ngày đó vẫn vào phiếu."""
        self._save(self._cell(self.other, '20:00'))
        self.assertEqual(list(self._ticket().members.values_list('user_id', flat=True)), [self.other.id])

    def test_lead_starts_the_planned_ticket(self):
        self._save(self._cell(self.lead), self._cell(self.worker))
        ticket = self._ticket()
        session = ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                                  photo=self._upload(), now=_at(19, 2))
        self.assertEqual(session.id, ticket.id)
        self.assertEqual(session.status, OvertimeSession.STATUS_OPEN)

    # ---------------------------------------------------------------- nhắc / hỏi giờ

    def test_reminder_30_minutes_before_only_for_assigned(self):
        """Tiêu chí 2: ô «N 19h» → 18:30 người đó nhận nhắc kèm nút Bắt đầu; người khác không nhận."""
        from app.services import telegram_overtime

        self._save(self._cell(self.lead))
        self.assertTrue(self._sent_to(LEAD_CHAT), 'Lập ô cho hôm nay → báo ngay (không nút)')
        self.assertEqual(self._buttons(self._sent_to(LEAD_CHAT)[-1]), [])
        self.sent.clear()
        telegram_overtime.run_due_and_notify(_at(18, 29))
        self.assertFalse(any('Tăng ca' in p['text'] for p in self._sent_to(LEAD_CHAT)))
        telegram_overtime.run_due_and_notify(_at(18, 30))
        telegram_overtime.run_due_and_notify(_at(18, 40))
        reminders = [p for p in self._sent_to(LEAD_CHAT) if 'Tăng ca' in p['text']]
        self.assertEqual(len(reminders), 1)
        self.assertIn('Dự kiến bắt đầu: 19:00', reminders[0]['text'])
        self.assertIn(f'ot:o:{self.task.id}:0', self._buttons(reminders[0]))
        self.assertEqual(self._sent_to(WORKER_CHAT), [])
        self.assertEqual(self._sent_to(OTHER_CHAT), [])

    def test_second_reminder_10_minutes_before_for_lead_only(self):
        """2026-11-11: nhiều người quên sau tin 30 phút → 10 phút trước nhắc lần 2, chỉ người phụ trách, kèm nút."""
        from app.services import telegram_overtime

        self._save(self._cell(self.lead), self._cell(self.worker))
        telegram_overtime.run_due_and_notify(_at(18, 30))
        self.sent.clear()
        telegram_overtime.run_due_and_notify(_at(18, 49))
        self.assertEqual(self.sent, [])
        telegram_overtime.run_due_and_notify(_at(18, 50))
        telegram_overtime.run_due_and_notify(_at(18, 55))
        last = [p for p in self._sent_to(LEAD_CHAT) if 'Sắp tới giờ tăng ca' in p['text']]
        self.assertEqual(len(last), 1)
        self.assertIn('còn 10 phút', last[0]['text'])
        self.assertIn(f'ot:o:{self.task.id}:0', self._buttons(last[0]))
        self.assertEqual(self._sent_to(WORKER_CHAT), [])

    def test_approved_request_is_reminded_too(self):
        """Phiếu «Yêu cầu tăng ca» (B3) đã duyệt cũng được nhắc 30 phút và 10 phút trước giờ bắt đầu."""
        from app.services import ot_requests, telegram_overtime

        ot_requests.request_ticket(
            self.planner, source_type='construction', source_id=self.work.id, work_date=DAY,
            member_ids=[self.lead.id], planned_start=_at(19), planned_end=_at(21), now=_at(9),
        )
        self.sent.clear()
        telegram_overtime.run_due_and_notify(_at(18, 30))
        self.assertEqual(len([p for p in self._sent_to(LEAD_CHAT) if 'Tăng ca' in p['text']]), 1)
        telegram_overtime.run_due_and_notify(_at(18, 50))
        self.assertEqual(len([p for p in self._sent_to(LEAD_CHAT) if 'Sắp tới giờ tăng ca' in p['text']]), 1)

    def test_request_needs_planned_start_and_end(self):
        from app.services import ot_requests

        with self.assertRaisesMessage(ot.OvertimeError, 'giờ bắt đầu và giờ kết thúc'):
            ot_requests.request_ticket(
                self.planner, source_type='construction', source_id=self.work.id, work_date=DAY,
                member_ids=[self.lead.id], planned_start=_at(19), planned_end=None, now=_at(9),
            )

    def test_unknown_time_asked_at_business_end(self):
        """Tiêu chí 3: ô «?» → bot hỏi giờ lúc 17:00 kèm nút giờ nhanh; chọn giờ → chốt cho phiếu và ô."""
        from app.services import telegram_overtime

        self._save(self._cell(self.worker, None))
        ticket = self._ticket()
        self.assertIsNone(ticket.planned_start)
        telegram_overtime.run_due_and_notify(_at(16, 59))
        self.assertFalse(any('Mấy giờ bắt đầu' in p['text'] for p in self._sent_to(LEAD_CHAT)))
        self.now = _at(17)
        telegram_overtime.run_due_and_notify(self.now)
        ask = [p for p in self._sent_to(LEAD_CHAT) if 'Mấy giờ bắt đầu' in p['text']]
        self.assertEqual(len(ask), 1)
        self.assertIn(f'ot:d:{ticket.id}:19', self._buttons(ask[0]))

        self._press(f'ot:d:{ticket.id}:19')
        ticket.refresh_from_db()
        self.assertEqual(ticket.planned_start, _at(19))
        self.assertEqual(OvertimePlanCell.objects.get().planned_start, time(19, 0))

    # ---------------------------------------------------------------- áp mẫu

    def test_template_only_on_days_with_a_shift(self):
        count, cells = ot_plan.apply_template(
            self.planner, source_type='construction', source_id=self.work.id, user_ids=[self.worker.id],
            date_from=DAY, date_to=DAY + timedelta(days=6), weekdays=[0, 1, 2, 3, 4, 5], planned_start='19:00',
            now=self.now,
        )
        self.assertEqual(count, 1, 'Lưới chỉ có ca ngày 29/10')
        self.assertEqual(cells[0]['work_date'], DAY.isoformat())

    def test_template_every_selected_weekday(self):
        count, _cells = ot_plan.apply_template(
            self.planner, source_type='construction', source_id=self.work.id, user_ids=[self.worker.id],
            date_from=DAY, date_to=DAY + timedelta(days=6), weekdays=[0, 1, 2, 3, 4, 5], planned_start='19:00',
            only_assigned=False, now=self.now,
        )
        self.assertEqual(count, 6, 'Thứ 5 → Thứ 4 tuần sau, bỏ Chủ nhật')
        self.assertEqual(OvertimeSession.objects.filter(ot_source=OvertimeSession.SOURCE_PLANNED).count(), 6)

    def test_grid_shows_other_tickets_and_explains_overlap(self):
        """Phiếu «Quản lý yêu cầu» của chính việc này hiện trên ô (chỉ xem); lập ô trùng giờ báo rõ phiếu nào."""
        ot.create_ticket(self.planner, source_type='construction', source_id=self.work.id, lead=self.lead,
                         member_ids=[self.worker.id], ot_source='B3', work_date=DAY,
                         planned_start=_at(17, 30), planned_end=_at(23))
        cells = ot_plan.cells_for('construction', self.work.id, None, DAY, DAY)
        self.assertEqual(len(cells), 1)
        self.assertTrue(cells[0]['from_ticket'] and cells[0]['locked'])
        self.assertEqual((cells[0]['user_id'], cells[0]['planned_start']), (self.worker.id, '17:30'))
        with self.assertRaises(ot.OvertimeError) as caught:
            self._save(self._cell(self.worker, '19:00', planned_end='23:00'))
        self.assertIn('Quản lý yêu cầu', caught.exception.message)
        self.assertIn('17:30 → 23:00', caught.exception.message)

    # ---------------------------------------------------------------- API

    def test_api_get_and_save(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(self.planner)
        base = {'source_type': 'construction', 'source_id': self.work.id}
        with self.captureOnCommitCallbacks(execute=True):
            response = client.post('/api/ot-plan/', {**base, 'changes': [self._cell(self.worker, '19:30')]}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['cells'][0]['planned_start'], '19:30')
        data = client.get('/api/ot-plan/', base).json()
        self.assertTrue(data['enabled'])
        self.assertTrue(data['can_edit'])
        self.assertEqual(data['quick_hours'], [18, 19, 20, 21, 22])
        self.assertEqual(len(data['cells']), 1)

        client.force_authenticate(self.worker)
        response = client.post('/api/ot-plan/', {**base, 'changes': [self._cell(self.worker2)]}, format='json')
        self.assertEqual(response.status_code, 400)

    # ---------------------------------------------------------------- helpers

    def _upload(self):
        from app.tests.test_overtime_sessions import _scene, _upload
        self.update_id += 1
        return _upload(_scene(self.update_id))
