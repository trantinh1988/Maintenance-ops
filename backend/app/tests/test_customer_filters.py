"""GĐ4a — lọc danh sách việc theo khách hàng / nhóm khách hàng (customer_filters.py)."""
from datetime import date

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building, ConstructionWork, CustomerGroup, Incident, Organization, Project, Repair, SystemType, User,
    WarrantyProject,
)
from app.services import customer_links as cl
from app.services import customers as cs


def _rows(res):
    return res.data['results'] if isinstance(res.data, dict) and 'results' in res.data else res.data


class CustomerFilterTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='admin1', email='a@test.com', password='x123456!A',
                                              full_name='Admin', role=UserRole.ADMIN)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        org = Organization.objects.create(name='Org', code='ORG')
        self.coop_group = CustomerGroup.objects.get(name='Siêu thị Co.opmart')
        self.coop = cs.create_customer({'name': 'Co.opmart Phú Lâm', 'group': self.coop_group})
        self.bat = cs.create_customer({'name': 'BAT'})
        self.b_coop = Building.objects.create(organization=org, name='Co.opmart Phú Lâm', code='CMPL', building_type='building')
        self.b_bat = Building.objects.create(organization=org, name='BAT', code='BAT', building_type='building')
        self.b_free = Building.objects.create(organization=org, name='Nhà lạ', code='NL', building_type='building')
        st = SystemType.objects.create(code='CCTV', name='Camera')
        self.i_coop = Incident.objects.create(building=self.b_coop, system_type=st, title='CMPL-26-001', status='open')
        self.i_bat = Incident.objects.create(building=self.b_bat, system_type=st, title='BAT-26-001', status='open')
        self.i_free = Incident.objects.create(building=self.b_free, system_type=st, title='NL-26-001', status='open')
        now = timezone.now()
        self.r_coop = Repair.objects.create(building_name='Co.opmart Phú Lâm', status='received', receive_date=now)
        self.r_bat = Repair.objects.create(building_name='BAT', status='received', receive_date=now)
        self.r_free = Repair.objects.create(building_name='Nhà lạ', status='received', receive_date=now)

    def ids(self, url, **params):
        return {r['id'] for r in _rows(self.client.get(url, params))}

    def test_incidents_follow_building_customer(self):
        self.assertEqual(self.ids('/api/incidents/', customer=self.coop.pk), {self.i_coop.pk})
        self.assertEqual(self.ids('/api/incidents/', customer=f'{self.coop.pk},{self.bat.pk}'), {self.i_coop.pk, self.i_bat.pk})
        self.assertEqual(self.ids('/api/incidents/', customer='none'), {self.i_free.pk})
        # Có từ khóa: IncidentViewSet tự chạy từng backend — vẫn lọc khách hàng
        self.assertEqual(self.ids('/api/incidents/', customer=self.bat.pk, search='26'), {self.i_bat.pk})

    def test_repairs_direct_link_and_group(self):
        self.assertEqual(self.ids('/api/repairs/', customer=self.bat.pk), {self.r_bat.pk})
        self.assertEqual(self.ids('/api/repairs/', customer_group=self.coop_group.pk), {self.r_coop.pk})
        self.assertEqual(self.ids('/api/repairs/', customer_group='none'), {self.r_bat.pk})
        self.assertEqual(self.ids('/api/repairs/', customer='none'), {self.r_free.pk})
        self.assertEqual(len(self.ids('/api/repairs/')), 3)

    def test_other_lists(self):
        w = ConstructionWork.objects.create(name='HM-1', building_name='BAT')
        ConstructionWork.objects.create(name='HM-2', building_name='Co.opmart Phú Lâm')
        self.assertEqual(self.ids('/api/construction-works/', customer=self.bat.pk), {w.pk})
        p = Project.objects.create(code='DA-1', name='Camera kho', building=self.b_bat)
        self.assertEqual(self.ids('/api/projects/', customer=self.bat.pk), {p.pk})
        wp = WarrantyProject.objects.create(code='BH-1', name='BAT', warranty_months=12,
                                            start_date=date(2026, 1, 1), end_date=date(2027, 1, 1))
        self.assertEqual(self.ids('/api/warranty-projects/', customer=self.bat.pk), {wp.pk})

    def test_bad_values_ignored(self):
        self.assertEqual(len(self.ids('/api/repairs/', customer='abc')), 3)
        self.assertEqual(cl.customer_id_of('repair', self.r_bat.pk), self.bat.pk)


