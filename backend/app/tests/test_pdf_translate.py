"""Chọn trang + dịch Gemini cho công cụ PDF sang Word / Excel, và trang Hệ thống → Cài đặt."""
import json
import zipfile
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from app.models import GeminiSettings, User
from app.services import gemini_translate, pdf_convert
from app.tests.test_pdf_convert import TempJobsMixin, make_text_pdf


def make_pages_pdf(count):
    import fitz

    doc = fitz.open()
    for index in range(1, count + 1):
        doc.new_page().insert_text((72, 72), f'Page number {index} text', fontsize=12)
    data = doc.tobytes()
    doc.close()
    return data


# Cache trong bộ nhớ: trạng thái model Gemini (gemini_ok / gemini_slow) không ghi lên Redis thật của máy dev.
GEMINI_TEST_CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'gemini-tests'}}


class FakeTranslator:
    def __init__(self):
        self.calls = []

    def translate_many(self, texts):
        self.calls.append(list(texts))
        return [f'VI {text}' if gemini_translate.has_letters(text) else text for text in texts]


def gemini_body(items):
    return {'candidates': [{'content': {'parts': [{'text': json.dumps(items, ensure_ascii=False)}]}}]}


@override_settings(CACHES=GEMINI_TEST_CACHES)
class PageSpecTests(SimpleTestCase):
    def test_parses_lists_and_ranges(self):
        self.assertIsNone(pdf_convert.parse_page_spec('', 10))
        self.assertEqual(pdf_convert.parse_page_spec('1, 3, 5-7', 10), [1, 3, 5, 6, 7])
        self.assertEqual(pdf_convert.parse_page_spec('2-4,3 ; 4', 10), [2, 3, 4])

    def test_rejects_bad_input(self):
        for spec, text in (('0', 'bắt đầu từ 1'), ('5-2', 'ngược'), ('1, 12', 'chỉ có 10 trang'), ('a-b', 'Không hiểu'), (',', 'Chưa nhập')):
            with self.assertRaisesMessage(pdf_convert.ConvertError, text):
                pdf_convert.parse_page_spec(spec, 10)


