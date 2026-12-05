"""Tra cứu tài liệu qua bot Telegram / Zalo (services/bot_doc_search.py).

Gemini, Telegram, Zalo đều giả lập. Kiểm: chỉ khai báo / chỉ chạy search_documents (hàm khác bị từ chối), quyền
ô «Tra cứu tài liệu qua bot» (không mở web cho kỹ thuật viên), phiên hỏi tiếp, giới hạn ngày, định dạng tin,
Zalo qua cầu nối, ảnh trang tài liệu (Telegram tải ảnh lên, Zalo link có chữ ký).
"""
from unittest import mock
from uuid import uuid4

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TransactionTestCase, override_settings

from app.models import (
    GeminiSettings,
    ResourceBrand,
    ResourceDocChunk,
    ResourceDocIndex,
    ResourceFile,
    SystemType,
    TelegramSettings,
    ZaloChat,
    ZaloSettings,
)
from app.secret_box import encrypt_secret
from app.services import bot_doc_search as bds
from app.services import gemini_models as gm
from app.services import gemini_translate as gt
from app.services import messaging, resource_search, signed_media, telegram_actions, zalo_service
from app.text_fold import fold_text
from app.services.role_permissions import get_role_permissions_by_code
from app.tests.test_assistant import CHAT_MODEL, TEST_CACHES, FakeGemini, call, gemini_reply, make_user, matrix

TG_API = 'app.services.telegram_service.telegram_api'
ZALO_API = 'app.services.zalo_service.zalo_api'
ANSWER = (
    'Nhấn **RESET** và giữ 3 giây để reset tủ.\n'
    '1. Kiểm tra hết báo cháy.\n'
    '2. Nhấn **RESET** 3 giây.\n'
    'Nguồn: (HDSD Hochiki RPP, tr. 2)'
)


def tiny_pdf(pages=2):
    import fitz

    doc = fitz.open()
    for n in range(pages):
        page = doc.new_page(width=300, height=400)
        page.insert_text((40, 60), f'Trang {n + 1}: RESET 3 giay')
    data = doc.tobytes()
    doc.close()
    return data


def tg_update(chat_id, text):
    return {
        'update_id': int(uuid4().int % 10 ** 9),
        'message': {
            'message_id': 11, 'text': text,
            'chat': {'id': chat_id, 'type': 'private'}, 'from': {'id': chat_id},
        },
    }


def sent_texts(api):
    return [c.args[2].get('text') for c in api.call_args_list if c.args[1] in ('sendMessage', 'editMessageText')]


class FormatTests(SimpleTestCase):
    def test_markdown_to_telegram_html(self):
        out = bds.to_telegram_html('## Cách làm\n**Bước** <1>\n- a\n| Tên | Giá trị |\n|---|---|\n| Áp | 24V |\n`E05`')
        self.assertIn('<b>Cách làm</b>', out)
        self.assertIn('<b>Bước</b> &lt;1&gt;', out)
        self.assertIn('• a', out)
        self.assertIn('• Tên · Giá trị', out)
        self.assertIn('• Áp · 24V', out)
        self.assertNotIn('---', out)
        self.assertIn('<code>E05</code>', out)

    def test_split_keeps_lines(self):
        text = '\n'.join(f'<b>dòng {n}</b> ' + 'x' * 50 for n in range(100))
        parts = bds.split_html(text, 500)
        self.assertTrue(all(len(p) <= 500 for p in parts))
        self.assertEqual('\n'.join(parts), text)
        for part in parts:
            self.assertEqual(part.count('<b>'), part.count('</b>'))

    def test_parse_commands(self):
        self.assertEqual(bds.parse_telegram('/tailieu cách reset'), (True, 'cách reset'))
        self.assertEqual(bds.parse_telegram('/tl@GiaBaoBot mã lỗi'), (True, 'mã lỗi'))
        self.assertEqual(bds.parse_telegram('/dichuyen'), (False, ''))
        self.assertEqual(bds.parse_telegram('cách reset'), (False, ''))
        self.assertEqual(bds.parse_zalo('tl cách reset'), (True, 'cách reset'))
        self.assertEqual(bds.parse_zalo('Tài liệu: mã lỗi E05'), (True, 'mã lỗi E05'))
        self.assertEqual(bds.parse_zalo('? đấu nối loa'), (True, 'đấu nối loa'))
        self.assertEqual(bds.parse_zalo('tl'), (True, ''))
        self.assertEqual(bds.parse_zalo('A12'), (False, ''))
        self.assertEqual(bds.parse_zalo('tôi đã xong'), (False, ''))


