"""Backup lên Google Drive (service account + Shared Drive) và kiểm tra bản backup khôi phục được."""
import base64
import io
import json
import os
import shutil
import tempfile
import zipfile
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import Backup, BackupDriveSettings, User
from app.secret_box import decrypt_secret
from app.services import gdrive_backup
from app.services.backup_verify import BackupVerifyError, verify_backup_file
from app.services.system_alerts import _drive_problems


def _rsa_pem():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()
    return key, pem


def _key_json(pem='-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n'):
    return json.dumps({
        'type': 'service_account',
        'client_email': 'backup-bot@du-an.iam.gserviceaccount.com',
        'private_key': pem,
        'token_uri': 'https://oauth2.googleapis.com/token',
    })


def _write_backup_zip(path, *, tables=('users', 'buildings', 'incidents', 'projects')):
    sql = '-- MySQL dump 10.13\n' + ''.join(f'CREATE TABLE `{name}` (id int);\n' for name in tables)
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('database.sql', sql)
        archive.writestr('Building.json', '[]')


class CredentialsTests(TestCase):
    def test_rejects_non_service_account_key(self):
        with self.assertRaises(ValueError):
            gdrive_backup.parse_credentials('{"type": "authorized_user"}')
        with self.assertRaises(ValueError):
            gdrive_backup.parse_credentials('không phải json')

    def test_folder_id_accepts_drive_url(self):
        url = 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing'
        self.assertEqual(gdrive_backup._clean_folder_id(url), '1AbCdEfGhIjKlMnOp')
        with self.assertRaises(ValueError):
            gdrive_backup._clean_folder_id('../../etc')

    def test_key_is_encrypted_and_never_returned(self):
        row = gdrive_backup.apply_settings(gdrive_backup.get_settings(), {
            'credentials_json': _key_json(),
            'folder_id': '1AbCdEfGhIjKlMnOp',
        })
        row.refresh_from_db()
        self.assertNotIn('backup-bot', row.credentials)
        self.assertIn('backup-bot', decrypt_secret(row.credentials))
        payload = gdrive_backup.settings_payload(row)
        self.assertTrue(payload['credentials_set'])
        self.assertEqual(payload['service_account_email'], 'backup-bot@du-an.iam.gserviceaccount.com')
        self.assertNotIn('credentials', payload)
        self.assertNotIn('private_key', json.dumps(payload))

    def test_jwt_assertion_is_signed_with_key(self):
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import padding

        key, pem = _rsa_pem()
        creds = json.loads(_key_json(pem))
        assertion = gdrive_backup._signed_assertion(creds)
        head, body, signature = assertion.split('.')
        claims = json.loads(base64.urlsafe_b64decode(body + '=='))
        self.assertEqual(claims['iss'], creds['client_email'])
        self.assertEqual(claims['scope'], gdrive_backup.SCOPE)
        key.public_key().verify(
            base64.urlsafe_b64decode(signature + '=='),
            f'{head}.{body}'.encode(),
            padding.PKCS1v15(),
            hashes.SHA256(),
        )


@patch('app.services.gdrive_backup.access_token', return_value='token')
class CheckConnectionTests(TestCase):
    def setUp(self):
        self.row = gdrive_backup.apply_settings(gdrive_backup.get_settings(), {
            'credentials_json': _key_json(),
            'folder_id': '1AbCdEfGhIjKlMnOp',
        })

    @patch('app.services.gdrive_backup._call')
    def test_my_drive_folder_is_rejected(self, call, _token):
        call.return_value = {
            'id': '1AbCdEfGhIjKlMnOp', 'name': 'Backup', 'mimeType': gdrive_backup.FOLDER_MIME,
            'capabilities': {'canAddChildren': True},
        }
        with self.assertRaises(gdrive_backup.DriveError) as ctx:
            gdrive_backup.check_connection(self.row)
        self.assertIn('Shared Drive', str(ctx.exception))
        self.row.refresh_from_db()
        self.assertFalse(self.row.last_check_ok)

    @patch('app.services.gdrive_backup._call')
    def test_shared_drive_folder_is_saved(self, call, _token):
        call.return_value = {
            'id': '1AbCdEfGhIjKlMnOp', 'name': 'Backup bảo trì', 'mimeType': gdrive_backup.FOLDER_MIME,
            'driveId': '0AShared', 'capabilities': {'canAddChildren': True},
        }
        gdrive_backup.check_connection(self.row)
        self.row.refresh_from_db()
        self.assertTrue(self.row.last_check_ok)
        self.assertEqual(self.row.folder_name, 'Backup bảo trì')
        self.assertEqual(self.row.drive_id, '0AShared')


