"""HR overview: NV trên lịch dự án hôm nay không được xếp vào Văn phòng."""
from datetime import date
from unittest.mock import patch

from django.test import TestCase

from app.constants import UserRole
from app.models import (
    Building,
    Organization,
    Project,
    ProjectPhase,
    ProjectTask,
    ProjectTaskDailyStaffing,
    User,
)
from app.services.hr_overview_service import HROverviewService


class HrOverviewProjectOnsiteTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Org HR', code='ORG-HR')
        self.building = Building.objects.create(
            organization=self.org,
            name='Coopmart Bình Dương',
            code='CM-BD',
        )
        self.worker = User.objects.create_user(
            username='hr_kt_1',
            email='hr_kt_1@test.com',
            password='test',
            full_name='Phạm Minh Hiếu',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV-T1',
        )
        self.office_only = User.objects.create_user(
            username='hr_kt_2',
            email='hr_kt_2@test.com',
            password='test',
            full_name='Nguyễn Văn Hoàng',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV-T2',
        )
        # Tài khoản Quản trị trùng tên, không có mã NV — không được vào Văn phòng
        self.admin_login = User.objects.create_user(
            username='hr_kt_2_login',
            email='hr_kt_2_login@test.com',
            password='test',
            full_name='Nguyễn Văn Hoàng',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
        )
        self.project = Project.objects.create(
            code='HR-P1',
            name='Dự án CM BD',
            building=self.building,
            status='in_progress',
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project, name='Phase 1', order=1,
        )
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Thi công',
            start_date=date(2026, 7, 27),
            due_date=date(2026, 7, 27),
            # Task đã hoàn thành nhưng dự án vẫn đang thực hiện —
            # Lịch công tác dùng project.status, không dùng task.status.
            status='completed',
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task,
            user=self.worker,
            work_date=date(2026, 7, 27),
        )

    @patch('app.services.hr_overview_service.timezone.localdate', return_value=date(2026, 7, 27))
    @patch('app.services.hr_overview_service._is_after_business_hours', return_value=False)
    def test_completed_task_active_project_counts_as_onsite(self, _after, _today):
        payload = HROverviewService.build_day(date(2026, 7, 27))
        kt = payload['ky_thuat']
        office_ids = {row['user_id'] for row in kt.get('at_office_list', [])}
        onsite_ids = {
            uid
            for row in kt.get('on_site_list', [])
            for uid in row.get('user_ids', [])
        }

        self.assertIn(self.worker.id, onsite_ids)
        self.assertNotIn(self.worker.id, office_ids)
        self.assertIn(self.office_only.id, office_ids)
        self.assertNotIn(self.admin_login.id, office_ids)
        self.assertEqual(kt['on_site'], 1)
        self.assertEqual(kt['at_office'], 1)

        buildings = {row['building'] for row in kt.get('on_site_list', [])}
        self.assertIn('Coopmart Bình Dương', buildings)

    @patch('app.services.hr_overview_service.timezone.localdate', return_value=date(2026, 7, 27))
    @patch('app.services.hr_overview_service._is_after_business_hours', return_value=False)
    def test_closed_project_does_not_count_as_onsite(self, _after, _today):
        self.project.status = 'closed'
        self.project.save(update_fields=['status'])

        payload = HROverviewService.build_day(date(2026, 7, 27))
        kt = payload['ky_thuat']
        office_ids = {row['user_id'] for row in kt.get('at_office_list', [])}
        onsite_ids = {
            uid
            for row in kt.get('on_site_list', [])
            for uid in row.get('user_ids', [])
        }

        self.assertNotIn(self.worker.id, onsite_ids)
        self.assertIn(self.worker.id, office_ids)
