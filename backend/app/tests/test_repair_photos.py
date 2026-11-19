"""Ảnh phiếu Sửa chữa = WorkPhoto chung với Bảng công việc (services/repair_photos.py)."""
import io
import shutil
import tempfile
from datetime import timedelta
from uuid import uuid4

from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from app.models import ActivityLog, Repair, User, WorkPhoto


def _jpeg(color=(20, 90, 160)):
    buffer = io.BytesIO()
    Image.new('RGB', (16, 16), color).save(buffer, format='JPEG')
    return buffer.getvalue()


def _upload(color=(20, 90, 160)):
    return SimpleUploadedFile('a.jpg', _jpeg(color), content_type='image/jpeg')


class RepairPhotoTests(TransactionTestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media)
        self.override.enable()
        suffix = uuid4().hex[:8]
        edit = {'repairs': {'view': True, 'create': True, 'edit': True}, 'tasks': {'view': True}}

        def make(name, perms):
            return User.objects.create_user(
                username=f'rp_{name}_{suffix}', email=f'rp_{name}_{suffix}@test.com', password='test',
                full_name=name, role=f'rp_role_{name}_{suffix}', permissions=perms,
            )

        self.creator = make('creator', edit)
        self.other = make('other', edit)
        self.admin_like = make('deleter', {**edit, 'tasks': {'view': True, 'view_all': True, 'delete': True}})
        self.repair = Repair.objects.create(
            equipment_name='Cửa tự động', description='Ktra cửa', created_by=self.creator,
            status='received', receive_date=timezone.now(),
        )
        self.client = APIClient()

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def _post(self, user, phase='before', color=(20, 90, 160)):
        self.client.force_authenticate(user)
        return self.client.post(
            f'/api/repairs/{self.repair.id}/photos/', {'phase': phase, 'file': _upload(color)}, format='multipart',
        )

    def test_upload_without_open_task_and_visible_as_work_photo(self):
        res = self._post(self.creator, 'before')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data['group'], 'before')
        photo = WorkPhoto.objects.get(pk=res.data['id'])
        self.assertEqual((photo.source_type, photo.source_id), ('repair', self.repair.id))
        listed = self.client.get(f'/api/repairs/{self.repair.id}/photos/')
        self.assertEqual([p['id'] for p in listed.data], [photo.id])

    def test_board_photo_shows_on_repair(self):
        photo = WorkPhoto(
            source_type='repair', source_id=self.repair.id, work_date=timezone.localdate(),
            phase=WorkPhoto.PHASE_COMPLETE, uploaded_by=self.other, checksum='x' * 10,
        )
        photo.file.save('t.jpg', ContentFile(_jpeg()), save=False)
        photo.save()
        self.client.force_authenticate(self.creator)
        listed = self.client.get(f'/api/repairs/{self.repair.id}/photos/')
        self.assertEqual(listed.data[0]['group'], 'after')

    def test_uploader_deletes_within_24h_others_cannot(self):
        photo_id = self._post(self.other, 'during').data['id']
        self.client.force_authenticate(self.other)
        # người tạo phiếu cũng được (24 giờ); người thứ ba không
        third = User.objects.create_user(
            username=f'rp_third_{uuid4().hex[:6]}', email=f'rp3_{uuid4().hex[:6]}@t.com', password='t',
            role=f'rp_third_{uuid4().hex[:6]}', permissions={'repairs': {'view': True, 'edit': True}},
        )
        self.client.force_authenticate(third)
        self.assertEqual(self.client.delete(f'/api/repairs/{self.repair.id}/photos/{photo_id}/').status_code, 403)
        self.client.force_authenticate(self.creator)
        self.assertEqual(self.client.delete(f'/api/repairs/{self.repair.id}/photos/{photo_id}/').status_code, 204)

    def test_after_24h_only_delete_permission(self):
        photo_id = self._post(self.other, 'after').data['id']
        WorkPhoto.objects.filter(pk=photo_id).update(created_at=timezone.now() - timedelta(hours=25))
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.delete(f'/api/repairs/{self.repair.id}/photos/{photo_id}/').status_code, 403)
        self.client.force_authenticate(self.admin_like)
        self.assertEqual(self.client.delete(f'/api/repairs/{self.repair.id}/photos/{photo_id}/').status_code, 204)

    def test_view_only_cannot_upload(self):
        viewer = User.objects.create_user(
            username=f'rp_view_{uuid4().hex[:6]}', email=f'rpv_{uuid4().hex[:6]}@t.com', password='t',
            role=f'rp_view_{uuid4().hex[:6]}', permissions={'repairs': {'view': True}},
        )
        self.assertEqual(self._post(viewer).status_code, 403)

    def test_migrate_legacy_columns(self):
        self.repair.before_image.save('old.jpg', ContentFile(_jpeg((200, 10, 10))), save=True)
        call_command('migrate_repair_photos', stdout=io.StringIO())  # chạy thử
        self.assertFalse(WorkPhoto.objects.filter(source_type='repair', source_id=self.repair.id).exists())
        self.client.force_authenticate(self.creator)
        legacy = self.client.get(f'/api/repairs/{self.repair.id}/photos/').data
        self.assertTrue(legacy[0]['legacy'])
        call_command('migrate_repair_photos', apply=True, stdout=io.StringIO())
        photo = WorkPhoto.objects.get(source_type='repair', source_id=self.repair.id)
        self.assertEqual(photo.phase, 'before')
        self.repair.refresh_from_db()
        self.assertFalse(self.repair.before_image)
        call_command('migrate_repair_photos', apply=True, stdout=io.StringIO())
        self.assertEqual(WorkPhoto.objects.filter(source_type='repair', source_id=self.repair.id).count(), 1)

    def test_returned_logged(self):
        Repair.objects.filter(pk=self.repair.pk).update(
            status='completed', repair_location='at_company', actual_return_date=timezone.now(),
        )
        self.client.force_authenticate(self.creator)
        res = self.client.patch(f'/api/repairs/{self.repair.id}/', {'status': 'returned'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(ActivityLog.objects.filter(object_id=str(self.repair.id), description__startswith='Đã trả').exists())
        info = self.client.get(f'/api/repairs/{self.repair.id}/returned-info/').data
        self.assertIsNotNone(info['returned_at'])

    def test_single_multipart_update_clears_nullable_fields(self):
        Repair.objects.filter(pk=self.repair.pk).update(
            expected_return_date=timezone.now() + timedelta(days=2), estimated_cost=100000, repair_location='at_site',
        )
        self.client.force_authenticate(self.creator)
        res = self.client.patch(f'/api/repairs/{self.repair.id}/', {
            'equipment': '', 'building_name': 'Coopmart', 'system_type_name': 'Cửa', 'equipment_name': 'Cửa tự động',
            'description': 'Ktra cửa', 'warranty_status': 'unknown', 'is_chargeable': 'false',
            'repair_location': '', 'estimated_cost': '', 'expected_return_date': '', 'phone': '', 'address': '',
            'receive_date': timezone.localtime().strftime('%Y-%m-%dT%H:%M:%S'),
            'leader': '', 'assigned_to_ids': '[]', 'days': '[]', 'technical_report': '', 'status': 'received',
        }, format='multipart')
        self.assertEqual(res.status_code, 200, res.content)
        self.repair.refresh_from_db()
        self.assertIsNone(self.repair.expected_return_date)
        self.assertIsNone(self.repair.estimated_cost)
        self.assertFalse(self.repair.repair_location)

    def test_photo_file_served(self):
        photo_id = self._post(self.creator, 'during').data['id']
        res = self.client.get(f'/api/repairs/{self.repair.id}/photos/{photo_id}/file/?variant=thumb')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res['Content-Type'], 'image/jpeg')