@override_settings(CACHES=TEST_CACHES)
class PermissionTests(TransactionTestCase):
    def test_defaults_and_not_web_access(self):
        from app.models import Role
        from app.services.password_reset import _can_use_web

        Role.objects.update_or_create(code='technician', defaults={'name': 'KT', 'permissions': {}, 'status': 'active'})
        self.assertTrue(get_role_permissions_by_code('technician')['bot_doc_search']['view'])
        tech = make_user('technician', perms=matrix(bot_doc_search='V'))
        self.assertTrue(bds.can_use(tech))
        self.assertFalse(_can_use_web(tech), 'Ô bot không được mở web cho kỹ thuật viên')
        off = make_user('technician', perms=matrix())
        self.assertFalse(bds.can_use(off))
        # Vai trò lưu trước khi có ô: theo nhóm mặc định
        Role.objects.update_or_create(code='hr', defaults={'name': 'HR', 'permissions': {'dashboard': {'view': True}},
                                                           'status': 'active'})
        self.assertFalse(get_role_permissions_by_code('hr')['bot_doc_search']['view'])


class BotTestBase(TransactionTestCase):
    databases = {'default', 'readonly'}

    def setUp(self):
        cache.clear()
        resource_search.clear_cache()
        gm.mark_ok(CHAT_MODEL)
        row, _ = GeminiSettings.objects.get_or_create(pk=1)
        row.api_key = gt.encrypt_secret('AIza-test-key-0123456789')
        row.chat_model = CHAT_MODEL
        row.chat_enabled = True
        row.save()
        self.tg_row, _ = TelegramSettings.objects.update_or_create(
            pk=1, defaults={'is_active': True, 'bot_token': encrypt_secret('123:tg')})
        messaging._channel_table.update(ok=False, at=0.0)
        suffix = uuid4().hex[:6]
        fire = SystemType.objects.create(code=f'BC-{suffix}', name='Báo cháy')
        brand = ResourceBrand.objects.create(system_type=fire, name='Hochiki')
        self.doc = ResourceFile.objects.create(
            category='system_info', system_type=fire, brand=brand, name='HDSD Hochiki RPP.pdf',
            file=SimpleUploadedFile('hochiki.pdf', tiny_pdf()), file_size=10,
        )
        ResourceDocIndex.objects.create(resource_file=self.doc, status=ResourceDocIndex.STATUS_READY)
        for seq, (page, text) in enumerate([
            (1, 'Power on: đèn chỉ thị nguồn AC.'),
            (2, 'Để reset tủ sau khi hết báo cháy, nhấn nút RESET và giữ 3 giây.'),
        ]):
            ResourceDocChunk.objects.create(resource_file=self.doc, category='system_info', seq=seq, page=page,
                                            text=text, folded=fold_text(text))
        self.tech = make_user('technician', perms=matrix(bot_doc_search='V'), telegram_chat_id=5551,
                              employee_code=f'T{suffix}')
        bds.RUN_INLINE = True
        self.addCleanup(setattr, bds, 'RUN_INLINE', False)
        patcher = mock.patch.object(resource_search, 'query_vector', return_value=None)
        patcher.start()
        self.addCleanup(patcher.stop)

    def telegram(self, text, fake=None, chat_id=5551):
        fake = fake or FakeGemini()
        with mock.patch('app.services.gemini_translate._request', fake), \
                mock.patch(TG_API, return_value={'ok': True, 'result': {'message_id': 77}}) as api:
            telegram_actions.handle_update(self.tg_row, tg_update(chat_id, text))
        return api, fake


