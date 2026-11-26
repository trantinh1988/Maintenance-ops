"""Tự dọn tin Telegram khi việc hoàn thành (services/telegram_cleanup.py)."""
from datetime import datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone

from app.models import (
    ConstructionWork,
    Project,
    ProjectTask,
    TelegramCleanupSettings,
    TelegramMessageLog,
    TelegramSentMessage,
    TelegramSettings,
    User,
)
from app.services import telegram_cleanup
from app.services.telegram_actions import _answer
from app.services.telegram_service import _deliver

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-cleanup'}}
CHAT = 8101


class FakeApi:
    """telegram_api giả: sendMessage trả message_id tăng dần; lỗi theo phương thức nếu cần."""

    def __init__(self):
        self.calls = []
        self.next_id = 500
        self.fail = {}

    def __call__(self, token, method, payload=None, timeout=20):
        self.calls.append((method, payload or {}))
        if method in self.fail:
            raise self.fail[method]
        if method == 'sendMessage':
            self.next_id += 1
            return {'ok': True, 'result': {'message_id': self.next_id}}
        return {'ok': True, 'result': True}

    def methods(self):
        return [method for method, _ in self.calls]


@override_settings(CACHES=LOCMEM)
class TelegramCleanupTests(TestCase):
    def setUp(self):
        cache.clear()
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'tgc_{suffix}', email=f'tgc_{suffix}@test.com', password='test',
            full_name='Phụ trách', role='technician', telegram_chat_id=CHAT, status='active',
        )
        start = timezone.make_aware(datetime(2026, 11, 20, 8, 0, 0))
        self.work = ConstructionWork.objects.create(
            name=f'Sơn cửa {suffix}', building_name='Chung cư ABC', leader=self.user,
            start_date=start, end_date=start + timedelta(days=3), status='in_progress',
        )
        self.tg = TelegramSettings.objects.create(pk=1, is_active=True, bot_token='123:test', bot_username='b')
        self.api = FakeApi()
        patcher = patch('app.services.telegram_service.telegram_api', side_effect=self.api)
        patcher.start()
        self.addCleanup(patcher.stop)

    # ------------------------------------------------------------ helpers

    def _send_card(self, *, kind='construction', source_id=None, log_kind=TelegramMessageLog.KIND_SCHEDULED):
        _deliver(self.tg, self.user, 'Thẻ việc', kind=log_kind, source_type=kind,
                 source_id=source_id or self.work.id, track=True)
        return TelegramSentMessage.objects.order_by('-id').first()

    def _complete(self, obj=None, status='completed'):
        obj = obj or self.work
        with self.captureOnCommitCallbacks(execute=True):
            obj.status = status
            obj.save()

    def _run(self, at=None):
        return telegram_cleanup.run_due(now=at)

    # ------------------------------------------------------------ ghi tin

    def test_card_is_tracked_but_removal_is_not(self):
        card = self._send_card()
        self.assertEqual(card.purpose, TelegramSentMessage.PURPOSE_CARD)
        self.assertEqual((card.source_type, card.source_id, card.chat_id), ('construction', self.work.id, CHAT))
        _deliver(self.tg, self.user, 'Rút', kind=TelegramMessageLog.KIND_REMOVAL,
                 source_type='construction', source_id=self.work.id, track=False)
        self.assertEqual(TelegramSentMessage.objects.count(), 1)

    def test_project_card_grouped_by_project(self):
        project = Project.objects.create(code=f'P{uuid4().hex[:6]}', name='Camera', status='in_progress')
        task = ProjectTask.objects.create(project=project, name='Kéo dây')
        card = self._send_card(kind='project', source_id=task.id)
        self.assertEqual((card.source_type, card.source_id), ('project', project.id))
        self._complete(project, status='accepted')
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_DUE)

    # ------------------------------------------------------------ khi việc xong

    def test_done_on_web_deletes_on_next_run(self):
        card = self._send_card()
        self._complete()
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_DUE)
        self.assertEqual(self._run()['done'], 1)
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_DELETED)
        self.assertIn(('deleteMessage', {'chat_id': CHAT, 'message_id': card.message_id}), self.api.calls)

    def test_done_via_telegram_waits_one_minute(self):
        card = self._send_card()
        with telegram_cleanup.via_telegram():
            self._complete()
        self.assertEqual(self._run()['done'], 0)
        self.assertEqual(self._run(timezone.now() + timedelta(seconds=61))['done'], 1)
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_DELETED)

    def test_reopen_before_cleanup_cancels(self):
        card = self._send_card()
        with telegram_cleanup.via_telegram():
            self._complete()
        self._complete(status='in_progress')
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_ACTIVE)
        self.assertIsNone(card.due_at)

    def test_other_status_change_does_not_clean(self):
        card = self._send_card()
        with self.captureOnCommitCallbacks(execute=True):
            self.work.description = 'Sửa mô tả'
            self.work.save()
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_ACTIVE)

    def test_old_card_is_marked_done_not_deleted(self):
        card = self._send_card()
        TelegramSentMessage.objects.filter(pk=card.pk).update(sent_at=timezone.now() - timedelta(hours=50))
        self._complete()
        self._run()
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_EDITED)
        self.assertNotIn('deleteMessage', self.api.methods())
        edit = [p for m, p in self.api.calls if m == 'editMessageText'][-1]
        self.assertIn('đã hoàn thành', edit['text'])
        self.assertIn('Chung cư ABC', edit['text'])
        self.assertEqual(edit['reply_markup'], {'inline_keyboard': []})

    def test_delete_refused_falls_back_to_edit(self):
        card = self._send_card()
        self.api.fail['deleteMessage'] = RuntimeError("Bad Request: message can't be deleted")
        self._complete()
        self._run()
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_EDITED)

    def test_message_already_gone_counts_as_deleted(self):
        card = self._send_card()
        self.api.fail['deleteMessage'] = RuntimeError('Bad Request: message to delete not found')
        self._complete()
        self._run()
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_DELETED)

    def test_network_error_retries_then_fails(self):
        from app.services.telegram_service import TelegramNetworkError

        card = self._send_card()
        self.api.fail['deleteMessage'] = TelegramNetworkError('mất mạng')
        self._complete()
        at = timezone.now()
        for _ in range(telegram_cleanup.MAX_ATTEMPTS):
            self._run(at)
            at += timedelta(minutes=3)
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_FAILED)
        self.assertEqual(card.attempts, telegram_cleanup.MAX_ATTEMPTS)

    def test_save_never_breaks_when_cleanup_fails(self):
        self._send_card()
        with patch('app.services.telegram_cleanup._mark_due', side_effect=RuntimeError('boom')):
            self._complete()
        self.work.refresh_from_db()
        self.assertEqual(self.work.status, 'completed')

    # ------------------------------------------------------------ ảnh / ghi chú nhân viên

    def _user_photo(self, hours_ago=0):
        row = telegram_cleanup.register(
            CHAT, 9001, purpose=TelegramSentMessage.PURPOSE_USER_PHOTO,
            source_type='construction', source_id=self.work.id,
        )
        if hours_ago:
            TelegramSentMessage.objects.filter(pk=row.pk).update(sent_at=timezone.now() - timedelta(hours=hours_ago))
        return row

    def _after_hold(self):
        return timezone.now() + timedelta(seconds=telegram_cleanup.HOLD_SECONDS + 5)

    def test_saved_photo_deleted_after_photo_window(self):
        photo = self._user_photo()
        self._complete()
        self.assertEqual(self._run()['done'], 0, 'Còn 120 phút gửi ảnh Hoàn thành')
        self._run(self._after_hold())
        photo.refresh_from_db()
        self.assertEqual(photo.state, TelegramSentMessage.STATE_DELETED)

    def test_lead_card_waits_for_photo_window_executor_card_does_not(self):
        _deliver(self.tg, self.user, 'Thẻ phụ trách', kind=TelegramMessageLog.KIND_SCHEDULED,
                 source_type='construction', source_id=self.work.id, track=True,
                 reply_markup={'inline_keyboard': [[{'text': '📷', 'callback_data': 'st:p:1:0'}]]})
        lead = TelegramSentMessage.objects.order_by('-id').first()
        self.assertEqual(lead.purpose, TelegramSentMessage.PURPOSE_LEAD_CARD)
        worker = self._send_card()
        self._complete()
        self.assertEqual(self._run()['done'], 1)
        worker.refresh_from_db()
        lead.refresh_from_db()
        self.assertEqual(worker.state, TelegramSentMessage.STATE_DELETED)
        self.assertEqual(lead.state, TelegramSentMessage.STATE_DUE)
        # Ảnh Hoàn thành gửi sau khi xong → dọn cùng lượt với thẻ phụ trách.
        late = telegram_cleanup.register(
            CHAT, 9555, purpose=TelegramSentMessage.PURPOSE_USER_PHOTO,
            source_type='construction', source_id=self.work.id,
        )
        self.assertEqual(late.state, TelegramSentMessage.STATE_DUE)
        self.assertEqual(self._run(self._after_hold())['done'], 2)

    def test_old_photo_kept_without_editing(self):
        photo = self._user_photo(hours_ago=50)
        self._complete()
        self._run(self._after_hold())
        photo.refresh_from_db()
        self.assertEqual(photo.state, TelegramSentMessage.STATE_KEPT)
        self.assertEqual(self.api.methods(), [])

    def test_photo_switch_off_keeps_photos(self):
        TelegramCleanupSettings.objects.update_or_create(pk=1, defaults={
            'kinds': list(telegram_cleanup.KINDS), 'delete_user_media': False,
        })
        photo = self._user_photo()
        card = self._send_card()
        self._complete()
        self._run()
        photo.refresh_from_db()
        card.refresh_from_db()
        self.assertEqual(photo.state, TelegramSentMessage.STATE_KEPT)
        self.assertEqual(card.state, TelegramSentMessage.STATE_DELETED)

    # ------------------------------------------------------------ cài đặt

    def test_kind_switched_off_is_left_alone(self):
        TelegramCleanupSettings.objects.update_or_create(pk=1, defaults={'kinds': ['incident']})
        card = self._send_card()
        self._complete()
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_ACTIVE)

    def test_mark_mode_edits_instead_of_deleting(self):
        TelegramCleanupSettings.objects.update_or_create(pk=1, defaults={
            'kinds': list(telegram_cleanup.KINDS), 'mode': TelegramCleanupSettings.MODE_MARK,
        })
        card = self._send_card()
        self._complete()
        self._run()
        card.refresh_from_db()
        self.assertEqual(card.state, TelegramSentMessage.STATE_EDITED)
        self.assertNotIn('deleteMessage', self.api.methods())

    def test_settings_api(self):
        from rest_framework.test import APIClient

        admin = User.objects.create_user(
            username=f'tgc_admin_{uuid4().hex[:6]}', email=f'a{uuid4().hex[:6]}@t.com', password='x', role='admin',
        )
        client = APIClient()
        client.force_authenticate(admin)
        got = client.get('/api/system/telegram/cleanup/').json()['settings']
        self.assertEqual(got['kinds'], list(telegram_cleanup.KINDS))
        self.assertEqual(got['mode'], 'delete')
        res = client.put('/api/system/telegram/cleanup/', {'kinds': ['repair', 'bogus'], 'mode': 'mark'},
                         format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['settings']['kinds'], ['repair'])
        bad = client.put('/api/system/telegram/cleanup/', {'mode': 'xoa'}, format='json')
        self.assertEqual(bad.status_code, 400)
        health = client.get('/api/system/telegram/health/').json()
        self.assertIn('cleanup', health)

    # ------------------------------------------------------------ tin tạm

    def test_stale_callback_reply_is_junk(self):
        self.api.fail['answerCallbackQuery'] = RuntimeError('query is too old')
        _answer('123:test', 'cb1', 'Đã chuyển sang Đang làm.', False, chat_id=CHAT, fallback_key='x')
        junk = TelegramSentMessage.objects.get(purpose=TelegramSentMessage.PURPOSE_JUNK)
        self.assertEqual(self._run()['done'], 0)
        self.assertEqual(self._run(timezone.now() + timedelta(seconds=61))['done'], 1)
        junk.refresh_from_db()
        self.assertEqual(junk.state, TelegramSentMessage.STATE_DELETED)

    def test_forget_removes_tracking(self):
        telegram_cleanup.schedule_junk(CHAT, 777, seconds=0)
        telegram_cleanup.forget(CHAT, 777)
        self.assertFalse(TelegramSentMessage.objects.filter(message_id=777).exists())
