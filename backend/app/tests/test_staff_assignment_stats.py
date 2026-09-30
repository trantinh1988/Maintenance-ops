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
        """Dự án: TH theo lưới; PM = Người phụ trách."""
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
        from app.models import ProjectTaskDailyStaffing
        ProjectTaskDailyStaffing.objects.create(
            task=task,
            user=self.worker,
            work_date=self.day,
        )
        ProjectTaskDailyStaffing.objects.create(
            task=task,
            user=self.pm,
            work_date=self.day,
        )

        data = StaffAssignmentStatsService.build_summary(
            date_from=self.day,
            date_to=self.day,
            sources={'project'},
        )
        by_name = {e['full_name']: e for e in data['employees']}
        self.assertEqual(by_name['Phạm PM']['lead_count'], 1)
        self.assertEqual(by_name['Trần Worker']['worker_count'], 1)

        # Không có ai trên lưới ngày khác → không thống kê
        other_day = self.day + timedelta(days=2)
        empty = StaffAssignmentStatsService.build_summary(
            date_from=other_day,
            date_to=other_day,
            sources={'project'},
        )
        self.assertEqual(empty['metrics']['total_assignments'], 0)
        self.assertNotIn('Phạm PM', {e['full_name'] for e in empty['employees']})

    def test_project_manager_alias_account_counts_as_lead(self):
        """PM gắn tài khoản .pm trùng tên NV trên lưới → NV được tính CV Phụ trách + KPI PT."""
        from app.models import ProjectTaskDailyStaffing

        pm_account = User.objects.create_user(
            username='nam.pm',
            email='nam.pm@test.com',
            password='test',
            full_name='Trương Văn Nam',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            # không có employee_code — giống tài khoản quản lý dự án
        )
        tech = User.objects.create_user(
            username='nam_nv',
            email='nam_nv@test.com',
            password='test',
            full_name='Trương Văn Nam',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV076',
        )
        project = Project.objects.create(
            code='PRJ-PM-ALIAS',
            name='Dự án PM alias',
            building=self.building,
            status='in_progress',
            start_date=self.day,
            planned_end_date=self.day + timedelta(days=30),
            project_manager=pm_account,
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
        ProjectTaskDailyStaffing.objects.create(task=task, user=tech, work_date=self.day)

        data = StaffAssignmentStatsService.build_summary(
            date_from=self.day,
            date_to=self.day,
            sources={'project'},
        )
        by_code = {e['employee_code']: e for e in data['employees']}
        self.assertIn('NV076', by_code)
        row = by_code['NV076']
        self.assertEqual(row['lead_count'], 1)
        self.assertEqual(row['worker_count'], 1)
        self.assertEqual(row['by_source'].get('project'), 1)
        # PT 2.4 + TH 1.1 = 3.5 (1 ngày)
        self.assertAlmostEqual(row['kpi_score'], 3.5, places=2)

    def test_project_manager_not_on_grid_still_gets_lead_kpi(self):
        """PM không tick lưới nhưng dự án có phân công → vẫn đếm Người phụ trách."""
        from app.models import ProjectTaskDailyStaffing

        project = Project.objects.create(
            code='PRJ-PM-OFFGRID',
            name='Dự án PM off-grid',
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
        ProjectTaskDailyStaffing.objects.create(
            task=task,
            user=self.worker,
            work_date=self.day,
        )

        data = StaffAssignmentStatsService.build_summary(
            date_from=self.day,
            date_to=self.day,
            sources={'project'},
        )
        by_name = {e['full_name']: e for e in data['employees']}
        self.assertEqual(by_name['Phạm PM']['lead_count'], 1)
        self.assertEqual(by_name['Phạm PM']['worker_count'], 0)
        # PT only: 2.0 × 1.2 × 1 ngày = 2.4
        self.assertAlmostEqual(by_name['Phạm PM']['kpi_score'], 2.4, places=2)
        self.assertEqual(by_name['Trần Worker']['worker_count'], 1)
        self.assertEqual(by_name['Trần Worker']['lead_count'], 0)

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

    def test_maintenance_same_site_multi_system_counts_once(self):
        """Cùng công trình, nhiều hệ thống, cùng ngày → đếm 1 (khớp Lịch công tác)."""
        sys2 = SystemType.objects.create(name='Cơ', code='CO')
        for st in (self.system, sys2):
            pt = PersonnelTask.objects.create(
                building=self.building,
                work_type='maintenance',
                system_type=st,
                execution_date=self._tz(self.day),
                end_date=self._tz(self.day),
                leader=self.lead,
                status='active',
                so_thu_tu_dot=1,
            )
            UserBuildingAssignment.objects.create(
                personnel_task=pt,
                user=self.worker,
                building=self.building,
            )

        data = StaffAssignmentStatsService.build_summary(
            date_from=self.day,
            date_to=self.day,
            sources={'maintenance'},
        )
        # 1 cluster / người: lead + worker = 2 lượt (không phải 4)
        self.assertEqual(data['metrics']['total_assignments'], 2)
        self.assertEqual(data['metrics']['lead_count'], 1)
        self.assertEqual(data['metrics']['worker_count'], 1)
        by_name = {e['full_name']: e for e in data['employees']}
        self.assertEqual(by_name['Nguyễn Lead']['lead_count'], 1)
        self.assertEqual(by_name['Nguyễn Lead']['by_source']['maintenance'], 1)
        self.assertEqual(by_name['Trần Worker']['worker_count'], 1)
        self.assertEqual(by_name['Trần Worker']['by_source']['maintenance'], 1)

        details = StaffAssignmentStatsService.build_details(
            date_from=self.day,
            date_to=self.day,
            user_id=self.worker.id,
            role='worker',
            sources={'maintenance'},
        )
        self.assertEqual(details['total'], 1)
        self.assertIn('Điện', details['items'][0]['title'])
        self.assertIn('Cơ', details['items'][0]['title'])

    def test_maintenance_plan_span_uses_only_staffed_day(self):
        """Đợt BT span dài nhưng lưới chỉ 1 ngày → nhật ký/KPI theo đúng 1 ngày đó."""
        plan_start = date(2026, 1, 1)
        staffed = date(2026, 4, 1)
        pt = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            system_type=self.system,
            execution_date=self._tz(plan_start),
            end_date=self._tz(staffed, 17),
            leader=self.lead,
            status='active',
            so_thu_tu_dot=4,
        )
        UserBuildingAssignment.objects.create(
            personnel_task=pt,
            user=self.lead,
            building=self.building,
        )
        PersonnelTaskDailyStaffing.objects.create(
            personnel_task=pt,
            user=self.lead,
            work_date=staffed,
            shift='full',
        )
        data = StaffAssignmentStatsService.build_summary(
            date_from=date(2026, 1, 1),
            date_to=date(2026, 12, 31),
            sources={'maintenance'},
            user_ids=[self.lead.id],
        )
        by_name = {e['full_name']: e for e in data['employees']}
        self.assertAlmostEqual(by_name['Nguyễn Lead']['assigned_days'], 1.0, places=2)
        # Both PT+TH trên cùng ngày: (0.7×1.2 + 0.85×1.0) × 1 = 1.69
        self.assertAlmostEqual(by_name['Nguyễn Lead']['kpi_score'], 1.69, places=2)

        details = StaffAssignmentStatsService.build_details(
            date_from=date(2026, 1, 1),
            date_to=date(2026, 12, 31),
            user_id=self.lead.id,
            sources={'maintenance'},
        )
        self.assertEqual(details['total'], 1)
        item = details['items'][0]
        self.assertEqual(item['date_from'], '2026-04-01')
        self.assertEqual(item['date_to'], '2026-04-01')
        self.assertEqual(item['role'], 'both')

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

        # Đúng ngày có staffing: worker tick; lead vẫn đếm CV Phụ trách (credit 1 ngày)
        staffed = StaffAssignmentStatsService.build_summary(
            date_from=self.day,
            date_to=self.day,
            sources={'construction'},
        )
        self.assertGreaterEqual(staffed['metrics']['total_assignments'], 2)
        by_name = {e['full_name']: e for e in staffed['employees']}
        self.assertEqual(by_name['Nguyễn Lead']['lead_count'], 1)
        self.assertAlmostEqual(by_name['Nguyễn Lead']['assigned_days'], 1.0, places=2)
        self.assertEqual(by_name['Trần Worker']['worker_count'], 1)

    def test_construction_gap_days_on_grid_not_counted(self):
        """Giống CM Quảng Ngãi: đã lập lưới thì ngày trống (0/0) không tính vào Ngày PC / KPI."""
        start = date(2026, 6, 20)
        end = date(2026, 6, 28)
        cw = ConstructionWork.objects.create(
            name='Coopmart gap days',
            building_name='Coopmart Quảng Ngãi',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(start),
            end_date=self._tz(end, 17),
            status='completed',
        )
        # Có phân công: 20, 22–27 — trống 21 và 28 (như lưới F)
        staffed_days = [
            date(2026, 6, 20),
            date(2026, 6, 22),
            date(2026, 6, 23),
            date(2026, 6, 24),
            date(2026, 6, 25),
            date(2026, 6, 26),
            date(2026, 6, 27),
        ]
        for d in staffed_days:
            ConstructionWorkDailyStaffing.objects.create(
                construction_work=cw,
                user=self.lead,
                work_date=d,
                shift='full',
            )
            ConstructionWorkDailyStaffing.objects.create(
                construction_work=cw,
                user=self.worker,
                work_date=d,
                shift='full',
            )

        data = StaffAssignmentStatsService.build_summary(
            date_from=start,
            date_to=end,
            sources={'construction'},
        )
        by_name = {e['full_name']: e for e in data['employees']}
        # Span lịch = 9 ngày; ngày tick = 7 — không cộng 21/06 và 28/06
        self.assertAlmostEqual(by_name['Trần Worker']['assigned_days'], 7.0, places=2)
        self.assertAlmostEqual(by_name['Nguyễn Lead']['assigned_days'], 7.0, places=2)
        # Worker KPI = 1.0 × 7
        self.assertAlmostEqual(by_name['Trần Worker']['kpi_score'], 7.0, places=2)
        # Lead: vừa PT vừa TH trên cùng CV × 7 ngày = (1.5×1.2 + 1.0)×7 = 2.8×7 = 19.6
        self.assertAlmostEqual(by_name['Nguyễn Lead']['kpi_score'], 19.6, places=2)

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

    def test_terminated_employee_visibility_by_filter_range(self):
        """
        Nghỉ từ 15/06/2026:
        - Năm 2026 / khoảng còn giao trước nghỉ → vẫn hiện
        - Tháng/ngày bắt đầu sau ngày nghỉ → ẩn
        - Năm sau → ẩn
        """
        self.worker.is_terminated = True
        self.worker.termination_date = date(2026, 6, 15)
        self.worker.status = 'inactive'
        self.worker.save(update_fields=[
            'is_terminated', 'termination_date', 'status',
        ])
        ConstructionWork.objects.create(
            name='Trước nghỉ',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(date(2026, 6, 1)),
            end_date=self._tz(date(2026, 6, 10)),
            status='completed',
        )
        ConstructionWork.objects.create(
            name='Sau nghỉ (lệch)',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(date(2026, 7, 1)),
            end_date=self._tz(date(2026, 7, 5)),
            status='in_progress',
        )

        year_2026 = StaffAssignmentStatsService.build_summary(
            date_from=date(2026, 1, 1),
            date_to=date(2026, 12, 31),
            sources={'construction'},
        )
        names_year = {e['full_name'] for e in year_2026['employees']}
        self.assertIn('Trần Worker', names_year)

        july = StaffAssignmentStatsService.build_summary(
            date_from=date(2026, 7, 1),
            date_to=date(2026, 7, 31),
            sources={'construction'},
        )
        names_july = {e['full_name'] for e in july['employees']}
        self.assertNotIn('Trần Worker', names_july)

        year_2027 = StaffAssignmentStatsService.build_summary(
            date_from=date(2027, 1, 1),
            date_to=date(2027, 12, 31),
            sources={'construction'},
        )
        names_2027 = {e['full_name'] for e in year_2027['employees']}
        self.assertNotIn('Trần Worker', names_2027)

    def test_kpi_non_project_weights_and_roles(self):
        """KPI = (W_PT/W_TH) × ngày phân công; chưa có lưới → span lịch."""
        ConstructionWork.objects.create(
            name='HM KPI',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=1)),
            status='in_progress',
        )
        # Lead vừa PT vừa TH trên cùng sửa chữa (1 ngày)
        Repair.objects.create(
            building_name='Site A',
            equipment_name='Máy bơm KPI',
            repair_location='at_site',
            receive_date=self._tz(self.day),
            expected_return_date=self._tz(self.day),
            assigned_to_ids=[self.lead.id],
            leader=self.lead,
            status='in_progress',
        )
        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'construction', 'repair'},
        )
        by_name = {e['full_name']: e for e in data['employees']}
        # HM span 2 ngày: PT 1.5×1.2×2=3.6; SC both (1.44+1.15)×1=2.59 → 6.19
        self.assertAlmostEqual(by_name['Nguyễn Lead']['kpi_score'], 6.19, places=2)
        # Worker HM: 1.0×2
        self.assertAlmostEqual(by_name['Trần Worker']['kpi_score'], 2.0, places=2)
        self.assertAlmostEqual(by_name['Trần Worker']['assigned_days'], 2.0, places=2)
        self.assertAlmostEqual(data['metrics']['total_kpi'], 8.19, places=2)

    def test_kpi_scales_with_daily_staffing_days(self):
        """Có lưới: sự cố 0.5 ngày < hạng mục nhỏ 10 ngày phân công."""
        from app.models import PersonnelTaskDailyStaffing

        cw = ConstructionWork.objects.create(
            name='HM 10 ngày',
            building_name='Site A',
            leader=self.lead,
            employee_ids=[self.worker.id],
            start_date=self._tz(self.day),
            end_date=self._tz(self.day + timedelta(days=14)),
            status='in_progress',
        )
        for offset in range(10):
            ConstructionWorkDailyStaffing.objects.create(
                construction_work=cw,
                user=self.worker,
                work_date=self.day + timedelta(days=offset),
                shift='full',
            )

        incident = Incident.objects.create(
            title='SC nửa ngày',
            building=self.building,
            system_type=self.system,
            leader=self.lead,
            assigned_user_ids=[self.worker.id],
            execution_start=self._tz(self.day),
            execution_end=self._tz(self.day),
            status='in_progress',
        )
        pt = PersonnelTask.objects.create(
            work_type='incident',
            incident=incident,
            building=self.building,
            system_type=self.system,
            leader=self.lead,
            execution_date=self._tz(self.day),
            end_date=self._tz(self.day),
            status='in_progress',
            from_execution_plan=False,
        )
        PersonnelTaskDailyStaffing.objects.create(
            personnel_task=pt,
            user=self.worker,
            work_date=self.day,
            shift='am',
        )

        data = StaffAssignmentStatsService.build_summary(
            date_from=self.range[0],
            date_to=self.range[1],
            sources={'construction', 'incident'},
            user_ids=[self.worker.id],
        )
        by_name = {e['full_name']: e for e in data['employees']}
        worker = by_name['Trần Worker']
        # HM TH 1.0×10 + Sự cố TH 1.3×0.5 = 10 + 0.65 = 10.65
        self.assertAlmostEqual(worker['assigned_days'], 10.5, places=2)
        self.assertAlmostEqual(worker['kpi_score'], 10.65, places=2)

    def test_kpi_project_same_day_not_multiplied_by_tasks(self):
        """Dự án: cùng 1 ngày trên nhiều Công việc chỉ tính 1 lần (trần 1.0)."""
        project = Project.objects.create(
            code='PRJ-KPI',
            name='Dự án KPI',
            building=self.building,
            status='in_progress',
            start_date=self.day,
            planned_end_date=self.day + timedelta(days=30),
            project_manager=self.pm,
        )
        phase = ProjectPhase.objects.create(project=project, name='P1', order=1)
        from app.models import ProjectTaskDailyStaffing

        for name in ('Task A', 'Task B'):
            task = ProjectTask.objects.create(
                project=project,
                phase=phase,
                name=name,
                start_date=self.day,
                due_date=self.day + timedelta(days=5),
                status='in_progress',
            )
            ProjectTaskDailyStaffing.objects.create(
                task=task,
                user=self.pm,
                work_date=self.day,
            )
            ProjectTaskDailyStaffing.objects.create(
                task=task,
                user=self.worker,
                work_date=self.day,
            )

        data = StaffAssignmentStatsService.build_summary(
            date_from=self.day,
            date_to=self.day,
            sources={'project'},
        )
        by_name = {e['full_name']: e for e in data['employees']}
        # 2 Công việc cùng 1 ngày → Ngày PC = 1, không nhân theo số CV
        self.assertEqual(by_name['Trần Worker']['worker_count'], 2)
        self.assertAlmostEqual(by_name['Trần Worker']['assigned_days'], 1.0, places=2)
        self.assertAlmostEqual(by_name['Phạm PM']['assigned_days'], 1.0, places=2)
        # PM: PT 2.4×1 + TH 1.1×1 = 3.5
        self.assertAlmostEqual(by_name['Phạm PM']['kpi_score'], 3.5, places=2)
        # Worker: 1.1×1 = 1.1
        self.assertAlmostEqual(by_name['Trần Worker']['kpi_score'], 1.1, places=2)

    def test_kpi_project_different_days_still_add(self):
        """Dự án: hai ngày khác nhau vẫn cộng ngày; sáng+chiều cùng ngày = 1.0."""
        project = Project.objects.create(
            code='PRJ-KPI-DAYS',
            name='Dự án KPI ngày',
            building=self.building,
            status='in_progress',
            start_date=self.day,
            planned_end_date=self.day + timedelta(days=30),
            project_manager=self.pm,
        )
        phase = ProjectPhase.objects.create(project=project, name='P1', order=1)
        from app.models import ProjectTaskDailyStaffing

        day2 = self.day + timedelta(days=1)
        task_a = ProjectTask.objects.create(
            project=project,
            phase=phase,
            name='Task A',
            start_date=self.day,
            due_date=day2,
            status='in_progress',
        )
        task_b = ProjectTask.objects.create(
            project=project,
            phase=phase,
            name='Task B',
            start_date=self.day,
            due_date=day2,
            status='in_progress',
        )
        ProjectTaskDailyStaffing.objects.create(
            task=task_a, user=self.worker, work_date=self.day, shift='am',
        )
        ProjectTaskDailyStaffing.objects.create(
            task=task_b, user=self.worker, work_date=self.day, shift='pm',
        )
        ProjectTaskDailyStaffing.objects.create(
            task=task_b, user=self.worker, work_date=day2, shift='full',
        )

        data = StaffAssignmentStatsService.build_summary(
            date_from=self.day,
            date_to=day2,
            sources={'project'},
        )
        by_name = {e['full_name']: e for e in data['employees']}
        worker = by_name['Trần Worker']
        # Ngày 1: sáng+chiều = 1.0; ngày 2: full = 1.0 → 2.0 ngày
        self.assertAlmostEqual(worker['assigned_days'], 2.0, places=2)
        self.assertAlmostEqual(worker['kpi_score'], 2.2, places=2)
