"""F3: phiếu Sửa chữa chọn thiết bị từ danh mục; thiết bị quan trọng gợi ý serial (services/critical_equipment.py)."""
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Building, Equipment, Organization, Repair, SystemType, User
from app.services.critical_equipment import is_critical


class CriticalKeywordTests(SimpleTestCase):
    def test_keywords(self):
        for name in ('Đầu ghi hình 16 kênh', 'NVR Hikvision', 'Tủ trung tâm báo cháy 8 kênh',
                     'Motor cổng trượt', 'Mô-tơ cổng', 'Barrier tự động', 'Ba-ri-e'):
            self.assertTrue(is_critical(name), name)
        for name in ('Camera dome', 'Đầu báo khói', 'Nút nhấn khẩn', '', None):
            self.assertFalse(is_critical(name), name)


class RepairCatalogEquipmentTests(TestCase):
    def setUp(self):
        org = Organization.objects.create(name='Org CE', code='ORGCE')
        self.building = Building.objects.create(organization=org, name='Kho CE', code='CE-B1', building_type='building')
        system = SystemType.objects.create(code='ce-cam', name='Camera CE')
        self.eq = Equipment.objects.create(
            building=self.building, system_type=system, name='Đầu ghi NVR 16 kênh',
            model='DS-7616NI', serial_number='SN-123', quantity=1,
        )
        admin = User.objects.create_user(username='ce_admin', email='ce@test.com', password='x123456!A',
                                         full_name='Admin', role=UserRole.ADMIN)
        self.client = APIClient()
        self.client.force_authenticate(admin)

    def _post(self, **extra):
        payload = {
            'description': 'Mất hình', 'building_name': 'Kho CE', 'equipment_name': '',
            'receive_date': timezone.now().isoformat(), 'status': 'received', **extra,
        }
        return self.client.post('/api/repairs/', payload, format='json')

    def test_catalog_fills_blank_fields(self):
        res = self._post(equipment=self.eq.id, equipment_name='Đầu ghi')
        self.assertEqual(res.status_code, 201, res.data)
        repair = Repair.objects.get(pk=res.data['id'])
        self.assertEqual(repair.equipment_id, self.eq.id)
        self.assertEqual(repair.equipment_name, 'Đầu ghi')  # chữ người dùng nhập giữ nguyên
        self.assertEqual((repair.model, repair.serial_number), ('DS-7616NI', 'SN-123'))
        # Lịch sử sửa chữa gắn với thiết bị
        self.assertEqual(list(self.eq.repairs.values_list('id', flat=True)), [repair.id])

    def test_without_catalog_unchanged(self):
        res = self._post(equipment_name='Barrier cổng')
        self.assertEqual(res.status_code, 201, res.data)
        repair = Repair.objects.get(pk=res.data['id'])
        self.assertIsNone(repair.equipment_id)
        self.assertFalse(repair.serial_number)
