"""Tests for staff assignment stats aggregation."""
from datetime import date, datetime, timedelta

from django.test import TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Incident,
    IncidentAssignment,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Project,
    ProjectAssignment,
    ProjectPhase,
    ProjectTask,
    ProjectTaskAssignment,
    Repair,
    RepairDailyStaffing,
    SystemType,
    User,
    UserBuildingAssignment,
)
from app.services.staff_assignment_stats_service import StaffAssignmentStatsService


class StaffAssignmentStatsServiceTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Org Stats', code='ORG-ST')
        self.building = Building.objects.create(
            organization=self.org,
            name='Site A',
            code='SITE-A',
        )
        self.system = SystemType.objects.create(name='Điện', code='DIEN')
        self.lead = User.objects.create_user(
            username='lead1',
            email='lead1@test.com',
            password='test',
            full_name='Nguyễn Lead',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV001',
        )
        self.worker = User.objects.create_user(
            username='worker1',
            email='worker1@test.com',
            password='test',
            full_name='Trần Worker',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV002',
        )
        self.pm = User.objects.create_user(
            username='pm1',
            email='pm1@test.com',
            password='test',
            full_name='Phạm PM',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV003',
        )
        self.day = date(2026, 7, 15)
        self.range = (date(2026, 7, 1), date(2026, 7, 31))

    def _tz(self, d: date, hour=8):
        return timezone.make_aware(datetime.combine(d, datetime.min.time().replace(hour=hour)))

    def test_construction_lead_and_workers(self):
        ConstructionWork.objects.create(
            name='Lắp tủ điện',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=2), 17),
            status='in_progress',
        )
        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'construction'},
        )
        self.assertEqual(data['metrics']['lead_count'], 1)
        self.assertEqual(data['metrics']['worker_count'], 1)
        self.assertEqual(data['metrics']['total_assignments'], 2)
        by_name = {e['full_name']: e for e in data['employees']}
        self.assertEqual(by_name['Nguyễn Lead']['lead_count'], 1)
        self.assertEqual(by_name['Trần Worker']['worker_count'], 1)
        self.assertEqual(by_name['Trần Worker']['by_source']['construction'], 1)

    def test_repair_only_at_site(self):
        Repair.objects.create(
            building_name='Site A',
            equipment_name='Máy bơm',
            repair_location='at_site',
            receive_date=self._tz(self.day),
            expected_return_date=self._tz(self.day + timedelta(days=1)),
            assigned_to_ids=[self.worker.id],
            leader=self.lead,
            status='in_progress',
        )
        Repair.objects.create(
            building_name='Kho',
            equipment_name='Máy lạnh',
            repair_location='at_company',
            receive_date=self._tz(self.day),
            expected_return_date=self._tz(self.day + timedelta(days=1)),
            assigned_to_ids=[self.worker.id],
            leader=self.lead,
            status='in_progress',
        )
        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'repair'},
        )
        self.assertEqual(data['metrics']['total_assignments'], 2)
        self.assertEqual(data['metrics']['lead_count'], 1)
        self.assertEqual(data['metrics']['worker_count'], 1)

    def test_project_manager_lead_and_task_workers(self):
        project = Project.objects.create(
            code='PRJ-ST1',
            name='Dự án Stats',
            building=self.building,
            status='in_progress',
            start_date=self.day,
            planned_end_date=self.day + timedelta(days=30),
            project_manager=self.pm,
        )
        phase = ProjectPhase.objects.create(project=project, name='P1', order=1)
        task = ProjectTask.objects.create(
            project=project,
            phase=phase,
            name='Task A',
            start_date=self.day,
            due_date=self.day + timedelta(days=5),
            status='in_progress',
        )
        ProjectTaskAssignment.objects.create(task=task, user=self.worker)

        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'project'},
        )
        self.assertEqual(data['metrics']['lead_count'], 1)
        self.assertEqual(data['metrics']['worker_count'], 1)
        by_name = {e['full_name']: e for e in data['employees']}
        self.assertEqual(by_name['Phạm PM']['lead_count'], 1)
        self.assertEqual(by_name['Trần Worker']['worker_count'], 1)

    def test_role_filter_lead_only(self):
        ConstructionWork.objects.create(
            name='CV',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            role='lead',
            sources={'construction'},
        )
        self.assertEqual(data['metrics']['lead_count'], 1)
        self.assertEqual(data['metrics']['worker_count'], 0)
        self.assertEqual(len(data['employees']), 1)

    def test_date_overlap_excludes_outside_range(self):
        ConstructionWork.objects.create(
            name='Old',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(date(2026, 1, 1)),
            end_date=self._tz(date(2026, 1, 5)),
            status='completed',
        )
        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'construction'},
        )
        self.assertEqual(data['metrics']['total_assignments'], 0)

    def test_maintenance_and_incident(self):
        pt = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            system_type=self.system,
            execution_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            leader=self.lead,
            status='active',
            so_thu_tu_dot=1,
        )
        UserBuildingAssignment.objects.create(
            personnel_task=pt,
            user=self.worker,
            building=self.building,
        )
        Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Mất điện',
            leader=self.lead,
            assigned_user_ids=[self.worker.id],
            execution_start=self._tz(self.day),
            execution_end=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'maintenance', 'incident'},
        )
        self.assertGreaterEqual(data['metrics']['total_assignments'], 4)
        details = StaffAssignmentStatsService.build_details(
            date_from=self.range[0],
            date_to=self.range[1],
            user_id=self.worker.id,
            role='worker',
        )
        self.assertTrue(all(i['role'] == 'worker' for i in details['items']))
        self.assertTrue(all(i['user_id'] == self.worker.id for i in details['items']))

    def test_department_group_filters_ky_thuat(self):
        external = User.objects.create_user(
            username='ext1',
            email='ext1@test.com',
            password='test',
            full_name='Lê Đội Ngoài',
            role=UserRole.TECHNICIAN,
            department='Đội ngoài',
            status='active',
            employee_code='NV010',
        )
        ConstructionWork.objects.create(
            name='CV KT',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        ConstructionWork.objects.create(
            name='CV ĐN',
            building_name='Site B',
            leader=external,
            employee_ids=[external.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        ky = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'construction'},
            department_group='ky_thuat',
        )
        names_ky = {e['full_name'] for e in ky['employees']}
        self.assertIn('Nguyễn Lead', names_ky)
        self.assertIn('Trần Worker', names_ky)
        self.assertNotIn('Lê Đội Ngoài', names_ky)

        dn = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'construction'},
            department_group='doi_ngoai',
        )
        names_dn = {e['full_name'] for e in dn['employees']}
        self.assertIn('Lê Đội Ngoài', names_dn)
        self.assertNotIn('Nguyễn Lead', names_dn)

    def test_merge_duplicate_full_name_accounts(self):
        """Cùng full_name, khác user_id → 1 dòng, ưu tiên bản có employee_code."""
        dup = User.objects.create_user(
            username='lead_dup',
            email='lead_dup@test.com',
            password='test',
            full_name='Nguyễn Lead',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            # không có employee_code
        )
        ConstructionWork.objects.create(
            name='CV A',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        ConstructionWork.objects.create(
            name='CV B',
            building_name='Site B',
            leader=dup,
            employee_ids=[],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'construction'},
            department_group='ky_thuat',
        )
        leads = [e for e in data['employees'] if e['full_name'] == 'Nguyễn Lead']
        self.assertEqual(len(leads), 1)
        self.assertEqual(leads[0]['employee_code'], 'NV001')
        self.assertEqual(leads[0]['lead_count'], 2)
        self.assertIn(dup.id, leads[0]['linked_user_ids'])
        self.assertIn(self.lead.id, leads[0]['linked_user_ids'])

    def test_open_ended_incident_only_counts_start_day(self):
        """Thiếu ngày kết thúc → chỉ tính ngày bắt đầu (khớp Lịch công tác)."""
        Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Sự cố kéo dài',
            leader=self.lead,
            assigned_user_ids=[self.worker.id],
            execution_start=self._tz(date(2026, 6, 20)),
            execution_end=None,
            status='in_progress',
        )
        # Tháng 7: không overlap vì end = start (20/6)
        july = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'incident'},
        )
        self.assertEqual(july['metrics']['total_assignments'], 0)

        # Đúng ngày bắt đầu: vẫn thống kê được
        june_day = StaffAssignmentStatsService.build_summary(
            date_from=date(2026, 6, 20),
            date_to=date(2026, 6, 20),
            sources={'incident'},
        )
        self.assertGreaterEqual(june_day['metrics']['total_assignments'], 2)
        names = {e['full_name'] for e in june_day['employees']}
        self.assertIn('Nguyễn Lead', names)
        self.assertIn('Trần Worker', names)

    def test_daily_staffing_and_incident_assignment_counted(self):
        cw = ConstructionWork.objects.create(
            name='CW daily',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=2)),
            status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=cw,
            user=self.worker,
            work_date=self.day,
        )
        inc = Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Inc assign',
            leader=self.lead,
            assigned_user_ids=[],
            execution_start=self._tz(self.day),
            execution_end=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        IncidentAssignment.objects.create(incident=inc, user=self.worker)
        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'construction', 'incident'},
        )
        by_name = {e['full_name']: e for e in data['employees']}
        self.assertGreaterEqual(by_name['Trần Worker']['worker_count'], 2)

    def test_daily_staffing_hides_job_outside_staffed_days(self):
        """Đã lập lưới ngày: ngày không có NV → không thống kê lead/worker (khớp lịch)."""
        cw = ConstructionWork.objects.create(
            name='CW multi-day',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=5)),
            status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=cw,
            user=self.worker,
            work_date=self.day,
        )
        # Ngày khác trong span: có lưới nhưng trống → ẩn
        empty = StaffAssignmentStatsService.build_summary(
            date_from=self.day + timedelta(days=2),
            date_to=self.day + timedelta(days=2),
            sources={'construction'},
        )
        self.assertEqual(empty['metrics']['total_assignments'], 0)

        # Đúng ngày có staffing
        staffed = StaffAssignmentStatsService.build_summary(
            date_from=self.day,
            date_to=self.day,
            sources={'construction'},
        )
        self.assertGreaterEqual(staffed['metrics']['total_assignments'], 2)
        by_name = {e['full_name']: e for e in staffed['employees']}
        self.assertEqual(by_name['Nguyễn Lead']['lead_count'], 1)
        self.assertEqual(by_name['Trần Worker']['worker_count'], 1)

    def test_details_merge_lead_and_worker_same_job(self):
        ConstructionWork.objects.create(
            name='Lead và worker',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.lead.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        details = StaffAssignmentStatsService.build_details(
            date_from=self.range[0],
            date_to=self.range[1],
            user_id=self.lead.id,
            role='all',
            sources={'construction'},
        )
        self.assertEqual(details['total'], 1)
        item = details['items'][0]
        self.assertEqual(item['role'], 'both')
        self.assertIn('Người phụ trách', item['role_label'])
        self.assertIn('Nhân sự thực hiện', item['role_label'])

    def test_details_merge_dual_role_across_linked_accounts(self):
        """Cùng full_name, lead ở account A / worker ở account B → 1 dòng both."""
        dup = User.objects.create_user(
            username='lead_dup',
            email='lead_dup@test.com',
            password='test',
            full_name='Nguyễn Lead',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
        )
        ConstructionWork.objects.create(
            name='Dual linked',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[dup.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        details = StaffAssignmentStatsService.build_details(
            date_from=self.range[0],
            date_to=self.range[1],
            user_ids=[self.lead.id, dup.id],
            role='all',
            sources={'construction'},
        )
        self.assertEqual(details['total'], 1)
        self.assertEqual(details['items'][0]['role'], 'both')

        # Lọc lead vẫn thấy 1 dòng (có dual)
        as_lead = StaffAssignmentStatsService.build_details(
            date_from=self.range[0],
            date_to=self.range[1],
            user_ids=[self.lead.id, dup.id],
            role='lead',
            sources={'construction'},
        )
        self.assertEqual(as_lead['total'], 1)
        self.assertEqual(as_lead['items'][0]['role'], 'both')
