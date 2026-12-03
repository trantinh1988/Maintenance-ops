"""Tìm nhanh Ctrl+K (`/api/quick-search/`) và tổng hợp công trình (`/api/buildings/<id>/activity/`) — chỉ đọc."""
from datetime import datetime
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import Building, ConstructionWork, Incident, Organization, Project, Repair, SystemType, User
from app.tests.test_role_matrix_access import matrix, role_user


def aware(y, m, d, h=8):
    return timezone.make_aware(datetime(y, m, d, h))


class QuickSearchTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:6]
        org = Organization.objects.create(name=f'Org QS {suffix}', code=f'QS-{suffix}')
        self.building = Building.objects.create(
            organization=org, name=f'Coopmart Quy Sơn {suffix}', code=f'QSB-{suffix}', building_type='building',
        )
        self.other = Building.objects.create(
            organization=org, name=f'Tòa Khác {suffix}', code=f'QSO-{suffix}', building_type='building',
        )
        self.system = SystemType.objects.create(name=f'Báo cháy QS {suffix}')
        self.lead = User.objects.create_user(
            username=f'qs_lead_{suffix}', email=f'qs_lead_{suffix}@t.com', password='x',
            full_name='Nguyễn Quang Sáng', role='technician', employee_code=f'QSNV{suffix}', department='Kỹ thuật',
        )
        self.incident = Incident.objects.create(
            building=self.building, system_type=self.system, title=f'QSB-26-{suffix[:3]}',
            status='open', priority='medium', reported_at=aware(2026, 10, 1), leader=self.lead,
        )
        Incident.objects.create(
            building=self.building, system_type=self.system, title=f'QSB-26-OLD{suffix[:3]}',
            status='closed', priority='low', reported_at=aware(2026, 3, 1), resolved_at=aware(2026, 3, 2),
        )
        self.repair = Repair.objects.create(
            description=f'SC26-T10-{suffix}\n\nThay nguồn', equipment_name='Đầu ghi',
            building_name=self.building.name.upper(), status='received', receive_date=aware(2026, 10, 5),
        )
        self.work = ConstructionWork.objects.create(
            name=f'HM-{suffix}', building_name=self.building.name, status='in_progress',
            start_date=aware(2026, 10, 2), end_date=aware(2026, 10, 20),
        )
        Repair.objects.create(  # khác tên công trình → không gom vào công trình này
            description='SC khác', building_name=self.other.name, status='received', receive_date=aware(2026, 10, 6),
        )
        self.project = Project.objects.create(
            code=f'DA-{suffix}', name='Lắp camera', building=self.building, status='in_progress',
            start_date=aware(2026, 9, 1).date(),
        )
        self.suffix = suffix
        self.admin = role_user('qs_admin', matrix(
            incidents='V', repairs='V', assignments_construction='V', projects='V', buildings='V',
            assignments_maintenance='V', hr_schedule='V',
        ))
        self.client = APIClient()

    def search(self, user, q):
        self.client.force_authenticate(user=user)
        res = self.client.get('/api/quick-search/', {'q': q})
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def test_exact_ticket_code_first_and_opens_record(self):
        data = self.search(self.admin, self.incident.title)
        first = data['tickets'][0]
        self.assertEqual((first['kind'], first['id']), ('incident', self.incident.id))
        self.assertEqual(first['path'], f'/incidents?id={self.incident.id}')

        repair = self.search(self.admin, f'SC26-T10-{self.suffix}')['tickets'][0]
        # suffix là hex ngẫu nhiên: khi khớp LEGACY_RE mã được viết hoa, không khớp thì giữ dòng đầu
        # mô tả nguyên dạng — so không phân biệt hoa thường.
        self.assertEqual(repair['kind'], 'repair')
        self.assertEqual(repair['code'].upper(), f'SC26-T10-{self.suffix}'.upper())

        project = self.search(self.admin, f'DA-{self.suffix}')['tickets'][0]
        self.assertEqual(project['path'], f'/projects/{self.project.id}')

    def test_building_one_row_with_open_counts_by_exact_name(self):
        data = self.search(self.admin, 'Quy Sơn')
        self.assertEqual(len(data['buildings']), 1)
        b = data['buildings'][0]
        self.assertEqual(b['counts']['incident'], 1)  # sự cố đã đóng không tính
        self.assertEqual(b['counts']['repair'], 1)  # khớp tên không phân biệt hoa thường; tên khác không gom
        self.assertEqual(b['counts']['construction'], 1)
        self.assertEqual(b['counts']['project'], 1)
        self.assertEqual(b['path'], f'/buildings/{self.building.id}/activity')

    def test_people_link_to_schedule(self):
        person = self.search(self.admin, 'Quang Sáng')['people'][0]
        self.assertEqual(person['path'], f'/reports/employee?user_id={self.lead.id}')

    def test_groups_follow_module_permissions(self):
        only_repairs = role_user('qs_rep', matrix(repairs='V'))
        data = self.search(only_repairs, self.suffix)
        self.assertEqual({t['kind'] for t in data['tickets']}, {'repair'})
        self.assertEqual(data['people'], [])
        # Không có quyền Công trình → link sang danh sách, chip chỉ loại được xem
        b = self.search(only_repairs, 'Quy Sơn')['buildings'][0]
        self.assertEqual(set(b['counts']), {'repair'})
        self.assertTrue(b['path'].startswith('/incidents?search='))

    def test_short_query_returns_nothing(self):
        data = self.search(self.admin, 'Q')
        self.assertEqual((data['tickets'], data['buildings'], data['people']), ([], [], []))

    def test_building_activity_open_and_timeline(self):
        self.client.force_authenticate(user=self.admin)
        res = self.client.get(f'/api/buildings/{self.building.id}/activity/', {'year': 2026})
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual([r['id'] for r in res.data['open']['incident']], [self.incident.id])
        self.assertEqual(res.data['counts']['incident'], {'open': 1, 'year': 2})
        # Mỗi việc một dòng (bắt đầu → kết thúc)
        rows = res.data['timeline']
        kinds_ids = [(e['kind'], e['id']) for e in rows]
        self.assertEqual(len(kinds_ids), len(set(kinds_ids)))
        self.assertIn('repair', {e['kind'] for e in rows})
        self.assertIn(('done', 'Xử lý xong'), {(e['end_state'], e['end_label']) for e in rows if e['kind'] == 'incident'})
        days = [e['day'] for e in rows]
        self.assertEqual(days, sorted(days, reverse=True))

    def test_building_activity_requires_buildings_view(self):
        self.client.force_authenticate(user=role_user('qs_nob', matrix(incidents='V')))
        res = self.client.get(f'/api/buildings/{self.building.id}/activity/')
        self.assertEqual(res.status_code, 403)
