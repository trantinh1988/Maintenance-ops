"""Sửa chữa: thực thu lệch dự kiến > 20 % phải ghi lý do (lộ trình E6, services/repair_cost_note.py)."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Repair, RepairCostNote, User
from app.services import repair_cost_note as rcn


class RepairCostNoteTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='rcn_admin', email='rcn@test.com', password='x123456!A',
                                              full_name='Admin', role=UserRole.ADMIN)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def post(self, **extra):
        payload = {
            'description': 'Hư nguồn', 'equipment_name': 'Đầu ghi', 'building_name': 'Kho A',
            'receive_date': timezone.now().isoformat(), 'status': 'received', **extra,
        }
        return self.client.post('/api/repairs/', payload, format='json')

    def test_rule(self):
        self.assertTrue(rcn.needs_reason(True, 500000, 3200000))
        self.assertFalse(rcn.needs_reason(True, 1000000, 1100000))
        self.assertFalse(rcn.needs_reason(False, 500000, 3200000))  # không thu phí
        self.assertFalse(rcn.needs_reason(True, None, 3200000))
        self.assertFalse(rcn.needs_reason(True, 0, 3200000))

    def test_big_gap_without_reason_is_rejected(self):
        res = self.post(is_chargeable=True, estimated_cost='500000', actual_cost='3200000')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('cost_diff_reason', res.data)
        self.assertFalse(Repair.objects.filter(building_name='Kho A').exists())

    def test_big_gap_with_reason_saves_note(self):
        res = self.post(is_chargeable=True, estimated_cost='500000', actual_cost='3200000',
                        cost_diff_reason='Thay thêm bo nguồn, khách đồng ý báo giá mới')
        self.assertEqual(res.status_code, 201, res.data)
        note = RepairCostNote.objects.get(repair_id=res.data['id'])
        self.assertIn('bo nguồn', note.reason)
        self.assertEqual(note.created_by_id, self.admin.id)
        detail = self.client.get(f'/api/repairs/{res.data["id"]}/').data
        self.assertIn('bo nguồn', detail['cost_diff_reason'])
        self.assertEqual(detail['cost_diff_threshold'], 20)
        rows = self.client.get('/api/repairs/', {'page_size': 50}).data
        rows = rows['results'] if isinstance(rows, dict) else rows
        row = next(r for r in rows if r['id'] == res.data['id'])
        self.assertIn('bo nguồn', row['cost_diff_reason'])

    def test_small_gap_needs_no_reason(self):
        res = self.post(is_chargeable=True, estimated_cost='1000000', actual_cost='1100000')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertFalse(RepairCostNote.objects.filter(repair_id=res.data['id']).exists())

    def test_old_record_saves_when_prices_unchanged(self):
        repair = Repair.objects.create(
            building_name='Kho cũ', description='Cũ', status='completed', receive_date=timezone.now(),
            is_chargeable=True, estimated_cost=800000, actual_cost=2700000,
        )
        res = self.client.patch(f'/api/repairs/{repair.id}/', {'description': 'Cũ (sửa mô tả)'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        # Gửi lại đúng giá cũ cũng không bị chặn
        res = self.client.patch(f'/api/repairs/{repair.id}/',
                                {'estimated_cost': '800000', 'actual_cost': '2700000'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        # Đổi giá mà vẫn lệch → phải có lý do
        res = self.client.patch(f'/api/repairs/{repair.id}/', {'actual_cost': '2900000'}, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        res = self.client.patch(f'/api/repairs/{repair.id}/',
                                {'actual_cost': '2900000', 'cost_diff_reason': 'Thay ổ cứng'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        # Đã có lý do → đổi giá tiếp không phải ghi lại
        res = self.client.patch(f'/api/repairs/{repair.id}/', {'actual_cost': '3000000'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
