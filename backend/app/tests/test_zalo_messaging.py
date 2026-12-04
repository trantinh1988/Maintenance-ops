"""Bot Zalo GĐ1–3: liên kết bằng mã 6 số, kênh chính, định dạng tin, gửi tin công việc qua Zalo, mã trả lời."""
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings

from app.constants import UserRole
from app.models import TelegramMessageLog, TelegramSettings, User, ZaloChat, ZaloSettings
from app.secret_box import encrypt_secret
from app.services import messaging, zalo_link, zalo_service as zs
from app.services.telegram_actions import Outcome

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'zalo-msg'}}
API = 'app.services.zalo_service.zalo_api'


def _update(chat_id, text='', photo_url='', name='Anh A'):
    message = {
        'message_id': uuid4().hex, 'date': 1, 'text': text,
        'from': {'id': 'u', 'display_name': name, 'is_bot': False},
        'chat': {'id': chat_id, 'chat_type': 'PRIVATE'},
    }
    if photo_url:
        message['photo_url'] = photo_url
    return {'event_name': 'message.image.received' if photo_url else 'message.text.received', 'message': message}


def _sent_texts(api):
    return [call.args[2]['text'] for call in api.call_args_list if call.args[1] == 'sendMessage']


@override_settings(CACHES=LOCMEM)
class ZaloMessagingTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        zs._tables.update(ok=False, at=0.0)
        self.row = ZaloSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('1:zalo'))
        suffix = uuid4().hex[:8]
        self.staff = User.objects.create_user(
            username=f'zs_{suffix}', email=f'zs_{suffix}@t.com', password='x', full_name='Nguyễn Văn A',
            role=UserRole.TECHNICIAN, employee_code=f'Z{suffix}',
        )

    def _link(self, chat_id='c1'):
        chat = ZaloChat.objects.create(chat_id=chat_id, display_name='A')
        ZaloChat.objects.filter(pk=chat.pk).update(user=self.staff)
        chat.refresh_from_db()
        return chat

    # ---------------------------------------------------------------- định dạng

    def test_html_conversion_and_codes_after_title(self):
        text = ('<b>🛠️ Sửa chữa · CT</b>\nMã · camera\n<blockquote expandable>Mô tả dài</blockquote>\n'
                '<a href="https://app/x?a=1&amp;b=2">Mở việc</a>')
        markup = {'inline_keyboard': [[{'text': '1. ▶️ Bắt đầu làm', 'callback_data': 'st:s:5:1'}],
                                      [{'text': '⏱ Ở lại', 'callback_data': 'ot:s:5:1'}],
                                      [{'text': 'Mở', 'url': 'https://app/y'}]]}
        parts = messaging.render('c9', text, markup)
        self.assertEqual(len(parts), 1)
        lines = parts[0].split('\n')
        self.assertEqual(lines[0], '<b>🛠️ Sửa chữa · CT</b>')
        self.assertIn('>A1</b> ▶️ Bắt đầu làm', lines[1])
        self.assertIn('color:', lines[1])
        self.assertIn('>A2</b> ⏱ Ở lại', parts[0], 'Nút OT thành mã trả lời (zalo_bridge)')
        self.assertIn('Mở: https://app/y', parts[0])
        self.assertIn('Mở việc: https://app/x?a=1&b=2', parts[0])
        self.assertNotIn('blockquote', parts[0])
        self.assertIn('\nMô tả dài', parts[0])
        self.assertEqual(messaging.lookup_code('c9', ' a1 '), ('A1', 'st:s:5:1'))
        self.assertEqual(messaging.lookup_code('khác', 'A1'), ('A1', None))

    def test_short_links(self):
        base = 'https://baotri.giabaosecurity.vn'
        self.assertEqual(
            messaging.short_url(f'{base}/tasks?source_type=maintenance&source_id=1658&day=2026-12-04'),
            f'{base}/t/m1658-261204')
        self.assertEqual(messaging.short_url(f'{base}/repairs?id=291'), f'{base}/t/r291')
        self.assertEqual(messaging.short_url(f'{base}/assignments/construction?id=7'), f'{base}/t/c7')
        kept = f'{base}/tasks?source_type=repair&source_id=3&complete=1'
        self.assertEqual(messaging.short_url(kept), kept, 'Tham số lạ → giữ link đầy đủ')
        self.assertEqual(messaging.short_url(f'{base}/projects/5?tab=staffing&task=9'),
                         f'{base}/projects/5?tab=staffing&task=9')
        body = messaging.to_zalo_html(
            f'<a href="{base}/tasks?source_type=incident&amp;source_id=257&amp;day=2026-12-04">Mở việc</a>')
        self.assertEqual(body, f'Mở việc: {base}/t/i257-261204')

    def test_long_text_split_under_limit(self):
        text = '\n'.join(['Đường dây điện ổn định ' * 5] * 40)
        parts = messaging.split_text(text)
        self.assertGreater(len(parts), 1)
        self.assertTrue(all(len(part) <= messaging.TEXT_LIMIT for part in parts))
        self.assertEqual(''.join(parts).replace('\n', ''), text.replace('\n', ''))

    # ---------------------------------------------------------------- liên kết

    @patch(API, return_value=({}, 5))
    def test_link_with_six_digit_code(self, api):
        status = zalo_link.prepare_link(self.staff)
        code = status['code']
        self.assertRegex(code, r'^\d{6}$')
        zs.handle_update(self.row, _update('c2', f'{code[:3]} {code[3:]}'))
        chat = ZaloChat.objects.get(chat_id='c2')
        self.assertEqual(chat.user_id, self.staff.pk)
        self.assertIn('Đã liên kết Zalo', _sent_texts(api)[-1])
        # Mã dùng một lần.
        zs.handle_update(self.row, _update('c3', code))
        self.assertIsNone(ZaloChat.objects.get(chat_id='c3').user_id)
        self.assertIn('không đúng hoặc đã hết hạn', _sent_texts(api)[-1])

    @patch(API, return_value=({}, 5))
    def test_relink_moves_and_terminated_unlinks(self, api):
        self._link('old')
        code = zalo_link.prepare_link(self.staff)['code']
        zs.handle_update(self.row, _update('new', code))
        self.assertIsNone(ZaloChat.objects.get(chat_id='old').user_id)
        self.assertEqual(ZaloChat.objects.get(chat_id='new').user_id, self.staff.pk)
        with self.captureOnCommitCallbacks(execute=True):
            self.staff.status = 'inactive'
            self.staff.save()
        self.assertFalse(ZaloChat.objects.filter(user=self.staff).exists())

    def test_channel_choice(self):
        TelegramSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('123:abc'))
        self.assertIsNone(messaging.channel_of(self.staff))
        self.staff.telegram_chat_id = 777
        self.assertEqual(messaging.channel_of(self.staff), 'telegram')
        chat = self._link()
        self.assertEqual(messaging.channel_of(self.staff), 'telegram', 'Có cả hai → Telegram mặc định')
        zalo_link.set_prefer(self.staff, True)
        self.assertEqual(messaging.channel_of(self.staff), 'zalo')
        self.staff.telegram_chat_id = None
        ZaloChat.objects.filter(pk=chat.pk).update(prefer=False)
        self.assertEqual(messaging.channel_of(self.staff), 'zalo')

    # ---------------------------------------------------------------- gửi tin công việc

    @patch(API, return_value=({}, 5))
    def test_work_message_goes_to_zalo_without_telegram_token(self, api):
        from app.services.telegram_service import _any_channel, _deliver

        tg = TelegramSettings.objects.create(pk=1, is_active=True)
        self.assertTrue(_any_channel(tg), 'Không có token Telegram vẫn gửi được qua Zalo')
        self._link('c5')
        ok = _deliver(tg, self.staff, '<b>Việc</b>\nchi tiết',
                      kind=TelegramMessageLog.KIND_IMMEDIATE,
                      reply_markup={'inline_keyboard': [[{'text': '▶️ Bắt đầu', 'callback_data': 'st:s:9:0'}]]})
        self.assertTrue(ok)
        sent = _sent_texts(api)[-1]
        self.assertIn('Nhắn mã', sent)
        self.assertEqual(api.call_args.args[2]['chat_id'], 'c5')
        log = TelegramMessageLog.objects.latest('id')
        self.assertEqual(log.status, TelegramMessageLog.STATUS_SENT)
        self.assertTrue(log.detail.startswith('[Zalo]'))

    # ---------------------------------------------------------------- mã trả lời

    @patch(API, return_value=({}, 5))
    def test_reply_code_runs_telegram_handler(self, api):
        chat = self._link('c6')
        code = messaging.register_code('c6', 'st:s:42:1')
        calls = []

        def fake_action(user, task_id, action):
            calls.append((user.pk, task_id, action))
            return Outcome('Đã chuyển sang Đang làm.', changed=True, found=True)

        with patch('app.services.telegram_actions.apply_action', side_effect=fake_action), \
                patch('app.services.telegram_actions._render', return_value={'inline_keyboard': [
                    [{'text': '✅ Hoàn thành', 'callback_data': 'st:d:42:1'}]]}):
            zs.handle_update(self.row, _update('c6', code))
        self.assertEqual(calls, [(self.staff.pk, 42, 's')])
        reply = _sent_texts(api)[-1]
        self.assertIn('Đã chuyển sang Đang làm', reply)
        self.assertIn('</b> ✅ Hoàn thành', reply)
        self.assertEqual(chat.chat_id, 'c6')

    @patch(API, return_value=({}, 5))
    def test_photo_session_saves_zalo_photo(self, api):
        self._link('c7')
        code = messaging.register_code('c7', 'st:p:42:1')
        session = {'task_key': 'photo:st:42', 'mode': 'photo', 'user_id': self.staff.pk, 'source_type': 'repair',
                   'source_id': 3, 'label': 'Sửa chữa — CT', 'caption_prefix': '', 'phase': 'during', 'saved': 0}
        with patch('app.services.telegram_photos._prepare', return_value=(Outcome('ok'), dict(session))):
            zs.handle_update(self.row, _update('c7', code))
        self.assertIn('Gửi ảnh cho', _sent_texts(api)[-1])
        with patch('app.services.zalo_actions.download_photo', return_value=b'jpeg') as download, \
                patch('app.services.staff_task_service.add_work_photo') as add:
            zs.handle_update(self.row, _update('c7', photo_url='https://photo-stal-35.zdn.vn/x.jpg'))
        download.assert_called_once()
        self.assertEqual(add.call_args.kwargs['source_type'], 'repair')
        self.assertIn('Đã lưu ảnh 1', _sent_texts(api)[-1])

    def test_photo_only_from_zalo_hosts(self):
        from app.services.zalo_actions import download_photo

        with self.assertRaises(ValueError):
            download_photo('https://evil.example.com/x.jpg')
        with self.assertRaises(ValueError):
            download_photo('http://photo-stal-35.zdn.vn/x.jpg')

    @patch(API, return_value=({}, 5))
    def test_unlinked_chat_gets_link_hint_once(self, api):
        zs.handle_update(self.row, _update('c8', 'xin chào'))
        zs.handle_update(self.row, _update('c8', 'alo'))
        hints = [text for text in _sent_texts(api) if 'chưa liên kết' in text]
        self.assertEqual(len(hints), 1)


