"""Kỹ thuật viên chỉ thấy việc mình phụ trách trên 5 trang công việc."""
from datetime import date
from uuid import uuid4

from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    Incident,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Project,
    RepairDailyStaffing,
    UserBuildingAssignment,
    Repair,
    SystemType,
    User,
)
from app.services.construction_work_access import filter_construction_works_queryset_for_user
from app.services.project_access import filter_projects_queryset_for_user
from app.services.technician_work_access import filter_led_queryset


class TechnicianWorkScopeTests(TransactionTestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        perms = {
            'assignments_maintenance': {'view': True, 'create': True, 'edit': True, 'delete': False},
            'incidents': {'view': True, 'create': True, 'edit': True, 'delete': False},
            'repairs': {'view': True, 'create': False, 'edit': True, 'delete': False},
            'assignments_construction': {'view': True, 'create': True, 'edit': True, 'delete': False},
            'projects': {'view': True, 'create': False, 'edit': True, 'delete': False},
        }
        self.tech = User.objects.create_user(
            username=f'tech_{suffix}',
            email=f'tech_{suffix}@test.com',
            password='test',
            full_name=f'Kỹ thuật {suffix}',
            role=UserRole.TECHNICIAN,
            permissions=perms,
        )
        self.other = User.objects.create_user(
            username=f'other_{suffix}',
            email=f'other_{suffix}@test.com',
            password='test',
            full_name=f'Người khác {suffix}',
            role=UserRole.MANAGER,
            permissions=perms,
        )
        org = Organization.objects.create(name=f'Org {suffix}', code=f'ORG-{suffix}')
        building = Building.objects.create(
            organization=org,
            name=f'Nhà {suffix}',
            code=f'BD-{suffix}',
            building_type='building',
        )
        system = SystemType.objects.create(name=f'Camera {suffix}', code=f'CAM-{suffix}')
        self.own_task = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=self.tech,
        )
        self.other_task = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=self.other,
        )
        self.own_incident = Incident.objects.create(
            building=building,
            system_type=system,
            title=f'SC mình {suffix}',
            leader=self.tech,
        )
        self.other_incident = Incident.objects.create(
            building=building,
            system_type=system,
            title=f'SC khác {suffix}',
            leader=self.other,
        )
        received = timezone.now()
        self.own_repair = Repair.objects.create(
            description=f'Sửa mình {suffix}',
            leader=self.tech,
            status='in_progress',
            receive_date=received,
        )
        self.other_repair = Repair.objects.create(
            description=f'Sửa khác {suffix}',
            leader=self.other,
            status='in_progress',
            receive_date=received,
        )
        self.own_work = ConstructionWork.objects.create(
            name=f'HM mình {suffix}',
            building_name='Công trình A',
            leader=self.tech,
            status='in_progress',
        )
        self.other_work = ConstructionWork.objects.create(
            name=f'HM khác {suffix}',
            building_name='Công trình B',
            leader=self.other,
            status='in_progress',
        )
        self.own_project = Project.objects.create(
            code=f'OWN-{suffix}',
            name=f'Dự án mình {suffix}',
            project_manager=self.tech,
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 6, 30),
        )
        self.other_project = Project.objects.create(
            code=f'OTH-{suffix}',
            name=f'Dự án khác {suffix}',
            project_manager=self.other,
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 6, 30),
        )
        self.client = APIClient()
        self.client.force_authenticate(self.tech)

    def _ids(self, response):
        data = response.data
        rows = data['results'] if isinstance(data, dict) and 'results' in data else data
        return {row['id'] for row in rows}

    def test_lists_only_led_work(self):
        tasks = self.client.get('/api/personnel/tasks/', {'work_type': 'maintenance'})
        self.assertEqual(tasks.status_code, 200)
        self.assertIn(self.own_task.id, self._ids(tasks))
        self.assertNotIn(self.other_task.id, self._ids(tasks))

        incidents = self.client.get('/api/incidents/')
        self.assertEqual(incidents.status_code, 200)
        self.assertIn(self.own_incident.id, self._ids(incidents))
        self.assertNotIn(self.other_incident.id, self._ids(incidents))

        repairs = self.client.get('/api/repairs/')
        self.assertEqual(repairs.status_code, 200)
        self.assertIn(self.own_repair.id, self._ids(repairs))
        self.assertNotIn(self.other_repair.id, self._ids(repairs))

        works = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), self.tech)
        self.assertEqual(set(works.values_list('id', flat=True)), {self.own_work.id})

        projects = filter_projects_queryset_for_user(Project.objects.all(), self.tech)
        self.assertEqual(set(projects.values_list('id', flat=True)), {self.own_project.id})

    def test_assigned_maintenance_is_visible(self):
        crew = User.objects.create_user(
            username=f'crew_{uuid4().hex[:8]}',
            email=f'crew_{uuid4().hex[:8]}@test.com',
            password='test',
            full_name='Nhân viên bảo trì',
            role=UserRole.TECHNICIAN,
            employee_code='NV-CREW',
        )
        UserBuildingAssignment.objects.create(
            personnel_task=self.other_task,
            user=crew,
            building=self.other_task.building,
        )
        PersonnelTaskDailyStaffing.objects.create(
            personnel_task=self.other_task,
            user=crew,
            work_date=timezone.localdate(),
        )
        self.client.force_authenticate(crew)
        tasks = self.client.get('/api/personnel/tasks/', {'work_type': 'maintenance'})
        ids = self._ids(tasks)
        self.assertIn(self.other_task.id, ids)
        self.assertNotIn(self.own_task.id, ids)

    def test_assigned_repair_is_visible(self):
        crew = User.objects.create_user(
            username=f'crew_rp_{uuid4().hex[:8]}',
            email=f'crew_rp_{uuid4().hex[:8]}@test.com',
            password='test',
            full_name='Nhân viên sửa chữa',
            role=UserRole.TECHNICIAN,
        )
        received = timezone.now()
        pooled = Repair.objects.create(
            description='Được giao xử lý',
            leader=self.other,
            assigned_to_ids=[crew.id],
            status='in_progress',
            receive_date=received,
        )
        staffed = Repair.objects.create(
            description='Có lịch ngày',
            leader=self.other,
            assigned_to_ids=[],
            status='received',
            receive_date=received,
        )
        RepairDailyStaffing.objects.create(
            repair=staffed,
            user=crew,
            work_date=timezone.localdate(),
        )
        self.client.force_authenticate(crew)
        ids = self._ids(self.client.get('/api/repairs/'))
        self.assertIn(pooled.id, ids)
        self.assertIn(staffed.id, ids)
        self.assertNotIn(self.own_repair.id, ids)

    def test_profile_sees_maintenance_led_by_linked_account(self):
        name = f'Cùng tên {uuid4().hex[:6]}'
        profile = User.objects.create_user(
            username=f'nv_{uuid4().hex[:8]}',
            email=f'nv_{uuid4().hex[:8]}@test.com',
            password='test',
            full_name=name,
            role=UserRole.TECHNICIAN,
            employee_code='NV-SAME',
        )
        login = User.objects.create_user(
            username=f'web_{uuid4().hex[:8]}',
            email=f'web_{uuid4().hex[:8]}@test.com',
            password='test',
            full_name=name,
            role=UserRole.TECHNICIAN,
            staff_profile=profile,
        )
        led = PersonnelTask.objects.create(
            building=self.own_task.building,
            system_type=self.own_task.system_type,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=login,
        )
        # Lưu phiếu với tài khoản đăng nhập → Người phụ trách quy về hồ sơ nhân viên
        led.refresh_from_db()
        self.assertEqual(led.leader_id, profile.id)
        self.client.force_authenticate(profile)
        ids = self._ids(self.client.get('/api/personnel/tasks/', {'work_type': 'maintenance'}))
        self.assertIn(led.id, ids)
        self.assertNotIn(self.other_task.id, ids)

    def test_manager_still_sees_everything(self):
        self.client.force_authenticate(self.other)
        incidents = self.client.get('/api/incidents/')
        ids = self._ids(incidents)
        self.assertIn(self.own_incident.id, ids)
        self.assertIn(self.other_incident.id, ids)
        tasks = filter_led_queryset(PersonnelTask.objects.all(), self.other, 'leader_id')
        self.assertGreaterEqual(tasks.count(), 2)

    def test_other_incident_is_hidden(self):
        hidden = self.client.get(f'/api/incidents/{self.other_incident.id}/')
        self.assertEqual(hidden.status_code, 404)
        own = self.client.get(f'/api/incidents/{self.own_incident.id}/')
        self.assertEqual(own.status_code, 200)