@override_settings(CACHES=TEST_CACHES)
class TelegramFlowTests(BotTestBase):
    def test_question_answered_with_only_document_tool(self):
        fake = FakeGemini(
            gemini_reply(call('search_documents', {'query': 'reset tủ báo cháy'})),
            gemini_reply({'text': ANSWER}),
        )
        api, fake = self.telegram('/tailieu cách reset tủ báo cháy', fake)
        declared = {d['name'] for d in fake.payloads[0]['tools'][0]['functionDeclarations']}
        self.assertEqual(declared, {'search_documents'})
        self.assertIn('CHỈ tra cứu tài liệu', fake.payloads[0]['systemInstruction']['parts'][0]['text'])
        # Bước đầu bắt buộc tìm (Flash-Lite từng tự từ chối «mã lỗi E05 cổng Faac» mà không tìm), sau đó tự do.
        self.assertEqual(fake.payloads[0]['toolConfig']['functionCallingConfig']['mode'], 'ANY')
        self.assertEqual(fake.payloads[1]['toolConfig']['functionCallingConfig']['mode'], 'AUTO')
        passages = fake.payloads[1]['contents'][2]['parts'][0]['functionResponse']['response']['passages']
        self.assertIn('RESET', passages[0]['text'])
        texts = sent_texts(api)
        self.assertEqual(texts[0], bds.WAITING)
        edit = [c.args[2] for c in api.call_args_list if c.args[1] == 'editMessageText'][-1]
        self.assertEqual(edit['message_id'], 77)
        self.assertIn('<b>RESET</b>', edit['text'])
        button = edit['reply_markup']['inline_keyboard'][0][0]
        self.assertEqual(button['callback_data'], f'bd:p:{self.doc.pk}:2')
        self.assertEqual(bds.questions_today(self.tech.pk), 1)
        self.assertTrue(bds.session_active(5551, self.tech.pk))

    def test_other_tools_refused_even_if_gemini_asks(self):
        fake = FakeGemini(
            gemini_reply(call('query_incidents', {'attention': 'open'}), call('find_people', {'name': 'An'}, 'c2', None)),
            gemini_reply({'text': 'Bot chỉ tra cứu tài liệu kỹ thuật.'}),
        )
        with mock.patch('app.services.assistant.tools.run') as run:
            self.telegram('/tailieu có bao nhiêu sự cố đang mở', fake)
        run.assert_not_called()
        responses = fake.payloads[1]['contents'][2]['parts']
        self.assertTrue(all(p['functionResponse']['response']['error'] == 'unknown_tool' for p in responses))

    def test_no_permission_no_gemini(self):
        from app.models import Role
        Role.objects.filter(code='technician').update(permissions=matrix())
        fake = FakeGemini()
        api, _ = self.telegram('/tailieu cách reset', fake)
        self.assertEqual(fake.payloads, [])
        self.assertEqual(sent_texts(api), [bds.NO_PERMISSION])

    def test_unlinked_chat(self):
        api, _ = self.telegram('/tailieu cách reset', chat_id=9999)
        self.assertEqual(sent_texts(api), [bds.NOT_LINKED])

    def test_session_follow_up_exit_and_photo_session_priority(self):
        api, _ = self.telegram('/tailieu')
        self.assertIn('Bạn vui lòng hỏi bằng tiếng Việt, tôi sẽ tìm', sent_texts(api)[0])
        self.assertIn('Tôi chỉ tra tài liệu', sent_texts(api)[0])
        fake = FakeGemini(gemini_reply({'text': 'Không tìm thấy trong tài liệu đã lưu.'}))
        api, fake = self.telegram('mã lỗi E99 là gì', fake)
        self.assertEqual(len(fake.payloads), 1, 'Trong phiên: chữ thường = câu hỏi')
        # Phiên 📝 ghi chú đang mở → chữ là ghi chú, không phải câu hỏi
        from app.services import telegram_photos
        from django.utils import timezone
        cache.set(telegram_photos._key(5551), {'mode': 'note', 'user_id': self.tech.pk, 'expires_at': 9e12,
                                               'day': timezone.localdate().isoformat()}, 600)
        self.assertFalse(bds.takes_telegram_text(tg_update(5551, 'hôm nay vướng dây')['message']))
        cache.delete(telegram_photos._key(5551))
        api, _ = self.telegram('thoát')
        self.assertIn('Đã thoát', sent_texts(api)[0])
        self.assertFalse(bds.session_active(5551))

    def test_network_error_retried_not_silent(self):
        from app.services.telegram_service import TelegramNetworkError

        fake = FakeGemini(gemini_reply({'text': 'Không tìm thấy trong tài liệu đã lưu.'}))
        failures = [TelegramNetworkError('cắt kết nối')]  # lần gửi đầu tiên mất mạng

        def flaky(token, method, payload, timeout=20):
            if failures:
                raise failures.pop()
            return {'ok': True, 'result': {'message_id': 77}}

        with mock.patch('app.services.gemini_translate._request', fake),                 mock.patch(TG_API, side_effect=flaky) as api, mock.patch('time.sleep'):
            telegram_actions.handle_update(self.tg_row, tg_update(5551, '/tailieu lỗi thường gặp cổng từ Amasec'))
        methods = [c.args[1] for c in api.call_args_list]
        self.assertEqual(methods[:2], ['sendMessage', 'sendMessage'], 'Lỗi mạng: gửi lại «Đang tìm…»')
        self.assertIn('editMessageText', methods)
        self.assertEqual(len(fake.payloads), 1)

    def test_unexpected_error_still_replies(self):
        with mock.patch.object(bds, 'ask', side_effect=ValueError('lỗi lạ')):
            api, _ = self.telegram('/tailieu cách reset')
        self.assertIn('Gặp lỗi khi nhận câu hỏi', sent_texts(api)[0])

    def test_daily_limit(self):
        cache.set(bds._day_key(self.tech.pk), bds.USER_DAILY_LIMIT, 3600)
        fake = FakeGemini()
        api, _ = self.telegram('/tailieu cách reset', fake)
        self.assertEqual(fake.payloads, [])
        self.assertIn(f'đủ {bds.USER_DAILY_LIMIT} câu', sent_texts(api)[0])

    def test_page_button_sends_photo(self):
        callback = {
            'id': 'cb1', 'from': {'id': 5551}, 'data': f'bd:p:{self.doc.pk}:2',
            'message': {'message_id': 77, 'chat': {'id': 5551, 'type': 'private'}},
        }
        with mock.patch(TG_API, return_value={'ok': True}) as api, \
                mock.patch('app.services.announce_share.send_photo') as send_photo:
            telegram_actions.handle_update(self.tg_row, {'update_id': 4242, 'callback_query': callback})
        send_photo.assert_called_once()
        image = send_photo.call_args.args[2]
        self.assertTrue(image.startswith(b'\xff\xd8\xff'), 'Ảnh trang phải là JPEG')
        self.assertIn('trang 2', send_photo.call_args.args[3])
        answer = [c.args[2] for c in api.call_args_list if c.args[1] == 'answerCallbackQuery'][-1]
        self.assertEqual(answer['text'], 'Đã gửi trang 2.')

    def test_page_of_project_file_refused(self):
        other = ResourceFile.objects.create(
            category='technical', system_type=self.doc.system_type, name='Ho so.pdf',
            file=SimpleUploadedFile('hs.pdf', tiny_pdf()), file_size=10,
        )
        self.assertEqual(bds.render_page(other.pk, 1), None)
        self.assertIn('không còn', bds.send_page('tok', 5551, self.tech, other.pk, 1))