@override_settings(CACHES=LOCMEM)
class ChannelSwitchTests(TestCase):
    """Bật / tắt kênh Telegram / Zalo ở tab Gửi việc: kênh chính tắt → kênh còn lại; tắt cả hai → không gửi."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        zs._tables.update(ok=False, at=0.0)
        messaging._channel_table.update(ok=False, at=0.0)
        self.zrow = ZaloSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('1:zalo'))
        self.tg = TelegramSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('123:abc'))
        suffix = uuid4().hex[:8]
        self.staff = User.objects.create_user(
            username=f'zc_{suffix}', email=f'zc_{suffix}@t.com', password='x', full_name='Trần B',
            role=UserRole.TECHNICIAN, employee_code=f'C{suffix}', telegram_chat_id=555,
        )
        chat = ZaloChat.objects.create(chat_id='cz', display_name='B', prefer=True)
        ZaloChat.objects.filter(pk=chat.pk).update(user=self.staff)

    def test_fallback_and_both_off(self):
        self.assertEqual(messaging.channel_of(self.staff), 'zalo')
        messaging.set_zalo_enabled(False)
        self.assertEqual(messaging.channel_of(self.staff), 'telegram', 'Zalo tắt → về Telegram')
        messaging.set_telegram_enabled(False)
        self.assertIsNone(messaging.channel_of(self.staff))
        self.assertTrue(messaging.is_linked(self.staff))
        from app.services.telegram_service import _any_channel, _deliver

        self.assertFalse(_any_channel(self.tg))
        with patch('app.services.telegram_service.send_text') as tg_send, patch(API) as zalo_send:
            self.assertFalse(_deliver(self.tg, self.staff, 'Việc', kind=TelegramMessageLog.KIND_IMMEDIATE))
        tg_send.assert_not_called()
        zalo_send.assert_not_called()
        self.assertIn('đang tắt', TelegramMessageLog.objects.latest('id').detail)
        messaging.set_zalo_enabled(True)
        self.assertEqual(messaging.channel_of(self.staff), 'zalo', 'Telegram tắt → vẫn Zalo')

    def test_settings_api_toggles_channels(self):
        from rest_framework.test import APIClient

        admin = User.objects.create_user(
            username=f'za_{uuid4().hex[:8]}', email=f'za_{uuid4().hex[:8]}@t.com', password='x', role=UserRole.ADMIN,
        )
        client = APIClient()
        client.force_authenticate(admin)
        res = client.get('/api/system/telegram/')
        self.assertTrue(res.data['channel_telegram'])
        self.assertTrue(res.data['channel_zalo'])
        res = client.put('/api/system/telegram/', {'channel_telegram': False, 'channel_zalo': False}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['channel_telegram'])
        self.assertFalse(res.data['channel_zalo'])
        self.assertFalse(ZaloSettings.objects.get(pk=1).is_active)
        ZaloSettings.objects.filter(pk=1).update(bot_token='')
        res = client.put('/api/system/telegram/', {'channel_zalo': True}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_primary_telegram_without_token_falls_back_to_zalo(self):
        ZaloChat.objects.filter(user=self.staff).update(prefer=False)
        self.assertEqual(messaging.channel_of(self.staff), 'telegram')
        TelegramSettings.objects.filter(pk=1).update(bot_token='')
        self.assertEqual(messaging.channel_of(self.staff), 'zalo', 'Telegram không có token → gửi Zalo')
