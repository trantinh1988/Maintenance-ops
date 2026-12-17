"""Gửi Telegram theo lưới phân công: gom theo ngày, không gửi trùng, sự cố gửi ngay."""
from datetime import date, datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone

from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    TelegramDigestStamp,
    TelegramMessageLog,
    TelegramSettings,
    User,
)
from app.services.telegram_service import (
    _assigned_span,
    _format_date_ranges,
    _start_code,
    _upcoming_work_date,
    apply_settings,
    format_card,
    format_digest,
    notify_staffing_delta,
    send_digest_for_date,
)


class TelegramDispatchTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.leader = User.objects.create_user(
            username=f'tg_lead_{suffix}',
            email=f'tg_lead_{suffix}@test.com',
            password='test',
            full_name='Phụ trách',
            role='technician',
            telegram_chat_id=111,
        )
        self.worker = User.objects.create_user(
            username=f'tg_work_{suffix}',
            email=f'tg_work_{suffix}@test.com',
            password='test',
            full_name='Người làm',
            role='technician',
            telegram_chat_id=222,
        )
        start = timezone.make_aware(datetime(2026, 10, 21, 8, 0, 0))
        self.work = ConstructionWork.objects.create(
            name='Sơn cửa',
            building_name='Chung cư ABC',
            description='Sơn lại cửa sảnh',
            leader=self.leader,
            start_date=start,
            end_date=start,
            status='in_progress',
        )
        self.day = date(2026, 10, 21)
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work,
            user=self.worker,
            work_date=self.day,
            shift='full',
        )
        self.settings = TelegramSettings.objects.create(
            pk=1,
            is_active=True,
            bot_token='123:test',
            bot_username='maint_bot',
            app_base_url='https://baotri.example',
            send_time='06:30:00',
            notify_maintenance=True,
            notify_repair=True,
            notify_incident=True,
            notify_construction=True,
            notify_project=True,
            notify_lead=True,
            notify_executor=True,
            incident_immediate=True,
            notify_on_change=True,
        )

    @patch('app.services.telegram_service.send_text')
    def test_digest_groups_job_and_skips_unchanged(self, send_text):
        result = send_digest_for_date(self.day, self.settings)
        self.assertEqual(result['sent'], 2)
        texts = [call.args[2] for call in send_text.call_args_list]
        joined = '\n'.join(texts)
        self.assertIn('<b>🏗️ Hạng mục nhỏ · Chung cư ABC</b>', joined)
        self.assertIn('Sơn cửa', joined)
        # Mỗi người một việc: chỉ một thẻ, không có tin tóm tắt.
        self.assertEqual(len(texts), 2)
        self.assertNotIn('Bạn có', joined)
        self.assertIn('Sơn lại cửa sảnh', joined)
        self.assertIn('https://baotri.example/tasks?', joined)
        self.assertIn('https://baotri.example/assignments/construction?id=', joined)
        self.assertEqual(TelegramDigestStamp.objects.filter(work_date=self.day).count(), 2)

        send_text.reset_mock()
        again = send_digest_for_date(self.day, self.settings)
        self.assertEqual(again['sent'], 0)
        self.assertEqual(again['skipped'], 2)
        send_text.assert_not_called()

    @patch('app.services.telegram_service.send_text')
    def test_maintenance_sends_immediately_to_added_worker_and_leader(self, send_text):
        from app.models import Building, Organization, PersonnelTask, PersonnelTaskDailyStaffing, SystemType

        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org {suffix}', code=f'ORG-{suffix}')
        building = Building.objects.create(organization=org, name='Tòa B', code=f'B-{suffix}', building_type='building')
        system = SystemType.objects.create(name=f'Camera {suffix}', code=f'CAM-{suffix}')
        task = PersonnelTask.objects.create(
            building=building, system_type=system, work_type='maintenance',
            execution_date=timezone.now(), status='pending', leader=self.leader, so_thu_tu_dot=2,
        )
        PersonnelTaskDailyStaffing.objects.create(personnel_task=task, user=self.worker, work_date=self.day, shift='full')
        notify_staffing_delta('maintenance', task.id, {}, None)
        chats = sorted(call.args[1] for call in send_text.call_args_list)
        self.assertEqual(chats, sorted([self.worker.telegram_chat_id, self.leader.telegram_chat_id]))
        by_chat = {call.args[1]: call.args[2] for call in send_text.call_args_list}
        self.assertIn('Bảo trì · Tòa B', by_chat[self.worker.telegram_chat_id])
        self.assertIn('🆕 Việc mới được giao', by_chat[self.worker.telegram_chat_id])
        self.assertIn('👤 Phụ trách: Phụ trách', by_chat[self.worker.telegram_chat_id])
        self.assertIn('⭐ Bạn: Phụ trách', by_chat[self.leader.telegram_chat_id])
        self.assertIn('👥 Thực hiện: Người làm', by_chat[self.leader.telegram_chat_id])
        self.assertIn('Đợt 2', by_chat[self.leader.telegram_chat_id])
        markups = {call.args[1]: call.kwargs.get('reply_markup') for call in send_text.call_args_list}
        self.assertIsNone(markups[self.worker.telegram_chat_id])
        self.assertTrue(markups[self.leader.telegram_chat_id]['inline_keyboard'][0][0]['callback_data'].startswith('st:s:'))

        send_text.reset_mock()
        self.settings.notify_maintenance = False
        self.settings.save(update_fields=['notify_maintenance'])
        notify_staffing_delta('maintenance', task.id, {}, None)
        send_text.assert_not_called()

    @patch('app.services.telegram_service.send_text')
    def test_construction_immediate_switch(self, send_text):
        self.settings.construction_immediate = False
        self.settings.save(update_fields=['construction_immediate'])
        notify_staffing_delta('construction', self.work.id, {}, None)
        send_text.assert_not_called()

        self.settings.construction_immediate = True
        self.settings.save(update_fields=['construction_immediate'])
        notify_staffing_delta('construction', self.work.id, {}, None)
        self.assertEqual(
            sorted(call.args[1] for call in send_text.call_args_list),
            sorted([self.worker.telegram_chat_id, self.leader.telegram_chat_id]),
        )
        # Tắt gửi ngay không chặn tin theo giờ.
        self.settings.construction_immediate = False
        self.settings.save(update_fields=['construction_immediate'])
        send_text.reset_mock()
        self.assertEqual(send_digest_for_date(self.day, self.settings, force=True)['sent'], 2)

    @patch('app.services.telegram_service.send_text')
    def test_maintenance_and_project_immediate_switches(self, send_text):
        from app.models import (
            Building, Organization, PersonnelTask, PersonnelTaskDailyStaffing, Project, ProjectTask,
            ProjectTaskDailyStaffing, SystemType,
        )

        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org {suffix}', code=f'ORG-{suffix}')
        building = Building.objects.create(organization=org, name='Tòa C', code=f'C-{suffix}', building_type='building')
        system = SystemType.objects.create(name=f'PCCC {suffix}', code=f'PC-{suffix}')
        maint = PersonnelTask.objects.create(
            building=building, system_type=system, work_type='maintenance',
            execution_date=timezone.now(), status='pending', leader=self.leader,
        )
        PersonnelTaskDailyStaffing.objects.create(personnel_task=maint, user=self.worker, work_date=self.day, shift='full')
        project = Project.objects.create(code=f'P{suffix}', name='Dự án C', status='in_progress')
        ptask = ProjectTask.objects.create(project=project, name='Lắp tủ')
        ProjectTaskDailyStaffing.objects.create(task=ptask, user=self.worker, work_date=self.day, shift='full')

        self.settings.maintenance_immediate = False
        self.settings.project_immediate = False
        self.settings.save(update_fields=['maintenance_immediate', 'project_immediate'])
        notify_staffing_delta('maintenance', maint.id, {}, None)
        notify_staffing_delta('project', ptask.id, {}, None)
        send_text.assert_not_called()

        self.settings.maintenance_immediate = True
        self.settings.project_immediate = True
        self.settings.save(update_fields=['maintenance_immediate', 'project_immediate'])
        notify_staffing_delta('maintenance', maint.id, {}, None)
        notify_staffing_delta('project', ptask.id, {}, None)
        texts = ' '.join(call.args[2] for call in send_text.call_args_list)
        self.assertIn('Bảo trì · Tòa C', texts)
        self.assertIn('Dự án', texts)

    @patch('app.services.telegram_service.send_text')
    def test_disabled_type_is_not_sent(self, send_text):
        self.settings.notify_construction = False
        self.settings.save(update_fields=['notify_construction'])
        result = send_digest_for_date(self.day, self.settings)
        self.assertEqual(result['sent'], 0)
        send_text.assert_not_called()

    @patch('app.services.telegram_service.send_text')
    def test_shift_change_notifies_other_person_not_the_editor(self, send_text):
        before = {self.worker.id: {self.day.isoformat(): 'full'}}
        row = ConstructionWorkDailyStaffing.objects.get(construction_work=self.work, user=self.worker)
        row.shift = 'am'
        row.save(update_fields=['shift'])
        notify_staffing_delta('construction', self.work.id, before, self.leader.id)
        send_text.assert_called_once()
        self.assertEqual(send_text.call_args.args[1], self.worker.telegram_chat_id)
        self.assertIn('Lịch phân công đã đổi', send_text.call_args.args[2])
        self.assertIn('Hạng mục nhỏ · Chung cư ABC', send_text.call_args.args[2])
        self.assertEqual(
            TelegramMessageLog.objects.filter(kind=TelegramMessageLog.KIND_CHANGE, status='sent').count(),
            1,
        )

        send_text.reset_mock()
        row.shift = 'pm'
        row.save(update_fields=['shift'])
        notify_staffing_delta(
            'construction',
            self.work.id,
            {self.worker.id: {self.day.isoformat(): 'am'}},
            self.worker.id,
        )
        send_text.assert_not_called()

    @patch('app.services.telegram_service.send_text')
    def test_removal_message_carries_reason(self, send_text):
        """2026-11-16: người quản lý ghi nguyên nhân khi rút người → tin «rút khỏi phân công» kèm nguyên nhân."""
        before = {self.worker.id: {self.day.isoformat(): 'full'}}
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work, user=self.worker).delete()
        notify_staffing_delta('construction', self.work.id, before, self.leader.id, reason='Nghỉ ốm <đột xuất>')
        text = next(call.args[2] for call in send_text.call_args_list if call.args[1] == self.worker.telegram_chat_id)
        self.assertIn('Bạn đã được rút khỏi phân công', text)
        self.assertIn('📝 Nguyên nhân: Nghỉ ốm &lt;đột xuất&gt;', text)

    def _third_worker(self, name='Người mới', chat=333):
        suffix = uuid4().hex[:8]
        return User.objects.create_user(
            username=f'tg_new_{suffix}', email=f'tg_new_{suffix}@test.com', password='test',
            full_name=name, role='technician', telegram_chat_id=chat,
        )

    @patch('app.services.telegram_service.send_text')
    def test_leader_told_when_worker_swapped(self, send_text):
        """2026-12-17: đổi người trên lưới → người phụ trách nhận tin ai được thêm / rút + nguyên nhân."""
        day = timezone.localdate() + timedelta(days=1)
        newcomer = self._third_worker()
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work).delete()
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work, user=newcomer, work_date=day, shift='am',
        )
        before = {self.worker.id: {day.isoformat(): 'full'}}
        notify_staffing_delta('construction', self.work.id, before, None, reason='Nghỉ phép')
        by_chat = {call.args[1]: call.args[2] for call in send_text.call_args_list}
        self.assertIn(self.leader.telegram_chat_id, by_chat)
        text = by_chat[self.leader.telegram_chat_id]
        self.assertIn('Nhân sự phân công đã đổi', text)
        self.assertIn('➕ Thêm: <b>Người mới</b>', text)
        self.assertIn('➖ Rút: <b>Người làm</b>', text)
        self.assertIn('📝 Nguyên nhân: Nghỉ phép', text)
        self.assertEqual(text.count('Nguyên nhân'), 1)
        # Người bị rút và người mới vẫn nhận tin riêng như cũ.
        self.assertIn('rút khỏi phân công', by_chat[self.worker.telegram_chat_id])
        self.assertIn(newcomer.telegram_chat_id, by_chat)

    @patch('app.services.telegram_service.send_text')
    def test_leader_told_shift_change_but_not_own_edit(self, send_text):
        day = timezone.localdate() + timedelta(days=1)
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work).delete()
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work, user=self.worker, work_date=day, shift='pm',
        )
        before = {self.worker.id: {day.isoformat(): 'full'}}
        notify_staffing_delta('construction', self.work.id, before, None)
        lead_texts = [c.args[2] for c in send_text.call_args_list if c.args[1] == self.leader.telegram_chat_id]
        self.assertEqual(len(lead_texts), 1)
        self.assertIn('🔁 Đổi ca: <b>Người làm</b>', lead_texts[0])

        # Chính người phụ trách sửa lưới → không tự báo mình.
        send_text.reset_mock()
        notify_staffing_delta('construction', self.work.id, before, self.leader.id)
        self.assertNotIn(self.leader.telegram_chat_id, [c.args[1] for c in send_text.call_args_list])

        # Tắt «Đổi ca hoặc rút khỏi lưới» → không báo người phụ trách.
        send_text.reset_mock()
        self.settings.notify_on_change = False
        self.settings.save(update_fields=['notify_on_change'])
        notify_staffing_delta('construction', self.work.id, before, None)
        self.assertNotIn(self.leader.telegram_chat_id, [c.args[1] for c in send_text.call_args_list])

    @patch('app.services.telegram_service.send_text')
    def test_past_day_change_not_sent_to_leader(self, send_text):
        past = timezone.localdate() - timedelta(days=3)
        before = {self.worker.id: {past.isoformat(): 'full'}, 999999: {past.isoformat(): 'am'}}
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work).delete()
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work, user=self.worker, work_date=past, shift='full',
        )
        notify_staffing_delta('construction', self.work.id, before, None)
        self.assertNotIn(self.leader.telegram_chat_id, [c.args[1] for c in send_text.call_args_list])

    @patch('app.services.telegram_service.send_text')
    def test_queue_staffing_delta_reads_request_reason(self, send_text):
        from app.middleware.current_user import set_staffing_reason
        from app.services.telegram_service import queue_staffing_delta
        before = {self.worker.id: {self.day.isoformat(): 'full'}}
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work, user=self.worker).delete()
        set_staffing_reason('Điều sang việc khác')
        self.addCleanup(set_staffing_reason, '')
        with self.captureOnCommitCallbacks(execute=True):
            queue_staffing_delta('construction', self.work.id, before, self.leader.id)
        text = next(call.args[2] for call in send_text.call_args_list if call.args[1] == self.worker.telegram_chat_id)
        self.assertIn('Nguyên nhân: Điều sang việc khác', text)

    @patch('app.services.telegram_service.send_text')
    def test_admin_leader_reaches_linked_profile(self, send_text):
        suffix = uuid4().hex[:8]
        same = User.objects.create_user(
            username=f'tg_nv_{suffix}',
            email=f'tg_nv_{suffix}@test.com',
            password='test',
            full_name='Trần Hữu Tính',
            role='technician',
            employee_code=f'NV{suffix[:6]}',
            telegram_chat_id=333,
        )
        admin = User.objects.create_user(
            username=f'tg_admin_{suffix}',
            email=f'tg_admin_{suffix}@test.com',
            password='test',
            full_name='Trần  Hữu Tính',
            role='manager',
            staff_profile=same,
        )
        namesake = User.objects.create_user(
            username=f'tg_namesake_{suffix}',
            email=f'tg_namesake_{suffix}@test.com',
            password='test',
            full_name='Trần Hữu Tính',
            role='technician',
            employee_code=f'NV{suffix[:6]}c',
            telegram_chat_id=555,
        )
        other = User.objects.create_user(
            username=f'tg_other_{suffix}',
            email=f'tg_other_{suffix}@test.com',
            password='test',
            full_name='Nguyễn Văn Hoàng',
            role='technician',
            employee_code=f'NV{suffix[:6]}b',
            telegram_chat_id=444,
        )
        start = timezone.make_aware(datetime(2026, 10, 21, 8, 0, 0))
        work = ConstructionWork.objects.create(
            name='Lắp cửa',
            building_name='Nhà B',
            description='Lắp cửa tầng 1',
            leader=admin,
            start_date=start,
            end_date=start,
            status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=work, user=same, work_date=self.day, shift='pm',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=work, user=other, work_date=self.day, shift='am',
        )
        work.refresh_from_db()
        self.assertEqual(work.leader_id, same.id)
        send_digest_for_date(self.day, self.settings)
        by_chat = {call.args[1]: call.args[2] for call in send_text.call_args_list}
        self.assertIn(333, by_chat)
        self.assertIn(444, by_chat)
        # Trùng họ tên nhưng không liên kết: không nhận tin
        self.assertNotIn(555, by_chat)
        self.assertFalse(TelegramMessageLog.objects.filter(user=admin).exists())
        self.assertIn('⭐ Bạn: Phụ trách + thực hiện', by_chat[333])
        self.assertIn('👥 Cùng làm: Nguyễn Văn Hoàng', by_chat[333])
        self.assertIn('👷 Bạn: Thực hiện', by_chat[444])
        self.assertIn('👤 Phụ trách: Trần Hữu Tính', by_chat[444])
        self.assertIn('👥 Cùng làm: Trần Hữu Tính', by_chat[444])
        # Tài khoản đăng nhập và hồ sơ là cùng một người: không tự liệt kê mình.
        self.assertNotIn('Cùng làm: Trần', by_chat[333])
        self.assertIn('>Mở việc</a>', by_chat[333])

    @patch('app.services.telegram_service.send_text')
    def test_new_construction_repair_project_send_immediately(self, send_text):
        notify_staffing_delta('construction', self.work.id, {}, None)
        chats = [call.args[1] for call in send_text.call_args_list]
        self.assertIn(self.worker.telegram_chat_id, chats)
        self.assertIn(self.leader.telegram_chat_id, chats)
        worker_text = next(call.args[2] for call in send_text.call_args_list if call.args[1] == self.worker.telegram_chat_id)
        self.assertIn('<b>🏗️ Hạng mục nhỏ · Chung cư ABC</b>', worker_text)
        self.assertIn('Sơn cửa', worker_text)

    @patch('app.services.telegram_service.send_text')
    def test_adding_days_keeps_job_details_and_collapses_the_range(self, send_text):
        for offset in (1, 2, 3):
            ConstructionWorkDailyStaffing.objects.create(
                construction_work=self.work,
                user=self.worker,
                work_date=self.day + timedelta(days=offset),
                shift='full',
            )
        notify_staffing_delta(
            'construction',
            self.work.id,
            {self.worker.id: {self.day.isoformat(): 'full'}},
            self.leader.id,
        )
        text = next(call.args[2] for call in send_text.call_args_list if call.args[1] == self.worker.telegram_chat_id)
        self.assertIn('Hạng mục nhỏ · Chung cư ABC', text)
        self.assertIn('🗓️ 22/10 → 24/10/2026 · Cả ngày', text)
        self.assertNotIn('21/10/2026', text)
        self.assertNotIn('Lịch phân công đã đổi', text)

    @patch('app.services.telegram_service.send_text')
    def test_two_jobs_send_summary_then_one_card_each(self, send_text):
        start = timezone.make_aware(datetime(2026, 10, 21, 8, 0, 0))
        work2 = ConstructionWork.objects.create(
            name='Lắp đèn', building_name='Nhà Z', description='Lắp đèn sảnh', leader=self.leader,
            start_date=start, end_date=start, status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=work2, user=self.worker, work_date=self.day, shift='am',
        )
        send_digest_for_date(self.day, self.settings)
        worker = [c for c in send_text.call_args_list if c.args[1] == self.worker.telegram_chat_id]
        self.assertEqual(len(worker), 3)
        self.assertIn('Bạn có 2 việc:', worker[0].args[2])
        self.assertIsNone(worker[0].kwargs.get('reply_markup'))
        # Ca sáng trước, cả ngày sau.
        self.assertIn('Nhà Z', worker[1].args[2])
        self.assertIn('Chung cư ABC', worker[2].args[2])
        lead = [c for c in send_text.call_args_list if c.args[1] == self.leader.telegram_chat_id]
        self.assertEqual(len(lead), 3)
        for call in lead[1:]:
            first = call.kwargs['reply_markup']['inline_keyboard'][0][0]
            # Nút nằm ngay dưới thẻ của việc nên không cần số thứ tự.
            self.assertTrue(first['callback_data'].endswith(':0'))
            self.assertEqual(first['text'], '▶️ Bắt đầu làm')
        self.assertIn('👥 Thực hiện: Người làm', lead[1].args[2])

    @patch('app.services.telegram_service.send_text')
    def test_digest_skips_card_already_sent_immediately_today(self, send_text):
        today = timezone.localdate()
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work).update(work_date=today)
        notify_staffing_delta('construction', self.work.id, {}, None)
        self.assertEqual(send_text.call_count, 2)
        send_text.reset_mock()
        self.assertEqual(send_digest_for_date(today, self.settings)['sent'], 2)
        worker = [c.args[2] for c in send_text.call_args_list if c.args[1] == self.worker.telegram_chat_id]
        self.assertEqual(len(worker), 1)
        self.assertIn('· đã báo', worker[0])
        self.assertIn('Chi tiết đã gửi trong các tin trước.', worker[0])
        # Tin tức thì hôm qua không tính: ngày mai vẫn gửi thẻ.
        TelegramMessageLog.objects.update(created_at=timezone.now() - timedelta(days=1))
        send_text.reset_mock()
        send_digest_for_date(today, self.settings, force=True)
        worker = [c.args[2] for c in send_text.call_args_list if c.args[1] == self.worker.telegram_chat_id]
        self.assertEqual(len(worker), 1)
        self.assertNotIn('Bạn có', worker[0])
        # Tin tức thì hôm nay nhưng báo ngày sau (vd. thêm ngày 10/11): thẻ hôm nay vẫn gửi.
        TelegramMessageLog.objects.update(created_at=timezone.now(), work_date=today + timedelta(days=3))
        send_text.reset_mock()
        send_digest_for_date(today, self.settings, force=True)
        worker = [c.args[2] for c in send_text.call_args_list if c.args[1] == self.worker.telegram_chat_id]
        self.assertEqual(len(worker), 1)
        self.assertNotIn('Bạn có', worker[0])

    def test_changing_send_time_clears_the_stamp_so_the_new_hour_sends(self):
        today = timezone.localdate()
        tomorrow = today + timedelta(days=1)
        for day in (today, tomorrow):
            TelegramDigestStamp.objects.create(user=self.worker, work_date=day, fingerprint='same-day')
        apply_settings(self.settings, {'send_time': '23:59'})
        target = _upcoming_work_date(TelegramSettings.objects.get(pk=1))
        self.assertFalse(TelegramDigestStamp.objects.filter(user=self.worker, work_date=target).exists())

    def test_start_code_and_digest_text(self):
        self.assertEqual(_start_code('/start abc123'), 'abc123')
        self.assertEqual(_start_code('/start@maint_bot abc123'), 'abc123')
        self.assertIsNone(_start_code('xin chào'))
        card = format_card(self.day, {
            'kind': 'maintenance',
            'source_id': 9,
            'site': 'Tòa A',
            'system': 'Camera',
            'batch': '2',
            'description': 'Kiểm tra',
            'role': 'executor',
            'shift': 'am',
            'url': 'https://baotri.example/tasks?source_type=maintenance&source_id=9&day=2026-10-21',
            'lead_name': 'Trần Hữu Tính',
            'team': ['Lê Văn A'],
        })
        self.assertTrue(card.startswith('<b>🔧 Bảo trì · Tòa A</b>\nCamera · Đợt 2\nKiểm tra\n\n'))
        self.assertIn('🗓️ Thứ Tư 21/10/2026 · Ca sáng', card)
        self.assertIn('👷 Bạn: Thực hiện', card)
        self.assertIn('👤 Phụ trách: Trần Hữu Tính', card)
        self.assertIn('👥 Cùng làm: Lê Văn A', card)
        self.assertNotIn('📅', card)
        self.assertIn(
            '<a href="https://baotri.example/tasks?source_type=maintenance&amp;source_id=9&amp;day=2026-10-21">Mở việc</a>',
            card,
        )
        self.assertNotIn('Mở việc: https://', card)
        self.assertNotIn('mật khẩu', card.lower())
        incident = format_card(self.day, {
            'kind': 'incident',
            'source_id': 3,
            'site': 'BAT',
            'system': 'Báo cháy',
            'description': 'Mất tín hiệu',
            'role': 'lead',
            'shift': '',
            'url': 'https://baotri.example/incidents?id=3',
            'team': [],
        })
        self.assertIn('<b>🚨 Sự cố · BAT</b>', incident)
        self.assertIn('Báo cháy', incident)
        self.assertNotIn('Đợt', incident)
        self.assertIn('⚠️ Chưa có người thực hiện', incident)
        many = format_card(self.day, {
            'kind': 'repair', 'source_id': 4, 'site': 'X', 'role': 'lead', 'shift': '',
            'description': 'Mô tả rất dài ' * 20,
            'team': [f'Người {i}' for i in range(8)],
        })
        self.assertIn('+2 người', many)
        self.assertIn('<blockquote expandable>', many)
        summary = format_digest(self.day, [
            {'kind': 'incident', 'source_id': 3, 'site': 'BAT', 'shift': 'am'},
            {'kind': 'construction', 'source_id': 5, 'site': 'Go <A>', 'shift': ''},
        ], already_sent={('incident', 3): timezone.make_aware(datetime(2026, 10, 21, 6, 12))})
        self.assertIn('Thứ Tư 21/10/2026', summary)
        self.assertIn('Bạn có 2 việc:', summary)
        self.assertIn('1. 🚨 Sự cố · BAT — Ca sáng · đã báo 06:12', summary)
        self.assertIn('2. 🏗️ Hạng mục nhỏ · Go &lt;A&gt; — Phụ trách', summary)
        span = {f'2026-10-{day:02d}': 'full' for day in range(22, 28)}
        self.assertEqual(
            _format_date_ranges(span, with_shift=False),
            '22/10 → 27/10/2026',
        )
        old = {'2026-10-07': 'full', '2026-10-08': 'full', '2026-10-25': 'full'}
        new = {
            **old,
            '2026-10-23': 'full',
            '2026-10-24': 'full',
        }
        self.assertEqual(
            _format_date_ranges(_assigned_span(old, new), with_shift=False),
            '23/10 → 24/10/2026',
        )
        long_new = {f'2026-11-{day:02d}': 'full' for day in range(1, 11)}
        self.assertEqual(
            _format_date_ranges(_assigned_span({'2026-10-01': 'full'}, {'2026-10-01': 'full', **long_new}), with_shift=False),
            '01/11 → 10/11/2026',
        )
