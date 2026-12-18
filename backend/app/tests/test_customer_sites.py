"""Công trình của khách hàng (services/customer_sites.py, 2026-12-03): công trình khách hàng không lên cây bảo trì,
phiếu Sửa chữa / Hạng mục nhỏ / Dự án gắn công trình → khách hàng theo công trình, đổi khách hàng công trình thì
phiếu đổi theo, khách lẻ (không công trình) chọn khách hàng trực tiếp."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Building, ConstructionWork, Organization, Project, Repair, User, WorkSite
from app.services import customer_links as cl
from app.services import customer_sites as sites
from app.services import customers as cs


class CustomerSiteTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='admin1', email='a@test.com', password='x123456!A',
                                              full_name='Admin', role=UserRole.ADMIN)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.org = Organization.objects.create(name='Org', code='ORG')
        self.smile = cs.create_customer({'name': 'Co.opsmile'})
        self.other = cs.create_customer({'name': 'Shell'})

    def make_site(self, name='Co.opsmile Lê Văn Sỹ', customer=None):
        res = self.client.post('/api/sites/', {
            'name': name, 'address': '12 Lê Văn Sỹ',
            'contacts': [{'name': 'Chị Lan', 'phone': '0909 123 456'}],
            'customer_id': (customer or self.smile).pk,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def test_site_created_off_maintenance_tree(self):
        site = self.make_site()
        self.assertEqual(site['type'], 'site')
        self.assertTrue(site['code'].startswith('CT-'))
        self.assertEqual((site['contact_name'], site['contact_phone']), ('Chị Lan', '0909 123 456'))
        self.assertEqual(site['customer']['id'], self.smile.pk)
        tree = self.client.get('/api/buildings/', {'tree': 'true'}).data
        listed = self.client.get('/api/buildings/', {'page_size': 500}).data
        rows = listed['results'] if isinstance(listed, dict) else listed
        self.assertNotIn(site['id'], {b['id'] for b in tree})
        self.assertNotIn(site['id'], {b['id'] for b in rows})
        self.assertEqual(self.client.get(f'/api/buildings/{site["id"]}/').status_code, 200)
        self.assertIn(site['id'], {s['id'] for s in self.client.get('/api/site-options/').data['sites']})
        # Không trùng tên trong cùng khách hàng
        dup = self.client.post('/api/sites/', {'name': 'co.opsmile le van sy', 'customer_id': self.smile.pk}, format='json')
        self.assertEqual(dup.status_code, 400)

    def test_repair_with_site_follows_site_customer(self):
        site = self.make_site()
        res = self.client.post('/api/repairs/', {
            'description': 'SC-1\n\nHư màn hình', 'equipment_name': 'Đầu ghi', 'building_name': 'gõ sai',
            'receive_date': timezone.now().isoformat(), 'status': 'received',
            'site_id': site['id'], 'customer_id': self.other.pk,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        repair = Repair.objects.get(pk=res.data['id'])
        self.assertEqual(repair.building_name, 'Co.opsmile Lê Văn Sỹ')
        self.assertEqual(cl.customer_id_of('repair', repair.pk), self.smile.pk)  # theo công trình, không theo ô KH
        detail = self.client.get(f'/api/repairs/{repair.pk}/').data
        self.assertEqual(detail['site']['id'], site['id'])
        self.assertEqual(detail['site']['contact_phone'], '0909 123 456')

    def test_walk_in_repair_keeps_direct_customer(self):
        res = self.client.post('/api/repairs/', {
            'description': 'SC-2\n\nHư nguồn', 'equipment_name': 'Camera', 'building_name': 'Anh Bình',
            'receive_date': timezone.now().isoformat(), 'status': 'received', 'customer_id': self.other.pk,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertIsNone(res.data['site'])
        self.assertEqual(cl.customer_id_of('repair', res.data['id']), self.other.pk)

    def test_changing_site_customer_moves_its_jobs(self):
        site = self.make_site()
        repair = Repair.objects.create(building_name='x', status='received', receive_date=timezone.now())
        work = ConstructionWork.objects.create(name='HM-1', building_name='x')
        project = Project.objects.create(code='DA-1', name='Camera')
        for kind, obj in (('repair', repair), ('construction', work), ('project', project)):
            sites.set_site(kind, obj, site['id'])
            self.assertEqual(cl.customer_id_of(kind, obj.pk), self.smile.pk)
        res = self.client.patch(f'/api/sites/{site["id"]}/', {'customer_id': self.other.pk, 'name': 'Shell Q7'},
                                format='json')
        self.assertEqual(res.status_code, 200, res.data)
        for kind, obj in (('repair', repair), ('construction', work), ('project', project)):
            self.assertEqual(cl.customer_id_of(kind, obj.pk), self.other.pk, kind)
            obj.refresh_from_db()
            self.assertEqual(obj.building_name, 'Shell Q7')

    def test_site_without_customer_takes_job_customer(self):
        b = sites.create_site({'name': 'Kho mới'})
        work = ConstructionWork.objects.create(name='HM-2', building_name='Kho mới')
        sites.set_site('construction', work, b.pk, job_customer_id=self.other.pk)
        self.assertEqual(cl.customer_id_of('building', b.pk), self.other.pk)

    def test_promote_name_and_activity_sites(self):
        work = ConstructionWork.objects.create(name='HM-3', building_name='Co.opsmile Hai Bà Trưng', status='pending')
        cl.set_link('construction', work.pk, self.smile.pk)
        res = self.client.post(f'/api/customers/{self.smile.pk}/promote-site/', {'name': 'co.opsmile hai ba trung'},
                               format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['linked'], 1)
        self.assertEqual(WorkSite.objects.get(kind='construction', object_id=work.pk).building_id, res.data['site']['id'])
        data = self.client.get(f'/api/customers/{self.smile.pk}/activity/').data
        row = next(s for s in data['sites'] if s['building_id'] == res.data['site']['id'])
        self.assertEqual(row['open'], {'construction': 1})
        open_row = next(r for r in data['open']['construction'] if r['id'] == work.pk)
        self.assertEqual(open_row['site_key'], f'b{res.data["site"]["id"]}')

    def test_link_existing_and_to_maintenance(self):
        b = sites.create_site({'name': 'Shell Q1'}, customer_id=self.other.pk)
        work = ConstructionWork.objects.create(name='HM-4', building_name='shell q1')
        cl.set_link('construction', work.pk, self.other.pk)
        orphan = ConstructionWork.objects.create(name='HM-5', building_name='Shell Q2')
        cl.set_link('construction', orphan.pk, self.other.pk)
        dry = sites.link_existing(create=True)
        self.assertEqual((dry['construction']['matched'], dry['construction']['created']), (1, 1))
        self.assertFalse(WorkSite.objects.exists())
        sites.link_existing(apply=True, create=True)
        self.assertEqual(WorkSite.objects.get(object_id=work.pk).building_id, b.pk)
        self.assertEqual(Building.objects.get(pk=WorkSite.objects.get(object_id=orphan.pk).building_id).building_type, 'site')
        res = self.client.post(f'/api/sites/{b.pk}/to-maintenance/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['type'], 'building')

    def test_fill_falls_back_to_customer_contact(self):
        from app.models import CustomerContact

        CustomerContact.objects.create(customer=self.other, name='Chị Nhàn', phone='0909215004', is_primary=True)
        self.other.address = '79/59 ĐHT 10B'
        self.other.phone = '0281234567'
        self.other.save()
        bare = self.client.post('/api/sites/', {'name': 'Shell Q1', 'customer_id': self.other.pk}, format='json').data
        own = self.make_site()
        rows = {s['id']: s for s in self.client.get('/api/site-options/').data['sites']}
        # Công trình chưa có địa chỉ / liên hệ → của khách hàng; trường của chính công trình vẫn trống
        self.assertEqual(rows[bare['id']]['contact_name'], '')
        self.assertEqual(rows[bare['id']]['fill'], {
            'address': '79/59 ĐHT 10B', 'address_from': 'customer',
            'contact_name': 'Chị Nhàn', 'contact_phone': '0909215004', 'contact_from': 'customer',
        })
        # Công trình có liên hệ riêng → giữ của công trình
        self.assertEqual(rows[own['id']]['fill']['contact_name'], 'Chị Lan')
        self.assertEqual(rows[own['id']]['fill']['contact_from'], 'site')
        self.assertEqual(rows[own['id']]['fill']['address_from'], 'site')
        # Khách hàng không có người liên hệ → SĐT của khách hàng
        CustomerContact.objects.filter(customer=self.other).delete()
        fill = sites.sites_by_id([bare['id']])[bare['id']]['fill']
        self.assertEqual((fill['contact_name'], fill['contact_phone']), ('', '0281234567'))

    def test_incident_detail_has_site_contact(self):
        from app.models import Incident, SystemType

        site = self.make_site()
        st = SystemType.objects.create(code='CCTV', name='Camera')
        inc = Incident.objects.create(building_id=site['id'], system_type=st, title='SMILE-26-001', status='open')
        data = self.client.get(f'/api/incidents/{inc.pk}/').data
        self.assertEqual(data['site_contact'], {'name': 'Chị Lan', 'phone': '0909 123 456', 'address': '12 Lê Văn Sỹ'})
        self.assertEqual(data['customer']['id'], self.smile.pk)

    def test_link_summary_splits_maintenance_and_customer_sites(self):
        Building.objects.create(organization=self.org, name='CT bảo trì', code='BT1', building_type='building')
        Building.objects.create(organization=self.org, name='CT ngừng', code='BT2', building_type='building', status='inactive')
        self.make_site()
        parts = self.client.get('/api/customers/links-summary/').data['building']['parts']
        self.assertEqual(parts, {'maintenance_active': 1, 'maintenance_inactive': 1, 'site': 1})
