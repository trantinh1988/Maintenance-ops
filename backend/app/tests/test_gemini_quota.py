"""Chọn model theo việc và hạn mức gói miễn phí (Flash 5 / phút · 20 / ngày, Flash-Lite 15 / phút · 500 / ngày).

Cache locmem: trạng thái / lượt dùng model không ghi lên Redis thật của máy dev.
"""
import io
import json
import urllib.error
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from app.models import GeminiSettings, User
from app.secret_box import encrypt_secret
from app.services import gemini_models as gm
from app.services import gemini_ocr, gemini_translate

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'gemini-quota-tests'}}
# Danh sách model thật của key (2026-10-29), rút gọn.
KEY_MODELS = [
    'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.1-pro-preview',
    'gemini-3.1-flash-lite', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.7-flash',
    'gemini-3.8-flash', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-image', 'gemini-flash-latest',
]
LISTING = {'models': [{'name': f'models/{name}', 'supportedGenerationMethods': ['generateContent']} for name in KEY_MODELS]}


def http_429(per_day, retry='17s'):
    details = [{'@type': 'type.googleapis.com/google.rpc.QuotaFailure', 'violations': [{
        'quotaMetric': 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
        'quotaId': 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' if per_day else 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
    }]}, {'@type': 'type.googleapis.com/google.rpc.RetryInfo', 'retryDelay': retry}]
    body = json.dumps({'error': {'code': 429, 'status': 'RESOURCE_EXHAUSTED', 'message': 'You exceeded your current quota', 'details': details}})
    return urllib.error.HTTPError('u', 429, 'Too Many Requests', {}, io.BytesIO(body.encode('utf-8')))


def reply(items):
    return {'candidates': [{'content': {'parts': [{'text': json.dumps(items, ensure_ascii=False)}]}}]}


