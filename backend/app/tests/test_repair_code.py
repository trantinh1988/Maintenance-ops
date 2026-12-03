"""Mã phiếu Sửa chữa SC-<viết tắt công trình>-YY-STT (services/repair_code.py, 2026-12-03)."""
from datetime import datetime

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Repair, RepairCode, User
from app.services import customer_links as cl
from app.services import customers as cs
from app.services import repair_code as rc
from app.services.quick_search import quick_search as search


def _at(year, month=3, day=1):
    return timezone.make_aware(datetime(year, month, day, 9, 0))


class RepairCodeTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='rc_admin', email='rc@test.com', password='x123456!A',
                                              full_name='Admin', role=UserRole.ADMIN)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def create(self, **extra):
        payload = {
            'description': 'Hư màn hình\n\nKhách báo mất hình', 'equipment_name': 'Đầu ghi',
            'receive_date': timezone.now().isoformat(), 'status': 'received', **extra,
        }
        res = self.client.post('/api/repairs/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def make(self, building_name='', created=None, description='Ktra'):
        repair = Repair.objects.create(
            building_name=building_name, description=description, status='received',
            receive_date=created or timezone.now(),
        )
        if created:
            Repair.objects.filter(pk=repair.pk).update(created_at=created)
            repair.refresh_from_db()
        return repair

    # ---------------------------------------------------------------- cấp mã
    def test_api_create_assigns_code_by_site_name_and_year(self):
        yy = str(timezone.localtime().year)[-2:]
        first = self.create(building_name='Coopmart Cống Quỳnh')
        second = self.create(building_name='Co.opmart Cống Quỳnh')
        other = self.create(building_name='Coopmart Bà Rịa')
        self.assertEqual(first['code'], f'SC-COP_CQ-{yy}-001')
        self.assertEqual(second['code'], f'SC-COP_CQ-{yy}-002')  # cùng viết tắt → STT nối tiếp
        self.assertEqual(other['code'], f'SC-COP_BR-{yy}-001')
        detail = self.client.get(f'/api/repairs/{first["id"]}/').data
        self.assertEqual(detail['code'], first['code'])
        rows = self.client.get('/api/repairs/', {'page_size': 50}).data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertEqual({r['id']: r['code'] for r in rows}[other['id']], other['code'])

    def test_code_never_changes_when_site_renamed(self):
        data = self.create(building_name='Coopmart Cống Quỳnh')
        res = self.client.patch(f'/api/repairs/{data["id"]}/', {'building_name': 'Shell Thủ Đức'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['code'], data['code'])

    def test_walk_in_uses_customer_name_then_kl(self):
        person = cs.create_customer({'name': 'Anh Bình', 'kind': 'person'})
        repair = self.make('')
        cl.set_link('repair', repair.pk, person.pk)
        self.assertEqual(rc.abbrev_for(repair), 'AB')
        bare = self.make('')
        self.assertEqual(rc.abbrev_for(bare), 'KL')

    def test_sequence_per_year(self):
        a = self.make('Coopmart Cống Quỳnh', created=_at(2025))
        b = self.make('Coopmart Cống Quỳnh', created=_at(2026))
        RepairCode.objects.filter(repair_id__in=[a.pk, b.pk]).delete()
        self.assertEqual(rc.ensure_code(a.pk), 'SC-COP_CQ-25-001')
        self.assertEqual(rc.ensure_code(b.pk), 'SC-COP_CQ-26-001')
        self.assertEqual(rc.ensure_code(a.pk), 'SC-COP_CQ-25-001')  # gọi lại không cấp mã mới

    def test_signal_assigns_code_on_commit(self):
        with self.captureOnCommitCallbacks(execute=True):
            repair = self.make('Shell Thủ Đức')
        self.assertTrue(RepairCode.objects.filter(repair=repair).exists())

    # ---------------------------------------------------------------- phiếu cũ
    def test_legacy_code_kept_and_backfill_skips_it(self):
        old = self.make('Bạch Nguyễn', created=_at(2026, 1, 5), description='SC26-T1-6\n\nHư nguồn')
        plain = self.make('Tâm An', created=_at(2026, 1, 6), description='Ktra bộ 412')
        RepairCode.objects.filter(repair_id__in=[old.pk, plain.pk]).delete()
        self.assertEqual(rc.codes_for([old, plain]), {old.pk: 'SC26-T1-6'})
        call_command('assign_repair_codes')  # chạy thử: không ghi
        self.assertFalse(RepairCode.objects.filter(repair_id__in=[old.pk, plain.pk]).exists())
        call_command('assign_repair_codes', '--apply')
        self.assertFalse(RepairCode.objects.filter(repair=old).exists())
        self.assertEqual(RepairCode.objects.get(repair=plain).code, 'SC-TA-26-001')
        self.assertEqual(self.client.get(f'/api/repairs/{old.pk}/').data['code'], 'SC26-T1-6')

    # ---------------------------------------------------------------- tìm
    def test_search_by_code(self):
        data = self.create(building_name='Coopmart Cống Quỳnh')
        self.create(building_name='Shell Thủ Đức')
        rows = self.client.get('/api/repairs/', {'search': data['code'], 'page_size': 50}).data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertEqual([r['id'] for r in rows], [data['id']])
        found = [t for t in search(self.admin, data['code'])['tickets'] if t['kind'] == 'repair']
        self.assertEqual(found[0]['id'], data['id'])
        self.assertEqual(found[0]['code'], data['code'])