class SyncTests(TestCase):
    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.temp_dir, True)
        BackupDriveSettings.objects.filter(pk=1).delete()
        row = gdrive_backup.get_settings()
        row.credentials = gdrive_backup.encrypt_secret(_key_json())
        row.folder_id = '1AbCdEfGhIjKlMnOp'
        row.drive_id = '0AShared'
        row.is_active = True
        row.last_check_ok = True
        row.keep_count = 3
        row.save()

    def _backup(self, name, *, with_file=True, **fields):
        path = os.path.join(self.temp_dir, name)
        if with_file:
            _write_backup_zip(path)
        return Backup.objects.create(filename=name, file_path=path, status='completed', file_size=10, **fields)

    @patch('app.services.gdrive_backup.prune', return_value=[])
    @patch('app.services.gdrive_backup.upload_file', return_value='drive-file-1')
    def test_new_backup_is_uploaded(self, upload, prune):
        backup = self._backup('backup_a.zip')
        result = gdrive_backup.sync()
        self.assertEqual(result['uploaded'], 1)
        backup.refresh_from_db()
        self.assertEqual(backup.drive_status, Backup.DRIVE_UPLOADED)
        self.assertEqual(backup.drive_file_id, 'drive-file-1')
        prune.assert_called_once()

    @patch('app.services.gdrive_backup.upload_file', side_effect=gdrive_backup.DriveError('mạng lỗi'))
    def test_failed_upload_retries_after_gap(self, upload):
        backup = self._backup('backup_b.zip')
        now = timezone.now()
        result = gdrive_backup.sync(now)
        self.assertEqual(result['failed'], 1)
        backup.refresh_from_db()
        self.assertEqual(backup.drive_status, Backup.DRIVE_FAILED)
        self.assertEqual(backup.drive_attempts, 1)

        upload.reset_mock()
        gdrive_backup.sync(now + timedelta(minutes=10))
        upload.assert_not_called()
        gdrive_backup.sync(now + timedelta(minutes=31))
        upload.assert_called_once()

    @patch('app.services.gdrive_backup.upload_file')
    def test_missing_file_is_not_retried(self, upload):
        backup = self._backup('backup_c.zip', with_file=False)
        gdrive_backup.sync()
        upload.assert_not_called()
        backup.refresh_from_db()
        self.assertEqual(backup.drive_status, Backup.DRIVE_FAILED)
        self.assertEqual(backup.drive_attempts, gdrive_backup.MAX_ATTEMPTS)
        self.assertIn('không còn', backup.drive_error)

    @patch('app.services.gdrive_backup.upload_file')
    def test_inactive_does_nothing(self, upload):
        BackupDriveSettings.objects.filter(pk=1).update(is_active=False)
        self._backup('backup_d.zip')
        self.assertEqual(gdrive_backup.sync()['skipped'], 'inactive')
        upload.assert_not_called()

    @patch('app.services.gdrive_backup.trash_file')
    @patch('app.services.gdrive_backup.list_backups')
    def test_prune_keeps_newest(self, list_backups, trash_file):
        list_backups.return_value = [{'id': f'f{i}', 'name': f'backup_{i}.zip'} for i in range(5)]
        old = self._backup('backup_old.zip', drive_status=Backup.DRIVE_UPLOADED, drive_file_id='f4')
        removed = gdrive_backup.prune(gdrive_backup.get_settings())
        self.assertEqual(removed, ['f3', 'f4'])
        self.assertEqual(trash_file.call_count, 2)
        old.refresh_from_db()
        self.assertEqual(old.drive_status, Backup.DRIVE_REMOVED)

    def test_drive_alert_after_attempts_exhausted(self):
        self._backup(
            'backup_e.zip', drive_status=Backup.DRIVE_FAILED,
            drive_attempts=gdrive_backup.MAX_ATTEMPTS, drive_error='403 quota',
        )
        keys = [item['key'] for item in _drive_problems(timezone.now())]
        self.assertIn('drive_upload_failed', keys)

    def test_drive_alert_when_newest_backup_lags(self):
        backup = self._backup('backup_f.zip')
        Backup.objects.filter(pk=backup.pk).update(created_at=timezone.now() - timedelta(hours=3))
        keys = [item['key'] for item in _drive_problems(timezone.now())]
        self.assertIn('drive_lagging', keys)


