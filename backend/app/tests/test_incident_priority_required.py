"""Ghi nhận sự cố phải chọn mức độ (chủ app chốt 2026-12-03, lộ trình E10).

Trước đó form chọn sẵn «Trung bình» → 20/20 sự cố gần nhất đều Trung bình, hạn xử lý theo INCIDENT_SLA_HOURS sai
thực tế. Chỉ API tạo bắt buộc; sửa sự cố cũ và các đường tạo tự động (ORM) giữ mặc định của model.
"""
from uuid import uuid4

from django.test import TestCase
from rest_framework.test import APIClient

from app.models import Building, Incident, Organization, SystemType, User


class IncidentPriorityRequiredTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'ipr_{suffix}', email=f'ipr_{suffix}@test.com', password='test',
            full_name='Người ghi nhận', role=f'ipr_role_{suffix}',
            permissions={'incidents': {'view': True, 'create': True, 'edit': True}},
        )
        org = Organization.objects.create(name='Org IPR', code=f'ORG-IPR-{suffix}')
        self.building = Building.objects.create(
            organization=org, name=f'Siêu thị {suffix}', code=f'B-{suffix}', building_type='building',
        )
        self.system = SystemType.objects.create(code=f'CAM-{suffix}', name='Camera')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _payload(self, **extra):
        return {
            'title': 'Mất hình camera',
            'building': self.building.id,
            'system_type': self.system.id,
            'error_description': '10 camera mất hình',
            'status': 'open',
            'is_chargeable': False,
            **extra,
        }

    def test_create_without_priority_is_refused(self):
        before = Incident.objects.count()
        res = self.client.post('/api/incidents/', self._payload(), format='json')
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn('priority', res.data)
        self.assertEqual(Incident.objects.count(), before)

    def test_create_with_blank_or_unknown_priority_is_refused(self):
        for value in ('', 'rat_cao'):
            res = self.client.post('/api/incidents/', self._payload(priority=value), format='json')
            self.assertEqual(res.status_code, 400, (value, res.content))
            self.assertIn('priority', res.data)

    def test_create_with_priority_is_saved(self):
        res = self.client.post('/api/incidents/', self._payload(priority='high'), format='json')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Incident.objects.get(pk=res.data['id']).priority, 'high')

    def test_update_old_incident_without_priority_still_works(self):
        incident = Incident.objects.create(
            building=self.building, system_type=self.system, title='Sự cố cũ', priority='medium',
        )
        res = self.client.patch(
            f'/api/incidents/{incident.id}/', {'error_description': 'Bổ sung mô tả'}, format='json',
        )
        self.assertEqual(res.status_code, 200, res.content)
        incident.refresh_from_db()
        self.assertEqual(incident.priority, 'medium')
        self.assertEqual(incident.error_description, 'Bổ sung mô tả')

    def test_orm_create_keeps_model_default(self):
        incident = Incident.objects.create(building=self.building, system_type=self.system, title='Tạo tự động')
        self.assertEqual(incident.priority, 'medium')
