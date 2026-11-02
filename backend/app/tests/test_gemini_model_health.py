"""Model Gemini không phản hồi (2026-10: gemini-3.8-flash / 3.7-flash treo > 90 giây, 3.5-flash trả lời sau 3 giây).

Hết thời gian đọc = model chậm → đổi ngay sang model khác, không thử lại cùng model 3 lần × 90 giây.
Cache locmem: không đánh dấu model trên Redis thật của máy dev.
"""
import json
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from app.models import GeminiSettings, User
from app.secret_box import encrypt_secret
from app.services import gemini_ocr, gemini_translate

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'gemini-health-tests'}}
LISTING = {'models': [
    {'name': f'models/{name}', 'supportedGenerationMethods': ['generateContent']}
    for name in ('gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash')
]}


def reply(items):
    return {'candidates': [{'content': {'parts': [{'text': json.dumps(items, ensure_ascii=False)}]}}]}


def slow_models(*names):
    """Giả lập Google: các model trong `names` hết thời gian chờ, model khác trả lời ngay."""
    calls = []

    def fake(method, url, key, payload=None, timeout=None):
        calls.append((url.rsplit('/', 1)[-1], timeout))
        if method == 'GET':
            return LISTING
        if any(f'/{name}:' in url for name in names):
            raise gemini_translate.GeminiError('Model Gemini không phản hồi kịp.', kind='slow')
        parts = payload['contents'][0]['parts']
        text = next((part['text'] for part in parts if 'text' in part), '')
        try:
            items = json.loads(text)
        except ValueError:
            return reply({'blocks': [{'type': 'paragraph', 'text': 'Trang'}]})
        return reply([f'VI {item}' for item in items]) if isinstance(items, list) else reply(['OK'])

    return fake, calls