@override_settings(CACHES=GEMINI_TEST_CACHES)
class TranslatorTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.sleep = patch.object(gemini_translate.time, 'sleep')
        self.sleep.start()

    def tearDown(self):
        self.sleep.stop()

    def test_batches_dedupes_and_keeps_numbers(self):
        seen = []

        def fake_request(method, url, key, payload=None, **_kwargs):
            items = json.loads(payload['contents'][0]['parts'][0]['text'])
            seen.append((url, payload))
            return gemini_body([f'vi:{item}' for item in items])

        progress = []
        translator = gemini_translate.Translator('k' * 30, target='vi', on_progress=lambda d, t: progress.append((d, t)))
        with patch.object(gemini_translate, '_request', side_effect=fake_request):
            result = translator.translate_many(['Hello', '123', 'Hello', ' World '])
        self.assertEqual(result, ['vi:Hello', '123', 'vi:Hello', 'vi:World'])
        self.assertEqual(len(seen), 1)
        url, payload = seen[0]
        # Dịch mặc định dùng Flash-Lite (500 lượt / ngày ở gói miễn phí).
        self.assertIn(f"{gemini_translate.gm.TASK_DEFAULTS['translate']}:generateContent", url)
        self.assertIn('Tiếng Việt', payload['systemInstruction']['parts'][0]['text'])
        self.assertEqual(progress[-1], (2, 2))

    def test_retired_model_switches_to_google_suggestion_and_splits_on_length_mismatch(self):
        calls = []
        retired = gemini_translate.GeminiError('gone', kind='model', suggested='gemini-3.8-flash')

        def fake_request(method, url, key, payload=None, **_kwargs):
            calls.append(url)
            if method == 'GET':
                return {'models': []}
            if 'gemini-2.0-flash' in url:
                raise retired
            items = json.loads(payload['contents'][0]['parts'][0]['text'])
            if len(items) > 1 and len([u for u in calls if 'generateContent' in u]) == 2:
                return gemini_body(['only one'])
            return gemini_body([item.upper() for item in items])

        translator = gemini_translate.Translator('k' * 30, target='en', source='vi', model='gemini-2.0-flash')
        with patch.object(gemini_translate, '_request', side_effect=fake_request):
            self.assertEqual(translator.translate_many(['xin', 'chào']), ['XIN', 'CHÀO'])
        generate = [url for url in calls if 'generateContent' in url]
        self.assertTrue(all('gemini-3.8-flash' in url for url in generate[1:]))
        self.assertEqual(translator.model, 'gemini-3.8-flash')

    def test_retired_model_without_suggestion_uses_best_listed_model(self):
        def fake_request(method, url, key, payload=None, **_kwargs):
            if method == 'GET':
                return {'models': [
                    {'name': 'models/gemini-3.8-flash-lite', 'supportedGenerationMethods': ['generateContent']},
                    {'name': 'models/gemini-3.8-flash', 'supportedGenerationMethods': ['generateContent']},
                    {'name': 'models/gemini-4.0-flash-preview-09-2026', 'supportedGenerationMethods': ['generateContent']},
                    {'name': 'models/gemini-3.8-pro', 'supportedGenerationMethods': ['generateContent']},
                    {'name': 'models/gemini-embedding-002', 'supportedGenerationMethods': ['embedContent']},
                ]}
            if 'gemini-2.5-flash' in url:
                raise gemini_translate.GeminiError('gone', kind='model')
            self.assertEqual(payload['generationConfig']['thinkingConfig'], {'thinkingLevel': 'low'})
            return gemini_body(['ok'])

        translator = gemini_translate.Translator('k' * 30, model='gemini-2.5-flash')
        with patch.object(gemini_translate, '_request', side_effect=fake_request):
            translator.translate_many(['Hello'])
        self.assertEqual(translator.model, 'gemini-3.8-flash')

    def test_rank_models_prefers_stable_flash(self):
        self.assertEqual(
            gemini_translate.rank_models(['gemini-3.8-pro', 'gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.8-flash-lite',
                                          'gemini-4.0-flash-preview', 'gemini-3.8-flash-image']),
            ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-3.8-flash-lite', 'gemini-3.8-pro', 'gemini-4.0-flash-preview'],
        )

    def test_parses_google_retired_message(self):
        import io
        import urllib.error

        body = json.dumps({'error': {'code': 404, 'status': 'NOT_FOUND', 'message': (
            'This model models/gemini-2.0-flash is no longer available. Please update your code to use '
            'models/gemini-3.8-flash for the latest features and improvements. We recommend you to use the Interactions API'
        )}}).encode('utf-8')
        error = gemini_translate._error_from_http(urllib.error.HTTPError('u', 404, 'Not Found', {}, io.BytesIO(body)))
        self.assertEqual(error.kind, 'model')
        self.assertEqual(error.suggested, 'gemini-3.8-flash')

    def test_thinking_config_rejected_is_retried_without_it(self):
        payloads = []

        def fake_request(method, url, key, payload=None, **_kwargs):
            payloads.append(payload)
            if 'thinkingConfig' in payload['generationConfig']:
                raise gemini_translate.GeminiError('no thinking', kind='thinking')
            return gemini_body(['ok'])

        translator = gemini_translate.Translator('k' * 30, model='gemini-3.8-flash')
        with patch.object(gemini_translate, '_request', side_effect=fake_request):
            self.assertEqual(translator.translate_many(['Hello']), ['ok'])
        # Không tính lần gửi thử model (không có systemInstruction).
        self.assertEqual(len([p for p in payloads if 'systemInstruction' in p]), 2)

    def test_auth_error_stops_immediately(self):
        translator = gemini_translate.Translator('k' * 30)
        error = gemini_translate.GeminiError('API key sai', kind='auth')
        with patch.object(gemini_translate, '_request', side_effect=error) as mocked:
            with self.assertRaisesMessage(gemini_translate.GeminiError, 'API key sai'):
                translator.translate_many(['Hello'])
        self.assertEqual(mocked.call_count, 1)

    def test_missing_key(self):
        with self.assertRaisesMessage(gemini_translate.GeminiError, 'Cài đặt'):
            gemini_translate.Translator('')


