"""Gửi Telegram theo lưới phân công: gom theo ngày, không gửi trùng, sự cố gửi ngay."""
from datetime import date, datetime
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
    _start_code,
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
        self.assertIn('Chung cư ABC', joined)
        self.assertIn('Hạng mục nhỏ', joined)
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
    def test_admin_leader_reaches_executor_with_the_same_name(self, send_text):
        suffix = uuid4().hex[:8]
        admin = User.objects.create_user(
            username=f'tg_admin_{suffix}',
            email=f'tg_admin_{suffix}@test.com',
            password='test',
            full_name='Trần  Hữu Tính',
            role='manager',
        )
        same = User.objects.create_user(
            username=f'tg_nv_{suffix}',
            email=f'tg_nv_{suffix}@test.com',
            password='test',
            full_name='Trần Hữu Tính',
            role='technician',
            employee_code=f'NV{suffix[:6]}',
            telegram_chat_id=333,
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
        send_digest_for_date(self.day, self.settings)
        by_chat = {call.args[1]: call.args[2] for call in send_text.call_args_list}
        self.assertIn(333, by_chat)
        self.assertIn(444, by_chat)
        self.assertFalse(TelegramMessageLog.objects.filter(user=admin).exists())
        self.assertIn('Người phụ trách', by_chat[333])
        self.assertNotIn('Phụ trách và thực hiện', by_chat[333])
        self.assertIn('Người thực hiện', by_chat[444])
        self.assertIn('>Mở việc</a>', by_chat[333])

    @patch('app.services.telegram_service.send_text')
    def test_new_assignment_waits_for_scheduled_send(self, send_text):
        notify_staffing_delta('construction', self.work.id, {}, None)
        send_text.assert_not_called()

    def test_start_code_and_digest_text(self):
        self.assertEqual(_start_code('/start abc123'), 'abc123')
        self.assertEqual(_start_code('/start@maint_bot abc123'), 'abc123')
        self.assertIsNone(_start_code('xin chào'))
        text = format_digest(self.day, [{
            'kind': 'maintenance',
            'source_id': 9,
            'site': 'Tòa A',
            'system': 'Camera',
            'batch': '2',
            'description': 'Kiểm tra',
            'role': 'executor',
            'shift': 'am',
            'url': 'https://baotri.example/tasks?source_type=maintenance&source_id=9&day=2026-10-21',
        }])
        self.assertIn('Việc ngày 21/10/2026', text)
        self.assertIn('🔧 Bảo trì — Tòa A', text)
        self.assertIn('⚙️ Hệ thống: Camera', text)
        self.assertIn('🔢 Đợt: 2', text)
        self.assertIn('📝 Mô tả: Kiểm tra', text)
        self.assertIn('🕐 Ca: Sáng', text)
        self.assertIn('👤 Vai trò: Người thực hiện', text)
        self.assertIn(
            '<a href="https://baotri.example/tasks?source_type=maintenance&amp;source_id=9&amp;day=2026-10-21">Mở việc</a>',
            text,
        )
        self.assertNotIn('Mở việc: https://', text)
        self.assertNotIn('mật khẩu', text.lower())
        incident = format_digest(self.day, [{
            'kind': 'incident',
            'source_id': 3,
            'site': 'BAT',
            'system': 'Báo cháy',
            'description': 'Mất tín hiệu',
            'role': 'lead',
            'shift': 'pm',
            'url': 'https://baotri.example/incidents?id=3',
        }])
        self.assertIn('🚨 Sự cố — BAT', incident)
        self.assertIn('⚙️ Hệ thống: Báo cháy', incident)
        self.assertNotIn('Đợt', incident)
