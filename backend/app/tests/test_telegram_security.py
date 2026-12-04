"""Bảo mật trang Telegram: mã liên kết dùng một lần + hết hạn, gỡ liên kết, kiểm tra cài đặt, quyền Xem."""
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import ActivityLog, TelegramSettings, User
from app.services.telegram_service import (
    LINK_TTL_SECONDS,
    apply_settings,
    clean_base_url,
    ensure_link_code,
    handle_start_message,
    link_code_valid,
    prepare_link,
    settings_payload,
)

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-sec'}}
SEND = 'app.services.telegram_service.send_text'


def _start(code, chat_id):
    return {'text': f'/start {code}', 'chat': {'id': chat_id, 'type': 'private'}, 'from': {'username': 'u'}}


@override_settings(CACHES=LOCMEM)
class TelegramLinkSecurityTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.staff = User.objects.create_user(
            username=f'tgs_{suffix}', email=f'tgs_{suffix}@test.com', password='x',
            full_name='Nhân viên A', role=UserRole.TECHNICIAN, employee_code=f'S{suffix}',
        )
        self.row = TelegramSettings.objects.create(pk=1, is_active=True, bot_token='123:test', bot_username='maint_bot')

    @patch(SEND)
    def test_link_code_is_single_use(self, send):
        prepare_link(self.staff)
        code = self.staff.telegram_link_code
        self.assertTrue(link_code_valid(code))
        self.assertTrue(handle_start_message(self.row, _start(code, 9001)))
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.telegram_chat_id, 9001)
        self.assertIsNone(self.staff.telegram_link_code, 'Mã bị xóa sau khi dùng')
        # Người khác có link cũ không gắn được Telegram của họ vào nhân viên.
        self.assertFalse(handle_start_message(self.row, _start(code, 9666)))
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.telegram_chat_id, 9001)

    @patch(SEND)
    def test_expired_and_legacy_codes_are_rejected(self, send):
        old_time = timezone.now() - timedelta(seconds=LINK_TTL_SECONDS + 60)
        with patch('app.services.telegram_service.timezone.now', return_value=old_time):
            code = ensure_link_code(self.staff)
        self.assertFalse(link_code_valid(code))
        self.assertFalse(handle_start_message(self.row, _start(code, 9002)))
        User.objects.filter(pk=self.staff.pk).update(telegram_link_code='abcDEF123456')
        self.assertFalse(handle_start_message(self.row, _start('abcDEF123456', 9002)))
        self.staff.refresh_from_db()
        self.assertIsNone(self.staff.telegram_chat_id)
        self.assertIn('hết hạn', send.call_args.args[2])
        # Mã hết hạn → lấy link mới tạo mã khác.
        self.assertNotEqual(ensure_link_code(self.staff), code)

    @patch(SEND)
    def test_relink_notifies_previous_chat(self, send):
        User.objects.filter(pk=self.staff.pk).update(telegram_chat_id=9100)
        self.staff.refresh_from_db()
        prepare_link(self.staff)
        handle_start_message(self.row, _start(self.staff.telegram_link_code, 9200))
        chats = [call.args[1] for call in send.call_args_list]
        self.assertIn(9100, chats)
        self.assertIn('đã được gỡ', next(c.args[2] for c in send.call_args_list if c.args[1] == 9100))

    def test_inactive_staff_cannot_get_link(self):
        User.objects.filter(pk=self.staff.pk).update(status='inactive')
        self.staff.refresh_from_db()
        with self.assertRaises(RuntimeError):
            prepare_link(self.staff)

    @patch(SEND)
    def test_unlink_action_and_auto_unlink_on_termination(self, send):
        admin = User.objects.create_user(
            username=f'tgs_admin_{uuid4().hex[:6]}', email=f'a{uuid4().hex[:6]}@t.com', password='x',
            full_name='Admin', role=UserRole.ADMIN,
        )
        User.objects.filter(pk=self.staff.pk).update(telegram_chat_id=9300)
        client = APIClient()
        client.force_authenticate(admin)
        res = client.post(f'/api/users/{self.staff.id}/telegram/', {'action': 'unlink'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data['linked'])
        self.staff.refresh_from_db()
        self.assertIsNone(self.staff.telegram_chat_id)
        self.assertEqual(send.call_args.args[1], 9300)

        User.objects.filter(pk=self.staff.pk).update(telegram_chat_id=9400)
        self.staff.refresh_from_db()
        with self.captureOnCommitCallbacks(execute=True):
            self.staff.is_terminated = True
            self.staff.status = 'inactive'
            self.staff.save(update_fields=['is_terminated', 'status', 'updated_at'])
        self.staff.refresh_from_db()
        self.assertIsNone(self.staff.telegram_chat_id)


@override_settings(CACHES=LOCMEM)
class TelegramSettingsValidationTests(TestCase):
    def setUp(self):
        self.row = TelegramSettings.objects.create(pk=1, is_active=True, bot_token='123:old', bot_username='old_bot',
                                                   update_offset=500, bot_ok=True)
        self.row.refresh_from_db()

    def test_base_url_must_be_plain_http_origin(self):
        self.assertEqual(clean_base_url('https://baotri.example/'), 'https://baotri.example')
        self.assertEqual(clean_base_url('http://localhost:5173'), 'http://localhost:5173')
        for bad in ('javascript:alert(1)', 'ftp://x.vn', 'https://x.vn/phish', 'https://u:p@x.vn', 'https://x.vn?a=1', 'x.vn'):
            with self.assertRaises(ValueError, msg=bad):
                clean_base_url(bad)

    def test_bot_username_comes_only_from_telegram(self):
        apply_settings(self.row, {'bot_username': 'fake_bot'})
        self.row.refresh_from_db()
        self.assertEqual(self.row.bot_username, 'old_bot')

    @patch('app.services.telegram_service.telegram_api')
    def test_token_change_resets_bot_state_and_retires_old_webhook(self, api):
        with self.assertRaises(ValueError):
            apply_settings(self.row, {'bot_token': 'not a token'})
        row = apply_settings(self.row, {'bot_token': '456:newToken_x'})
        self.assertTrue(row.token_changed)
        row.refresh_from_db()
        self.assertEqual((row.bot_username, row.update_offset, row.bot_ok), ('', 0, False))
        api.assert_called_once()
        self.assertEqual(api.call_args.args[:2], ('123:old', 'deleteWebhook'))

    @patch('app.services.telegram_service.telegram_api')
    def test_clear_token_removes_bot_and_keeps_master_switch(self, api):
        row = apply_settings(self.row, {'clear_token': True})
        self.assertTrue(row.token_cleared)
        row.refresh_from_db()
        self.assertEqual((row.bot_token, row.bot_username, row.update_offset, row.bot_ok), ('', '', 0, False))
        self.assertTrue(row.is_active)  # công tắc chung cho cả Zalo, không tắt theo
        self.assertEqual(api.call_args.args[:2], ('123:old', 'deleteWebhook'))
        self.assertFalse(settings_payload(row)['bot_token_set'])
        # Không có token mà bấm lại: không làm gì.
        api.reset_mock()
        self.assertFalse(apply_settings(row, {'clear_token': True}).token_cleared)
        api.assert_not_called()

    def test_logs_filter_by_channel(self):
        from app.models import TelegramMessageLog
        TelegramMessageLog.objects.create(kind='scheduled', status='sent', recipient_name='A', detail='Tin việc')
        TelegramMessageLog.objects.create(kind='scheduled', status='sent', recipient_name='B', detail='[Zalo] Tin việc')
        admin = User.objects.create_user(
            username=f'tgc_{uuid4().hex[:6]}', email=f'c{uuid4().hex[:6]}@t.com', password='x',
            full_name='Admin', role=UserRole.ADMIN,
        )
        client = APIClient()
        client.force_authenticate(admin)
        names = lambda channel: [r['recipient_name'] for r in client.get(
            '/api/system/telegram/logs/', {'channel': channel}).data['results']]
        self.assertEqual(names('telegram'), ['A'])
        self.assertEqual(names('zalo'), ['B'])

    def test_alert_recipients_must_be_active_linked_staff(self):
        linked = User.objects.create_user(
            username=f'tgl_{uuid4().hex[:6]}', email=f'l{uuid4().hex[:6]}@t.com', password='x',
            full_name='Đã liên kết', role=UserRole.TECHNICIAN, telegram_chat_id=7777,
        )
        unlinked = User.objects.create_user(
            username=f'tgu_{uuid4().hex[:6]}', email=f'u{uuid4().hex[:6]}@t.com', password='x',
            full_name='Chưa liên kết', role=UserRole.TECHNICIAN,
        )
        with self.assertRaises(ValueError):
            apply_settings(self.row, {'alert_user_ids': [linked.id, unlinked.id]})
        apply_settings(self.row, {'alert_user_ids': [linked.id]})
        self.row.refresh_from_db()
        self.assertEqual(self.row.alert_user_ids, [linked.id])

        view_only = settings_payload(self.row, can_edit=False)
        self.assertEqual(view_only['alert_candidates'], [])
        self.assertEqual(view_only['alert_recipients'], ['Đã liên kết'])
        self.assertGreaterEqual(view_only['linked_count'], 1)

    def test_settings_change_is_audited_without_secret(self):
        admin = User.objects.create_user(
            username=f'tga_{uuid4().hex[:6]}', email=f'a{uuid4().hex[:6]}@t.com', password='x',
            full_name='Admin', role=UserRole.ADMIN,
        )
        client = APIClient()
        client.force_authenticate(admin)
        res = client.put('/api/system/telegram/', {'notify_repair': False}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        log = ActivityLog.objects.filter(module='system_telegram').order_by('-id').first()
        self.assertIsNotNone(log)
        self.assertIn('notify_repair', log.description)
        res = client.put('/api/system/telegram/', {'app_base_url': 'javascript:x'}, format='json')
        self.assertEqual(res.status_code, 400)