@override_settings(CACHES=GEMINI_TEST_CACHES)
class TranslateOutputTests(TempJobsMixin, SimpleTestCase):
    def _source(self, data):
        path = self.jobs / f'{uuid4().hex}.pdf'
        path.write_bytes(data)
        return path

    def test_docx_selected_pages_translated(self):
        target = self.jobs / 'out.docx'
        pdf_convert.convert_to_docx(self._source(make_pages_pdf(4)), target, pages=[2, 4])
        pdf_convert.translate_docx(target, FakeTranslator())
        with zipfile.ZipFile(target) as archive:
            xml = archive.read('word/document.xml').decode('utf-8')
        self.assertIn('VI Page number 2', xml)
        self.assertIn('VI Page number 4', xml)
        self.assertNotIn('number 1 ', xml)
        self.assertNotIn('number 3 ', xml)

    def test_xlsx_translates_cells_keeps_numbers(self):
        from openpyxl import load_workbook

        target = self.jobs / 'out.xlsx'
        warning = pdf_convert.convert_to_xlsx(self._source(make_text_pdf()), target, 'per_page', translator=FakeTranslator())
        self.assertEqual(warning, '')
        values = [cell for row in load_workbook(target).active.iter_rows(values_only=True) for cell in row if cell is not None]
        self.assertIn('VI Camera 2MP', values)
        self.assertIn(16, values)

    def test_xlsx_sheet_per_selected_page(self):
        from openpyxl import load_workbook

        target = self.jobs / 'out.xlsx'
        pdf_convert.convert_to_xlsx(self._source(make_pages_pdf(5)), target, 'per_page', pages=[1, 5])
        self.assertEqual(load_workbook(target).sheetnames, ['Trang 1', 'Trang 5'])


