"""Cầu nối Zalo ↔ luồng nút bấm Telegram (services/zalo_bridge.py) + các chốt bảo mật của bot Zalo.

OT, di chuyển, xin duyệt OT, mật khẩu tạm đi qua `telegram_api` với chat ảo `zl:<id>`; mã trả lời ot / tv chạy đúng
`telegram_actions.handle_callback`. Test không gọi Zalo / Telegram thật (`zalo_api` giả lập).
"""
import contextlib
import io
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone

from app.constants import UserRole
from app.models import TelegramSettings, User, ZaloChat, ZaloMessageLog, ZaloSettings
from app.secret_box import encrypt_secret
from app.services import messaging, zalo_bridge, zalo_service as zs

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'zalo-bridge'}}
API = 'app.services.zalo_service.zalo_api'


def _update(chat_id, text='', photo_url='', message_id=None):
    message = {
        'message_id': message_id or uuid4().hex, 'date': 1, 'text': text,
        'from': {'id': 'u', 'display_name': 'Anh A', 'is_bot': False},
        'chat': {'id': chat_id, 'chat_type': 'PRIVATE'},
    }
    if photo_url:
        message['photo_url'] = photo_url
    return {'event_name': 'message.image.received' if photo_url else 'message.text.received', 'message': message}


def _sent(api):
    return [call.args[2] for call in api.call_args_list if call.args[1] == 'sendMessage']


