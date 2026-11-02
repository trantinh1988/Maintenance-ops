"""Luật nghiệp vụ menu Quản lý nhân sự: Tổng quan, Chấm công, Nghỉ phép, Ngày lễ, Thống kê KPI."""
from datetime import date
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import LeaveRequest, PublicHoliday, Timesheet, User
from app.services.hr_overview_service import HROverviewService


def _employee(username, code, **extra):
    defaults = {
        'email': f'{username}@test.com',
        'password': 'test',
        'full_name': username,
        'role': UserRole.TECHNICIAN,
        'department': 'Kỹ thuật',
        'status': 'active',
        'employee_code': code,
    }
    defaults.update(extra)
    return User.objects.create_user(username=username, **defaults)


class HrApiTestBase(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username='hr_admin', email='hr_admin@test.com', password='test',
            full_name='Quản trị', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.emp = _employee('nv_a', 'NV-A1')


class LeaveRequestRulesTests(HrApiTestBase):
    def test_month_filter_includes_leave_spanning_months(self):
        LeaveRequest.objects.create(
            employee=self.emp, start_date=date(2026, 6, 29), end_date=date(2026, 7, 2),
            leave_type='MULTI_DAY', status=LeaveRequest.Status.PENDING,
        )
        res = self.client.get('/api/hr/leave-requests/', {'year': 2026, 'month': 7})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()), 1)

    def test_overlapping_leave_rejected(self):
        LeaveRequest.objects.create(
            employee=self.emp, start_date=date(2026, 7, 6), end_date=date(2026, 7, 8),
            leave_type='MULTI_DAY', status=LeaveRequest.Status.APPROVED,
        )
        res = self.client.post('/api/hr/leave-requests/', {
            'employee': self.emp.id, 'start_date': '2026-07-08', 'end_date': '2026-07-08',
            'leave_type': 'FULL_DAY',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('start_date', res.json())

    def test_leave_after_termination_rejected(self):
        self.emp.is_terminated = True
        self.emp.termination_date = date(2026, 7, 10)
        self.emp.save()
        res = self.client.post('/api/hr/leave-requests/', {
            'employee': self.emp.id, 'start_date': '2026-07-10', 'end_date': '2026-07-10',
            'leave_type': 'FULL_DAY',
        }, format='json')
        self.assertEqual(res.status_code, 400)

    def test_approved_leave_skips_holiday_cells(self):
        PublicHoliday.objects.create(date=date(2026, 9, 2), name='Quốc khánh')
        leave = LeaveRequest.objects.create(
            employee=self.emp, start_date=date(2026, 9, 1), end_date=date(2026, 9, 3),
            leave_type='MULTI_DAY', status=LeaveRequest.Status.PENDING,
        )
        res = self.client.post(f'/api/hr/leave-requests/{leave.id}/approve/')
        self.assertEqual(res.status_code, 200)
        days = set(Timesheet.objects.filter(employee=self.emp, year=2026, month=9).values_list('day', flat=True))
        self.assertEqual(days, {1, 3})


class TimesheetRulesTests(HrApiTestBase):
    def test_bulk_update_rejects_invalid_status_and_holiday(self):
        ok = Timesheet.objects.create(employee=self.emp, year=2026, month=7, day=6, status='FULL')
        on_holiday = Timesheet.objects.create(employee=self.emp, year=2026, month=7, day=7, status='FULL')
        PublicHoliday.objects.bulk_create([PublicHoliday(date=date(2026, 7, 7), name='Lễ')])
        res = self.client.post('/api/hr/timesheets/bulk_update/', {'updates': [
            {'id': ok.id, 'status': 'BOGUS'},
            {'id': on_holiday.id, 'status': 'LEAVE'},
            {'id': ok.id, 'status': 'MORNING'},
        ]}, format='json')
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body['updated'], [ok.id])
        self.assertEqual(len(body['errors']), 2)
        on_holiday.refresh_from_db()
        self.assertEqual(on_holiday.status, 'FULL')

    def test_deleting_holiday_restores_cells_in_initialized_month(self):
        holiday = PublicHoliday.objects.create(date=date(2026, 7, 8), name='Nghỉ bù')
        Timesheet.objects.create(employee=self.emp, year=2026, month=7, day=6, status='FULL')
        res = self.client.delete(f'/api/hr/holidays/{holiday.id}/')
        self.assertEqual(res.status_code, 204)
        cell = Timesheet.objects.get(employee=self.emp, year=2026, month=7, day=8)
        self.assertEqual(cell.status, 'FULL')

    def test_summary_counts_standard_days_and_pending(self):
        PublicHoliday.objects.create(date=date(2026, 9, 2), name='Quốc khánh')
        Timesheet.objects.create(employee=self.emp, year=2026, month=9, day=1, status='FULL')
        Timesheet.objects.create(employee=self.emp, year=2026, month=9, day=3, status='MORNING')
        LeaveRequest.objects.create(
            employee=self.emp, start_date=date(2026, 9, 10), end_date=date(2026, 9, 10),
            leave_type='FULL_DAY', status=LeaveRequest.Status.PENDING,
        )
        res = self.client.get('/api/hr/timesheets/summary/', {'year': 2026, 'month': 9})
        self.assertEqual(res.status_code, 200)
        data = res.json()
        # Tháng 9/2026: 30 ngày − 4 Chủ nhật − 1 ngày lễ
        self.assertEqual(data['standard_days'], 25)
        self.assertEqual(data['employees'], 1)
        self.assertTrue(data['initialized'])
        self.assertEqual(data['work_days'], 1.5)
        self.assertEqual(data['leave_days'], 0.5)
        self.assertEqual(data['pending_leaves'], 1)


@patch('app.services.hr_overview_service._is_after_business_hours', return_value=False)
class HrOverviewRulesTests(TestCase):
    def setUp(self):
        self.emp = _employee('nv_ov', 'NV-OV1')

    def test_month_average_uses_elapsed_working_days(self, _after):
        PublicHoliday.objects.create(date=date(2026, 10, 10), name='Nghỉ bù')
        for day in range(1, 15):
            d = date(2026, 10, day)
            if d.weekday() == 6 or day == 10:
                continue
            Timesheet.objects.create(employee=self.emp, year=2026, month=10, day=day, status='FULL')
        with patch('django.utils.timezone.localdate', return_value=date(2026, 10, 14)):
            data = HROverviewService.build_month(2026, 10)
        att = data['attendance']
        # 1–14/10 trừ CN 4, 11 và ngày lễ 10 = 11 ngày; mỗi ngày 1 người đi làm
        self.assertEqual(att['elapsed_days'], 11)
        self.assertEqual(att['present'], 1.0)
        self.assertEqual(att['working_days'], 26)

    def test_day_insights_flag_pending_leave_and_uninitialized_timesheet(self, _after):
        LeaveRequest.objects.create(
            employee=self.emp, start_date=date(2026, 10, 20), end_date=date(2026, 10, 20),
            leave_type='FULL_DAY', status=LeaveRequest.Status.PENDING,
        )
        with patch('django.utils.timezone.localdate', return_value=date(2026, 10, 14)):
            data = HROverviewService.build_day(date(2026, 10, 14), detailed=True)
        keys = {item['key'] for item in data['insights']}
        self.assertIn('pending_leaves', keys)
        self.assertIn('timesheet_not_initialized', keys)
        self.assertEqual(data['attendance']['not_marked'], 1)

    def test_terminated_counts_only_current_month(self, _after):
        _employee('nv_old', 'NV-OLD', is_terminated=True, termination_date=date(2025, 3, 1), status='inactive')
        _employee('nv_new', 'NV-NEW', is_terminated=True, termination_date=date(2026, 10, 5), status='inactive')
        with patch('django.utils.timezone.localdate', return_value=date(2026, 10, 14)):
            data = HROverviewService.build_day(date(2026, 10, 14))
        self.assertEqual(data['workforce']['terminated'], 1)

    def test_sunday_has_no_expected_attendance(self, _after):
        with patch('django.utils.timezone.localdate', return_value=date(2026, 10, 11)):
            data = HROverviewService.build_day(date(2026, 10, 11), detailed=True)
        self.assertTrue(data['day_info']['is_sunday'])
        self.assertEqual(data['attendance']['not_marked'], 0)


class StaffStatsAccessTests(TestCase):
    def test_stats_requires_schedule_permission(self):
        keeper = User.objects.create_user(
            username='kho', email='kho@test.com', password='test',
            full_name='Thủ kho', role='warehouse_keeper',
        )
        client = APIClient()
        client.force_authenticate(keeper)
        res = client.get('/api/work-schedule/staff-assignment-stats/', {
            'date_from': '2026-10-01', 'date_to': '2026-10-31',
        })
        self.assertEqual(res.status_code, 403)

    def test_same_name_without_link_is_not_merged(self):
        from app.services.staff_assignment_stats_service import StaffAssignmentStatsService

        a = _employee('trung_ten_a', 'NV-TT1', full_name='Trùng Tên')
        b = _employee('trung_ten_b', 'NV-TT2', full_name='Trùng Tên')
        _, id_to_canonical, _ = StaffAssignmentStatsService._canonical_user_map([a.id, b.id])
        self.assertNotEqual(id_to_canonical[a.id], id_to_canonical[b.id])

        login = User.objects.create_user(
            username='trung_ten_login', email='tt_login@test.com', password='test',
            full_name='Trùng Tên', role='manager', staff_profile=a,
        )
        _, id_to_canonical, linked = StaffAssignmentStatsService._canonical_user_map([a.id, login.id])
        self.assertEqual(id_to_canonical[login.id], a.id)
        self.assertEqual(sorted(linked[a.id]), sorted([a.id, login.id]))
