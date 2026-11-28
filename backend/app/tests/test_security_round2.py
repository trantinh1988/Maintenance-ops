"""Sửa bảo mật đợt 2 (2026-11-28, BAO_CAO_KIEM_TRA_LAI_2026-11-28.md).

- N1: API Backup không cho sửa bản ghi; download / xóa chỉ với file .zip / .sql trong thư mục backup cho phép.
- N4: storage_path chỉ admin đặt, không trong thư mục ứng dụng / media công khai.
- N10: khôi phục media từ zip không ghi ra ngoài MEDIA_ROOT.
- N8: trường hồ sơ nhân sự riêng tư (CCCD, ngày sinh, hợp đồng…) chỉ trả cho người có quyền.
- #4: đồng bộ Bảng công việc một lượt một lúc; lệnh dọn việc trùng.
"""
import io
import os
import shutil
import tempfile
import zipfile
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.backup_views import _restore_media_from_zip
from app.models import Backup, ConstructionWork, StaffTask, User
from app.services.backup_paths import StoragePathError, check_storage_path, safe_backup_file
from app.tests.test_role_matrix_access import matrix, role_user

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'sec-round2'}}


class _TempMedia(TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='secr2_')
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.media = os.path.join(self.root, 'app', 'media')
        os.makedirs(os.path.join(self.media, 'backups'))
        override = override_settings(MEDIA_ROOT=self.media, BASE_DIR=os.path.join(self.root, 'app'))
        override.enable()
        self.addCleanup(override.disable)
        self.client = APIClient()


@override_settings(CACHES=LOCMEM)
class BackupApiTests(_TempMedia):
    def setUp(self):
        super().setUp()
        self.manager = role_user('manager', matrix(system_backup='VCED'))
        self.secret = os.path.join(self.root, 'secret.env')
        with open(self.secret, 'w', encoding='utf-8') as fh:
            fh.write('SECRET_KEY=abc')
        self.good = os.path.join(self.media, 'backups', 'backup_20261128_010000.zip')
        with open(self.good, 'wb') as fh:
            fh.write(b'PK')
        self.backup = Backup.objects.create(filename='backup_20261128_010000.zip', file_path=self.good, status='completed')
        self.client.force_authenticate(self.manager)

    def test_backup_record_cannot_be_edited_or_created_via_rest(self):
        res = self.client.patch(f'/api/backups/{self.backup.id}/', {'file_path': self.secret}, format='json')
        self.assertEqual(res.status_code, 405)
        res = self.client.put(f'/api/backups/{self.backup.id}/', {'file_path': self.secret}, format='json')
        self.assertEqual(res.status_code, 405)
        res = self.client.post('/api/backups/', {'file_path': self.secret, 'status': 'completed'}, format='json')
        self.assertEqual(res.status_code, 405)
        self.backup.refresh_from_db()
        self.assertEqual(self.backup.file_path, self.good)

    def test_download_and_delete_only_touch_backup_files(self):
        evil = Backup.objects.create(filename='x.zip', file_path=self.secret, status='completed')
        self.assertEqual(self.client.get(f'/api/backups/{evil.id}/download/').status_code, 404)
        self.client.delete(f'/api/backups/{evil.id}/')
        self.assertTrue(os.path.exists(self.secret), 'Không được xóa file ngoài thư mục backup')
        res = self.client.get(f'/api/backups/{self.backup.id}/download/')
        self.assertEqual(res.status_code, 200)

    def test_storage_path_rules(self):
        res = self.client.post('/api/backups/create_backup/', {'storage_path': '/tmp/x'}, format='json')
        self.assertEqual(res.status_code, 400, 'Người không phải admin không đặt được thư mục lưu')
        admin = User.objects.create_user(
            username=f'adm_{uuid4().hex[:6]}', email=f'a{uuid4().hex[:6]}@t.com', password='x', role='admin',
        )
        self.client.force_authenticate(admin)
        public = os.path.join(self.media, 'project_files')
        res = self.client.post('/api/backups/create_backup/', {'storage_path': public}, format='json')
        self.assertEqual(res.status_code, 400, 'Không lưu backup vào media công khai')
        res = self.client.post('/api/backup-schedules/', {
            'name': 'Lịch', 'frequency': 'daily', 'time': '02:00', 'storage_path': public,
        }, format='json')
        self.assertEqual(res.status_code, 400, res.content)

    def test_path_helpers(self):
        self.assertEqual(check_storage_path(''), '')
        with self.assertRaises(StoragePathError):
            check_storage_path(os.path.join(self.media, 'project_files'))
        with self.assertRaises(StoragePathError):
            check_storage_path('relative/dir')
        outside = os.path.join(self.root, 'offsite')
        self.assertEqual(check_storage_path(outside), os.path.realpath(outside))
        self.assertEqual(safe_backup_file(self.good), os.path.realpath(self.good))
        self.assertIsNone(safe_backup_file(self.secret))
        self.assertIsNone(safe_backup_file(os.path.join(self.media, 'backups', '..', '..', 'x.zip')))


