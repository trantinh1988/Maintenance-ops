"""HR overview: chỉ đếm PT sự cố gắn Incident; Repair dùng staffing theo ngày."""
from datetime import date, datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.test import TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import (
    Building,
    Equipment,
    Incident,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Repair,
    RepairDailyStaffing,
    SystemType,
    User,
    UserBuildingAssignment,
)
from app.services.hr_overview_service import HROverviewService

VN = ZoneInfo('Asia/Ho_Chi_Minh')


def _dt(y, m, d, hh=8, mm=0):
    return timezone.make_aware(datetime(y, m, d, hh, mm), VN)


class HrOverviewIncidentOnsiteTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Org HR Inc', code='ORG-HRI')
        self.building = Building.objects.create(
            organization=self.org,
            name='Co.opmart Rạch Miễu',
            code='COP-RM',
        )
        self.system = SystemType.objects.create(name='Camera', code='CAM')
        self.nam = User.objects.create_user(
            username='hr_nam',
            email='hr_nam@test.com',
            password='test',
            full_name='Trương Văn Nam',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV-N1',
        )
        self.chi = User.objects.create_user(
            username='hr_chi',
            email='hr_chi@test.com',
            password='test',
            full_name='Võ Hoàng Chí',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV-C1',
        )
        self.phat = User.objects.create_user(
            username='hr_phat',
            email='hr_phat@test.com',
            password='test',
            full_name='Đàm Trung Phát',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
            status='active',
            employee_code='NV-P1',
        )
        self.day = date(2026, 7, 28)

    def _onsite_names(self, payload):
        for row in payload['ky_thuat'].get('on_site_list') or []:
            if row.get('building') == self.building.name:
                return row.get('full_name') or ''
        return ''

    @patch('app.services.hr_overview_service.timezone.localdate', return_value=date(2026, 7, 28))
    @patch('app.services.hr_overview_service._is_after_business_hours', return_value=False)
    def test_orphan_incident_pt_not_counted(self, _after, _today):
        incident = Incident.objects.create(
            title='COP_RM-26-003',
            building=self.building,
            system_type=self.system,
            status='in_progress',
            execution_start=_dt(2026, 7, 28, 8),
            execution_end=_dt(2026, 7, 28, 11),
            leader=self.nam,
            assigned_user_ids=[self.nam.id, self.phat.id],
        )
        linked = PersonnelTask.objects.create(
            building=self.building,
            incident=incident,
            work_type='incident',
            system_type=self.system,
            execution_date=_dt(2026, 7, 28, 8),
            end_date=_dt(2026, 7, 28, 11),
            description='COP_RM-26-003 | Camera',
            status='in_progress',
        )
        for uid in (self.nam.id, self.phat.id):
            UserBuildingAssignment.objects.create(
                personnel_task=linked, user_id=uid, building=self.building, status='active',
            )
            PersonnelTaskDailyStaffing.objects.create(
                personnel_task=linked, user_id=uid, work_date=self.day, shift='am',
            )

        orphan = PersonnelTask.objects.create(
            building=self.building,
            incident=None,
            work_type='incident',
            system_type=self.system,
            execution_date=_dt(2026, 7, 27, 8),
            end_date=_dt(2026, 7, 28, 7),
            description='COP_RM-26-003 | test',
            status='in_progress',
        )
        UserBuildingAssignment.objects.create(
            personnel_task=orphan, user=self.chi, building=self.building, status='active',
        )
        PersonnelTaskDailyStaffing.objects.create(
            personnel_task=orphan, user=self.chi, work_date=self.day, shift='am',
        )

        payload = HROverviewService.build_day(self.day)
        names = self._onsite_names(payload)
        self.assertIn('Trương Văn Nam', names)
        self.assertIn('Đàm Trung Phát', names)
        self.assertNotIn('Võ Hoàng Chí', names)


class HrOverviewRepairDailyStaffingTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name='Org HR Rp', code='ORG-HRR')
        self.building = Building.objects.create(
            organization=self.org, name='Sense City Test', code='SC-T',
        )
        self.system = SystemType.objects.create(name='Camera RP', code='CAM-RP')
        self.day = date(2026, 7, 28)
        self.a = User.objects.create_user(
            username='rp_a', email='rp_a@test.com', password='test',
            full_name='NV A', role=UserRole.TECHNICIAN, department='Kỹ thuật', status='active',
            employee_code='NV-A1',
        )
        self.b = User.objects.create_user(
            username='rp_b', email='rp_b@test.com', password='test',
            full_name='NV B', role=UserRole.TECHNICIAN, department='Kỹ thuật', status='active',
            employee_code='NV-B1',
        )
        self.equipment = Equipment.objects.create(
            name='EQ1', building=self.building, system_type=self.system,
        )

    @patch('app.services.hr_overview_service.timezone.localdate', return_value=date(2026, 7, 28))
    @patch('app.services.hr_overview_service._is_after_business_hours', return_value=False)
    def test_repair_uses_daily_staffing_not_full_pool(self, _after, _today):
        repair = Repair.objects.create(
            equipment=self.equipment,
            building_name=self.building.name,
            repair_location='at_site',
            status='in_progress',
            receive_date=_dt(2026, 7, 27, 8),
            expected_return_date=_dt(2026, 7, 29, 17),
            assigned_to_ids=[self.a.id, self.b.id],
        )
        # Chỉ A được gán ngày 28; B chỉ ngày 27 (vẫn nằm trong assigned_to_ids union)
        RepairDailyStaffing.objects.create(
            repair=repair, user=self.a, work_date=self.day, shift='full',
        )
        RepairDailyStaffing.objects.create(
            repair=repair, user=self.b, work_date=self.day - timedelta(days=1), shift='full',
        )

        payload = HROverviewService.build_day(self.day)
        onsite = {
            uid
            for row in payload['ky_thuat'].get('on_site_list') or []
            for uid in row.get('user_ids') or []
        }
        self.assertIn(self.a.id, onsite)
        self.assertNotIn(self.b.id, onsite)

    @patch('app.services.hr_overview_service.timezone.localdate', return_value=date(2026, 7, 28))
    @patch('app.services.hr_overview_service._is_after_business_hours', return_value=False)
    def test_repair_login_account_counts_as_linked_profile(self, _after, _today):
        """Tài khoản đăng nhập đã liên kết, không mã NV, vẫn tính vào hồ sơ Kỹ thuật."""
        clone = User.objects.create_user(
            username='rp_b_login', email='rp_b_login@test.com', password='test',
            full_name='NV B', role=UserRole.TECHNICIAN, department='Kỹ thuật', status='active',
            staff_profile=self.b,
        )
        repair = Repair.objects.create(
            equipment=self.equipment,
            building_name='Mobifone Bắc Hải',
            repair_location='at_site',
            status='in_progress',
            receive_date=_dt(2026, 7, 28, 8),
            expected_return_date=_dt(2026, 7, 28, 17),
            assigned_to_ids=[self.a.id, clone.id],
        )
        RepairDailyStaffing.objects.create(
            repair=repair, user=self.a, work_date=self.day, shift='full',
        )
        RepairDailyStaffing.objects.create(
            repair=repair, user=clone, work_date=self.day, shift='full',
        )

        payload = HROverviewService.build_day(self.day)
        kt = payload['ky_thuat']
        onsite_ids = {
            uid
            for row in kt.get('on_site_list') or []
            for uid in row.get('user_ids') or []
        }
        office_ids = {row['user_id'] for row in kt.get('at_office_list') or []}
        self.assertIn(self.a.id, onsite_ids)
        self.assertIn(self.b.id, onsite_ids)
        self.assertNotIn(clone.id, onsite_ids)
        self.assertNotIn(self.b.id, office_ids)
        line = next(
            (row.get('full_name') or '')
            for row in kt.get('on_site_list') or []
            if row.get('building') == 'Mobifone Bắc Hải'
        )
        self.assertIn('NV A', line)
        self.assertIn('NV B', line)
