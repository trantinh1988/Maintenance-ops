"""Nút trên tin Dự án: QL dự án cập nhật tiến độ Công việc, người thực hiện xác nhận ngày làm, Chờ nghiệm thu."""
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Project,
    ProjectTask,
    ProjectTaskDailyStaffing,
    TelegramSettings,
    User,
    WorkDailyNote,
)
from app.services.telegram_actions import keyboard_for_items, webhook_secret
from app.services.telegram_project_actions import NOT_YOURS, PROJECT_NOT_STARTED

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-project'}}
WEBHOOK = '/api/telegram/webhook/'
PM_CHAT, WORKER_CHAT, OTHER_CHAT = 8101, 8102, 8103


@override_settings(CACHES=LOCMEM)
class TelegramProjectActionTests(TestCase):
    def setUp(self):
        cache.clear()
        suffix = uuid4().hex[:8]
        self.pm = User.objects.create_user(
            username=f'tgp_pm_{suffix}', email=f'tgp_pm_{suffix}@test.com', password='test',
            full_name='QL dự án', role=UserRole.PROJECT_MANAGER, telegram_chat_id=PM_CHAT,
            permissions={'projects': {'view': True, 'create': True, 'edit': True}},
        )
        self.worker = User.objects.create_user(
            username=f'tgp_w_{suffix}', email=f'tgp_w_{suffix}@test.com', password='test',
            full_name='Thợ', role=UserRole.TECHNICIAN, employee_code=f'W{suffix}', telegram_chat_id=WORKER_CHAT,
        )
        self.other = User.objects.create_user(
            username=f'tgp_o_{suffix}', email=f'tgp_o_{suffix}@test.com', password='test',
            full_name='Người khác', role=UserRole.TECHNICIAN, employee_code=f'O{suffix}', telegram_chat_id=OTHER_CHAT,
        )
        self.today = timezone.localdate()
        self.project = Project.objects.create(
            code=f'P{suffix}', name='Lắp camera', status='in_progress', project_manager=self.pm,
        )
        self.task = ProjectTask.objects.create(
            project=self.project, name='Kéo dây', start_date=self.today, due_date=self.today + timedelta(days=5),
        )
        ProjectTaskDailyStaffing.objects.create(task=self.task, user=self.worker, work_date=self.today, shift='full')
        self.settings = TelegramSettings.objects.create(
            pk=1, is_active=True, bot_token='123:test', bot_username='maint_bot', app_base_url='https://baotri.example',
        )
        self.client = APIClient()
        self.update_id = 3000
        self.api = patch('app.services.telegram_service.telegram_api', return_value={'ok': True, 'result': {}})
        self.api_mock = self.api.start()
        self.addCleanup(self.api.stop)

    def _press(self, data, chat_id=PM_CHAT):
        self.update_id += 1
        body = {
            'update_id': self.update_id,
            'callback_query': {
                'id': f'cb{self.update_id}', 'from': {'id': chat_id}, 'data': data,
                'message': {
                    'message_id': 77, 'chat': {'id': chat_id, 'type': 'private'},
                    'reply_markup': {'inline_keyboard': [[{'text': 'x', 'callback_data': data}]]},
                },
            },
        }
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                WEBHOOK, body, format='json', HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=webhook_secret(self.settings),
            )
        self.assertEqual(response.status_code, 200)
        self.task.refresh_from_db()
        self.project.refresh_from_db()
        return self._answers()[-1]['text']

    def _answers(self):
        return [c.args[2] for c in self.api_mock.call_args_list if c.args[1] == 'answerCallbackQuery']

    def _last_markup(self):
        edits = [c.args[2] for c in self.api_mock.call_args_list if c.args[1] == 'editMessageReplyMarkup']
        return edits[-1]['reply_markup']['inline_keyboard']

    def _callbacks(self, markup):
        return [button['callback_data'] for row in markup for button in row]

    def _item(self, role):
        return {'kind': 'project', 'source_id': self.task.id, 'role': role}

    # --- bàn phím

    def test_keyboard_per_role(self):
        lead = keyboard_for_items(self.pm, [self._item('lead')])
        self.assertEqual(self._callbacks(lead['inline_keyboard']),
                         [f'pt:s:{self.task.id}:1', f'pt:g:{self.task.id}:1', f'pt:p:{self.task.id}:1'])
        worker = keyboard_for_items(self.worker, [self._item('executor')])
        self.assertEqual(self._callbacks(worker['inline_keyboard']), [f'pw:w:{self.task.id}:1'])
        # Không phải QL dự án thì không có nút tiến độ dù tin ghi là phụ trách.
        self.assertIsNone(keyboard_for_items(self.other, [self._item('lead')]))

    def test_pm_without_project_edit_permission_gets_no_buttons(self):
        # Vai trò tùy chỉnh (chưa có bản ghi Role) → quyền lấy từ user.permissions: chỉ Xem dự án.
        User.objects.filter(pk=self.pm.pk).update(
            role=f'pm_view_only_{uuid4().hex[:6]}', permissions={'projects': {'view': True, 'edit': False}},
        )
        self.pm.refresh_from_db()
        self.assertIsNone(keyboard_for_items(self.pm, [self._item('lead')]))
        self.assertEqual(self._press(f'pt:s:{self.task.id}:1'), NOT_YOURS)
        self.assertEqual(self.task.progress_percent, 0)

    # --- QL dự án: tiến độ

    def test_pm_steps_start_progress_then_confirm_complete(self):
        self.assertEqual(self._press(f'pt:s:{self.task.id}:1'), 'Đã bắt đầu, tiến độ 25%.')
        self.assertEqual(self.task.progress_percent, 25)
        self.assertEqual(self.task.status, 'in_progress')
        self.assertEqual(
            self._callbacks(self._last_markup()),
            [f'pt:h:{self.task.id}:1', f'pt:t:{self.task.id}:1', f'pt:d:{self.task.id}:1',
             f'pt:g:{self.task.id}:1', f'pt:p:{self.task.id}:1'],
        )
        self._press(f'pt:t:{self.task.id}:1')
        self.assertEqual(self.task.progress_percent, 75)
        self.assertEqual(self._press(f'pt:h:{self.task.id}:1'), 'Tiến độ đang 75%, không giảm qua Telegram.')
        self.assertEqual(self.task.progress_percent, 75)

        self._press(f'pt:d:{self.task.id}:1')
        self.assertEqual(self.task.progress_percent, 75, 'Hoàn thành chỉ hỏi xác nhận')
        self._press(f'pt:c:{self.task.id}:1')
        self.assertEqual(self.task.progress_percent, 100)
        self.assertEqual(self.task.status, 'completed')
        self.assertEqual(self.task.completed_date, self.today)
        # Mọi công việc 100% → gợi ý Chờ nghiệm thu.
        self.assertIn(f'pj:a:{self.project.id}:0', self._callbacks(self._last_markup()))

    def test_cannot_complete_before_start_and_done_is_final(self):
        for data in (f'pt:d:{self.task.id}:1', f'pt:c:{self.task.id}:1'):
            self.assertEqual(self._press(data), PROJECT_NOT_STARTED)
            self.assertEqual(self.task.progress_percent, 0)
        self._press(f'pt:s:{self.task.id}:1')
        self._press(f'pt:c:{self.task.id}:1')
        updated = self.task.updated_at
        for data in (f'pt:s:{self.task.id}:1', f'pt:c:{self.task.id}:1', f'pt:i:{self.task.id}:1'):
            self.assertIn('đã hoàn thành', self._press(data))
        self.assertEqual(self.task.progress_percent, 100)
        self.assertEqual(self.task.updated_at, updated)

    def test_parent_task_has_no_progress_buttons(self):
        ProjectTask.objects.create(project=self.project, name='Việc con', parent_task=self.task)
        self.assertIsNone(keyboard_for_items(self.pm, [self._item('lead')]))
        self.assertIn('việc con', self._press(f'pt:s:{self.task.id}:1'))
        self.assertEqual(self.task.progress_percent, 0)

    def test_other_staff_cannot_update_progress(self):
        self.assertEqual(self._press(f'pt:s:{self.task.id}:1', chat_id=OTHER_CHAT), NOT_YOURS)
        self.assertEqual(self._press(f'pt:s:{self.task.id}:1', chat_id=WORKER_CHAT), NOT_YOURS)
        self.assertEqual(self.task.progress_percent, 0)

    # --- người thực hiện: Đã làm hôm nay

    def test_worker_marks_today_once(self):
        text = self._press(f'pw:w:{self.task.id}:1', chat_id=WORKER_CHAT)
        self.assertIn('Đã xác nhận đã làm hôm nay', text)
        note = WorkDailyNote.objects.get(source_type='project', source_id=self.project.id, work_date=self.today)
        done_at = note.done_at
        self.assertEqual(note.done_by_id, self.worker.id)
        self.assertEqual(self._callbacks(self._last_markup()), [f'pw:i:{self.task.id}:1'])
        self.assertIn('Không thay đổi', self._press(f'pw:w:{self.task.id}:1', chat_id=WORKER_CHAT))
        note.refresh_from_db()
        self.assertEqual(note.done_at, done_at)
        self.assertEqual(self.task.progress_percent, 0, 'Đã làm hôm nay không đổi tiến độ')

    def test_worker_without_schedule_today_or_stranger_is_rejected(self):
        ProjectTaskDailyStaffing.objects.filter(task=self.task).update(work_date=self.today + timedelta(days=1))
        self.assertIn('không có lịch', self._press(f'pw:w:{self.task.id}:1', chat_id=WORKER_CHAT))
        self.assertEqual(self._press(f'pw:w:{self.task.id}:1', chat_id=OTHER_CHAT), NOT_YOURS)
        self.assertFalse(WorkDailyNote.objects.filter(source_type='project', source_id=self.project.id).exists())

    # --- Chờ nghiệm thu

    def test_move_to_pending_acceptance_needs_all_tasks_done_and_confirm(self):
        second = ProjectTask.objects.create(project=self.project, name='Lắp đầu ghi')
        self._press(f'pt:s:{self.task.id}:1')
        self._press(f'pt:c:{self.task.id}:1')
        self.assertIn('Còn 1 công việc', self._press(f'pj:a:{self.project.id}:0'))
        self.assertEqual(self.project.status, 'in_progress')

        ProjectTask.objects.filter(pk=second.pk).update(progress_percent=100, status='completed')
        self._press(f'pj:a:{self.project.id}:0')
        self.assertEqual(self.project.status, 'in_progress', 'Chỉ hỏi xác nhận')
        self.assertEqual(
            self._callbacks(self._last_markup()), [f'pj:c:{self.project.id}:0', f'pj:b:{self.project.id}:0'],
        )
        self._press(f'pj:c:{self.project.id}:0')
        self.assertEqual(self.project.status, 'pending_acceptance')
        self.assertIsNone(self.project.acceptance_date, 'Không tự nghiệm thu')
        self.assertIn('Chờ nghiệm thu', self._press(f'pj:c:{self.project.id}:0'))
        self.assertEqual(self.project.status, 'pending_acceptance')

    def test_worker_cannot_move_project(self):
        ProjectTask.objects.filter(pk=self.task.pk).update(progress_percent=100, status='completed')
        self.assertEqual(self._press(f'pj:c:{self.project.id}:0', chat_id=WORKER_CHAT), NOT_YOURS)
        self.assertEqual(self.project.status, 'in_progress')
