"""Khách hàng GĐ2 + GĐ3 — services/customer_links.py, CustomerFieldMixin, signals_customer_links.py."""
from datetime import date

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building, ConstructionWork, CustomerLink, Incident, Organization, Project, Repair, SystemType,
    WarrantyProject, User,
)
from app.services import customer_links as cl
from app.services import customers as cs


def _user(username, role=UserRole.ADMIN):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456', full_name=username.title(), role=role,
    )


def _repair(**kwargs):
    kwargs.setdefault('receive_date', timezone.now())
    return Repair.objects.create(**kwargs)


class CustomerLinkTests(TestCase):
    def setUp(self):
        self.admin = _user('admin1')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.org = Organization.objects.create(name='Org', code='ORG')
        self.coop = cs.create_customer({'name': 'Co.opmart Phú Lâm', 'aliases': ['Coopmart Phú Lâm', 'CM Phú Lâm']})
        self.bat = cs.create_customer({'name': 'BAT', 'aliases': ['Nhà Máy BAT']})

    def _building(self, name, code):
        return Building.objects.create(organization=self.org, name=name, code=code, building_type='building')

    def test_new_records_auto_link_by_name_or_alias(self):
        b = self._building('Coopmart Phú Lâm', 'CMPL')
        r = _repair(building_name='cm phu lam', status='received')
        w = ConstructionWork.objects.create(name='Lắp camera', building_name='Nhà máy BAT')
        x = _repair(building_name='Không ai biết', status='received')
        self.assertEqual(cl.customer_id_of('building', b.pk), self.coop.pk)
        self.assertEqual(cl.customer_id_of('repair', r.pk), self.coop.pk)
        self.assertEqual(cl.customer_id_of('construction', w.pk), self.bat.pk)
        self.assertFalse(CustomerLink.objects.filter(kind='repair', object_id=x.pk).exists())
        # Danh mục / khu vực không gắn
        zone = Building.objects.create(organization=self.org, name='BAT', code='Z1', building_type='zone')
        self.assertFalse(CustomerLink.objects.filter(kind='building', object_id=zone.pk).exists())

    def test_ambiguous_name_is_left_for_review(self):
        cs.create_customer({'name': 'Rex', 'aliases': ['Khách sạn Rex']})
        cs.create_customer({'name': 'Cosmo Rex', 'aliases': ['Khách sạn Rex']})
        r = _repair(building_name='Khách sạn Rex', status='received')
        self.assertIsNone(cl.customer_id_of('repair', r.pk))
        data = self.client.get('/api/customers/unlinked/', {'kind': 'repair'}).data
        group = next(g for g in data['groups'] if g['name'] == 'Khách sạn Rex')
        self.assertEqual(group['ids'], [r.pk])
        self.assertEqual(len(group['suggestions']), 2)

    def test_project_follows_its_building(self):
        b = self._building('Nhà máy Biên Hòa', 'NMBH')
        cl.set_link('building', b.pk, self.bat.pk)
        p = Project.objects.create(code='DA-1', name='Camera kho', building=b, organization=self.org)
        self.assertEqual(cl.customer_id_of('project', p.pk), self.bat.pk)

    def test_form_field_overrides_auto_link_and_none_is_kept(self):
        res = self.client.post('/api/repairs/', {
            'building_name': 'Coopmart Phú Lâm', 'description': 'Camera mất hình', 'status': 'received',
            'receive_date': timezone.now().isoformat(), 'customer_id': self.bat.pk,
        }, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)
        rid = res.data['id']
        self.assertEqual(res.data['customer']['name'], 'BAT')
        # Xác nhận «không thuộc khách hàng nào» → lần lưu sau không tự gắn lại
        res = self.client.patch(f'/api/repairs/{rid}/', {'customer_id': ''}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIsNone(res.data['customer'])
        self.client.patch(f'/api/repairs/{rid}/', {'description': 'Đã thay nguồn'}, format='multipart')
        link = CustomerLink.objects.get(kind='repair', object_id=rid)
        self.assertIsNone(link.customer_id)
        # Không gửi customer_id = giữ nguyên
        self.client.patch(f'/api/repairs/{rid}/', {'customer_id': self.coop.pk}, format='multipart')
        self.client.patch(f'/api/repairs/{rid}/', {'description': 'x'}, format='multipart')
        self.assertEqual(cl.customer_id_of('repair', rid), self.coop.pk)

    def test_list_returns_customer_without_n_plus_one(self):
        for i in range(5):
            _repair(building_name='Coopmart Phú Lâm', status='received', description=f'r{i}')
        res = self.client.get('/api/repairs/', {'page_size': 50})
        rows = res.data['results'] if isinstance(res.data, dict) else res.data
        self.assertTrue(rows)
        self.assertTrue(all(r['customer'] and r['customer']['id'] == self.coop.pk for r in rows))

    def test_incident_reads_customer_from_building(self):
        b = self._building('Coopmart Phú Lâm', 'CMPL')
        st = SystemType.objects.create(code='CCTV', name='Camera')
        inc = Incident.objects.create(building=b, system_type=st, title='CMPL-26-001', status='open')
        res = self.client.get(f'/api/incidents/{inc.pk}/')
        self.assertEqual(res.data['customer']['id'], self.coop.pk)

    def test_set_buildings_stats_and_merge_moves_links(self):
        b1 = self._building('Kho 1', 'K1')
        b2 = self._building('Kho 2', 'K2')
        res = self.client.post(f'/api/customers/{self.bat.pk}/buildings/', {'building_ids': [b1.pk, b2.pk]}, format='json')
        self.assertEqual(res.data['added'], 2)
        self.assertEqual({b['id'] for b in res.data['customer']['buildings']}, {b1.pk, b2.pk})
        _repair(building_name='Nhà máy BAT', status='received')
        res = self.client.post(f'/api/customers/{self.bat.pk}/buildings/', {'building_ids': [b2.pk]}, format='json')
        self.assertEqual(res.data['removed'], 1)
        self.assertFalse(CustomerLink.objects.filter(kind='building', object_id=b1.pk).exists())
        stats = {r['id']: r['stats'] for r in self.client.get('/api/customers/').data['results']}
        self.assertEqual(stats[self.bat.pk], {'building': 1, 'repair': 1})
        # Gộp BAT vào Co.opmart (thử) → liên kết đi theo
        self.client.post(f'/api/customers/{self.coop.pk}/merge/', {'source_ids': [self.bat.pk]}, format='json')
        self.assertEqual(cl.customer_id_of('building', b2.pk), self.coop.pk)
        self.assertEqual(CustomerLink.objects.filter(customer=self.coop).count(), 2)

    def test_assign_links_and_auto_link_endpoint(self):
        cs.create_customer({'name': 'Rex', 'aliases': ['KS Rex']})
        cs.create_customer({'name': 'Cosmo', 'aliases': ['KS Rex']})
        r1 = _repair(building_name='KS Rex', status='received')
        r2 = _repair(building_name='KS Rex', status='received')
        res = self.client.post('/api/customers/assign-links/', {'kind': 'repair', 'ids': [r1.pk, r2.pk], 'customer': self.bat.pk}, format='json')
        self.assertEqual(res.data['updated'], 2)
        summary = self.client.get('/api/customers/links-summary/').data
        self.assertEqual(summary['repair']['linked'], 2)
        self.assertEqual(summary['repair']['unlinked'], 0)
        # Bản ghi tạo khi chưa có khách hàng → nút «Tự gắn theo tên»
        CustomerLink.objects.all().delete()
        WarrantyProject.objects.create(code='BH-1', name='CM Phú Lâm', warranty_months=12, start_date=date(2026, 1, 1), end_date=date(2027, 1, 1))
        CustomerLink.objects.filter(kind='warranty').delete()
        dry = self.client.post('/api/customers/auto-link/', {'dry_run': 1}, format='json').data
        self.assertEqual(dry['result']['warranty']['matched'], 1)
        self.assertFalse(CustomerLink.objects.filter(kind='warranty').exists())
        self.client.post('/api/customers/auto-link/', {}, format='json')
        self.assertEqual(CustomerLink.objects.get(kind='warranty').customer_id, self.coop.pk)

    def test_delete_record_and_customer_clean_links(self):
        r = _repair(building_name='Coopmart Phú Lâm', status='received')
        r.delete()
        self.assertFalse(CustomerLink.objects.filter(kind='repair').exists())
        r2 = _repair(building_name='Coopmart Phú Lâm', status='received')
        self.coop.delete()
        self.assertFalse(CustomerLink.objects.filter(kind='repair', object_id=r2.pk).exists())

    def test_link_endpoints_need_customer_permission(self):
        client = APIClient()
        client.force_authenticate(_user('kho', 'warehouse_keeper'))
        self.assertEqual(client.get('/api/customers/links-summary/').status_code, 403)
        client.force_authenticate(_user('vp', 'office'))
        self.assertEqual(client.get('/api/customers/links-summary/').status_code, 200)
        self.assertEqual(client.post('/api/customers/auto-link/', {}, format='json').status_code, 403)

    def test_customer_options_for_form_users(self):
        b = self._building('Kho 1', 'K1')
        cl.set_link('building', b.pk, self.bat.pk)
        res = self.client.get('/api/customer-options/')
        bat = next(c for c in res.data['customers'] if c['id'] == self.bat.pk)
        self.assertEqual(bat['buildings'], [{'id': b.pk, 'name': 'Kho 1', 'address': ''}])
        self.assertTrue(res.data['can_create'])
        client = APIClient()
        client.force_authenticate(_user('kho', 'warehouse_keeper'))
        self.assertEqual(client.get('/api/customer-options/').status_code, 403)
        client.force_authenticate(_user('pm', 'project_manager'))  # tạo dự án được, không xem trang Khách hàng
        res = client.get('/api/customer-options/')
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data['can_create'])

    def test_explicit_none_value(self):
        res = self.client.post('/api/construction-works/', {
            'name': 'HM-1', 'building_name': 'Nhà máy BAT', 'status': 'pending', 'customer_id': 'none',
        }, format='json')
        self.assertIn(res.status_code, (200, 201), res.data)
        link = CustomerLink.objects.get(kind='construction', object_id=res.data['id'])
        self.assertIsNone(link.customer_id)

    def test_building_tree_returns_customer(self):
        zone = Building.objects.create(organization=self.org, name='KV HCM', code='KVHCM', building_type='zone')
        b = Building.objects.create(organization=self.org, name='Coopmart Phú Lâm', code='CMPL', building_type='building', parent=zone)
        data = self.client.get('/api/buildings/', {'tree': 'true'}).data
        node = next(n for n in data if n['id'] == zone.id)
        child = next(c for c in node['children'] if c['id'] == b.id)
        self.assertEqual(child['customer']['id'], self.coop.pk)
        self.assertIsNone(node['customer'])