@override_settings(CACHES=TEST_CACHES)
class ZaloFlowTests(BotTestBase):
    def setUp(self):
        super().setUp()
        zalo_service._tables.update(ok=False, at=0.0)
        self.zrow = ZaloSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('1:zalo'))
        staff = make_user('technician', telegram_chat_id=None, employee_code=f'Z{uuid4().hex[:6]}')
        self.zstaff = staff
        chat = ZaloChat.objects.create(chat_id='zc9', display_name='Z')
        ZaloChat.objects.filter(pk=chat.pk).update(user=staff)

    def zalo(self, text, fake=None):
        fake = fake or FakeGemini()
        update = {'event_name': 'message.text.received', 'message': {
            'message_id': uuid4().hex, 'date': 1, 'text': text,
            'from': {'id': 'u', 'display_name': 'Z', 'is_bot': False}, 'chat': {'id': 'zc9', 'chat_type': 'PRIVATE'},
        }}
        with mock.patch('app.services.gemini_translate._request', fake), \
                mock.patch(ZALO_API, return_value=({}, 5)) as api:
            zalo_service.handle_update(self.zrow, update)
        return [c.args[2] for c in api.call_args_list if c.args[1] in ('sendMessage', 'sendPhoto')], fake

    def test_question_over_zalo_and_page_code(self):
        fake = FakeGemini(
            gemini_reply(call('search_documents', {'query': 'reset tủ'})),
            gemini_reply({'text': ANSWER}),
        )
        sent, fake = self.zalo('tl cách reset tủ báo cháy', fake)
        self.assertEqual(len(fake.payloads), 2)
        self.assertIn('Đang tìm', sent[0]['text'])
        answer = sent[-1]['text']
        self.assertIn('RESET', answer)
        self.assertIn('A1', answer, 'Nút trang thành mã trả lời')
        code, data, _ = messaging.lookup_entry('zc9', 'A1')
        self.assertEqual(data, f'bd:p:{self.doc.pk}:2')
        with mock.patch.object(signed_media, 'public_https_base', return_value='https://sukien.test'):
            sent, _ = self.zalo('A1')
        photo = [m for m in sent if 'photo' in m][-1]
        self.assertTrue(photo['photo'].startswith('https://sukien.test/api/public/invite/sm/d'))
        token = photo['photo'].rsplit('/', 1)[1][:-4]
        data, _, content_type = signed_media.image_for(token)
        self.assertEqual(content_type, 'image/jpeg')
        self.assertTrue(data.startswith(b'\xff\xd8\xff'))
        self.assertIsNone(signed_media.image_for(token[:-2] + 'xx'))

    def test_zalo_session_and_link_code_not_eaten(self):
        sent, _ = self.zalo('tl')
        self.assertIn('Tra cứu tài liệu kỹ thuật', sent[0]['text'])
        fake = FakeGemini(gemini_reply({'text': 'Không tìm thấy trong tài liệu đã lưu.'}))
        sent, fake = self.zalo('740230', fake)
        self.assertEqual(len(fake.payloads), 1, 'Chuỗi 6 số trong phiên hỏi là câu hỏi, không phải mã liên kết')
        sent, _ = self.zalo('thoát')
        self.assertIn('Đã thoát', sent[0]['text'])
