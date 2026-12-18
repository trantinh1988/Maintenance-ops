"""Nhắc việc qua bot (services/telegram_reminders.py): nhắc bắt đầu, báo quản lý, nhắc cập nhật cuối ngày."""
from datetime import datetime, time as dtime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone

from app.models import (
    Building,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    StaffTask,
    SystemType,
    TelegramReminderSettings,
    TelegramSettings,
    User,
    WorkDailyNote,
)
from app.services import telegram_reminders as tr
from app.services.staff_task_service import sync_source

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-remind'}}


def _at(day, hour, minute=0):
    return timezone.make_aware(datetime.combine(day, dtime(hour, minute)))


@override_settings(CACHES=LOCMEM)
class ReminderTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        tr._table['ok'] = False
        suffix = uuid4().hex[:8]
        self.leader = User.objects.create_user(
            username=f'rl_{suffix}', email=f'rl_{suffix}@t.com', password='x', full_name='Đinh Xuân Huy',
            role='technician', employee_code=f'RL{suffix}', telegram_chat_id=711,
        )
        self.worker = User.objects.create_user(
            username=f'rw_{suffix}', email=f'rw_{suffix}@t.com', password='x', full_name='Trần Trọng Thi',
            role='technician', employee_code=f'RW{suffix}', telegram_chat_id=722,
        )
        self.manager = User.objects.create_user(
            username=f'rm_{suffix}', email=f'rm_{suffix}@t.com', password='x', full_name='Quản lý',
            role='manager', telegram_chat_id=733,
        )
        self.tg = TelegramSettings.objects.create(
            pk=1, is_active=True, bot_token='123:test', bot_username='bot', app_base_url='https://baotri.example',
            send_time='06:30:00', notify_maintenance=True, notify_lead=True, notify_executor=True,
        )
        self.rule = TelegramReminderSettings.objects.create(
            pk=1, start_enabled=True, start_delay_minutes=30, day_end_enabled=True, day_end_time=dtime(17, 0),
        )
        self.today = timezone.localdate()
        org = Organization.objects.create(name=f'Org {suffix}', code=f'O-{suffix}')
        building = Building.objects.create(organization=org, name='Co.opmart Văn Thánh', code=f'B-{suffix}',
                                           building_type='building')
        system = SystemType.objects.create(name='PCCC', code=f'PC-{suffix}')
        self.task = PersonnelTask.objects.create(
            building=building, system_type=system, work_type='maintenance',
            execution_date=_at(self.today, 8), end_date=_at(self.today, 17), status='pending',
            leader=self.leader, so_thu_tu_dot=3,
        )
        PersonnelTaskDailyStaffing.objects.create(
            personnel_task=self.task, user=self.worker, work_date=self.today, shift='full',
        )
        sync_source('maintenance', self.task.id)
        self.board = StaffTask.objects.filter(source_type='maintenance', source_id=self.task.id,
                                              assignee=self.leader).first()
        self.board.status = StaffTask.STATUS_ASSIGNED
        self.board.start_at = _at(self.today, 8)
        self.board.save(update_fields=['status', 'start_at'])

    def _chats(self, send_text):
        return [call.args[1] for call in send_text.call_args_list]

    @patch('app.services.telegram_service.send_text')
    def test_start_reminder_after_delay_once(self, send_text):
        tr.run_due(_at(self.today, 8, 10))
        send_text.assert_not_called()
        tr.run_due(_at(self.today, 8, 31))
        self.assertEqual(self._chats(send_text), [self.leader.telegram_chat_id])
        text = send_text.call_args.args[2]
        self.assertIn(tr.HEAD_START, text)
        self.assertIn('08:00', text)
        markup = send_text.call_args.kwargs.get('reply_markup') or {}
        self.assertTrue(any(b['callback_data'].startswith('st:s:')
                            for row in markup.get('inline_keyboard') or [] for b in row))
        send_text.reset_mock()
        tr.run_due(_at(self.today, 8, 40))
        send_text.assert_not_called()

    @patch('app.services.telegram_service.send_text')
    def test_started_task_not_reminded(self, send_text):
        StaffTask.objects.filter(pk=self.board.pk).update(status=StaffTask.STATUS_IN_PROGRESS)
        self.rule.day_end_enabled = False
        self.rule.save()
        tr.run_due(_at(self.today, 8, 31))
        send_text.assert_not_called()

    @patch('app.services.telegram_service.send_text')
    def test_escalation_to_manager(self, send_text):
        self.rule.escalate_enabled = True
        self.rule.escalate_minutes = 60
        self.rule.escalate_user_ids = [self.manager.id]
        self.rule.day_end_enabled = False
        self.rule.save()
        tr.run_due(_at(self.today, 8, 31))
        send_text.reset_mock()
        # created_at của tin nhắc = lúc chạy test (now thật) → cho vòng sau ở «sau 61 phút».
        tr.run_due(timezone.now() + timedelta(minutes=61))
        chats = self._chats(send_text)
        self.assertIn(self.manager.telegram_chat_id, chats)
        send_text.reset_mock()
        tr.run_due(timezone.now() + timedelta(minutes=70))
        self.assertNotIn(self.manager.telegram_chat_id, self._chats(send_text))

    @patch('app.services.telegram_service.send_text')
    def test_day_end_lists_gaps_once(self, send_text):
        self.rule.start_enabled = False
        self.rule.save()
        StaffTask.objects.filter(pk=self.board.pk).update(status=StaffTask.STATUS_IN_PROGRESS)
        tr.run_due(_at(self.today, 16, 50))
        send_text.assert_not_called()
        tr.run_due(_at(self.today, 17, 5))
        chats = self._chats(send_text)
        self.assertTrue(chats and set(chats) == {self.leader.telegram_chat_id})
        summary = send_text.call_args_list[0].args[2]
        self.assertEqual(len(chats), 1)  # một tin gọn, nút ngay dưới
        self.assertIn('Cuối ngày', summary)
        self.assertIn('thiếu ghi chú, ảnh, xác nhận hoàn thành', summary)
        self.assertTrue(send_text.call_args_list[0].kwargs.get('reply_markup'))
        send_text.reset_mock()
        tr.run_due(_at(self.today, 18, 0))
        send_text.assert_not_called()

    @patch('app.services.telegram_service.send_text')
    def test_day_end_note_counts(self, send_text):
        self.rule.start_enabled = False
        self.rule.save()
        StaffTask.objects.filter(pk=self.board.pk).update(status=StaffTask.STATUS_IN_PROGRESS)
        WorkDailyNote.objects.create(source_type='maintenance', source_id=self.task.id, work_date=self.today,
                                     body='Đã kiểm tra tủ báo cháy')
        tr.run_due(_at(self.today, 17, 5))
        summary = send_text.call_args_list[0].args[2]
        self.assertIn('thiếu ảnh, xác nhận hoàn thành', summary)

    @patch('app.services.telegram_service.send_text')
    def test_two_sites_one_message_without_start_all(self, send_text):
        from app.models import Repair, RepairDailyStaffing

        repair = Repair.objects.create(description='Camera hỏng', building_name='Nhà Anh Tuấn', status='pending',
                                       leader=self.leader, receive_date=_at(self.today, 8),
                                       expected_return_date=_at(self.today, 17))
        RepairDailyStaffing.objects.create(repair=repair, user=self.worker, work_date=self.today, shift='full')
        sync_source('repair', repair.id)
        StaffTask.objects.filter(source_type='repair', source_id=repair.id).update(
            status=StaffTask.STATUS_ASSIGNED, start_at=_at(self.today, 8))
        tr.run_due(_at(self.today, 8, 31))
        self.assertEqual(send_text.call_count, 1)
        text = send_text.call_args.args[2]
        self.assertIn('1. ', text)
        self.assertIn('2. ', text)
        markup = send_text.call_args.kwargs.get('reply_markup') or {}
        labels = [b.get('text', '') for row in markup.get('inline_keyboard') or [] for b in row]
        self.assertFalse(any('tất cả' in label for label in labels), labels)
        self.assertTrue(any('Nhà Anh Tuấn' in label for label in labels), labels)

    def test_settings_api(self):
        from rest_framework.test import APIClient

        admin = User.objects.create_user(username=f'ra_{uuid4().hex[:6]}', email=f'ra_{uuid4().hex[:6]}@t.com',
                                         password='x', role='admin')
        client = APIClient()
        client.force_authenticate(admin)
        res = client.get('/api/system/telegram/reminders/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['settings']['day_end_time'], '17:00')
        res = client.put('/api/system/telegram/reminders/', {'escalate_enabled': True, 'escalate_user_ids': []},
                         format='json')
        self.assertEqual(res.status_code, 400)
        res = client.put('/api/system/telegram/reminders/', {
            'escalate_enabled': True, 'escalate_user_ids': [self.manager.id], 'day_end_time': '17:30',
            'kinds': ['maintenance', 'repair'],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['settings']['day_end_time'], '17:30')
        self.assertEqual(res.data['settings']['kinds'], ['repair', 'maintenance'])