@override_settings(CACHES=LOCMEM)
class ZaloBridgeTests(TestCase):
    def setUp(self):
        cache.clear()
        zs._tables.update(ok=False, at=0.0)
        messaging._channel_table.update(ok=False, at=0.0)
        self.row = ZaloSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('1:zalo'))
        TelegramSettings.objects.update_or_create(pk=1, defaults={'is_active': True, 'bot_token': ''})
        suffix = uuid4().hex[:8]
        self.staff = User.objects.create_user(
            username=f'zb_{suffix}', email=f'zb_{suffix}@t.com', password='x', full_name='Lê <Văn> C',
            role=UserRole.TECHNICIAN, employee_code=f'B{suffix}',
        )
        chat = ZaloChat.objects.create(chat_id='zc1', display_name='C')
        ZaloChat.objects.filter(pk=chat.pk).update(user=self.staff)

    # ---------------------------------------------------------------- gửi qua telegram_api

    @patch(API, return_value=({}, 5))
    def test_send_edit_answer_go_to_zalo(self, api):
        from app.services.telegram_service import telegram_api

        markup = {'inline_keyboard': [[{'text': '👍 Đúng', 'callback_data': 'ot:y:7:0'},
                                       {'text': '✋ Không đúng', 'callback_data': 'ot:n:7:0'}]]}
        body = telegram_api(zalo_bridge.TOKEN, 'sendMessage',
                            {'chat_id': 'zl:zc1', 'text': 'OT 2 < 3 giờ', 'reply_markup': markup})
        mid = body['result']['message_id']
        self.assertIsInstance(mid, int)
        first = _sent(api)[-1]
        self.assertEqual(first['chat_id'], 'zc1')
        self.assertIn('OT 2 &lt; 3 giờ', first['text'], 'Tin chữ thường của Telegram phải thoát HTML trên Zalo')
        self.assertIn('</b> 👍 Đúng', first['text'])
        code, data, code_mid = messaging.lookup_entry('zc1', 'A1')
        self.assertEqual((data, code_mid), ('ot:y:7:0', mid))
        # Sửa tin, nút giữ nguyên → mã giữ nguyên; sửa y hệt → không gửi lại.
        telegram_api(zalo_bridge.TOKEN, 'editMessageText',
                     {'chat_id': 'zl:zc1', 'message_id': mid, 'text': 'OT đã cập nhật', 'reply_markup': markup})
        self.assertIn('>A1</b> 👍 Đúng', _sent(api)[-1]['text'])
        count = len(_sent(api))
        telegram_api(zalo_bridge.TOKEN, 'editMessageText',
                     {'chat_id': 'zl:zc1', 'message_id': mid, 'text': 'OT đã cập nhật', 'reply_markup': markup})
        self.assertEqual(len(_sent(api)), count)
        # Trả lời lượt bấm: đã gửi tin trong lượt → không gửi thêm; cảnh báo thì gửi.
        with zalo_bridge.callback_scope():
            telegram_api(zalo_bridge.TOKEN, 'sendMessage', {'chat_id': 'zl:zc1', 'text': 'Bảng phiên'})
            telegram_api(zalo_bridge.TOKEN, 'answerCallbackQuery', {'callback_query_id': 'zl:zc1', 'text': 'Đã chọn'})
        self.assertEqual(_sent(api)[-1]['text'], 'Bảng phiên')
        telegram_api(zalo_bridge.TOKEN, 'answerCallbackQuery',
                     {'callback_query_id': 'zl:zc1', 'text': 'Sai <bước>', 'show_alert': True})
        self.assertEqual(_sent(api)[-1]['text'], '⚠️ Sai &lt;bước&gt;')
        telegram_api(zalo_bridge.TOKEN, 'deleteMessage', {'chat_id': 'zl:zc1', 'message_id': mid})

    def test_fake_token_never_reaches_telegram(self):
        from app.services.telegram_service import telegram_api

        with patch('urllib.request.urlopen') as urlopen:
            with self.assertRaises(RuntimeError):
                telegram_api(zalo_bridge.TOKEN, 'sendMessage', {'chat_id': 123, 'text': 'x'})
            with self.assertRaises(RuntimeError):
                telegram_api('', 'sendMessage', {'chat_id': 123, 'text': 'x'})
        urlopen.assert_not_called()

    def test_zalo_action_notifies_telegram_user_with_real_token(self):
        """Duyệt OT qua Zalo (token giả) mà người phụ trách dùng Telegram → gửi bằng token Telegram thật."""
        import json
        from app.services.telegram_service import telegram_api

        TelegramSettings.objects.filter(pk=1).update(bot_token=encrypt_secret('123:realtoken'))

        class Resp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        with patch('urllib.request.urlopen',
                   return_value=Resp(json.dumps({'ok': True, 'result': {'message_id': 9}}).encode())) as urlopen:
            telegram_api(zalo_bridge.TOKEN, 'sendMessage', {'chat_id': 123, 'text': 'x'})
        self.assertIn('/bot123:realtoken/', urlopen.call_args.args[0].full_url)
        messaging.set_telegram_enabled(False)
        with patch('urllib.request.urlopen') as urlopen, self.assertRaises(RuntimeError):
            telegram_api(zalo_bridge.TOKEN, 'sendMessage', {'chat_id': 123, 'text': 'x'})
        urlopen.assert_not_called()

    def test_recipient_resolution_uses_channel(self):
        from app.services import telegram_overtime as tgo
        from app.services.telegram_actions import _active_user

        self.assertEqual(messaging.chat_ref(self.staff), 'zl:zc1')
        self.assertEqual(tgo._chat_of(self.staff)[1], 'zl:zc1')
        self.assertEqual(tgo._bot(), zalo_bridge.TOKEN, 'Không có token Telegram → token giả của cầu nối')
        self.assertEqual(_active_user('zl:zc1').pk, self.staff.pk)
        self.assertIsNone(_active_user('zl:khac'))
        self.assertIsNone(_active_user('abc'))
        User.objects.filter(pk=self.staff.pk).update(status='inactive')
        self.assertIsNone(_active_user('zl:zc1'))

    # ---------------------------------------------------------------- vào: mã ot / tv, ảnh OT, di chuyển

    @patch(API, return_value=({}, 5))
    def test_ot_code_runs_telegram_overtime_handler(self, api):
        from app.services.telegram_service import telegram_api

        body = telegram_api(zalo_bridge.TOKEN, 'sendMessage', {
            'chat_id': 'zl:zc1', 'text': '⏱ Xin OT — CT A',
            'reply_markup': {'inline_keyboard': [[{'text': 'Duyệt', 'callback_data': 'ot:v:55:0'}]]},
        })
        with patch('app.services.telegram_overtime.handle_callback') as handler:
            zs.handle_update(self.row, _update('zc1', 'a1'))
        handler.assert_called_once()
        token, callback_id, user, chat, message, action, obj_id = handler.call_args.args
        self.assertEqual((token, callback_id, user.pk, action, obj_id), (zalo_bridge.TOKEN, 'zl:zc1', self.staff.pk, 'v', 55))
        self.assertEqual(chat, {'id': 'zl:zc1', 'type': 'private'})
        self.assertEqual(message['message_id'], body['result']['message_id'])
        self.assertEqual(message['text'], '⏱ Xin OT — CT A')

    @patch(API, return_value=({}, 5))
    def test_other_chat_cannot_use_code(self, api):
        other = ZaloChat.objects.create(chat_id='zc2', display_name='D')
        intruder = User.objects.create_user(
            username=f'zi_{uuid4().hex[:8]}', email=f'zi_{uuid4().hex[:8]}@t.com', password='x',
            role=UserRole.TECHNICIAN, employee_code=f'I{uuid4().hex[:8]}',
        )
        ZaloChat.objects.filter(pk=other.pk).update(user=intruder)
        messaging.register_code('zc1', 'ot:v:55:0')
        with patch('app.services.telegram_overtime.handle_callback') as handler:
            zs.handle_update(self.row, _update('zc2', 'A1'))
        handler.assert_not_called()
        self.assertIn('hết hạn hoặc không phải của bạn', _sent(api)[-1]['text'])

    @patch(API, return_value=({}, 5))
    def test_ot_photo_and_travel_word(self, api):
        from app.services import telegram_overtime as tgo

        tgo._save_state('zl:zc1', {'mode': 'start_photo', 'user_id': self.staff.pk})
        with patch('app.services.telegram_overtime.handle_photo_message', return_value=True) as handler, \
                patch('app.services.zalo_actions.download_photo', return_value=b'\xff\xd8\xffjpeg') as download:
            zs.handle_update(self.row, _update('zc1', photo_url='https://photo-stal-1.zdn.vn/a.jpg'))
        message = handler.call_args.args[1]
        self.assertEqual(message['chat']['id'], 'zl:zc1')
        self.assertEqual(message['_fetch'](), b'\xff\xd8\xffjpeg')
        download.assert_called_once_with('https://photo-stal-1.zdn.vn/a.jpg')
        with patch('app.services.telegram_travel.handle_command', return_value=True) as command:
            zs.handle_update(self.row, _update('zc1', 'Dichuyen'))
        self.assertEqual(command.call_args.args[1]['chat']['id'], 'zl:zc1')

    @patch(API, return_value=({}, 5))
    def test_ot_typed_hour_goes_to_overtime(self, api):
        from app.services import telegram_overtime as tgo

        tgo._save_state('zl:zc1', {'mode': 'stay_time_text', 'user_id': self.staff.pk})
        with patch('app.services.telegram_overtime.handle_text_message', return_value=True) as handler:
            zs.handle_update(self.row, _update('zc1', '193000'))
        self.assertEqual(handler.call_args.args[1]['text'], '193000', 'Chuỗi 6 số khi đang gõ giờ không phải mã liên kết')

    # ---------------------------------------------------------------- an toàn

    @patch(API, return_value=({}, 5))
    def test_same_update_handled_once(self, api):
        messaging.register_code('zc1', 'st:s:42:1')
        update = _update('zc1', 'A1', message_id='m-1')
        with patch('app.services.telegram_actions.apply_action') as action, \
                patch('app.services.telegram_actions._render', return_value=None):
            from app.services.telegram_actions import Outcome
            action.return_value = Outcome('ok', changed=True, found=True)
            zs.handle_update(self.row, update)
            zs.handle_update(self.row, update)
        self.assertEqual(action.call_count, 1)

    def test_photo_download_guards(self):
        from app.services import zalo_actions

        for url in ('https://evil.example.com/x.jpg', 'http://photo-stal-1.zdn.vn/x.jpg',
                    'https://u:p@photo-stal-1.zdn.vn/x.jpg', 'https://photo-stal-1.zdn.vn:8443/x.jpg',
                    'https://zdn.vn.evil.com/x.jpg'):
            self.assertFalse(zalo_actions.photo_allowed(url), url)
        self.assertTrue(zalo_actions.photo_allowed('https://photo-stal-1.zdn.vn/x.jpg'))

        @contextlib.contextmanager
        def fake_open(url, timeout=30):
            yield io.BytesIO(b'<html>not an image</html>')

        with patch('app.services.zalo_actions.open_photo_url', fake_open):
            with self.assertRaises(ValueError):
                zalo_actions.download_photo('https://photo-stal-1.zdn.vn/x.jpg')
        # Chuyển hướng (sang máy nội bộ) không được theo.
        import urllib.error
        import urllib.request
        request = urllib.request.Request('https://photo-stal-1.zdn.vn/x.jpg')
        with self.assertRaises(urllib.error.HTTPError):
            zalo_actions._NoRedirect().redirect_request(request, None, 302, 'Found', {}, 'http://127.0.0.1/admin')

    @patch(API, return_value=({}, 5))
    def test_unlinked_photo_not_downloaded(self, api):
        with patch('urllib.request.urlopen') as urlopen, patch('urllib.request.OpenerDirector.open') as opener:
            zs.handle_update(self.row, _update('zc9', photo_url='http://169.254.169.254/latest'))
        urlopen.assert_not_called()
        opener.assert_not_called()

    @patch(API, return_value=({}, 5))
    def test_temp_password_not_logged(self, api):
        from app.services import password_reset

        account = User.objects.create_user(
            username=f'zp_{uuid4().hex[:8]}', email=f'zp_{uuid4().hex[:8]}@t.com', password='x',
            role=UserRole.MANAGER, staff_profile=self.staff,
        )
        self.assertEqual(password_reset.telegram_chat_for(account), 'zl:zc1', 'Tài khoản → hồ sơ đã liên kết Zalo')
        ok = password_reset._send_temp_password(account.pk, 'zl:zc1', 'Pw#9xKq2', timezone.now() + timedelta(minutes=30), '1.2.3.4')
        self.assertTrue(ok)
        self.assertIn('Pw#9xKq2', _sent(api)[-1]['text'])
        self.assertFalse(ZaloMessageLog.objects.filter(text__contains='Pw#9xKq2').exists())
        for mid in range(1, 6):
            stored = zalo_bridge.recall('zc1', mid) or {}
            self.assertNotIn('Pw#9xKq2', stored.get('text') or '', 'Bản nhớ tin ảo không giữ mật khẩu')

    @patch(API, return_value=({}, 5))
    def test_link_code_single_use_and_global_cap(self, api):
        from app.services import zalo_link

        cache.set(zalo_link.GLOBAL_FAIL_KEY, zalo_link.GLOBAL_MAX_FAILS, 3600)
        ZaloChat.objects.filter(user=self.staff).update(user=None)
        code = zalo_link.prepare_link(self.staff)['code']
        zs.handle_update(self.row, _update('zc5', code))
        self.assertIsNone(ZaloChat.objects.get(chat_id='zc5').user_id, 'Đang khóa vì dò mã → không gắn')
        cache.delete(zalo_link.GLOBAL_FAIL_KEY)
        zs.handle_update(self.row, _update('zc5', code))
        self.assertEqual(ZaloChat.objects.get(chat_id='zc5').user_id, self.staff.pk)
        self.assertIn('Lê &lt;Văn&gt; C', _sent(api)[-1]['text'], 'Tên chèn vào tin HTML phải được thoát')