class CustomerActivityTests(CustomerFilterTests):
    def test_activity_collects_jobs_of_customer(self):
        cw = ConstructionWork.objects.create(name='HM-1', building_name='BAT', status='in_progress',
                                             start_date=timezone.now())
        self.r_bat.actual_cost = 1500000
        self.r_bat.status = 'completed'
        self.r_bat.save()
        data = self.client.get(f'/api/customers/{self.bat.pk}/activity/').data
        open_ids = {(row['kind'], row['id']) for rows in data['open'].values() for row in rows}
        self.assertIn(('incident', self.i_bat.pk), open_ids)
        self.assertIn(('construction', cw.pk), open_ids)
        self.assertNotIn(('incident', self.i_coop.pk), open_ids)
        self.assertEqual([b['id'] for b in data['buildings']], [self.b_bat.pk])
        self.assertEqual(data['revenue']['total'], 1500000.0)
        self.assertEqual(data['revenue']['by_month'][timezone.localdate().month - 1], 1500000.0)
        self.assertEqual(data['detail']['code'], self.bat.code)
        inc = next(r for r in data['open']['incident'] if r['id'] == self.i_bat.pk)
        self.assertEqual(inc['site'], 'BAT')

    def test_activity_respects_module_permissions(self):
        client = APIClient()
        client.force_authenticate(User.objects.create_user(username='vp', email='v@test.com', password='x123456!A',
                                                           full_name='VP', role='office'))
        data = client.get(f'/api/customers/{self.bat.pk}/activity/').data  # Văn phòng: Xem mọi module trừ quản trị
        self.assertIn('incident', data['open'])
        client.force_authenticate(User.objects.create_user(username='kho', email='k@test.com', password='x123456!A',
                                                           full_name='Kho', role='warehouse_keeper'))
        self.assertEqual(client.get(f'/api/customers/{self.bat.pk}/activity/').status_code, 403)

    def test_execution_plan_tasks_are_not_open_work(self):
        """Việc «Kế hoạch thực hiện» đời cũ (from_execution_plan, active mãi) không tính «Đang mở» — như Điều phối."""
        from app.models import PersonnelTask

        st = SystemType.objects.get(code='CCTV')
        now = timezone.now()
        real = PersonnelTask.objects.create(building=self.b_bat, system_type=st, work_type='maintenance',
                                            so_thu_tu_dot=8, status='in_progress', execution_date=now)
        plan = PersonnelTask.objects.create(building=self.b_bat, system_type=st, work_type='maintenance',
                                            so_thu_tu_dot=8, status='active', execution_date=now,
                                            from_execution_plan=True)
        for url in (f'/api/customers/{self.bat.pk}/activity/', f'/api/buildings/{self.b_bat.pk}/activity/'):
            ids = {row['id'] for row in self.client.get(url).data['open'].get('maintenance', [])}
            self.assertIn(real.pk, ids, url)
            self.assertNotIn(plan.pk, ids, url)

    def test_timeline_one_row_per_job_with_start_and_end(self):
        """Dòng thời gian: mỗi việc MỘT dòng, bắt đầu → kết thúc; việc chưa xong = ngày kết thúc dự kiến."""
        now = timezone.now()
        done = ConstructionWork.objects.create(name='GBC-SC3', building_name='BAT', status='completed',
                                               start_date=now, end_date=now)
        open_cw = ConstructionWork.objects.create(name='GBC-SC9', building_name='BAT', status='in_progress',
                                                  start_date=now, end_date=now - timezone.timedelta(days=1))
        rows = [r for r in self.client.get(f'/api/customers/{self.bat.pk}/activity/').data['timeline']
                if r['kind'] == 'construction']
        self.assertEqual(sorted(r['id'] for r in rows), sorted([done.pk, open_cw.pk]))
        by_id = {r['id']: r for r in rows}
        self.assertEqual((by_id[done.pk]['end_state'], by_id[done.pk]['end_label']), ('done', 'Xong'))
        self.assertEqual(by_id[open_cw.pk]['end_state'], 'planned')
        self.assertTrue(by_id[open_cw.pk]['overdue'])

    def test_sites_include_catalog_and_names_only_on_tickets(self):
        """Tab Công trình: công trình đã gắn + tên chỉ ghi trên phiếu, kèm việc đang mở; dòng việc có site_key."""
        ConstructionWork.objects.create(name='HM-X', building_name='BAT kho Bình Dương', status='pending')
        cl.set_link('construction', ConstructionWork.objects.get(name='HM-X').pk, self.bat.pk)
        data = self.client.get(f'/api/customers/{self.bat.pk}/activity/').data
        sites = {s['key']: s for s in data['sites']}
        self.assertEqual(sites[f'b{self.b_bat.pk}']['open'].get('incident'), 1)
        self.assertEqual(sites[f'b{self.b_bat.pk}']['open'].get('repair'), 1)
        other = next(s for s in data['sites'] if not s['in_catalog'])
        self.assertEqual(other['name'], 'BAT kho Bình Dương')
        self.assertEqual(other['open'], {'construction': 1})
        inc = next(r for r in data['open']['incident'] if r['id'] == self.i_bat.pk)
        self.assertEqual(inc['site_key'], f'b{self.b_bat.pk}')
