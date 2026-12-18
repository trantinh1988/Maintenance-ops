"""Gom tin bảo trì nhiều hệ thống cùng công trình + ngày thành một tin (người dùng chốt 2026-12-18).

Tin gửi ngay đi qua hàng chờ ngắn (form Điều phối lưu mỗi hệ thống một request), tin theo giờ gom thẻ,
nút thẻ gom: «Bắt đầu tất cả», mỗi hệ thống một nút, 📷 / 📝 chọn hệ thống hoặc «Cả công trình».
"""
from datetime import timedelta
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
    TelegramMessageLog,
    TelegramSettings,
    User,
)
from app.services import telegram_service as ts

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-group'}}


def _callbacks(markup):
    return [b.get('callback_data') for row in (markup or {}).get('inline_keyboard') or [] for b in row
            if b.get('callback_data')]


@override_settings(CACHES=LOCMEM)
class MaintenanceGroupTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        suffix = uuid4().hex[:8]
        self.leader = User.objects.create_user(
            username=f'gl_{suffix}', email=f'gl_{suffix}@t.com', password='x', full_name='Đinh Xuân Huy',
            role='technician', employee_code=f'GL{suffix}', telegram_chat_id=611,
        )
        self.worker = User.objects.create_user(
            username=f'gw_{suffix}', email=f'gw_{suffix}@t.com', password='x', full_name='Trần Trọng Thi',
            role='technician', employee_code=f'GW{suffix}', telegram_chat_id=622,
        )
        self.settings = TelegramSettings.objects.create(
            pk=1, is_active=True, bot_token='123:test', bot_username='bot', app_base_url='https://baotri.example',
            send_time='06:30:00', notify_maintenance=True, notify_lead=True, notify_executor=True,
            notify_on_change=True, maintenance_immediate=True,
        )
        org = Organization.objects.create(name=f'Org {suffix}', code=f'O-{suffix}')
        self.building = Building.objects.create(
            organization=org, name='Co.opmart Văn Thánh', code=f'B-{suffix}', building_type='building',
        )
        self.today = timezone.localdate()
        start = timezone.now().replace(hour=8, minute=0, second=0, microsecond=0)
        self.tasks = []
        for name, dot in (('PCCC', 3), ('Camera', 2)):
            system = SystemType.objects.create(name=f'{name}', code=f'{name}-{suffix}')
            task = PersonnelTask.objects.create(
                building=self.building, system_type=system, work_type='maintenance', execution_date=start,
                end_date=start + timedelta(hours=9), status='in_progress',
                leader=self.leader, so_thu_tu_dot=dot,
            )
            PersonnelTaskDailyStaffing.objects.create(
                personnel_task=task, user=self.worker, work_date=self.today, shift='full',
            )
            self.tasks.append(task)

    def tearDown(self):
        ts.GROUP_HOLD_IN_TESTS = False

    @patch('app.services.telegram_service.send_text')
    def test_immediate_messages_of_two_systems_become_one(self, send_text):
        ts.GROUP_HOLD_IN_TESTS = True
        for task in self.tasks:
            ts.notify_staffing_delta('maintenance', task.id, {}, None)
        send_text.assert_not_called()
        ts.flush_groups(force=True)
        by_chat = {}
        for call in send_text.call_args_list:
            by_chat.setdefault(call.args[1], []).append(call)
        self.assertEqual(len(by_chat[self.worker.telegram_chat_id]), 1)
        self.assertEqual(len(by_chat[self.leader.telegram_chat_id]), 1)
        worker_text = by_chat[self.worker.telegram_chat_id][0].args[2]
        self.assertIn('2 hệ thống', worker_text)
        self.assertIn('PCCC · Đợt 3', worker_text)
        self.assertIn('Camera · Đợt 2', worker_text)
        self.assertIn('Co.opmart Văn Thánh', worker_text)
        leader_markup = by_chat[self.leader.telegram_chat_id][0].kwargs.get('reply_markup')
        data = _callbacks(leader_markup)
        self.assertTrue(any(item.startswith('st:') for item in data), data)
        self.assertTrue(any(item.startswith('sg:p:') for item in data), data)
        # Mỗi phiếu một dòng nhật ký (tin theo giờ không gửi lại thẻ đã báo).
        logged = set(TelegramMessageLog.objects.filter(
            user=self.worker, status=TelegramMessageLog.STATUS_SENT,
        ).values_list('source_id', flat=True))
        self.assertEqual(logged, {task.id for task in self.tasks})

    @patch('app.services.telegram_service.send_text')
    def test_single_system_unchanged(self, send_text):
        ts.notify_staffing_delta('maintenance', self.tasks[0].id, {}, None)
        texts = [call.args[2] for call in send_text.call_args_list]
        self.assertTrue(texts)
        self.assertFalse(any('hệ thống:' in text for text in texts))

    @patch('app.services.telegram_service.send_text')
    def test_digest_one_card_for_two_systems(self, send_text):
        ts.send_digest_for_date(self.today, self.settings, force=True)
        worker_texts = [call.args[2] for call in send_text.call_args_list
                        if call.args[1] == self.worker.telegram_chat_id]
        self.assertEqual(len(worker_texts), 1, worker_texts)
        self.assertIn('2 hệ thống', worker_texts[0])

    def _leader_card_markup(self):
        items = [{'kind': 'maintenance', 'source_id': task.id, 'role': 'lead'} for task in self.tasks]
        return ts._task_keyboard(self.leader, items, numbered=True)

    @patch('app.services.telegram_service.telegram_api', return_value={'ok': True, 'result': {}})
    def test_start_all_button(self, api):
        from app.services.telegram_actions import handle_callback

        StaffTask.objects.filter(source_type='maintenance').update(status=StaffTask.STATUS_ASSIGNED)
        markup = self._leader_card_markup()
        start_all = [item for item in _callbacks(markup) if item.startswith('sg:s:')]
        self.assertEqual(len(start_all), 1, _callbacks(markup))
        chat = {'id': self.leader.telegram_chat_id, 'type': 'private'}
        handle_callback(self.settings, {
            'id': 'cb1', 'from': {'id': self.leader.telegram_chat_id}, 'data': start_all[0],
            'message': {'message_id': 9, 'chat': chat, 'reply_markup': markup},
        })
        statuses = set(StaffTask.objects.filter(
            source_type='maintenance', source_id__in=[t.id for t in self.tasks],
        ).values_list('status', flat=True))
        self.assertEqual(statuses, {StaffTask.STATUS_IN_PROGRESS})

    def test_whole_site_photo_session_targets_every_system(self):
        from app.services.telegram_photos import prepare_group, targets

        self._leader_card_markup()  # tạo StaffTask
        ids = list(StaffTask.objects.filter(
            source_type='maintenance', source_id__in=[t.id for t in self.tasks], assignee=self.leader,
        ).values_list('id', flat=True))
        _outcome, session = prepare_group(self.leader, ids, 'photo')
        self.assertIsNotNone(session)
        self.assertEqual({t['source_id'] for t in targets(session)}, {task.id for task in self.tasks})
        self.assertIn('2 hệ thống', session['label'])