@patch('app.services.gdrive_backup.access_token', return_value='token')
class DownloadTests(TestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media, True)
        row = gdrive_backup.get_settings()
        row.credentials = gdrive_backup.encrypt_secret(_key_json())
        row.folder_id = '1AbCdEfGhIjKlMnOp'
        row.save()

    @patch('app.services.gdrive_backup._call')
    def test_rejects_file_with_unexpected_name(self, call, _token):
        call.return_value = {'id': 'x', 'name': '../../settings.py', 'parents': ['1AbCdEfGhIjKlMnOp']}
        with self.assertRaises(gdrive_backup.DriveError):
            gdrive_backup.download_to_server('x')

    @patch('app.services.gdrive_backup._call')
    def test_download_registers_backup(self, call, _token):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('database.sql', '-- MySQL dump')
        content = buffer.getvalue()
        name = f'backup_{uuid4().hex[:6]}.zip'

        def fake_call(method, url, token, **kwargs):
            if 'alt=media' in url:
                return io.BytesIO(content)
            return {'id': 'drv1', 'name': name, 'parents': ['1AbCdEfGhIjKlMnOp']}

        call.side_effect = fake_call
        with override_settings(MEDIA_ROOT=self.media):
            backup, downloaded = gdrive_backup.download_to_server('drv1')
        self.assertTrue(downloaded)
        self.assertTrue(os.path.isfile(backup.file_path))
        self.assertEqual(backup.drive_file_id, 'drv1')
        self.assertEqual(backup.status, 'completed')


class VerifyBackupTests(TestCase):
    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.temp_dir, True)

    def test_valid_backup_passes(self):
        path = os.path.join(self.temp_dir, 'backup_ok.zip')
        _write_backup_zip(path)
        result = verify_backup_file(path)
        self.assertEqual(result['kind'], 'mysql')
        self.assertEqual(result['tables'], 4)

    def test_truncated_dump_is_reported(self):
        path = os.path.join(self.temp_dir, 'backup_cut.zip')
        _write_backup_zip(path, tables=('users',))
        with self.assertRaises(BackupVerifyError) as ctx:
            verify_backup_file(path)
        self.assertIn('thiếu bảng', str(ctx.exception))

    def test_corrupt_file_is_reported(self):
        path = os.path.join(self.temp_dir, 'backup_bad.zip')
        with open(path, 'wb') as handle:
            handle.write(b'not a zip')
        with self.assertRaises(BackupVerifyError):
            verify_backup_file(path)


class DriveApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        suffix = uuid4().hex[:6]
        self.admin = User.objects.create_user(
            username=f'drv_admin_{suffix}', email=f'drv_admin_{suffix}@t.com', password='x', role='admin',
        )
        self.manager = User.objects.create_user(
            username=f'drv_mgr_{suffix}', email=f'drv_mgr_{suffix}@t.com', password='x', role='manager',
        )

    def test_settings_follow_backup_permission(self):
        # Theo ma trận vai trò: không có quyền Backup → chặn; manager mặc định có quyền → xem được
        hr = User.objects.create_user(
            username=f'drv_hr_{self.admin.id}', email=f'drv_hr_{self.admin.id}@t.com', password='x', role='hr',
        )
        self.client.force_authenticate(hr)
        self.assertEqual(self.client.get('/api/backup-drive/').status_code, 403)
        self.client.force_authenticate(self.manager)
        self.assertEqual(self.client.get('/api/backup-drive/').status_code, 200)
        self.client.force_authenticate(self.admin)
        res = self.client.get('/api/backup-drive/')
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data['credentials_set'])

    def test_invalid_key_is_rejected(self):
        self.client.force_authenticate(self.admin)
        res = self.client.put('/api/backup-drive/', {'credentials_json': '{"type": "user"}'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('service account', res.data['detail'])

    def test_upload_requires_configuration(self):
        backup = Backup.objects.create(filename='backup_x.zip', status='completed')
        self.client.force_authenticate(self.admin)
        res = self.client.post(f'/api/backup-drive/upload/{backup.id}/')
        self.assertEqual(res.status_code, 400)
