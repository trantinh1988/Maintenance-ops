"""Tests đồng bộ LeaveRequest ↔ Timesheet."""
from datetime import date

from django.test import TestCase

from app.models import LeaveRequest, Timesheet, User
from app.signals_hr import _rebuild_timesheet_sync_leaves


class TimesheetLeaveSyncTests(TestCase):
    def setUp(self):
        self.employee = User.objects.create_user(
            username='emp_leave',
            email='emp_leave@test.com',
            password='test',
            full_name='NV Nghỉ phép',
            role='technician',
        )

    def test_mark_leave_creates_timesheet_sync_leave(self):
        Timesheet.objects.create(
            employee=self.employee,
            year=2026,
            month=7,
            day=10,
            status=Timesheet.AttendanceStatus.LEAVE,
            source=Timesheet.Source.MANUAL,
        )
        leaves = LeaveRequest.objects.filter(
            employee=self.employee,
            source=LeaveRequest.Source.TIMESHEET_SYNC,
        )
        self.assertEqual(leaves.count(), 1)
        leave = leaves.get()
        self.assertEqual(leave.status, LeaveRequest.Status.APPROVED)
        self.assertEqual(leave.start_date, date(2026, 7, 10))
        self.assertEqual(leave.end_date, date(2026, 7, 10))
        self.assertEqual(leave.leave_type, LeaveRequest.LeaveType.FULL_DAY)

    def test_change_leave_to_full_removes_timesheet_sync_leave(self):
        ts = Timesheet.objects.create(
            employee=self.employee,
            year=2026,
            month=7,
            day=10,
            status=Timesheet.AttendanceStatus.LEAVE,
            source=Timesheet.Source.MANUAL,
        )
        self.assertTrue(
            LeaveRequest.objects.filter(
                employee=self.employee,
                source=LeaveRequest.Source.TIMESHEET_SYNC,
            ).exists()
        )

        ts.status = Timesheet.AttendanceStatus.FULL
        ts.source = Timesheet.Source.MANUAL
        ts.save()

        self.assertFalse(
            LeaveRequest.objects.filter(
                employee=self.employee,
                source=LeaveRequest.Source.TIMESHEET_SYNC,
            ).exists()
        )

    def test_change_to_full_cancels_orphan_manual_leave(self):
        leave = LeaveRequest.objects.create(
            employee=self.employee,
            start_date=date(2026, 7, 10),
            end_date=date(2026, 7, 10),
            leave_type=LeaveRequest.LeaveType.FULL_DAY,
            status=LeaveRequest.Status.APPROVED,
            source=LeaveRequest.Source.MANUAL,
            reason='Đơn tay',
        )
        ts = Timesheet.objects.get(
            employee=self.employee, year=2026, month=7, day=10,
        )
        self.assertEqual(ts.status, Timesheet.AttendanceStatus.LEAVE)
        self.assertEqual(ts.source, Timesheet.Source.LEAVE_SYNC)

        # Admin đổi ô về V cả ngày
        ts.status = Timesheet.AttendanceStatus.FULL
        ts.source = Timesheet.Source.MANUAL
        ts.save()

        leave.refresh_from_db()
        self.assertEqual(leave.status, LeaveRequest.Status.CANCELLED)

    def test_rebuild_groups_consecutive_leave_days(self):
        for day in (9, 10, 11):
            Timesheet.objects.create(
                employee=self.employee,
                year=2026,
                month=7,
                day=day,
                status=Timesheet.AttendanceStatus.LEAVE,
                source=Timesheet.Source.MANUAL,
            )
        leaves = list(
            LeaveRequest.objects.filter(
                employee=self.employee,
                source=LeaveRequest.Source.TIMESHEET_SYNC,
            ).order_by('start_date')
        )
        self.assertEqual(len(leaves), 1)
        self.assertEqual(leaves[0].leave_type, LeaveRequest.LeaveType.MULTI_DAY)
        self.assertEqual(leaves[0].start_date, date(2026, 7, 9))
        self.assertEqual(leaves[0].end_date, date(2026, 7, 11))

    def test_rebuild_helper_idempotent_when_no_leave_days(self):
        LeaveRequest.objects.create(
            employee=self.employee,
            start_date=date(2026, 7, 10),
            end_date=date(2026, 7, 10),
            leave_type=LeaveRequest.LeaveType.FULL_DAY,
            status=LeaveRequest.Status.APPROVED,
            source=LeaveRequest.Source.TIMESHEET_SYNC,
            reason='Cập nhật từ bảng công',
        )
        _rebuild_timesheet_sync_leaves(self.employee, 2026, 7)
        self.assertFalse(
            LeaveRequest.objects.filter(
                employee=self.employee,
                source=LeaveRequest.Source.TIMESHEET_SYNC,
            ).exists()
        )