@override_settings(CACHES=LOCMEM)
class SlowModelTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.sleep = patch.object(gemini_translate.time, 'sleep')
        self.sleep.start()

    def tearDown(self):
        self.sleep.stop()
        cache.clear()

    def test_read_timeout_is_slow_not_network(self):
        with patch.object(gemini_translate.urllib.request, 'urlopen', side_effect=TimeoutError('The read operation timed out')):
            with self.assertRaises(gemini_translate.GeminiError) as ctx:
                gemini_translate._request('POST', 'https://x/models/gemini-3.8-flash:generateContent', 'k', {})
        self.assertEqual(ctx.exception.kind, 'slow')

    def test_slow_model_switches_once_and_reports_status(self):
        fake, calls = slow_models('gemini-3.8-flash', 'gemini-3.7-flash')
        statuses = []
        translator = gemini_translate.Translator('k' * 30, model='gemini-3.8-flash', on_status=statuses.append)
        with patch.object(gemini_translate, '_request', side_effect=fake):
            self.assertEqual(translator.translate_many(['Hello', 'Power supply']), ['VI Hello', 'VI Power supply'])
        generate = [(name, timeout) for name, timeout in calls if name.endswith(':generateContent')]
        # Gửi thử (20 giây) phát hiện model treo, không chờ hết thời gian của lô dịch (60 giây) với từng model.
        ping, full = gemini_translate.PING_TIMEOUT_SECONDS, gemini_translate.TRANSLATE_TIMEOUT_SECONDS
        self.assertEqual(generate, [
            ('gemini-3.8-flash:generateContent', ping),
            ('gemini-3.7-flash:generateContent', ping),
            ('gemini-3.5-flash:generateContent', ping),
            ('gemini-3.5-flash:generateContent', full),
        ])
        self.assertEqual(translator.model, 'gemini-3.5-flash')
        self.assertTrue(gemini_translate.is_slow('gemini-3.8-flash'))
        self.assertTrue(gemini_translate.is_ok('gemini-3.5-flash'))
        self.assertIn('không phản hồi', statuses[0])

    def test_slow_during_real_call_still_switches(self):
        # Model trả lời câu thử nhưng treo với lô thật: vẫn đổi model, không thử lại 3 lần.
        fake, calls = slow_models()
        gemini_translate.mark_ok('gemini-3.8-flash')

        def flaky(method, url, key, payload=None, timeout=None):
            if '/gemini-3.8-flash:' in url and timeout == gemini_translate.TRANSLATE_TIMEOUT_SECONDS:
                calls.append((url.rsplit('/', 1)[-1], timeout))
                raise gemini_translate.GeminiError('Model Gemini không phản hồi kịp.', kind='slow')
            return fake(method, url, key, payload, timeout)

        translator = gemini_translate.Translator('k' * 30, model='gemini-3.8-flash')
        with patch.object(gemini_translate, '_request', side_effect=flaky):
            self.assertEqual(translator.translate_many(['Hello']), ['VI Hello'])
        self.assertEqual(translator.model, 'gemini-3.7-flash')
        self.assertEqual(len([name for name, _ in calls if name.startswith('gemini-3.8')]), 1)

    def test_next_job_skips_model_marked_slow(self):
        fake, calls = slow_models('gemini-3.8-flash', 'gemini-3.7-flash')
        with patch.object(gemini_translate, '_request', side_effect=fake):
            gemini_translate.Translator('k' * 30, model='gemini-3.8-flash').translate_many(['Hello'])
            calls.clear()
            translator = gemini_translate.Translator('k' * 30, model='gemini-3.8-flash')
            translator.translate_many(['World'])
        self.assertEqual(translator.model, 'gemini-3.5-flash')
        self.assertEqual([name for name, _ in calls if name.endswith(':generateContent')], ['gemini-3.5-flash:generateContent'])

    def test_all_models_slow_gives_clear_error(self):
        fake, _calls = slow_models('gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash')
        translator = gemini_translate.Translator('k' * 30, model='gemini-3.8-flash')
        with patch.object(gemini_translate, '_request', side_effect=fake):
            with self.assertRaises(gemini_translate.GeminiError) as ctx:
                translator.translate_many(['Hello'])
        self.assertEqual(ctx.exception.kind, 'slow')
        self.assertIn('không phản hồi', str(ctx.exception))

    def test_ocr_reader_uses_same_switching(self):
        fake, calls = slow_models('gemini-3.8-flash')
        reader = gemini_ocr.PageLayoutReader('k' * 30, model='gemini-3.8-flash')
        with patch.object(gemini_translate, '_request', side_effect=fake):
            reader._call('aW1n')
        self.assertEqual(reader.model, 'gemini-3.7-flash')
        self.assertEqual(calls[-1], ('gemini-3.7-flash:generateContent', gemini_translate.TIMEOUT_SECONDS))


@override_settings(CACHES=LOCMEM)
class CheckKeyPingTests(TestCase):
    def setUp(self):
        cache.clear()
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'ping_{suffix}', email=f'ping_{suffix}@test.com', password='test', full_name='Ping', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        row, _ = GeminiSettings.objects.get_or_create(pk=1)
        row.api_key = encrypt_secret('A' * 39)
        row.model = 'gemini-3.8-flash'
        row.save()

    def test_check_switches_away_from_unresponsive_model(self):
        fake, _calls = slow_models('gemini-3.8-flash', 'gemini-3.7-flash')
        with patch.object(gemini_translate, '_request', side_effect=fake):
            response = self.client.post('/api/system/settings/gemini-check/')
        self.assertEqual(response.status_code, 200, response.data)
        # Model chọn tay không phản hồi → về Tự động; Tự động chọn model trả lời được.
        self.assertEqual(response.data['check']['switched'], [{'task': 'translate', 'from': 'gemini-3.8-flash', 'reason': 'slow'}])
        self.assertEqual(response.data['gemini']['model'], 'auto')
        self.assertEqual(response.data['gemini']['resolved']['translate'], 'gemini-3.5-flash')
        self.assertIsNotNone(response.data['check']['ping_seconds'])
        self.assertEqual(GeminiSettings.objects.get(pk=1).model, 'auto')

    def test_check_keeps_responsive_model(self):
        fake, _calls = slow_models()
        with patch.object(gemini_translate, '_request', side_effect=fake):
            response = self.client.post('/api/system/settings/gemini-check/')
        self.assertEqual(response.data['gemini']['model'], 'gemini-3.8-flash')
        self.assertEqual(response.data['check']['switched'], [])
