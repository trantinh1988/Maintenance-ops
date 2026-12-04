"""Bot Zalo (thử nghiệm): token mã hóa, nhận tin, trả lời mã, gửi thử, webhook secret, quyền."""
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import User, ZaloChat, ZaloMessageLog, ZaloSettings
from app.secret_box import decrypt_secret
from app.services import zalo_service as zs

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'zalo-tests'}}
API = 'app.services.zalo_service.zalo_api'
TOKEN = '1234567890:AbCdEfGhIjKl'


def _text_update(chat_id='chat-1', text='xin chào', name='Anh A'):
    return {
        'event_name': 'message.text.received',
        'message': {
            'message_id': uuid4().hex, 'date': 1, 'message_type': 'CHAT_MESSAGE', 'text': text,
            'from': {'id': 'u1', 'display_name': name, 'is_bot': False},
            'chat': {'id': chat_id, 'chat_type': 'PRIVATE'},
        },
    }


@override_settings(CACHES=LOCMEM)
class ZaloBotTests(TestCase):
    def setUp(self):
        zs._tables.update(ok=False, at=0.0)
        suffix = uuid4().hex[:8]
        self.admin = User.objects.create_user(
            username=f'zadm_{suffix}', email=f'zadm_{suffix}@test.com', password='x', role=UserRole.ADMIN,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def _save_token(self):
        return self.client.put('/api/system/zalo/', {'bot_token': TOKEN, 'is_active': True}, format='json')

    def test_token_is_encrypted_and_never_returned(self):
        res = self._save_token()
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['has_token'])
        self.assertTrue(res.data['token_changed'])
        self.assertNotIn(TOKEN, str(res.data))
        row = ZaloSettings.objects.get(pk=1)
        self.assertNotEqual(row.bot_token, TOKEN)
        self.assertEqual(decrypt_secret(row.bot_token), TOKEN)

    def test_logs_filters(self):
        self._save_token()
        ZaloMessageLog.objects.create(direction='in', chat_id='c1', display_name='Anh A', text='A1')
        ZaloMessageLog.objects.create(direction='out', chat_id='c1', display_name='Anh A', text='Việc', ok=False,
                                      detail='Lỗi gửi')
        ZaloMessageLog.objects.create(direction='out', chat_id='c2', display_name='Chị B', text='Việc khác')
        get = lambda **params: self.client.get('/api/system/zalo/logs/', params).data
        self.assertEqual(get(direction='in')['count'], 1)
        self.assertEqual(get(status='failed')['count'], 1)
        self.assertEqual(get(direction='out', status='ok')['count'], 1)
        self.assertEqual(get(q='Chị B')['count'], 1)
        self.assertEqual(get(q='Lỗi gửi')['count'], 1)

    def test_api_error_hides_token(self):
        with self.assertRaises(zs.ZaloError) as ctx:
            with patch('app.services.zalo_service.urllib.request.urlopen',
                       side_effect=OSError(f'fail https://x/bot{TOKEN}/getMe')):
                zs.zalo_api(TOKEN, 'getMe')
        self.assertNotIn(TOKEN, str(ctx.exception))
        self.assertTrue(ctx.exception.network)

    @patch(API, return_value=({'id': 'b1', 'account_name': 'Bot Gia Bảo'}, 120))
    def test_check_bot_saves_name(self, api):
        self._save_token()
        res = self.client.post('/api/system/zalo/check/')
        self.assertEqual(res.status_code, 200, res.data)
        row = ZaloSettings.objects.get(pk=1)
        self.assertTrue(row.bot_ok)
        self.assertEqual(row.bot_name, 'Bot Gia Bảo')

    @patch(API, return_value=({}, 50))
    def test_incoming_text_records_chat_and_reply_code(self, api):
        self._save_token()
        row = zs.get_settings()
        self.assertTrue(zs.handle_update(row, _text_update()))
        chat = ZaloChat.objects.get(chat_id='chat-1')
        self.assertEqual(chat.display_name, 'Anh A')
        self.assertIsNotNone(chat.last_in_at)
        # Chưa liên kết → một lời nhắc lấy mã liên kết.
        self.assertEqual(api.call_count, 1)
        self.assertIn('chưa liên kết', api.call_args[0][2]['text'])
        # Mã của thẻ việc mẫu (gửi thử) → bot trả lời xác nhận, không đổi gì.
        from app.services import messaging

        code = messaging.register_code('chat-1', 'test:start')
        zs.handle_update(row, _text_update(text=f' {code.lower()} '))
        payload = api.call_args[0][2]
        self.assertEqual(api.call_args[0][1], 'sendMessage')
        self.assertEqual(payload['chat_id'], 'chat-1')
        self.assertIn(code, payload['text'])
        self.assertEqual(ZaloMessageLog.objects.filter(direction='in').count(), 2)
        self.assertEqual(ZaloMessageLog.objects.filter(direction='out', ok=True).count(), 2)

    @patch(API)
    def test_poll_once_handles_list_and_single(self, api):
        self._save_token()
        api.return_value = (_text_update(chat_id='c2'), 10)
        self.assertEqual(zs.poll_once(timeout=1), {'mode': 'poll', 'handled': 1})
        api.return_value = ([_text_update(chat_id='c3'), _text_update(chat_id='c4')], 10)
        self.assertEqual(zs.poll_once(timeout=1)['handled'], 2)
        api.side_effect = zs.ZaloError('Request timeout', code=408)
        self.assertEqual(zs.poll_once(timeout=1), {'mode': 'poll', 'handled': 0})

    def test_poll_skips_when_inactive_or_webhook(self):
        self.assertEqual(zs.poll_once()['mode'], 'inactive')
        self._save_token()
        ZaloSettings.objects.filter(pk=1).update(webhook_on=True)
        self.assertEqual(zs.poll_once()['mode'], 'webhook')

    def test_test_send_requires_known_chat_and_counts_failures(self):
        self._save_token()
        res = self.client.post('/api/system/zalo/test-send/', {'chat_id': 'lạ', 'kind': 'text'}, format='json')
        self.assertEqual(res.status_code, 400)
        ZaloChat.objects.create(chat_id='c9', display_name='B')
        outcomes = [({}, 10), zs.ZaloError('Quota exceeded (mã 429)', code=429), ({}, 10)]
        with patch(API, side_effect=outcomes):
            res = self.client.post('/api/system/zalo/test-send/', {'chat_id': 'c9', 'kind': 'burst', 'count': 3},
                                   format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data['sent'], res.data['ok'], res.data['failed']), (3, 2, 1))
        self.assertIn('429', res.data['results'][1]['error'])

    def test_webhook_rejects_bad_secret_and_accepts_good(self):
        self._save_token()
        row = zs.get_settings()
        anon = APIClient()
        res = anon.post('/api/zalo/webhook/', _text_update(chat_id='w1'), format='json',
                        HTTP_X_BOT_API_SECRET_TOKEN='sai')
        self.assertEqual(res.status_code, 403)
        res = anon.post('/api/zalo/webhook/', _text_update(chat_id='w1'), format='json',
                        HTTP_X_BOT_API_SECRET_TOKEN=zs.webhook_secret(row))
        self.assertEqual(res.status_code, 200)
        self.assertTrue(ZaloChat.objects.filter(chat_id='w1').exists())

    def test_view_only_user_cannot_change(self):
        suffix = uuid4().hex[:8]
        hr = User.objects.create_user(
            username=f'zhr_{suffix}', email=f'zhr_{suffix}@test.com', password='x', role='hr',
        )
        client = APIClient()
        client.force_authenticate(hr)
        res = client.put('/api/system/zalo/', {'bot_token': TOKEN}, format='json')
        self.assertIn(res.status_code, (403,))
        self.assertFalse(ZaloSettings.objects.filter(bot_token__gt='').exists())

    def test_poller_loop_marks_alive_and_status_even_when_zalo_returns_408_at_once(self):
        """Zalo trả 408 ngay khi chưa có tin: luồng vẫn báo sống, ghi trạng thái, nghỉ ngắn thay vì hỏi dồn dập."""
        import threading

        self._save_token()
        stop = threading.Event()
        calls = []

        def fake_api(*args, **kwargs):
            calls.append(1)
            if len(calls) >= 2:
                stop.set()
            raise zs.ZaloError('Request timeout (mã 408)', code=408)

        waits = []
        real_wait = stop.wait

        def fake_wait(seconds):
            waits.append(seconds)
            if len(waits) > 5:  # an toàn: vòng lặp lỗi không bao giờ treo test
                stop.set()
            return real_wait(0)

        stop.wait = fake_wait
        with patch(API, side_effect=fake_api):
            zs.run_poller_loop(stop)
        self.assertTrue(zs.poller_alive())
        self.assertEqual(zs.poller_status()['mode'], 'poll')
        self.assertIn(zs.QUICK_EMPTY_PAUSE, waits)