class RestoreMediaZipTests(_TempMedia):
    def test_absolute_and_parent_paths_are_skipped(self):
        outside = os.path.join(self.root, 'pwned.py')
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w') as zf:
            zf.writestr('media/' + outside.replace(os.sep, '/'), 'x')   # media//tmp/... → đường dẫn tuyệt đối
            zf.writestr('media/../pwned2.py', 'x')
            zf.writestr('media/backups/backup_x.zip', 'x')
            zf.writestr('media/project_files/ok.pdf', '%PDF')
        with zipfile.ZipFile(io.BytesIO(buf.getvalue())) as zf:
            count = _restore_media_from_zip(zf)
        self.assertEqual(count, 1)
        self.assertFalse(os.path.exists(outside))
        self.assertTrue(os.path.isfile(os.path.join(self.media, 'project_files', 'ok.pdf')))
        self.assertFalse(os.path.exists(os.path.join(self.media, 'backups', 'backup_x.zip')))


class HrPrivateFieldsTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        suffix = uuid4().hex[:6]
        self.staff = User.objects.create_user(
            username=f'nv_{suffix}', email=f'nv_{suffix}@t.com', password='x', role='technician',
            employee_code=f'NV-{suffix}', id_card_number='079123456789', date_of_birth='1990-05-01',
            emergency_contact='Mẹ 0909', phone='0901234567',
        )
        self.keeper = role_user('warehouse_keeper', matrix(materials='V'))
        self.hr = role_user('hr', matrix(hr_employees='V'))

    def _row(self, actor, target):
        self.client.force_authenticate(actor)
        res = self.client.get(f'/api/users/{target.id}/')
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def test_hidden_from_people_without_hr_rights(self):
        row = self._row(self.keeper, self.staff)
        self.assertIsNone(row['id_card_number'])
        self.assertIsNone(row['date_of_birth'])
        self.assertIsNone(row['emergency_contact'])
        self.assertEqual(row['full_name'], self.staff.full_name)
        self.assertEqual(row['phone'], '0901234567', 'SĐT công việc vẫn hiện (liên hệ)')

    def test_visible_to_hr_and_self(self):
        self.assertEqual(self._row(self.hr, self.staff)['id_card_number'], '079123456789')
        self.assertEqual(self._row(self.staff, self.staff)['id_card_number'], '079123456789')


@override_settings(CACHES=LOCMEM)
class StaffTaskSyncLockTests(TestCase):
    def test_second_sync_skips_while_first_holds_lock(self):
        from app import staff_task_views

        cache.add(staff_task_views.SYNC_LOCK_KEY, 1, 60)
        try:
            with patch.object(staff_task_views, 'sync_open_sources') as sync:
                staff_task_views._sync_sources()
            sync.assert_not_called()
        finally:
            cache.delete(staff_task_views.SYNC_LOCK_KEY)
        with patch.object(staff_task_views, 'sync_open_sources') as sync:
            staff_task_views._sync_sources()
        sync.assert_called_once()
        self.assertIsNone(cache.get(staff_task_views.SYNC_LOCK_KEY), 'Khóa được trả sau khi đồng bộ')

    def test_dedupe_command_keeps_one_open_row(self):
        suffix = uuid4().hex[:6]
        worker = User.objects.create_user(
            username=f'w_{suffix}', email=f'w_{suffix}@t.com', password='x', role='technician',
            employee_code=f'NV-{suffix}',
        )
        now = timezone.now()
        work = ConstructionWork.objects.create(
            name=f'HM {suffix}', building_name='Nhà', status='in_progress', leader=worker,
            start_date=now - timedelta(days=1), end_date=now + timedelta(days=1),
        )
        common = dict(source_type='construction', source_id=work.id, assignee=worker, role='worker', title='HM')
        first = StaffTask.objects.create(status=StaffTask.STATUS_ASSIGNED, **common)
        started = StaffTask.objects.create(status=StaffTask.STATUS_IN_PROGRESS, **common)
        third = StaffTask.objects.create(status=StaffTask.STATUS_ASSIGNED, **common)

        call_command('dedupe_staff_tasks', stdout=io.StringIO())
        self.assertEqual(StaffTask.objects.filter(pk__in=[first.pk, started.pk, third.pk], status='cancelled').count(), 0,
                         'Chạy thử không ghi')
        call_command('dedupe_staff_tasks', '--apply', stdout=io.StringIO())
        open_rows = StaffTask.objects.filter(source_type='construction', source_id=work.id, assignee=worker,
                                             status__in=StaffTask.OPEN_STATUSES)
        self.assertEqual(list(open_rows.values_list('pk', flat=True)), [started.pk])
