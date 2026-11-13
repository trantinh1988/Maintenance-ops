"""Nút Đang làm / Hoàn thành trên tin Telegram: secret webhook, đúng người, đúng bước, không bấm lặp."""
from datetime import date, datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import ConstructionWork, ConstructionWorkDailyStaffing, StaffTask, TelegramMessageLog, TelegramSettings, User
from app.services import telegram_actions
from app.services.telegram_actions import (
    NOT_STARTED,
    NOT_YOURS,
    keyboard_for_items,
    webhook_secret,
)
from app.services.staff_task_service import sync_source
from app.services.telegram_service import poll_once, send_digest_for_date

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-actions'}}
WEBHOOK = '/api/telegram/webhook/'


@override_settings(CACHES=LOCMEM)
class TelegramTaskActionTests(TestCase):
    def setUp(self):
        cache.clear()
        suffix = uuid4().hex[:8]
        self.leader = User.objects.create_user(
            username=f'tga_lead_{suffix}', email=f'tga_lead_{suffix}@test.com', password='test',
            full_name='Phụ trách', role='technician', telegram_chat_id=7001,
        )
        self.other = User.objects.create_user(
            username=f'tga_other_{suffix}', email=f'tga_other_{suffix}@test.com', password='test',
            full_name='Người khác', role='technician', telegram_chat_id=7002,
        )
        start = timezone.make_aware(datetime(2026, 10, 21, 8, 0, 0))
        self.work = ConstructionWork.objects.create(
            name=f'Sơn cửa {suffix}', building_name='Chung cư ABC', leader=self.leader,
            start_date=start, end_date=start, status='pending',
        )
        self.settings = TelegramSettings.objects.create(
            pk=1, is_active=True, bot_token='123:test', bot_username='maint_bot',
            app_base_url='https://baotri.example',
        )
        sync_source('construction', self.work.id)
        self.task = StaffTask.objects.get(source_type='construction', source_id=self.work.id, assignee=self.leader)
        self.client = APIClient()
        self.update_id = 1000
        self.api = patch('app.services.telegram_service.telegram_api', return_value={'ok': True, 'result': {}})
        self.api_mock = self.api.start()
        self.addCleanup(self.api.stop)

    def _item(self, role='lead'):
        return {'kind': 'construction', 'source_id': self.work.id, 'role': role}

    def _press(self, action, *, chat_id=7001, task_id=None, chat_type='private', secret=None, update_id=None):
        task_id = task_id or self.task.id
        if update_id is None:
            self.update_id += 1
            update_id = self.update_id
        body = {
            'update_id': update_id,
            'callback_query': {
                'id': f'cb{update_id}',
                'from': {'id': chat_id},
                'data': f'st:{action}:{task_id}:1',
                'message': {
                    'message_id': 55,
                    'chat': {'id': chat_id, 'type': chat_type},
                    'reply_markup': {'inline_keyboard': [[{'text': 'x', 'callback_data': f'st:s:{task_id}:1'}]]},
                },
            },
        }
        return self.client.post(
            WEBHOOK, body, format='json',
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=webhook_secret(self.settings) if secret is None else secret,
        )

    def _answers(self):
        return [c.args[2] for c in self.api_mock.call_args_list if c.args[1] == 'answerCallbackQuery']

    def _last_markup(self):
        edits = [c.args[2] for c in self.api_mock.call_args_list if c.args[1] == 'editMessageReplyMarkup']
        return edits[-1]['reply_markup']['inline_keyboard'] if edits else None

    def _refresh(self):
        self.task.refresh_from_db()
        self.work.refresh_from_db()

    # --- bàn phím

    def test_keyboard_only_for_lead_and_starts_with_dang_lam(self):
        markup = keyboard_for_items(self.leader, [self._item()])
        self.assertEqual(markup['inline_keyboard'], [
            [{'text': '1. ▶️ Bắt đầu làm', 'callback_data': f'st:s:{self.task.id}:1'}],
            [{'text': '📝 Ghi chú', 'callback_data': f'st:g:{self.task.id}:1'},
             {'text': '📷 Ảnh', 'callback_data': f'st:p:{self.task.id}:1'}],
        ])
        self.assertIsNone(keyboard_for_items(self.leader, [self._item('executor')]))
        self.assertIsNone(keyboard_for_items(self.other, [self._item()]))

    def test_digest_attaches_buttons_for_lead_only(self):
        day = date(2026, 10, 21)
        ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=self.other, work_date=day, shift='full')
        with patch('app.services.telegram_service.send_text') as send:
            send_digest_for_date(day, TelegramSettings.objects.get(pk=1), force=True)
        markups = {c.args[1]: c.kwargs.get('reply_markup') for c in send.call_args_list}
        self.assertEqual(markups[7001]['inline_keyboard'][0][0]['callback_data'], f'st:s:{self.task.id}:0')
        self.assertIsNone(markups[7002])

    # --- webhook secret

    def test_webhook_rejects_missing_or_wrong_secret(self):
        self.assertEqual(self._press('s', secret='').status_code, 403)
        self.assertEqual(self._press('s', secret='sai').status_code, 403)
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_ASSIGNED)
        self.assertEqual(self._answers(), [])

    def test_webhook_rejects_get_and_secret_follows_token(self):
        self.assertEqual(self.client.get(WEBHOOK).status_code, 405)
        old = webhook_secret(self.settings)
        self.settings.bot_token = '456:other'
        self.assertNotEqual(webhook_secret(self.settings), old)

    def test_set_webhook_refuses_url_that_is_not_this_app(self):
        from app.services.telegram_actions import probe_webhook, set_webhook
        import urllib.error

        def http_error(code):
            return urllib.error.HTTPError('https://x', code, 'x', {}, None)

        with patch('app.services.telegram_actions.urllib.request.urlopen', side_effect=http_error(404)):
            with self.assertRaisesRegex(RuntimeError, '404'):
                set_webhook(self.settings)
        self.assertFalse(any(c.args[1] == 'setWebhook' for c in self.api_mock.call_args_list))
        with patch('app.services.telegram_actions.urllib.request.urlopen', side_effect=http_error(403)):
            probe_webhook('https://baotri.example/api/telegram/webhook/')

    # --- trình tự Đang làm → Hoàn thành

    def test_start_then_confirm_done_updates_board_and_source(self):
        self.assertEqual(self._press('s').status_code, 200)
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_IN_PROGRESS)
        self.assertEqual(self.work.status, 'in_progress')
        self.assertEqual(self._last_markup()[0][0]['callback_data'], f'st:d:{self.task.id}:1')

        self._press('d')
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_IN_PROGRESS, 'Bấm Hoàn thành chỉ hỏi xác nhận')
        # Giờ kết thúc kế hoạch (21/10 08:00) đã qua → «Xong đúng giờ kế hoạch» + «Xong muộn hơn → mở web» (2026-11-13)
        markup = self._last_markup()
        self.assertEqual([b.get('callback_data') for b in markup[0]], [f'st:c:{self.task.id}:1'])
        self.assertIn('kế hoạch 08:00 21/10', markup[0][0]['text'])
        self.assertEqual(markup[1][0]['url'], (
            f'https://baotri.example/tasks?source_type=construction&source_id={self.work.id}&complete=1'
        ))
        self.assertEqual(markup[1][1]['callback_data'], f'st:b:{self.task.id}:1')

        self._press('c')
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_DONE)
        self.assertIsNotNone(self.task.completed_at)
        self.assertEqual(self.work.status, 'completed')
        # Xác nhận trễ không kéo dài khung: giờ hoàn thành = giờ kết thúc kế hoạch
        self.assertEqual(self.work.end_date, timezone.make_aware(datetime(2026, 10, 21, 8, 0, 0)))
        self.assertEqual(self._last_markup()[0][0]['callback_data'], f'st:i:{self.task.id}:1')
        self.assertTrue(TelegramMessageLog.objects.filter(
            kind=TelegramMessageLog.KIND_ACTION, status=TelegramMessageLog.STATUS_SENT, user=self.leader,
        ).exists())

    def test_confirm_before_planned_end_keeps_single_button(self):
        self.work.end_date = timezone.now() + timedelta(hours=3)
        self.work.save(update_fields=['end_date'])
        self._press('s')
        self._press('d')
        self.assertEqual(
            [b['callback_data'] for b in self._last_markup()[0]],
            [f'st:c:{self.task.id}:1', f'st:b:{self.task.id}:1'],
        )

    def test_cannot_finish_before_start(self):
        for action in ('d', 'c'):
            self._press(action)
            self._refresh()
            self.assertEqual(self.task.status, StaffTask.STATUS_ASSIGNED)
            self.assertEqual(self.work.status, 'pending')
            self.assertEqual(self._answers()[-1]['text'], NOT_STARTED)
            self.assertTrue(self._answers()[-1]['show_alert'])

    # --- chống bấm lặp

    def test_done_is_final_repeat_presses_change_nothing(self):
        self._press('s')
        self._press('c')
        self._refresh()
        done_at = self.task.completed_at
        updated_at = self.task.updated_at
        for action in ('c', 'd', 's', 'b'):
            self._press(action)
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_DONE)
        self.assertEqual(self.task.completed_at, done_at)
        self.assertEqual(self.task.updated_at, updated_at)
        self.assertEqual(self.work.status, 'completed')
        self.assertIn('đã hoàn thành', self._answers()[-1]['text'])

    def test_same_update_id_is_processed_once(self):
        with patch.object(telegram_actions, 'apply_action', wraps=telegram_actions.apply_action) as spy:
            self._press('s', update_id=5000)
            self._press('s', update_id=5000)
        self.assertEqual(spy.call_count, 1)

    def test_start_twice_is_noop(self):
        self._press('s')
        self._refresh()
        first = self.task.updated_at
        self._press('s')
        self._refresh()
        self.assertEqual(self.task.updated_at, first)
        self.assertEqual(self._answers()[-1]['text'], 'Việc đang ở trạng thái Đang làm.')

    # --- đúng người

    def test_other_staff_and_strangers_are_rejected(self):
        self._press('s', chat_id=7002)
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_ASSIGNED)
        self.assertEqual(self._answers()[-1]['text'], NOT_YOURS)

        self._press('s', chat_id=99999)
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_ASSIGNED)
        self.assertIn('chưa liên kết', self._answers()[-1]['text'])
        self.assertTrue(TelegramMessageLog.objects.filter(
            kind=TelegramMessageLog.KIND_ACTION, status=TelegramMessageLog.STATUS_FAILED, user=None,
        ).exists())

    def test_terminated_staff_and_group_chat_are_rejected(self):
        self._press('s', chat_type='group')
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_ASSIGNED)
        User.objects.filter(pk=self.leader.pk).update(status='inactive')
        self._press('s')
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_ASSIGNED)

    def test_forged_task_id_and_reassigned_leader_are_rejected(self):
        self._press('s', task_id=987654321)
        self.assertEqual(self._answers()[-1]['text'], NOT_YOURS)
        # Đổi người phụ trách trên web: nút cũ của người trước không còn tác dụng.
        ConstructionWork.objects.filter(pk=self.work.pk).update(leader=self.other)
        self._press('s')
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_CANCELLED)
        self.assertEqual(self.work.status, 'pending')

    def test_closed_source_is_not_reopened(self):
        ConstructionWork.objects.filter(pk=self.work.pk).update(status='completed')
        self._press('s')
        self._refresh()
        self.assertEqual(self.work.status, 'completed')
        self.assertEqual(self.task.status, StaffTask.STATUS_DONE)

    def test_late_answer_sends_one_message_only_when_something_changed(self):
        def fake(token, method, payload=None, timeout=20):
            if method == 'answerCallbackQuery':
                raise RuntimeError('Bad Request: query is too old and response timeout expired')
            return {'ok': True, 'result': {}}

        self.api_mock.side_effect = fake
        sent = lambda: [c.args[2]['text'] for c in self.api_mock.call_args_list if c.args[1] == 'sendMessage']  # noqa: E731
        self._press('s')
        self.assertEqual(sent(), ['Đã chuyển sang Đang làm.'])
        self._press('c')
        self.assertEqual(sent()[-1], 'Đã hoàn thành. Phiếu nguồn đã cập nhật.')
        before = len(sent())
        for action in ('i', 'i', 'c', 'd', 's'):
            self._press(action)
        self.assertEqual(len(sent()), before, 'Bấm lặp sau khi hoàn thành không gửi thêm tin')

    def test_rejection_message_is_not_repeated(self):
        def fake(token, method, payload=None, timeout=20):
            if method == 'answerCallbackQuery':
                raise RuntimeError('query is too old')
            return {'ok': True, 'result': {}}

        self.api_mock.side_effect = fake
        for _ in range(3):
            self._press('d')
        texts = [c.args[2]['text'] for c in self.api_mock.call_args_list if c.args[1] == 'sendMessage']
        self.assertEqual(texts, [NOT_STARTED])

    def test_tick_leaves_polling_to_running_poller(self):
        from app.services.telegram_service import mark_poller_alive

        mark_poller_alive()
        self.assertEqual(poll_once(), {'handled': 0, 'mode': 'poller'})
        self.assertFalse(any(c.args[1] == 'getUpdates' for c in self.api_mock.call_args_list))

    # --- polling khi chưa đặt webhook

    def test_poll_once_routes_callbacks_and_tolerates_webhook_mode(self):
        update = {
            'update_id': 42,
            'callback_query': {
                'id': 'cbpoll', 'from': {'id': 7001}, 'data': f'st:s:{self.task.id}:1',
                'message': {'message_id': 9, 'chat': {'id': 7001, 'type': 'private'}},
            },
        }

        def fake(token, method, payload=None, timeout=20):
            if method == 'getUpdates':
                return {'ok': True, 'result': [update]}
            return {'ok': True, 'result': {}}

        self.api_mock.side_effect = fake
        self.assertEqual(poll_once()['handled'], 1)
        self._refresh()
        self.assertEqual(self.task.status, StaffTask.STATUS_IN_PROGRESS)
        self.assertEqual(TelegramSettings.objects.get(pk=1).update_offset, 43)

        self.api_mock.side_effect = RuntimeError(
            "Conflict: can't use getUpdates method while webhook is active; use deleteWebhook to delete the webhook first",
        )
        self.assertEqual(poll_once(), {'handled': 0, 'mode': 'webhook'})
