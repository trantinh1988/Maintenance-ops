"""Số ngày đi làm / nghỉ phép từ đầu năm đến một mốc, lấy từ Timesheet."""
from datetime import date

from django.test import TestCase
from rest_framework.test import APIClient

from app.models import Timesheet, User
from app.services.hr_services import summarize_year_to_date_attendance


class YearToDateAttendanceTests(TestCase):
    def setUp(self):
        self.employee = User.objects.create_user(
            username='emp_ytd',
            email='emp_ytd@test.com',
            password='test',
            full_name='NV Năm nay',
            role='technician',
        )
        self.as_of = date(2026, 3, 10)

    def _cell(self, day, status, month=3, year=2026):
        Timesheet.objects.create(
            employee=self.employee,
            year=year,
            month=month,
            day=day,
            status=status,
            source=Timesheet.Source.AUTO,
        )

    def test_counts_work_leave_and_half_days_up_to_as_of(self):
        self._cell(1, Timesheet.AttendanceStatus.FULL)
        self._cell(2, Timesheet.AttendanceStatus.LEAVE)
        self._cell(3, Timesheet.AttendanceStatus.MORNING)
        self._cell(4, Timesheet.AttendanceStatus.AFTERNOON)
        self._cell(5, Timesheet.AttendanceStatus.ABSENT)
        self._cell(6, Timesheet.AttendanceStatus.HOLIDAY)
        self._cell(11, Timesheet.AttendanceStatus.FULL)
        self._cell(1, Timesheet.AttendanceStatus.FULL, month=12, year=2025)

        result = summarize_year_to_date_attendance(self.as_of)
        stats = result['by_employee'][str(self.employee.id)]

        self.assertEqual(result['year'], 2026)
        self.assertEqual(result['as_of'], '2026-03-10')
        # FULL 1 + hai nửa buổi = 2 ngày đi làm; LEAVE 1 + hai nửa buổi = 2 ngày phép
        self.assertEqual(stats['work_days'], 2)
        self.assertEqual(stats['leave_days'], 2)

    def test_api_returns_summary_for_admin(self):
        admin = User.objects.create_user(
            username='admin_ytd',
            email='admin_ytd@test.com',
            password='test',
            full_name='Admin',
            role='admin',
        )
        self._cell(1, Timesheet.AttendanceStatus.FULL)
        client = APIClient()
        client.force_authenticate(user=admin)
        response = client.get('/api/hr/timesheets/year-to-date/')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIn('by_employee', response.data)
        self.assertIn('as_of', response.data)
        self.assertIn(str(self.employee.id), response.data['by_employee'])
