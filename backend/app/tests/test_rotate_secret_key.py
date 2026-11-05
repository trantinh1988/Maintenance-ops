import os
from io import StringIO
from unittest import mock

from django.core.management import call_command
from django.test import TestCase, override_settings

from app.models import SystemDeviceConfig, SystemType, TelegramSettings
from app.secret_box import decrypt_secret, encrypt_secret

OLD = 'old-secret-key-for-test'
NEW = 'new-secret-key-for-test'


class RotateSecretKeyTests(TestCase):
    def setUp(self):
        with override_settings(SECRET_KEY=OLD):
            self.device = SystemDeviceConfig.objects.create(
                system_type=SystemType.objects.create(name='Camera xoay khóa'), device_name='Đầu ghi',
                host='10.0.0.2', username='admin', password_encrypted=encrypt_secret('mat-khau-dau-ghi'),
            )
            TelegramSettings.objects.update_or_create(pk=1, defaults={'bot_token': encrypt_secret('123:ABC')})

    def _run(self, *args):
        out = StringIO()
        with override_settings(SECRET_KEY=NEW), mock.patch.dict(os.environ, {'OLD_SECRET_KEY': OLD}):
            call_command('rotate_secret_key', *args, stdout=out)
        return out.getvalue()

    def test_dry_run_does_not_write(self):
        self._run()
        self.device.refresh_from_db()
        with override_settings(SECRET_KEY=OLD):
            self.assertEqual(decrypt_secret(self.device.password_encrypted), 'mat-khau-dau-ghi')

    def test_apply_reencrypts_with_new_key_and_is_idempotent(self):
        self._run('--apply')
        self.device.refresh_from_db()
        with override_settings(SECRET_KEY=NEW):
            self.assertEqual(decrypt_secret(self.device.password_encrypted), 'mat-khau-dau-ghi')
            self.assertEqual(decrypt_secret(TelegramSettings.objects.get(pk=1).bot_token), '123:ABC')
        self.assertIn('đã dùng khóa mới 2', self._run('--apply'))