@override_settings(CACHES=LOCMEM)
class ModelOrderTests(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def test_translate_prefers_flash_lite_ocr_prefers_flash(self):
        translate = gm.order_for_task(KEY_MODELS, 'translate')
        ocr = gm.order_for_task(KEY_MODELS, 'ocr')
        self.assertEqual(translate[:2], ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
        self.assertEqual(ocr[:3], ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview'])
        self.assertNotIn('gemini-2.5-flash', ocr)
        # Pro (hạn mức 0 ở gói miễn phí), TTS / ảnh không bao giờ được chọn.
        for name in ('gemini-2.5-pro', 'gemini-3.1-pro-preview', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-image'):
            self.assertNotIn(name, translate + ocr)
        # Model không có trên trang hạn mức xếp sau model có hạn mức.
        self.assertLess(ocr.index('gemini-3.5-flash-lite'), ocr.index('gemini-3.7-flash'))

    def test_pick_skips_marked_models(self):
        gm.mark('gemini-3.8-flash', 'quota_day')
        self.assertEqual(gm.pick(KEY_MODELS, 'ocr'), 'gemini-3.6-flash')
        self.assertEqual(gm.pick(KEY_MODELS, 'ocr', 'gemini-3.8-flash'), 'gemini-3.6-flash')
        self.assertEqual(gm.pick(KEY_MODELS, 'ocr', 'gemini-3.6-flash'), 'gemini-3.6-flash')

    def test_usage_counter_and_left(self):
        for _ in range(3):
            gm.record_request('gemini-3.6-flash')
        self.assertEqual(gm.used_today('gemini-3.6-flash'), 3)
        self.assertEqual(gm.left_today('gemini-3.6-flash'), 17)
        row = next(item for item in gm.catalog(KEY_MODELS) if item['model'] == 'gemini-3.6-flash')
        self.assertEqual((row['rpm'], row['rpd'], row['used_today'], row['left_today']), (5, 20, 3, 17))

    def test_pace_spaces_requests_by_rpm(self):
        sleeps = []
        with patch.object(gm.time, 'time', return_value=1000.0), patch.object(gm.time, 'sleep', side_effect=sleeps.append):
            gm.pace('gemini-3.6-flash')
            gm.pace('gemini-3.6-flash')
            gm.pace('gemini-3.5-flash-lite')
        # Flash 5 / phút → ~13,2 giây; model khác không phải chờ.
        self.assertEqual(len(sleeps), 1)
        self.assertAlmostEqual(sleeps[0], 60 / 5 * gm.PACE_MARGIN, places=3)

    def test_reset_label_is_vietnam_time(self):
        self.assertRegex(gemini_translate.reset_time_label(), r'^(14|15):00$')


@override_settings(CACHES=LOCMEM)
class QuotaErrorTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.sleep = patch.object(gemini_translate.time, 'sleep')
        self.sleeps = self.sleep.start()

    def tearDown(self):
        self.sleep.stop()

    def test_parses_per_day_and_per_minute(self):
        day = gemini_translate._error_from_http(http_429(True))
        minute = gemini_translate._error_from_http(http_429(False, '38.5s'))
        self.assertEqual(day.kind, 'quota_day')
        self.assertIn('hôm nay', str(day))
        self.assertEqual(minute.kind, 'quota')
        self.assertEqual(minute.retry_after, 38.5)

    def test_daily_quota_switches_model_and_remembers_until_reset(self):
        statuses = []

        def fake(method, url, key, payload=None, timeout=None):
            if method == 'GET':
                return LISTING
            if '/gemini-3.5-flash-lite:' in url:
                raise gemini_translate._error_from_http(http_429(True))
            return reply(['Xin chào'])

        gm.mark_ok('gemini-3.1-flash-lite')
        translator = gemini_translate.Translator('k' * 30, model='gemini-3.5-flash-lite', on_status=statuses.append)
        with patch.object(gemini_translate, '_request', side_effect=fake):
            self.assertEqual(translator.translate_many(['Hello']), ['Xin chào'])
        self.assertEqual(translator.model, 'gemini-3.1-flash-lite')
        self.assertEqual(gm.skip_reason('gemini-3.5-flash-lite'), 'quota_day')
        self.assertIn('hết lượt hôm nay', statuses[0])
        # Việc sau bắt đầu thẳng bằng model còn lượt.
        cache.set(gemini_translate._cache_key('k' * 30), gm.order_for_task(KEY_MODELS, 'translate'))
        self.assertEqual(gemini_translate.Translator('k' * 30, model='gemini-3.5-flash-lite').model, 'gemini-3.1-flash-lite')

    def test_all_models_out_of_daily_quota_says_when_it_resets(self):
        def fake(method, url, key, payload=None, timeout=None):
            if method == 'GET':
                return {'models': [{'name': 'models/gemini-3.5-flash-lite', 'supportedGenerationMethods': ['generateContent']}]}
            raise gemini_translate._error_from_http(http_429(True))

        gm.mark_ok('gemini-3.5-flash-lite')
        translator = gemini_translate.Translator('k' * 30, model='gemini-3.5-flash-lite')
        with patch.object(gemini_translate, '_request', side_effect=fake):
            with self.assertRaises(gemini_translate.GeminiError) as ctx:
                translator.translate_many(['Hello'])
        self.assertEqual(ctx.exception.kind, 'quota_day')
        self.assertIn('đặt lại lúc', str(ctx.exception))

    def test_minute_quota_waits_retry_delay_then_same_model(self):
        calls = []

        def fake(method, url, key, payload=None, timeout=None):
            calls.append(url)
            if len(calls) == 1:
                raise gemini_translate._error_from_http(http_429(False, '17s'))
            return reply(['Xin chào'])

        gm.mark_ok('gemini-3.5-flash-lite')
        translator = gemini_translate.Translator('k' * 30, model='gemini-3.5-flash-lite')
        with patch.object(gemini_translate, '_request', side_effect=fake):
            self.assertEqual(translator.translate_many(['Hello']), ['Xin chào'])
        self.assertIn(17.0, [call.args[0] for call in self.sleeps.call_args_list])
        self.assertEqual(translator.model, 'gemini-3.5-flash-lite')
        self.assertEqual(gm.skip_reason('gemini-3.5-flash-lite'), '')

    def test_request_counts_usage(self):
        class Response(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        with patch.object(gemini_translate.urllib.request, 'urlopen', return_value=Response(json.dumps(reply(['x'])).encode())), \
                patch.object(gm.time, 'sleep'):
            gemini_translate._request('POST', f'{gemini_translate.API_ROOT}/models/gemini-3.6-flash:generateContent', 'k', {})
        self.assertEqual(gm.used_today('gemini-3.6-flash'), 1)


@override_settings(CACHES=LOCMEM)
class TaskSettingsTests(TestCase):
    def setUp(self):
        cache.clear()
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'quota_{suffix}', email=f'quota_{suffix}@test.com', password='test', full_name='Quota', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        row, _ = GeminiSettings.objects.get_or_create(pk=1)
        row.api_key = encrypt_secret('A' * 39)
        row.model = 'auto'
        row.ocr_model = 'auto'
        row.save()
        cache.set(gemini_translate._cache_key('A' * 39), gemini_translate.rank_models(KEY_MODELS))

    def test_auto_resolves_per_task_and_payload_has_catalog(self):
        data = self.client.get('/api/system/settings/').data['gemini']
        self.assertEqual((data['model'], data['ocr_model']), ('auto', 'auto'))
        # Trợ lý tra cứu (chat) xếp như dịch: Flash-Lite trước
        self.assertEqual(
            data['resolved'],
            {'translate': 'gemini-3.5-flash-lite', 'ocr': 'gemini-3.8-flash', 'chat': 'gemini-3.5-flash-lite'},
        )
        flash = next(item for item in data['catalog'] if item['model'] == 'gemini-3.8-flash')
        self.assertEqual((flash['rpm'], flash['rpd'], flash['tasks']), (5, 20, ['ocr']))
        self.assertEqual(data['quota']['translate_left'], 500 + 500 + 20 + 20 + 20 + 20)
        row = GeminiSettings.objects.get(pk=1)
        self.assertEqual(gemini_translate.Translator.from_settings(target='vi').model, 'gemini-3.5-flash-lite')
        self.assertEqual(gemini_ocr.PageLayoutReader.from_settings().model, 'gemini-3.8-flash')
        self.assertEqual(gemini_translate.model_for(row, 'ocr'), 'gemini-3.8-flash')

    def test_manual_choice_per_task(self):
        response = self.client.put('/api/system/settings/', {'gemini_model': 'gemini-3.1-flash-lite', 'gemini_ocr_model': 'gemini-3.6-flash'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data['gemini']['resolved'],
            {'translate': 'gemini-3.1-flash-lite', 'ocr': 'gemini-3.6-flash', 'chat': 'gemini-3.5-flash-lite'},
        )
        self.assertEqual(self.client.put('/api/system/settings/', {'gemini_ocr_model': 'auto'}, format='json').data['gemini']['ocr_model'], 'auto')
        self.assertEqual(self.client.put('/api/system/settings/', {'gemini_model': 'bad name'}, format='json').status_code, 400)

    def test_pdf_options_show_quota_left(self):
        gm.record_request('gemini-3.8-flash')
        data = self.client.get('/api/tools/pdf-convert/options/').data
        self.assertEqual(data['gemini_quota']['ocr_left'], 19 + 20 + 20 + 500 + 500 + 20)
        self.assertRegex(data['gemini_quota']['reset_at'], r'^\d{2}:00$')
