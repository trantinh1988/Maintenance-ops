import shutil
import tempfile
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APIClient

from app.models import Building, BuildingSystemType, Organization, ResourceBrand, ResourceFile, SystemType, User


def _pdf(name='tai-lieu.pdf'):
    return SimpleUploadedFile(name, b'%PDF-1.4 test', content_type='application/pdf')


class ResourceFileReclassifyTests(TransactionTestCase):
    """Sửa tài liệu: đổi được hệ thống / hãng / công trình nhưng vẫn theo đúng luật lúc tải lên."""

    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media)
        self.override.enable()
        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org {suffix}', code=f'ORG-{suffix}')
        self.building = Building.objects.create(
            organization=org, name=f'Tòa A {suffix}', code=f'A-{suffix}', building_type='building',
        )
        self.camera = SystemType.objects.create(code=f'CAM-{suffix}', name='Camera')
        self.fire = SystemType.objects.create(code=f'PCCC-{suffix}', name='PCCC')
        self.access = SystemType.objects.create(code=f'ACS-{suffix}', name='Kiểm soát ra vào')
        BuildingSystemType.objects.create(building=self.building, system_type=self.camera, is_active=True)
        BuildingSystemType.objects.create(building=self.building, system_type=self.fire, is_active=True)
        self.hik = ResourceBrand.objects.create(system_type=self.camera, name='Hikvision')
        self.hochiki = ResourceBrand.objects.create(system_type=self.fire, name='Hochiki')
        user = User.objects.create_user(
            username=f'res_{suffix}', email=f'res_{suffix}@test.com', password='test',
            full_name='Res Admin', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=user)

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def _upload(self, **fields):
        response = self.client.post('/api/resource-files/', {**fields, 'file': _pdf()}, format='multipart')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data['id']

    def test_site_document_change_system_keeps_building(self):
        doc_id = self._upload(category='technical', site_name=self.building.name, system_type=self.camera.id)
        moved = self.client.patch(f'/api/resource-files/{doc_id}/', {'system_type': self.fire.id}, format='json')
        self.assertEqual(moved.status_code, 200, moved.data)
        doc = ResourceFile.objects.get(pk=doc_id)
        self.assertEqual(doc.system_type_id, self.fire.id)
        self.assertEqual(doc.building_id, self.building.id)

        unlinked = self.client.patch(f'/api/resource-files/{doc_id}/', {'system_type': self.access.id}, format='json')
        self.assertEqual(unlinked.status_code, 400)
        self.assertIn('system_type', unlinked.data)

    def test_brand_document_change_brand_must_match_system(self):
        doc_id = self._upload(category='operation', system_type=self.camera.id, brand=self.hik.id)
        wrong = self.client.patch(f'/api/resource-files/{doc_id}/', {'brand': self.hochiki.id}, format='json')
        self.assertEqual(wrong.status_code, 400)
        moved = self.client.patch(
            f'/api/resource-files/{doc_id}/',
            {'system_type': self.fire.id, 'brand': self.hochiki.id},
            format='json',
        )
        self.assertEqual(moved.status_code, 200, moved.data)
        self.assertEqual(moved.data['brand_name'], 'Hochiki')

    def test_category_and_blank_name_unchanged(self):
        doc_id = self._upload(category='operation', system_type=self.camera.id, brand=self.hik.id, name='HDSD NVR')
        response = self.client.patch(
            f'/api/resource-files/{doc_id}/', {'category': 'technical', 'name': '  '}, format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)
        doc = ResourceFile.objects.get(pk=doc_id)
        self.assertEqual(doc.category, 'operation')
        self.assertEqual(doc.name, 'HDSD NVR')
