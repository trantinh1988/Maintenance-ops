"""Ảnh thiết bị công trình (services/equipment_photos.py): tối đa 5 ảnh, nhãn, quyền, ảnh đại diện, dọn file."""
import io
import os
import shutil
import tempfile
from datetime import timedelta
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from app.models import Building, Equipment, EquipmentPhoto, Incident, Organization, SystemType, User


def _upload(color=(20, 90, 160)):
    buffer = io.BytesIO()
    Image.new('RGB', (16, 16), color).save(buffer, format='JPEG')
    return SimpleUploadedFile('a.jpg', buffer.getvalue(), content_type='image/jpeg')


class EquipmentPhotoTests(TransactionTestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media)
        self.override.enable()
        suffix = uuid4().hex[:8]

        def make(name, perms):
            return User.objects.create_user(
                username=f'eqp_{name}_{suffix}', email=f'eqp_{name}_{suffix}@test.com', password='test',
                full_name=name, role=f'eqp_role_{name}_{suffix}', permissions=perms,
            )

        self.editor = make('editor', {'equipment': {'view': True, 'edit': True}})
        self.other_editor = make('other', {'equipment': {'view': True, 'edit': True}})
        self.viewer = make('viewer', {'equipment': {'view': True}})
        self.deleter = make('deleter', {'equipment': {'view': True, 'edit': True, 'delete': True}})
        self.tasker = make('tasker', {'tasks': {'view': True, 'view_all': True}})
        org = Organization.objects.create(name='Org EQP', code=f'ORG-EQP-{suffix}')
        self.building = Building.objects.create(
            organization=org, name=f'Siêu thị {suffix}', code=f'B-{suffix}', building_type='building',
        )
        self.system = SystemType.objects.create(code=f'CAM-{suffix}', name='Camera')
        self.equipment = Equipment.objects.create(building=self.building, system_type=self.system, name='Đầu ghi')
        self.client = APIClient()

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def _post(self, user, color=(20, 90, 160), **extra):
        self.client.force_authenticate(user)
        return self.client.post(
            f'/api/equipment/{self.equipment.id}/photos/', {'file': _upload(color), **extra}, format='multipart',
        )

    def test_upload_list_file_and_cover(self):
        first = self._post(self.editor, kind='label')
        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual((first.data['kind'], first.data['group']), ('label', 'label'))
        overview = self._post(self.editor, color=(200, 10, 10), phase='overview')
        self.assertEqual(overview.status_code, 201, overview.content)

        self.client.force_authenticate(self.viewer)
        listed = self.client.get(f'/api/equipment/{self.equipment.id}/photos/')
        self.assertEqual([p['id'] for p in listed.data], [first.data['id'], overview.data['id']])
        thumb = self.client.get(f'/api/equipment/{self.equipment.id}/photos/{first.data["id"]}/file/?variant=thumb')
        self.assertEqual(thumb.status_code, 200)
        # Danh sách: số ảnh + ảnh đại diện = ảnh Tổng thể đầu tiên
        rows = self.client.get('/api/equipment/', {'building': self.building.id}).data
        rows = rows.get('results', rows)
        row = next(r for r in rows if r['id'] == self.equipment.id)
        self.assertEqual((row['photo_count'], row['cover_photo_id']), (2, overview.data['id']))

    def test_max_five_photos_and_duplicate_returns_same(self):
        for i in range(5):
            self.assertEqual(self._post(self.editor, color=(i * 40, 10, 10)).status_code, 201)
        again = self._post(self.editor, color=(0, 10, 10))  # trùng ảnh đầu → trả ảnh cũ, không báo vượt
        self.assertEqual(again.status_code, 201)
        sixth = self._post(self.editor, color=(250, 250, 250))
        self.assertEqual(sixth.status_code, 400)
        self.assertIn('tối đa 5', sixth.data['detail'])
        self.assertEqual(EquipmentPhoto.objects.filter(equipment=self.equipment).count(), 5)

    def test_view_only_cannot_upload_change_or_delete(self):
        self.assertEqual(self._post(self.viewer).status_code, 403)
        photo_id = self._post(self.editor).data['id']
        self.client.force_authenticate(self.viewer)
        url = f'/api/equipment/{self.equipment.id}/photos/{photo_id}/'
        self.assertEqual(self.client.patch(url, {'kind': 'label'}, format='json').status_code, 403)
        self.assertEqual(self.client.delete(url).status_code, 403)

    def test_change_kind(self):
        photo_id = self._post(self.editor).data['id']
        url = f'/api/equipment/{self.equipment.id}/photos/{photo_id}/'
        res = self.client.patch(url, {'kind': 'location'}, format='json')
        self.assertEqual((res.status_code, res.data['kind']), (200, 'location'))
        self.assertEqual(self.client.patch(url, {'kind': 'ot_start'}, format='json').status_code, 400)

    def test_delete_uploader_24h_then_only_delete_permission(self):
        photo_id = self._post(self.editor).data['id']
        url = f'/api/equipment/{self.equipment.id}/photos/{photo_id}/'
        self.client.force_authenticate(self.other_editor)
        self.assertEqual(self.client.delete(url).status_code, 403)
        EquipmentPhoto.objects.filter(pk=photo_id).update(created_at=timezone.now() - timedelta(hours=25))
        self.client.force_authenticate(self.editor)
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.client.force_authenticate(self.deleter)
        self.assertEqual(self.client.delete(url).status_code, 204)

    def test_deleting_equipment_removes_files(self):
        photo = EquipmentPhoto.objects.get(pk=self._post(self.editor).data['id'])
        paths = [photo.file.path, photo.thumb.path]
        self.assertTrue(all(os.path.isfile(p) for p in paths))
        self.equipment.delete()
        self.assertFalse(EquipmentPhoto.objects.filter(pk=photo.pk).exists())
        self.assertFalse(any(os.path.isfile(p) for p in paths))

    def test_task_context_lists_equipment_photos(self):
        photo_id = self._post(self.editor, kind='label').data['id']
        incident = Incident.objects.create(building=self.building, system_type=self.system, title='SC-EQP')
        self.client.force_authenticate(self.tasker)
        res = self.client.get('/api/staff-tasks/context/', {
            'source_type': 'incident', 'source_id': incident.id, 'part': 'equipment',
        })
        self.assertEqual(res.status_code, 200, res.content)
        item = next(i for i in res.data['items'] if i['id'] == self.equipment.id)
        self.assertEqual([(p['id'], p['kind']) for p in item['photos']], [(photo_id, 'label')])
