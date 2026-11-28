"""Công trình «Chưa xếp khu vực», gộp công trình (services/building_merge.py) và tìm công trình khi ghi nhận
sự cố từ Hạng mục nhỏ / Dự án (services/incident_site_resolve.py) — 2026-11-28."""
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building, BuildingSystemType, ConstructionWork, CustomerLink, Equipment, Incident, MaintenanceSchedule,
    Organization, PersonnelTask, SystemType, User,
)
from app.services import customer_links as cl
from app.services import customers as cs
from app.services.incident_site_resolve import apply_incident_site_building


class BuildingMergeTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='admin1', email='a@test.com', password='x123456!A',
                                              full_name='Admin', role=UserRole.ADMIN)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.org = Organization.objects.create(name='Org', code='ORG')
        self.cat = Building.objects.create(organization=self.org, name='Coopmart', code='CAT', building_type='category')
        self.zone = Building.objects.create(organization=self.org, name='KV HCM', code='ZONE', building_type='zone', parent=self.cat)
        self.real = Building.objects.create(organization=self.org, name='Metropolitan', code='METROPOLITAN',
                                            building_type='building', parent=self.zone)
        self.site = Building.objects.create(organization=self.org, name='Metropolitan', code='SITE-AAAA',
                                            building_type='building', address='235 Đồng Khởi')
        self.cam = SystemType.objects.create(code='CCTV', name='Camera')
        self.fire = SystemType.objects.create(code='PCCC', name='Báo cháy')

    def test_unplaced_lists_site_with_duplicate_suggestion(self):
        Incident.objects.create(building=self.site, system_type=self.cam, title='MET-26-001', status='open')
        rows = self.client.get('/api/buildings/unplaced/').data['results']
        row = next(r for r in rows if r['id'] == self.site.id)
        self.assertEqual(row['counts']['incident'], 1)
        self.assertEqual(row['suggestions'][0]['id'], self.real.id)
        self.assertEqual(row['suggestions'][0]['reason'], 'Trùng tên')
        self.assertNotIn(self.real.id, {r['id'] for r in rows})

    def test_merge_moves_everything_then_deletes_source(self):
        inc = Incident.objects.create(building=self.site, system_type=self.cam, title='MET-26-001', status='open')
        task = PersonnelTask.objects.create(building=self.site, system_type=self.cam, work_type='incident',
                                            status='in_progress', execution_date=timezone.now())
        eq = Equipment.objects.create(building=self.site, system_type=self.cam, name='Camera 1')
        BuildingSystemType.objects.create(building=self.site, system_type=self.cam)
        BuildingSystemType.objects.create(building=self.real, system_type=self.cam)  # đích đã có → bỏ dòng nguồn
        BuildingSystemType.objects.create(building=self.site, system_type=self.fire)
        customer = cs.create_customer({'name': 'Metropolitan'})
        CustomerLink.objects.filter(kind='building').delete()
        cl.set_link('building', self.site.id, customer.id)

        res = self.client.post(f'/api/buildings/{self.site.id}/merge-into/', {'target_id': self.real.id}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(Building.objects.filter(pk=self.site.id).exists())
        inc.refresh_from_db()
        task.refresh_from_db()
        eq.refresh_from_db()
        self.assertEqual((inc.building_id, task.building_id, eq.building_id), (self.real.id,) * 3)
        self.assertEqual(set(BuildingSystemType.objects.filter(building=self.real).values_list('system_type_id', flat=True)),
                         {self.cam.id, self.fire.id})
        self.assertEqual(res.data['dropped'], {'BuildingSystemType': 1})
        self.assertEqual(cl.customer_id_of('building', self.real.id), customer.id)
        self.real.refresh_from_db()
        self.assertEqual(self.real.address, '235 Đồng Khởi')

    def test_merge_blocked_with_schedule_and_needs_delete_permission(self):
        from datetime import date

        MaintenanceSchedule.objects.create(building=self.site, system_type=self.cam, cycle_months=3,
                                           next_maintenance_date=date(2026, 12, 31), operating_year=2026)
        res = self.client.post(f'/api/buildings/{self.site.id}/merge-into/', {'target_id': self.real.id}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertTrue(Building.objects.filter(pk=self.site.id).exists())
        office = APIClient()
        office.force_authenticate(User.objects.create_user(username='vp', email='v@test.com', password='x123456!A',
                                                           full_name='VP', role='office'))
        self.assertEqual(office.post(f'/api/buildings/{self.site.id}/merge-into/', {'target_id': self.real.id},
                                     format='json').status_code, 403)


class IncidentSiteResolveTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Org', code='ORG')
        self.coop = Building.objects.create(organization=self.org, name='Co.opmart Rạch Miễu', code='CMRM',
                                            building_type='building')

    def test_matches_spelling_variants_instead_of_creating(self):
        work = ConstructionWork.objects.create(name='DH-1', building_name='coopmart  rach mieu')
        out = apply_incident_site_building({'construction_work_id': work.id})
        self.assertEqual(out['building'], self.coop.id)
        self.assertEqual(Building.objects.filter(building_type='building').count(), 1)

    def test_uses_single_building_of_source_customer(self):
        customer = cs.create_customer({'name': 'Nam Việt'})
        kho = Building.objects.create(organization=self.org, name='Kho Nam Việt Q7', code='NVQ7', building_type='building')
        cl.set_link('building', kho.id, customer.id)
        work = ConstructionWork.objects.create(name='DH-2', building_name='Nam Việt - kho mới')
        cl.set_link('construction', work.id, customer.id)
        out = apply_incident_site_building({'construction_work_id': work.id})
        self.assertEqual(out['building'], kho.id)

    def test_new_site_gets_customer_of_source(self):
        customer = cs.create_customer({'name': 'Shell'})
        work = ConstructionWork.objects.create(name='DH-3', building_name='Cây xăng Shell Q1')
        cl.set_link('construction', work.id, customer.id)
        out = apply_incident_site_building({'construction_work_id': work.id})
        site = Building.objects.get(pk=out['building'])
        self.assertTrue(site.code.startswith('SITE-'))
        self.assertEqual(cl.customer_id_of('building', site.id), customer.id)
