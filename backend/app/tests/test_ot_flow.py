"""Thực hiện OT trên Bot + Web (đặc tả OT v1.0 mục 8, 12 — GĐ5): một nút theo bước kế tiếp, 👍 Có mặt,
chặn ảnh chuyển tiếp / file, nhắc thiếu ảnh Xong việc, tóm tắt buổi sáng, badge thẻ việc, đồng bộ web → bot."""
from datetime import timedelta
from uuid import uuid4

from django.test import TestCase

from app.models import OvertimeSession, StaffTask, User
from app.services import ot_flow, telegram_overtime
from app.services import overtime_sessions as ot
from app.tests import test_telegram_overtime as tgo
from app.tests.test_telegram_overtime import DAY, LEAD_CHAT, WORKER_CHAT, _at

MANAGER_CHAT = 99002


class OvertimeFlowTests(TestCase):
    setUp_base = tgo.TelegramOvertimeTests.setUp
    _update = tgo.TelegramOvertimeTests._update
    _press = tgo.TelegramOvertimeTests._press
    _sent_to = tgo.TelegramOvertimeTests._sent_to
    _buttons = tgo.TelegramOvertimeTests._buttons
    _answers = tgo.TelegramOvertimeTests._answers
    _picker_id = tgo.TelegramOvertimeTests._picker_id

    def setUp(self):
        self.setUp_base()
        suffix = uuid4().hex[:8]
        self.manager = User.objects.create_user(
            username=f'otf_{suffix}', email=f'otf_{suffix}@t.com', password='x', full_name='Quản lý',
            role=f'otf_{suffix}', permissions={'hr_attendance': {'view': True, 'edit': True}},
            telegram_chat_id=MANAGER_CHAT,
        )

    # ---------------------------------------------------------------- helpers

    def _upload(self):
        from app.tests.test_overtime_sessions import _scene, _upload
        self.update_id += 1
        return _upload(_scene(self.update_id))

    def _ticket(self, source='B3', start=None, **extra):
        return ot.create_ticket(
            self.manager, source_type='construction', source_id=self.work.id, lead=self.lead,
            member_ids=[self.lead.id, self.worker.id], ot_source=source, work_date=DAY,
            planned_start=start or _at(18), now=_at(14), **extra,
        )

    def _run(self, ticket, start, end):
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._upload(), ticket_id=ticket.id, now=start)
        return ot.close_session(self.lead, ticket.id, photo=self._upload(), now=end)

    def _step(self, user=None, now=None):
        step = ot_flow.next_step(user or self.lead, 'construction', self.work.id, now=now or self.now)
        return step['step'] if step else None

    def _send_photo(self, **extra):
        return self._update({'message': {
            'message_id': 400 + self.update_id, 'chat': {'id': LEAD_CHAT, 'type': 'private'}, 'from': {'id': LEAD_CHAT},
            **extra,
        }})

    # ---------------------------------------------------------------- một nút theo bước

    def test_next_step_follows_ticket_lifecycle(self):
        self.assertIsNone(self._step(), 'Không phiếu, ngoài khung B2 → không có nút')
        ticket = self._ticket()
        self.assertEqual(self._step(), 'start')
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._upload(), ticket_id=ticket.id, now=_at(18))
        self.assertEqual(self._step(now=_at(19)), 'end')
        self.assertIsNone(self._step(self.worker, now=_at(19)), 'Thành viên không có nút kết thúc')
        ot.close_session(self.lead, ticket.id, photo=self._upload(), now=_at(20))
        self.assertEqual(self._step(self.worker, now=_at(20, 5)), 'confirm')

    def test_pending_b2_ticket_shows_wait(self):
        self.now = _at(17, 5)
        ticket = self._ticket('B2', start=_at(17, 10))
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_PENDING)
        self.assertEqual(self._step(now=_at(17, 15)), 'wait')
        self.assertEqual(self._step(now=_at(17, 36)), 'start')

    def test_planned_ticket_cannot_start_early(self):
        """Phiếu 18:00: trước 17:30 (dung sai 30 phút) chỉ hiện «🌙 Tăng ca 18:00», không bắt đầu được."""
        ticket = self._ticket()
        step = ot_flow.next_step(self.lead, 'construction', self.work.id, now=_at(14, 30))
        self.assertEqual((step['step'], step['label']), ('early', '🌙 Tăng ca 18:00'))
        self.assertIn('bắt đầu được từ 17:30', step['block'])
        with self.assertRaises(ot.OvertimeError):
            ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                            photo=self._upload(), ticket_id=ticket.id, now=_at(17, 29))
        self.assertEqual(self._step(now=_at(17, 30)), 'start')

    def test_no_start_inside_business_hours(self):
        """Ngày làm việc: OT chỉ bắt đầu sau giờ hành chính, kể cả phiếu lên kế hoạch trong giờ."""
        ticket = self._ticket(start=_at(15))
        step = ot_flow.next_step(self.lead, 'construction', self.work.id, now=_at(14, 40))
        self.assertEqual((step['step'], step['label']), ('early', '🌙 Tăng ca 17:00'))
        self.assertIn('giờ hành chính (đến 17:00)', step['block'])
        with self.assertRaises(ot.OvertimeError):
            ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                            photo=self._upload(), ticket_id=ticket.id, now=_at(16, 59))
        self.assertEqual(self._step(now=_at(17)), 'start')

    def test_zero_minute_ticket_is_cancelled(self):
        """Đặc tả 13.1: phiếu 0 phút ngoài giờ → hủy, không hỏi xác nhận (lưới an toàn khi dữ liệu cũ / chỉnh tay)."""
        session = OvertimeSession(ot_source='A', work_date=DAY, started_at=_at(14, 5), ended_at=_at(14, 30))
        self.assertTrue(ot._no_overtime_minutes(session))
        session.ended_at = _at(17, 30)
        self.assertFalse(ot._no_overtime_minutes(session))

    def test_stay_button_in_b2_window(self):
        StaffTask.objects.filter(pk=self.task.pk).update(updated_at=_at(15))
        self.assertEqual(self._step(now=_at(16, 40)), 'stay')
        self.assertIsNone(self._step(now=_at(16, 0)))

    # ---------------------------------------------------------------- ảnh phải chụp mới

    def _await_start_photo(self):
        self._ticket()
        self._press(f'ot:o:{self.task.id}:1')
        self._press('ot:a:0:0', message_id=self._picker_id())

    def test_forwarded_photo_is_refused(self):
        self._await_start_photo()
        self._send_photo(photo=[{'file_id': 'f1', 'file_size': 2000}], forward_origin={'type': 'user'})
        self.assertFalse(OvertimeSession.objects.filter(status=OvertimeSession.STATUS_OPEN).exists())
        self.assertTrue(any('chuyển tiếp' in p['text'] for p in self._sent_to(LEAD_CHAT)))
        # Vẫn chờ ảnh: gửi ảnh chụp mới thì bắt đầu được
        self.assertTrue(self._send_photo(photo=[{'file_id': 'f2', 'file_size': 2000}]))
        self.assertTrue(OvertimeSession.objects.filter(status=OvertimeSession.STATUS_OPEN).exists())

    def test_photo_sent_as_file_is_refused(self):
        self._await_start_photo()
        self._send_photo(document={'file_id': 'd1', 'file_size': 2000, 'mime_type': 'image/jpeg'})
        self.assertFalse(OvertimeSession.objects.filter(status=OvertimeSession.STATUS_OPEN).exists())
        self.assertTrue(any('dạng file' in p['text'] for p in self._sent_to(LEAD_CHAT)))

    # ---------------------------------------------------------------- 👍 Có mặt

    def test_members_confirm_presence_after_start(self):
        self._await_start_photo()
        self.assertTrue(self._send_photo(photo=[{'file_id': 'f1', 'file_size': 2000}]))
        session = OvertimeSession.objects.get(status=OvertimeSession.STATUS_OPEN)
        member = session.members.get(user=self.worker)
        notice = self._sent_to(WORKER_CHAT)[-1]
        self.assertIn('Có mặt', notice['text'])
        self.assertEqual(self._buttons(notice), [f'ot:i:{member.id}:0'])
        self._press(f'ot:i:{member.id}:0', chat_id=WORKER_CHAT, message_id=1)
        member.refresh_from_db()
        self.assertTrue(member.presence_confirmed)

    def test_reviewers_get_start_and_end_times(self):
        """Người duyệt OT nhận giờ bắt đầu (lúc gửi ảnh Bắt đầu) và giờ kết thúc (ảnh Xong việc) — 2026-11-11."""
        self._await_start_photo()
        self.assertTrue(self._send_photo(photo=[{'file_id': 'f1', 'file_size': 2000}]))
        session = OvertimeSession.objects.get(status=OvertimeSession.STATUS_OPEN)
        start = [p for p in self._sent_to(MANAGER_CHAT) if 'Bắt đầu OT' in p['text']]
        self.assertEqual(len(start), 1)
        self.assertIn(f'Giờ bắt đầu (ảnh): {telegram_overtime._hm(session.started_at)}', start[0]['text'])
        session = ot.close_session(self.lead, session.id, photo=self._upload(),
                                   now=session.started_at + timedelta(hours=2))
        telegram_overtime.notify_reviewers_photo(telegram_overtime._bot(), session, ended=True)
        end = [p for p in self._sent_to(MANAGER_CHAT) if 'Kết thúc OT' in p['text']]
        self.assertEqual(len(end), 1)
        self.assertIn(f'→ {telegram_overtime._hm(session.ended_at)}', end[0]['text'])
        self.assertFalse([p for p in self._sent_to(LEAD_CHAT) if 'Bắt đầu OT —' in p['text'] and 'Giờ bắt đầu (ảnh)' in p['text']],
                         'người phụ trách không nhận tin dành cho người duyệt')

    # ---------------------------------------------------------------- nhắc / tóm tắt

    def test_end_photo_reminder_after_planned_end(self):
        ticket = self._ticket(planned_end=_at(19))
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._upload(), ticket_id=ticket.id, now=_at(18))
        telegram_overtime.run_due_and_notify(_at(19, 59))
        self.assertFalse(any('chưa có ảnh Xong việc' in p['text'] for p in self._sent_to(LEAD_CHAT)))
        telegram_overtime.run_due_and_notify(_at(20))
        telegram_overtime.run_due_and_notify(_at(20, 10))
        reminders = [p for p in self._sent_to(LEAD_CHAT) if 'chưa có ảnh Xong việc' in p['text']]
        self.assertEqual(len(reminders), 1)
        self.assertEqual(self._buttons(reminders[0]), [f'ot:E:{ticket.id}:0'])

        self.now = _at(20, 15)
        self._press(f'ot:E:{ticket.id}:0')
        self.assertEqual(self._send_photo(photo=[{'file_id': 'f9', 'file_size': 2000}]), True)
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, OvertimeSession.STATUS_CLOSED)

    def test_morning_summary_and_approve_all(self):
        ticket = self._ticket('B1', start=_at(19))
        self._run(ticket, _at(19), _at(21))
        next_day = DAY + timedelta(days=1)
        telegram_overtime.run_due_and_notify(_at(7, 29, day=next_day))
        self.assertEqual(self._sent_to(MANAGER_CHAT), [])
        telegram_overtime.run_due_and_notify(_at(7, 30, day=next_day))
        telegram_overtime.run_due_and_notify(_at(8, 0, day=next_day))
        summaries = [p for p in self._sent_to(MANAGER_CHAT) if 'OT ngày 29/10' in p['text']]
        self.assertEqual(len(summaries), 1)
        self.assertIn('1 phiếu hợp lệ', summaries[0]['text'])
        self.assertIn(f'ot:A:{DAY:%Y%m%d}:0', self._buttons(summaries[0]))

        self.now = _at(8, 5, day=next_day)
        self._press(f'ot:A:{DAY:%Y%m%d}:0', chat_id=MANAGER_CHAT, message_id=2)
        ticket.refresh_from_db()
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_APPROVED)

    # ---------------------------------------------------------------- web

    def test_card_badge_line(self):
        ticket = self._ticket()
        badge = ot_flow.card_badges({('construction', self.work.id)}, now=_at(14))[('construction', self.work.id)]
        self.assertEqual(badge['summary'], 'ready')
        self.assertEqual(badge['line'], 'OT · dự kiến 18:00')
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._upload(), ticket_id=ticket.id, now=_at(19, 42))
        badge = ot_flow.card_badges({('construction', self.work.id)}, now=_at(19, 50))[('construction', self.work.id)]
        self.assertEqual(badge['summary'], 'active')
        self.assertEqual(badge['line'], 'OT · 19:42 → —')

    def test_web_start_sends_panel_to_lead(self):
        ticket = self._ticket()
        session = ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                                  photo=self._upload(), ticket_id=ticket.id, now=_at(18))
        self.assertTrue(telegram_overtime.sync_panel(session.id))
        panel = self._sent_to(LEAD_CHAT)[-1]
        self.assertIn('OT đang chạy', panel['text'])
        self.assertIn('bắt đầu trên web', panel['text'])

    # ---------------------------------------------------------------- người duyệt, B3, hủy phiếu, xóa sự cố

    def _reviewer_via_profile(self, chat):
        """Tài khoản đăng nhập có quyền duyệt OT, Telegram liên kết ở hồ sơ nhân viên (như dữ liệu thật)."""
        suffix = uuid4().hex[:8]
        profile = User.objects.create_user(
            username=f'otp_{suffix}', email=f'otp_{suffix}@t.com', password='x', full_name='Quản lý (hồ sơ)',
            role='technician', employee_code=f'P{suffix}', department='Kỹ thuật', telegram_chat_id=chat,
        )
        User.objects.create_user(
            username=f'ota_{suffix}', email=f'ota_{suffix}@t.com', password='x', full_name='Quản lý (tài khoản)',
            role=f'ota_{suffix}', permissions={'hr_attendance': {'view': True, 'edit': True}}, staff_profile=profile,
        )
        return profile

    def test_reviewer_linked_through_staff_profile_gets_and_answers_requests(self):
        profile_chat = 99003
        profile = self._reviewer_via_profile(profile_chat)
        self.assertTrue(ot.can_review(profile))
        self.now = _at(17, 5)
        ticket = self._ticket('B2', start=_at(17, 10))
        telegram_overtime.notify_ticket(ticket)
        request = [p for p in self._sent_to(profile_chat) if 'Xin OT' in p['text']]
        self.assertEqual(self._buttons(request[-1]), [f'ot:v:{ticket.id}:0', f'ot:j:{ticket.id}:0'])
        self._press(f'ot:v:{ticket.id}:0', chat_id=profile_chat, message_id=3)
        ticket.refresh_from_db()
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_APPROVED)

    def test_escalation_list_reaches_profile_chat(self):
        profile_chat = 99004
        profile = self._reviewer_via_profile(profile_chat)
        account = User.objects.get(staff_profile=profile)
        self.assertEqual([p.id for p in telegram_overtime._reviewer_chats([account.id])], [profile.id])

    def test_request_by_non_reviewer_waits_for_approval(self):
        from app.services import ot_requests

        suffix = uuid4().hex[:8]
        planner = User.objects.create_user(
            username=f'otq_{suffix}', email=f'otq_{suffix}@t.com', password='x', full_name='Điều phối',
            role=f'otq_{suffix}', permissions={'tasks': {'view': True, 'edit': True, 'view_all': True}},
        )
        self.now = _at(14)
        ticket = ot_requests.request_ticket(
            planner, source_type='construction', source_id=self.work.id, work_date=DAY,
            member_ids=[self.lead.id], planned_start=_at(18), planned_end=_at(20),
        )
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_PENDING)
        telegram_overtime.notify_ticket(ticket)
        self.assertTrue(any('Xin OT' in p['text'] for p in self._sent_to(MANAGER_CHAT)))
        ticket.members.all().delete()  # bỏ chồng giờ với phiếu trên
        manager_ticket = self._ticket(start=_at(23))
        self.assertEqual(manager_ticket.approval, OvertimeSession.APPROVAL_PRE)

    def test_creator_cancels_planned_ticket_and_lead_is_told(self):
        ticket = self._ticket()
        with self.assertRaises(ot.OvertimeError):
            ot.cancel_session(self.worker2, ticket.id, reason='x')
        with self.captureOnCommitCallbacks(execute=True):
            ot.cancel_session(self.manager, ticket.id, reason='tạo nhầm giờ')
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, OvertimeSession.STATUS_CANCELLED)
        self.assertIsNone(self._step(now=_at(17, 40)))
        self.assertTrue(any('Đã hủy tăng ca' in p['text'] and 'tạo nhầm giờ' in p['text']
                            for p in self._sent_to(LEAD_CHAT)))

    def test_deleting_incident_removes_its_dispatch_grid(self):
        from app.models import (
            Building, Incident, Organization, PersonnelTask, PersonnelTaskDailyStaffing, SystemType,
        )

        suffix = uuid4().hex[:6]
        org = Organization.objects.create(name=f'Org {suffix}', code=f'O-{suffix}')
        building = Building.objects.create(organization=org, name='Chung cư', code=f'B-{suffix}', building_type='building')
        system = SystemType.objects.create(code=f'S-{suffix}', name='PCCC')
        incident = Incident.objects.create(building=building, system_type=system, title=f'SC-{suffix}', status='open')
        task = PersonnelTask.objects.create(
            building=building, system_type=system, work_type='incident', incident=incident, status='in_progress',
            execution_date=_at(14), end_date=_at(21),
        )
        PersonnelTaskDailyStaffing.objects.create(personnel_task=task, user=self.lead, work_date=DAY, shift='pm')
        incident.delete()
        self.assertFalse(PersonnelTask.objects.filter(pk=task.pk).exists())
        self.assertFalse(PersonnelTaskDailyStaffing.objects.filter(user=self.lead, work_date=DAY).exists())

    def test_removing_person_from_grid_drops_them_from_planned_ticket(self):
        """Thu hồi người khỏi lưới → bỏ khỏi phiếu OT chưa bắt đầu; hết người → hủy phiếu, báo Telegram."""
        from app.models import ConstructionWorkDailyStaffing
        from app.services.telegram_service import queue_staffing_delta

        ticket = self._ticket()  # Trưởng nhóm + Thợ A
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work, user=self.worker).delete()
        with self.captureOnCommitCallbacks(execute=True):
            queue_staffing_delta('construction', self.work.id, {}, None)
        self.assertEqual(list(ticket.members.values_list('user_id', flat=True)), [self.lead.id])
        self.assertTrue(any('Tăng ca đã đổi' in p['text'] for p in self._sent_to(LEAD_CHAT)))

        # Người phụ trách được giữ dù không còn ca (cùng luật lúc tạo phiếu)
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work, user=self.lead).delete()
        with self.captureOnCommitCallbacks(execute=True):
            queue_staffing_delta('construction', self.work.id, {}, None)
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, OvertimeSession.STATUS_PLANNED)
        self.assertEqual(list(ticket.members.values_list('user_id', flat=True)), [self.lead.id])

        # Phiếu chỉ có người làm (không phải người phụ trách) bị rút hết → hủy
        other = ot.create_ticket(self.manager, source_type='construction', source_id=self.work.id, lead=self.lead,
                                 member_ids=[self.worker2.id], ot_source='B3', work_date=DAY, planned_start=_at(23))
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work, user=self.worker2).delete()
        with self.captureOnCommitCallbacks(execute=True):
            queue_staffing_delta('construction', self.work.id, {}, None)
        other.refresh_from_db()
        self.assertEqual(other.status, OvertimeSession.STATUS_CANCELLED)
        self.assertIn('không còn ai trên lưới', other.cancel_reason)

    def test_lead_asks_for_overtime_and_reviewers_decide(self):
        """Người phụ trách «Xin tăng ca» trước (chưa có ô trên lưới): phiếu B2 Chờ duyệt, người duyệt nhận nút."""
        from rest_framework.test import APIClient

        # Vai trò riêng: vai trò `technician` có sẵn trong DB thắng user.permissions (ma trận vai trò là nguồn sự thật)
        self.lead.role = f'otf_lead_{uuid4().hex[:6]}'
        self.lead.permissions = {'tasks': {'view': True}}
        self.lead.save(update_fields=['role', 'permissions'])
        client = APIClient()
        client.force_authenticate(self.lead)
        self.now = _at(10)
        base = {'source_type': 'construction', 'source_id': self.work.id}
        data = client.get('/api/staff-tasks/overtime/', base).json()
        self.assertTrue(data['can_ask'])
        self.assertFalse(data['can_request'])
        body = {**base, 'member_ids': [self.lead.id, self.worker.id], 'planned_start': _at(18).isoformat(),
                'planned_end': _at(20).isoformat()}
        self.assertEqual(client.post('/api/staff-tasks/overtime/request/', body, format='json').status_code, 400,
                         'Thiếu lý do')
        response = client.post('/api/staff-tasks/overtime/request/', {**body, 'note': 'Khách hẹn tối'}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        ticket = OvertimeSession.objects.get(pk=response.json()['id'])
        self.assertEqual((ticket.ot_source, ticket.approval), ('B2', OvertimeSession.APPROVAL_PENDING))
        request = [p for p in self._sent_to(MANAGER_CHAT) if 'Xin OT' in p['text']]
        self.assertEqual(self._buttons(request[-1]), [f'ot:v:{ticket.id}:0', f'ot:j:{ticket.id}:0'])

    # ---------------------------------------------------------------- GĐ6: Duyệt OT

    def test_bulk_approve_tickets_and_members_with_reasons(self):
        """Duyệt hàng loạt: phiếu B1 đã xong (duyệt sau) + phiếu chờ duyệt chưa bắt đầu; dòng đang OT báo lý do."""
        done = self._ticket('B1', start=_at(19))
        self._run(done, _at(19), _at(21))
        self.now = _at(17, 5)
        waiting = ot.create_ticket(self.manager, source_type='construction', source_id=self.work.id, lead=self.lead,
                                   member_ids=[self.worker2.id], ot_source='B2', work_date=DAY, planned_start=_at(22))
        running = ot.create_ticket(self.manager, source_type='construction', source_id=self.work.id, lead=self.lead,
                                   member_ids=[self.lead.id], ot_source='B2', work_date=DAY + timedelta(days=1),
                                   planned_start=_at(18, day=DAY + timedelta(days=1)))
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._upload(), ticket_id=running.id, now=_at(18, day=DAY + timedelta(days=1)))
        rows = [*done.members.values_list('id', flat=True), *waiting.members.values_list('id', flat=True),
                *running.members.values_list('id', flat=True)]
        result = ot.bulk_approve(self.manager, rows)
        self.assertEqual(len(result['approved']), 4)  # B1: 2 người + chờ duyệt: 1 + đang OT: 1 (duyệt phiếu)
        self.assertEqual(len(result['skipped']), 0)
        done.refresh_from_db()
        waiting.refresh_from_db()
        self.assertEqual(done.approval, OvertimeSession.APPROVAL_APPROVED)
        self.assertEqual(waiting.approval, OvertimeSession.APPROVAL_APPROVED)
        self.assertEqual(set(done.members.values_list('review_status', flat=True)) - {'approved', 'auto_approved'}, set())
        with self.assertRaises(ot.OvertimeError):
            ot.bulk_approve(self.worker, rows)

    def test_ot_review_module_grants_review_and_defaults_follow_attendance(self):
        from app.services.role_permissions import apply_permission_defaults

        suffix = uuid4().hex[:8]
        reviewer = User.objects.create_user(
            username=f'otr_{suffix}', email=f'otr_{suffix}@t.com', password='x', full_name='Duyệt OT',
            role=f'otr_{suffix}', permissions={'ot_review': {'view': True, 'edit': True}},
        )
        self.assertTrue(ot.can_review(reviewer))
        saved = {'hr_attendance': {'view': True, 'create': True, 'edit': False, 'delete': False}}
        self.assertEqual(apply_permission_defaults('office', saved)['ot_review'], {'view': True, 'edit': False})
