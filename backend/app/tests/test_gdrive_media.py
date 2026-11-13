"""Sao lưu ảnh / file (media) lên Google Drive — services/gdrive_media (không gọi Google thật)."""
import os
import shutil
import tempfile
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import BackupDriveSettings, MediaDriveFile, MediaDriveState, User
from app.services import gdrive_media
from app.services.gdrive_backup import DriveError
from app.services.system_alerts import _media_problems


def _write(root, rel, data=b'x'):
    path = os.path.join(root, *rel.split('/'))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as handle:
        handle.write(data)
    return path


class _MediaBase(TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='media_drive_')
        self.addCleanup(shutil.rmtree, self.root, True)
        override = override_settings(MEDIA_ROOT=self.root)
        override.enable()
        self.addCleanup(override.disable)
        row = BackupDriveSettings.objects.create(pk=1, is_active=True, folder_id='BACKUP')
        self.row = row
        MediaDriveState.objects.create(pk=1, is_active=True)
        self.uploads = []
        self.trashed = []
        counter = {'n': 0}

        def fake_upload(row, path, name, **kwargs):
            counter['n'] += 1
            self.uploads.append((name, kwargs.get('parent'), kwargs.get('mime')))
            return f'D{counter["n"]}'

        patches = [
            patch('app.services.gdrive_backup.is_configured', return_value=True),
            patch('app.services.gdrive_backup._session', return_value='tok'),
            patch('app.services.gdrive_backup.upload_file', side_effect=fake_upload),
            patch('app.services.gdrive_backup.trash_file', side_effect=lambda row, fid: self.trashed.append(fid)),
            patch('app.services.gdrive_media._call', return_value={'files': [{'id': 'MEDIA'}]}),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)


class PathRulesTests(TestCase):
    def test_clean_rel_path(self):
        ok = gdrive_media.clean_rel_path
        self.assertEqual(ok('work_photos/2026/a.jpg'), 'work_photos/2026/a.jpg')
        for bad in ('../etc/passwd', 'work_photos/../../x', '/abs/x.jpg', 'C:/x.jpg', 'a\\b.jpg',
                    'backups/backup_1.zip', 'work_photos/.hidden', 'work_photos/x.jpg.part', '', None):
            self.assertIsNone(ok(bad), bad)

    def test_scan_skips_backups_hidden_and_partial(self):
        root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, root, True)
        _write(root, 'work_photos/a.jpg')
        _write(root, 'resource_files/b.pdf', b'pdf')
        _write(root, 'backups/backup_1.zip')
        _write(root, '.cache/x')
        _write(root, 'work_photos/c.jpg.part')
        self.assertEqual(sorted(gdrive_media.scan(root)), ['resource_files/b.pdf', 'work_photos/a.jpg'])


