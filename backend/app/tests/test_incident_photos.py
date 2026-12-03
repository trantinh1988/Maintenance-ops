"""Ảnh Sự cố bước Ghi nhận = WorkPhoto giai đoạn Trước, chung với Bảng công việc (services/incident_photos.py)."""
import io
import shutil
import tempfile
from datetime import timedelta
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from app.models import Building, Incident, Organization, SystemType, User, WorkPhoto


def _upload(color=(20, 90, 160)):
    buffer = io.BytesIO()
    Image.new('RGB', (16, 16), color).save(buffer, format='JPEG')
    return SimpleUploadedFile('a.jpg', buffer.getvalue(), content_type='image/jpeg')


class IncidentPhotoTests(TransactionTestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media)
        self.override.enable()
        suffix = uuid4().hex[:8]

        def make(name, perms):
            return User.objects.create_user(
                username=f'ip_{name}_{suffix}', email=f'ip_{name}_{suffix}@test.com', password='test',
                full_name=name, role=f'ip_role_{name}_{suffix}', permissions=perms,
            )

        self.receiver = make('receiver', {'incidents': {'view': True, 'create': True}, 'tasks': {'view': True}})
        self.editor = make('editor', {'incidents': {'view': True, 'edit': True}, 'tasks': {'view': True}})
        self.viewer = make('viewer', {'incidents': {'view': True}})
        self.deleter = make('deleter', {
            'incidents': {'view': True, 'edit': True}, 'tasks': {'view': True, 'view_all': True, 'delete': True},
        })
        org = Organization.objects.create(name='Org IP', code=f'ORG-IP-{suffix}')
        building = Building.objects.create(
            organization=org, name=f'Siêu thị {suffix}', code=f'B-{suffix}', building_type='building',
        )
        system = SystemType.objects.create(code=f'CAM-{suffix}', name='Camera')
        self.incident = Incident.objects.create(building=building, system_type=system, title=f'SC-{suffix}')
        self.client = APIClient()

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def _post(self, user, **extra):
        self.client.force_authenticate(user)
        return self.client.post(
            f'/api/incidents/{self.incident.id}/photos/', {'file': _upload(), **extra}, format='multipart',
        )

    def test_receiver_with_create_only_uploads_before_photo_seen_on_task_board(self):
        res = self._post(self.receiver)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data['group'], 'before')
        photo = WorkPhoto.objects.get(pk=res.data['id'])
        self.assertEqual((photo.source_type, photo.source_id, photo.phase), ('incident', self.incident.id, 'before'))
        # Bảng công việc đọc theo cùng khóa nguồn (người xem tất cả việc)
        self.client.force_authenticate(self.deleter)
        board = self.client.get('/api/staff-tasks/photos/', {'source_type': 'incident', 'source_id': self.incident.id})
        self.assertEqual(board.status_code, 200, board.content)
        self.assertEqual([(p['id'], p['phase']) for p in board.data], [(photo.id, 'before')])
        self.client.force_authenticate(self.receiver)
        listed = self.client.get(f'/api/incidents/{self.incident.id}/photos/')
        self.assertEqual([p['id'] for p in listed.data], [photo.id])
        thumb = self.client.get(f'/api/incidents/{self.incident.id}/photos/{photo.id}/file/?variant=thumb')
        self.assertEqual(thumb.status_code, 200)

    def test_view_only_cannot_upload_or_delete(self):
        self.assertEqual(self._post(self.viewer).status_code, 403)
        photo_id = self._post(self.editor).data['id']
        self.client.force_authenticate(self.viewer)
        self.assertEqual(self.client.delete(f'/api/incidents/{self.incident.id}/photos/{photo_id}/').status_code, 403)

    def test_invalid_phase_rejected(self):
        self.assertEqual(self._post(self.editor, phase='ot_start').status_code, 400)

    def test_delete_uploader_24h_then_only_delete_permission(self):
        photo_id = self._post(self.receiver).data['id']
        self.client.force_authenticate(self.editor)
        self.assertEqual(self.client.delete(f'/api/incidents/{self.incident.id}/photos/{photo_id}/').status_code, 403)
        WorkPhoto.objects.filter(pk=photo_id).update(created_at=timezone.now() - timedelta(hours=25))
        self.client.force_authenticate(self.receiver)
        self.assertEqual(self.client.delete(f'/api/incidents/{self.incident.id}/photos/{photo_id}/').status_code, 403)
        self.client.force_authenticate(self.deleter)
        self.assertEqual(self.client.delete(f'/api/incidents/{self.incident.id}/photos/{photo_id}/').status_code, 204)
        self.assertIsNotNone(WorkPhoto.objects.get(pk=photo_id).deleted_at)
