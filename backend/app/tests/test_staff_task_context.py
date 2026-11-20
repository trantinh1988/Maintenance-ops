"""Bảng công việc — bối cảnh hiện trường (khu vực, mức độ, tổng quan phiếu, thiết bị): chỉ đọc + đúng phạm vi."""
from datetime import timedelta
from uuid import uuid4

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import (
    Building,
    ConstructionWork,
    Equipment,
    Incident,
    Organization,
    Repair,
    StaffTask,
    SystemType,
    User,
)
from app.services.staff_task_service import sync_source

URL = '/api/staff-tasks/context/'
WRITE_PREFIXES = ('INSERT', 'UPDATE', 'DELETE', 'REPLACE')


class StaffTaskContextTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        perms = {'tasks': {'view': True, 'edit': False}}
        self.owner = User.objects.create_user(
            username=f'ctx_owner_{suffix}', email=f'ctx_owner_{suffix}@test.com', password='test',
            full_name='Người phụ trách', role=f'ctx_owner_{suffix}', permissions=perms,
        )
        self.stranger = User.objects.create_user(
            username=f'ctx_other_{suffix}', email=f'ctx_other_{suffix}@test.com', password='test',
            full_name='Người khác', role=f'ctx_other_{suffix}', permissions=perms,
        )
        self.admin = User.objects.create_user(
            username=f'ctx_admin_{suffix}', email=f'ctx_admin_{suffix}@test.com', password='test',
            full_name='Quản trị', role='admin',
        )
        org = Organization.objects.create(name='Org C', code=f'ORG-C-{suffix}')
        zone = Building.objects.create(organization=org, name='Khu Tây', code=f'Z-{suffix}', building_type='zone')
        self.building = Building.objects.create(
            organization=org, parent=zone, name=f'Siêu thị {suffix}', code=f'B-{suffix}',
            building_type='building', address='12 Lê Lợi',
        )
        self.system = SystemType.objects.create(code=f'CAM-{suffix}', name='Camera')
        other_system = SystemType.objects.create(code=f'PC-{suffix}', name='PCCC')
        Equipment.objects.create(
            building=self.building, system_type=self.system, name='Camera dome', model='DS-2CD',
            serial_number='SN001', quantity=12, notes='admin / MatKhau@123',
        )
        Equipment.objects.create(
            building=self.building, system_type=self.system, name='Đầu ghi', model='NVR-16', quantity=1,
        )
        Equipment.objects.create(building=self.building, system_type=other_system, name='Tủ báo cháy')
        now = timezone.now()
        self.incident = Incident.objects.create(
            building=self.building, system_type=self.system, priority='urgent', status='in_progress',
            title=f'SC-{suffix}', error_description='Mất hình 3 camera', leader=self.owner,
            contact_person='Chị Lan', contact_phone='0901234567',
            execution_start=now, execution_end=now + timedelta(hours=3),
        )
        sync_source('incident', self.incident.id)
        self.work = ConstructionWork.objects.create(
            name=f'HM-{suffix}', building_name=self.building.name.upper(), status='in_progress',
            leader=self.owner, employee_ids=[self.owner.id],
            start_date=now, end_date=now + timedelta(days=1),
        )
        sync_source('construction', self.work.id)
        self.client = APIClient()

    def _get(self, user, **params):
        self.client.force_authenticate(user)
        return self.client.get(URL, params)

    def test_list_has_zone_and_priority(self):
        self.client.force_authenticate(self.owner)
        rows = self.client.get('/api/staff-tasks/').data['results']
        by_source = {(row['source_type'], row['source_id']): row for row in rows}
        incident = by_source[('incident', self.incident.id)]
        self.assertEqual(incident['zone_name'], 'Khu Tây')
        self.assertEqual(incident['priority'], 'urgent')
        # Hạng mục nhỏ chỉ có tên công trình nhập tay: khớp đúng tên, không phân biệt hoa thường.
        work = by_source[('construction', self.work.id)]
        self.assertEqual(work['zone_name'], 'Khu Tây')
        self.assertEqual(work['priority'], '')

    def test_overview_for_lead(self):
        response = self._get(self.owner, source_type='incident', source_id=self.incident.id)
        self.assertEqual(response.status_code, 200)
        data = response.data
        self.assertEqual(data['code'], self.incident.title)
        self.assertEqual(data['zone_name'], 'Khu Tây')
        self.assertEqual(data['contact'], {'name': 'Chị Lan', 'phone': '0901234567'})
        self.assertTrue(data['equipment_available'])
        labels = {fact['label']: fact['value'] for fact in data['facts']}
        self.assertEqual(labels['Mức độ'], 'Khẩn cấp')
        self.assertEqual(labels['Mô tả lỗi'], 'Mất hình 3 camera')
        self.assertIn('Hạn xử lý', labels)
        self.assertNotIn('Cách xử lý', labels)

    def test_equipment_of_building_system_without_notes(self):
        response = self._get(self.owner, source_type='incident', source_id=self.incident.id, part='equipment')
        self.assertEqual(response.status_code, 200)
        data = response.data
        self.assertEqual(data['scope'], 'system')
        self.assertEqual([item['name'] for item in data['items']], ['Camera dome', 'Đầu ghi'])
        self.assertEqual(data['total_quantity'], 13)
        self.assertNotIn('MatKhau', str(data))
        self.assertTrue(all('notes' not in item for item in data['items']))

    def test_equipment_of_repair_ticket(self):
        repair = Repair.objects.create(
            building_name=self.building.name, description='SC sửa đầu ghi\nKhông lên nguồn',
            equipment_name='Đầu ghi NVR', model='NVR-16', serial_number='X9', status='pending',
            receive_date=timezone.now(),
        )
        response = self._get(self.admin, source_type='repair', source_id=repair.id, part='equipment')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['scope'], 'ticket')
        self.assertEqual(response.data['items'][0]['serial_number'], 'X9')
        overview = self._get(self.admin, source_type='repair', source_id=repair.id).data
        self.assertEqual(overview['code'], 'SC sửa đầu ghi')
        self.assertEqual(overview['zone_name'], 'Khu Tây')

    def test_other_staff_cannot_read(self):
        for part in ('overview', 'equipment'):
            response = self._get(self.stranger, source_type='incident', source_id=self.incident.id, part=part)
            self.assertEqual(response.status_code, 404)

    def test_admin_oversees_and_missing_source(self):
        self.assertEqual(self._get(self.admin, source_type='incident', source_id=self.incident.id).status_code, 200)
        self.assertEqual(self._get(self.admin, source_type='incident', source_id=99999999).status_code, 404)

    def test_bad_params(self):
        self.assertEqual(self._get(self.owner, source_type='incident', source_id='x').status_code, 400)
        self.assertEqual(self._get(self.owner, source_type='bogus', source_id=1).status_code, 400)
        self.assertEqual(
            self._get(self.owner, source_type='incident', source_id=self.incident.id, part='x').status_code, 400,
        )

    def test_context_never_writes(self):
        with CaptureQueriesContext(connection) as ctx:
            for part in ('overview', 'equipment', 'previous'):
                self._get(self.owner, source_type='incident', source_id=self.incident.id, part=part)
                self._get(self.owner, source_type='construction', source_id=self.work.id, part=part)
        writes = [q['sql'] for q in ctx.captured_queries if q['sql'].lstrip().upper().startswith(WRITE_PREFIXES)]
        # Chỉ cho phép ghi của đăng nhập / log hệ thống, không đụng bảng nghiệp vụ.
        business = [sql for sql in writes if any(t in sql for t in (
            'staff_tasks', 'incidents', 'equipment', 'construction_works', 'work_photos', 'work_daily_notes',
        ))]
        self.assertEqual(business, [])

    def test_list_extras_query_count_does_not_grow(self):
        self.client.force_authenticate(self.admin)
        with CaptureQueriesContext(connection) as small:
            self.client.get('/api/staff-tasks/', {'light': '1'})
        for index in range(5):
            work = ConstructionWork.objects.create(
                name=f'Thêm {index} {uuid4().hex[:4]}', building_name=self.building.name, status='in_progress',
                leader=self.owner, employee_ids=[self.owner.id],
                start_date=timezone.now(), end_date=timezone.now() + timedelta(days=1),
            )
            sync_source('construction', work.id)
        with CaptureQueriesContext(connection) as large:
            self.client.get('/api/staff-tasks/', {'light': '1'})
        self.assertEqual(StaffTask.objects.filter(source_type='construction').count() >= 6, True)
        self.assertLessEqual(len(large.captured_queries), len(small.captured_queries) + 2)

    def _done_incident(self, leader, system=None, days_ago=10, **extra):
        done_at = timezone.now() - timedelta(days=days_ago)
        row = Incident.objects.create(
            building=self.building, system_type=system or self.system, priority='medium', status='resolved',
            title=f'SC-cu-{uuid4().hex[:6]}', solution='Thay nguồn camera', leader=leader, **extra,
        )
        Incident.objects.filter(pk=row.pk).update(resolved_at=done_at)
        return row

    def test_previous_jobs_scope_and_order(self):
        mine = self._done_incident(self.owner, days_ago=5)
        StaffTask.objects.create(
            source_type='incident', source_id=mine.id, assignee=self.owner, status=StaffTask.STATUS_DONE,
        )
        others = self._done_incident(self.stranger, days_ago=2)
        other_system = self._done_incident(self.owner, system=SystemType.objects.create(
            code=f'X-{uuid4().hex[:6]}', name='Âm thanh'), days_ago=1)
        repair = Repair.objects.create(
            building_name=self.building.name, system_type_name='camera', description='Sửa camera cổng',
            technical_report='Thay board', status='returned', receive_date=timezone.now() - timedelta(days=20),
            actual_return_date=timezone.now() - timedelta(days=8),
        )

        # Người phụ trách chỉ có quyền Bảng công việc: chỉ thấy việc của mình, mở qua Bảng công việc.
        data = self._get(self.owner, source_type='incident', source_id=self.incident.id, part='previous').data
        self.assertEqual([(item['kind'], item['id']) for item in data['items']], [('incident', mine.id)])
        self.assertEqual(data['items'][0]['link'], 'tasks')
        self.assertEqual(data['items'][0]['result'], 'Thay nguồn camera')

        # Quản trị: mọi việc cùng công trình + hệ thống, mới nhất trước, tối đa 3, không gồm hệ thống khác.
        data = self._get(self.admin, source_type='incident', source_id=self.incident.id, part='previous').data
        keys = [(item['kind'], item['id']) for item in data['items']]
        self.assertEqual(keys, [('incident', others.id), ('incident', mine.id), ('repair', repair.id)])
        self.assertNotIn(('incident', other_system.id), keys)
        self.assertTrue(all(item['link'] == 'source' for item in data['items']))
        self.assertEqual(data['system_name'], 'Camera')

    def test_previous_not_for_construction(self):
        data = self._get(self.owner, source_type='construction', source_id=self.work.id, part='previous').data
        self.assertEqual(data['items'], [])