class SyncTests(_MediaBase):
    def test_skips_when_off(self):
        MediaDriveState.objects.filter(pk=1).update(is_active=False)
        self.assertEqual(gdrive_media.sync_media()['skipped'], 'inactive')
        MediaDriveState.objects.filter(pk=1).update(is_active=True)
        BackupDriveSettings.objects.filter(pk=1).update(is_active=False)
        self.assertEqual(gdrive_media.sync_media()['skipped'], 'drive_off')
        self.assertEqual(self.uploads, [])

    def test_uploads_new_then_only_changed_and_tracks_deleted(self):
        _write(self.root, 'work_photos/a.jpg')
        b = _write(self.root, 'incidents/b.png')
        result = gdrive_media.sync_media()
        self.assertEqual(result['uploaded'], 2)
        self.assertEqual({u[1] for u in self.uploads}, {'MEDIA'})
        self.assertIn(('incidents/b.png', 'MEDIA', 'image/png'), self.uploads)
        self.assertEqual(MediaDriveState.objects.get(pk=1).folder_id, 'MEDIA')

        self.uploads.clear()
        self.assertEqual(gdrive_media.sync_media()['uploaded'], 0)
        self.assertEqual(self.uploads, [])

        # Đổi nội dung → đẩy lại, bản cũ vào thùng rác
        old_id = MediaDriveFile.objects.get(path='incidents/b.png').drive_file_id
        with open(b, 'wb') as handle:
            handle.write(b'changed content')
        self.assertEqual(gdrive_media.sync_media()['uploaded'], 1)
        self.assertEqual(self.trashed, [old_id])

        # Xóa khỏi máy chủ → giữ trên Drive, quá 30 ngày mới dọn
        os.remove(b)
        gdrive_media.sync_media()
        record = MediaDriveFile.objects.get(path='incidents/b.png')
        self.assertIsNotNone(record.missing_since)
        self.trashed.clear()
        gdrive_media.sync_media(now=timezone.now() + timedelta(days=31))
        self.assertEqual(self.trashed, [record.drive_file_id])
        self.assertFalse(MediaDriveFile.objects.filter(path='incidents/b.png').exists())

    def test_time_budget_spreads_work_over_runs(self):
        for i in range(3):
            _write(self.root, f'work_photos/{i}.jpg')
        ticks = iter([0, 100, 100, 100, 100, 100])
        result = gdrive_media.sync_media(budget=40, clock=lambda: next(ticks))
        self.assertEqual(result['uploaded'], 1)
        self.assertEqual(result['pending'], 2)
        self.assertEqual(gdrive_media.sync_media()['uploaded'], 2)

    def test_failed_file_retries_later_and_alerts(self):
        _write(self.root, 'work_photos/a.jpg')
        with patch('app.services.gdrive_backup.upload_file', side_effect=DriveError('Hết dung lượng')):
            result = gdrive_media.sync_media()
            self.assertEqual(result['failed'], 1)
            self.assertEqual(gdrive_media.sync_media()['failed'], 0)  # chưa tới giờ thử lại
            later = timezone.now()
            for step in (1, 2):
                later += timedelta(minutes=31)
                gdrive_media.sync_media(now=later)
        record = MediaDriveFile.objects.get(path='work_photos/a.jpg')
        self.assertEqual(record.attempts, 3)
        problems = _media_problems()
        self.assertEqual([p['key'] for p in problems], ['media_upload_failed'])
        self.assertEqual(gdrive_media.sync_media(now=later + timedelta(minutes=31))['uploaded'], 1)
        self.assertEqual(_media_problems(), [])


class RestoreTests(_MediaBase):
    def test_restore_only_missing_and_safe_names(self):
        _write(self.root, 'work_photos/have.jpg')
        listing = [
            {'id': '1', 'name': 'work_photos/have.jpg'},
            {'id': '2', 'name': 'work_photos/lost.jpg'},
            {'id': '3', 'name': '../../evil.sh'},
            {'id': '4', 'name': 'backups/backup_x.zip'},
        ]

        def fake_download(token, file_id, target):
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, 'wb') as handle:
                handle.write(file_id.encode())

        with patch('app.services.gdrive_media._list_drive_files', return_value=iter(listing)):
            dry = gdrive_media.restore_missing(apply=False)
        self.assertEqual((dry['on_drive'], dry['missing'], dry['restored'], dry['skipped']), (2, 1, 0, 2))
        self.assertFalse(os.path.exists(os.path.join(self.root, 'work_photos', 'lost.jpg')))

        with patch('app.services.gdrive_media._list_drive_files', return_value=iter(listing)), \
                patch('app.services.gdrive_media._download', side_effect=fake_download):
            done = gdrive_media.restore_missing(apply=True)
        self.assertEqual(done['restored'], 1)
        self.assertTrue(os.path.exists(os.path.join(self.root, 'work_photos', 'lost.jpg')))
        self.assertFalse(os.path.exists(os.path.join(os.path.dirname(self.root), 'evil.sh')))


class ApiTests(_MediaBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        admin = User.objects.create_user(
            username='media_admin', email='media_admin@test.com', password='x',
            full_name='Media Admin', role=UserRole.ADMIN,
        )
        self.client.force_authenticate(admin)

    def test_get_and_toggle(self):
        res = self.client.get('/api/backup-drive/media/')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['available'])
        res = self.client.put('/api/backup-drive/media/', {'is_active': False}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data['is_active'])
        BackupDriveSettings.objects.filter(pk=1).update(is_active=False)
        res = self.client.put('/api/backup-drive/media/', {'is_active': True}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_technician_forbidden(self):
        tech = User.objects.create_user(
            username='media_tech', email='media_tech@test.com', password='x',
            full_name='Media Tech', role=UserRole.TECHNICIAN,
        )
        self.client.force_authenticate(tech)
        self.assertEqual(self.client.get('/api/backup-drive/media/').status_code, 403)