@override_settings(CACHES=GEMINI_TEST_CACHES)
class SettingsAndTranslateApiTests(TempJobsMixin, TestCase):
    def setUp(self):
        super().setUp()
        cache.clear()
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'gem_{suffix}', email=f'gem_{suffix}@test.com', password='test',
            full_name='Gemini Admin', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.worker_patch = patch.object(pdf_convert, 'start_worker', side_effect=pdf_convert.run_job)
        self.worker_patch.start()

    def tearDown(self):
        self.worker_patch.stop()
        super().tearDown()

    def _post(self, **extra):
        upload = SimpleUploadedFile('bao-cao.pdf', make_pages_pdf(3), content_type='application/pdf')
        return self.client.post('/api/tools/pdf-convert/', {'file': upload, 'target': 'docx', **extra}, format='multipart')

    def test_key_saved_encrypted_and_never_returned(self):
        key = 'AIzaSyTestKey1234567890abcdefXYZ'
        saved = self.client.put('/api/system/settings/', {'gemini_api_key': key}, format='json')
        self.assertEqual(saved.status_code, 200, saved.data)
        self.assertTrue(saved.data['gemini']['has_key'])
        self.assertEqual(saved.data['gemini']['key_masked'], key[:4] + '••••••••' + key[-4:])
        self.assertNotIn(key, json.dumps(saved.data))
        row = GeminiSettings.objects.get(pk=1)
        self.assertNotIn(key, row.api_key)
        self.assertEqual(gemini_translate.api_key(row), key)

        # Để trống = giữ key cũ; đổi model được.
        self.client.put('/api/system/settings/', {'gemini_api_key': '', 'gemini_model': 'gemini-2.0-flash'}, format='json')
        row.refresh_from_db()
        self.assertEqual(gemini_translate.api_key(row), key)
        self.assertEqual(row.model, 'gemini-2.0-flash')

        cleared = self.client.put('/api/system/settings/', {'clear_gemini_key': True}, format='json')
        self.assertFalse(cleared.data['gemini']['has_key'])
        self.assertEqual(self.client.put('/api/system/settings/', {'gemini_api_key': 'short'}, format='json').status_code, 400)

    def test_check_key_reports_invalid(self):
        self.client.put('/api/system/settings/', {'gemini_api_key': 'AIzaSyTestKey1234567890abcdef'}, format='json')
        error = gemini_translate.GeminiError('API key Gemini không hợp lệ', kind='auth')
        with patch.object(gemini_translate, '_request', side_effect=error):
            response = self.client.post('/api/system/settings/gemini-check/')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.data['gemini']['key_ok'])
        GeminiSettings.objects.filter(pk=1).update(model='gemini-2.0-flash')
        listing = {'models': [
            {'name': 'models/gemini-3.8-flash', 'supportedGenerationMethods': ['generateContent']},
            {'name': 'models/gemini-3.8-pro', 'supportedGenerationMethods': ['generateContent']},
        ]}
        with patch.object(gemini_translate, '_request', return_value=listing):
            response = self.client.post('/api/system/settings/gemini-check/')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['gemini']['key_ok'])
        # Model chọn tay đã bị ngừng (không có trong danh sách của key) → về Tự động.
        self.assertEqual(response.data['check']['switched'], [{'task': 'translate', 'from': 'gemini-2.0-flash', 'reason': 'retired'}])
        self.assertEqual(response.data['gemini']['model'], 'auto')
        self.assertEqual(response.data['gemini']['resolved']['translate'], 'gemini-3.8-flash')
        self.assertEqual([item['value'] for item in response.data['gemini']['models']], ['gemini-3.8-flash', 'gemini-3.8-pro'])

    def test_job_remembers_replacement_model(self):
        self.client.put('/api/system/settings/', {'gemini_api_key': 'AIzaSyTestKey1234567890abcdef', 'gemini_model': 'gemini-2.0-flash'}, format='json')

        def fake_request(method, url, key, payload=None, **_kwargs):
            if method == 'GET':
                return {'models': []}
            if 'gemini-2.0-flash' in url:
                raise gemini_translate.GeminiError('gone', kind='model', suggested='gemini-3.8-flash')
            items = json.loads(payload['contents'][0]['parts'][0]['text'])
            return gemini_body([f'Dịch {item}' for item in items])

        with patch.object(gemini_translate, '_request', side_effect=fake_request), patch.object(gemini_translate.time, 'sleep'):
            status = self.client.get(f"/api/tools/pdf-convert/{self._post(translate='1', target_lang='vi').data['job_id']}/").data
        self.assertEqual(status['state'], 'done', status)
        self.assertEqual(GeminiSettings.objects.get(pk=1).model, 'gemini-3.8-flash')

    def test_settings_need_module_permission(self):
        other = User.objects.create_user(
            username=f'gem_o_{uuid4().hex[:8]}', email=f'gem_o_{uuid4().hex[:8]}@test.com', password='test',
            full_name='Office', role='office',
        )
        client = APIClient()
        client.force_authenticate(user=other)
        self.assertEqual(client.get('/api/system/settings/').status_code, 403)
        self.assertEqual(client.put('/api/system/settings/', {'gemini_api_key': 'x' * 30}, format='json').status_code, 403)

    def test_translate_requires_key_then_runs(self):
        options = self.client.get('/api/tools/pdf-convert/options/')
        self.assertFalse(options.data['gemini_ready'])
        missing = self._post(translate='1', target_lang='vi')
        self.assertEqual(missing.status_code, 400)
        self.assertIn('Gemini API Key', missing.data['detail'])

        self.client.put('/api/system/settings/', {'gemini_api_key': 'AIzaSyTestKey1234567890abcdef'}, format='json')
        self.assertTrue(self.client.get('/api/tools/pdf-convert/options/').data['gemini_ready'])

        bad_pages = self._post(pages='2-9')
        self.assertEqual(bad_pages.status_code, 400)
        self.assertIn('chỉ có 3 trang', bad_pages.data['detail'])

        with patch.object(gemini_translate.Translator, '_call', side_effect=lambda texts: json.dumps([f'Dịch {t}' for t in texts])), \
                patch.object(gemini_translate.time, 'sleep'):
            created = self._post(translate='1', target_lang='vi', pages='2')
        self.assertEqual(created.status_code, 202, created.data)
        status = self.client.get(f"/api/tools/pdf-convert/{created.data['job_id']}/").data
        self.assertEqual(status['state'], 'done', status)
        self.assertEqual(status['output_name'], 'bao-cao_vi.docx')
        self.assertEqual(status['selected_pages'], 1)
        self.assertEqual(status['progress'], 100)
        download = self.client.get(f"/api/tools/pdf-convert/{created.data['job_id']}/download/")
        path = self.jobs / 'dl.docx'
        path.write_bytes(b''.join(download.streaming_content))
        with zipfile.ZipFile(path) as archive:
            xml = archive.read('word/document.xml').decode('utf-8')
        self.assertIn('Dịch Page number 2', xml)

    def test_gemini_failure_reported_on_job(self):
        self.client.put('/api/system/settings/', {'gemini_api_key': 'AIzaSyTestKey1234567890abcdef'}, format='json')
        error = gemini_translate.GeminiError('Đã hết hạn mức', kind='quota')
        with patch.object(gemini_translate.Translator, '_call', side_effect=error):
            created = self._post(translate='1', target_lang='vi')
        status = self.client.get(f"/api/tools/pdf-convert/{created.data['job_id']}/").data
        self.assertEqual(status['state'], 'failed')
        self.assertIn('hạn mức', status['error'])
