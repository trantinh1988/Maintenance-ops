"""Chặn gửi rác vào webhook công khai (app/webhook_guard.py): chỉ đếm lần sai secret, tin hợp lệ không bao giờ bị chặn."""
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from app import webhook_guard
from app.models import ZaloSettings
from app.secret_box import encrypt_secret
from app.services import zalo_service as zs

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'webhook-guard'}}
URL = '/api/zalo/webhook/'


@override_settings(CACHES=LOCMEM)
class WebhookGuardTests(TestCase):
    def setUp(self):
        cache.clear()
        zs._tables.update(ok=False, at=0.0)
        self.row = ZaloSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('1:zalo'))
        self.client = APIClient()

    def _post(self, secret, ip='203.0.113.9'):
        return self.client.post(URL, {}, format='json', HTTP_X_BOT_API_SECRET_TOKEN=secret, REMOTE_ADDR=ip,
                                HTTP_X_FORWARDED_FOR=ip)

    def test_bad_secret_flood_is_blocked_but_other_ips_and_valid_traffic_pass(self):
        good = zs.webhook_secret(self.row)
        with patch('app.services.zalo_service.handle_update'):
            # Tin hợp lệ dồn dập từ Zalo: không bao giờ bị đếm.
            for _ in range(webhook_guard.FAIL_LIMIT + 5):
                self.assertEqual(self._post(good, ip='198.51.100.1').status_code, 200)
            for _ in range(webhook_guard.FAIL_LIMIT):
                self.assertEqual(self._post('sai').status_code, 403)
            self.assertEqual(self._post('sai').status_code, 429)
            self.assertEqual(self._post(good).status_code, 429, 'IP đang bị chặn: trả 429 trước khi đọc CSDL')
            self.assertEqual(self._post('sai', ip='198.51.100.7').status_code, 403, 'IP khác không bị ảnh hưởng')
            self.assertEqual(self._post(good, ip='198.51.100.1').status_code, 200)
            # Bật lại webhook = bỏ lệnh chặn cũ.
            webhook_guard.reset('zalo')
            self.assertEqual(self._post(good).status_code, 200)

    def test_rejections_logged_once_per_window(self):
        with self.assertLogs('app.zalo_views', level='WARNING') as logs:
            for _ in range(5):
                self._post('sai')
        self.assertEqual(len(logs.records), 1)
