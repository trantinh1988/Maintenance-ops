"""Tổng quan Nhân sự: OT lấy từ phiếu OT (OvertimeSession) — cùng nguồn Lịch công tác."""
from datetime import date, datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.test import TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import OvertimeSession, OvertimeSessionMember, StaffTask, User
from app.services.hr_overview_service import HROverviewService

VN = ZoneInfo('Asia/Ho_Chi_Minh')
DAY = date(2026, 11, 10)


def _dt(day, hh, mm=0):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hh, mm), VN)


class HrOverviewOtSessionTests(TestCase):
    def setUp(self):
        def tech(username, name, code):
            return User.objects.create_user(
                username=username, email=f'{username}@test.com', password='test',
                full_name=name, role=UserRole.TECHNICIAN, department='Kỹ thuật',
                status='active', employee_code=code,
            )

        self.an = tech('hro_an', 'Nguyễn Văn An', 'NV-OT1')
        self.binh = tech('hro_binh', 'Lê Văn Bình', 'NV-OT2')
        self.cuong = tech('hro_cuong', 'Trần Văn Cường', 'NV-OT3')
        self.task = StaffTask.objects.create(
            source_type='incident', source_id=501, assignee=self.an,
            title='Sự cố camera', site_name='Co.opmart Rạch Miễu',
        )

    def _session(self, members, *, status, approval=OvertimeSession.APPROVAL_PRE, day=DAY, **extra):
        session = OvertimeSession.objects.create(
            source_type='incident', source_id=501, staff_task=self.task, lead=members[0],
            work_date=day, status=status, approval=approval, **extra,
        )
        for user in members:
            OvertimeSessionMember.objects.create(
                session=session, user=user,
                started_at=extra.get('started_at'),
            )
        return session

    def _day(self, *, after_hours):
        with patch('app.services.hr_overview_service.timezone.localdate', return_value=DAY), \
                patch('app.services.hr_overview_service._is_after_business_hours', return_value=after_hours):
            return HROverviewService.build_day(DAY, detailed=True)['ky_thuat']

    def test_running_session_counts_on_site_after_hours(self):
        self._session([self.an, self.binh], status=OvertimeSession.STATUS_OPEN, started_at=_dt(DAY, 17, 40))
        kt = self._day(after_hours=True)
        self.assertEqual(kt['on_site'], 2)
        self.assertEqual(kt['ot_running'], 2)
        names = {row['full_name'] for row in kt['ot_list']}
        self.assertEqual(names, {'Nguyễn Văn An', 'Lê Văn Bình'})
        row = kt['ot_list'][0]
        self.assertEqual(row['state'], 'running')
        self.assertEqual(row['state_label'], 'Đang OT')
        self.assertEqual(row['building'], 'Co.opmart Rạch Miễu')
        self.assertEqual(row['start'], '17:40')
        sites = {r['building']: r['user_ids'] for r in kt['on_site_list']}
        self.assertEqual(set(sites['Co.opmart Rạch Miễu']), {self.an.id, self.binh.id})

    def test_running_session_without_grid_counts_on_site_in_hours(self):
        """OT đột xuất (không có tên trên lưới) vẫn là ngoài công trình, không phải văn phòng."""
        self._session([self.an], status=OvertimeSession.STATUS_OPEN, started_at=_dt(DAY, 6, 0))
        kt = self._day(after_hours=False)
        self.assertEqual(kt['on_site'], 1)
        office = {p['user_id'] for p in kt['at_office_list']}
        self.assertNotIn(self.an.id, office)
        self.assertIn(self.cuong.id, office)

    def test_planned_pending_and_cancelled(self):
        self._session([self.an], status=OvertimeSession.STATUS_PLANNED, planned_start=_dt(DAY, 18, 0))
        self._session(
            [self.binh], status=OvertimeSession.STATUS_PLANNED, approval=OvertimeSession.APPROVAL_PENDING,
        )
        self._session([self.cuong], status=OvertimeSession.STATUS_CANCELLED)
        kt = self._day(after_hours=False)
        states = {row['user_id']: row for row in kt['ot_list']}
        self.assertEqual(states[self.an.id]['state'], 'planned')
        self.assertEqual(states[self.an.id]['start'], '18:00')
        self.assertEqual(states[self.binh.id]['state'], 'pending')
        self.assertNotIn(self.cuong.id, states)
        self.assertEqual(kt['ot_running'], 0)
        # Kế hoạch chưa bắt đầu trong giờ HC không kéo người ra khỏi văn phòng
        self.assertEqual(kt['on_site'], 0)

    def test_login_account_maps_to_staff_profile(self):
        login = User.objects.create_user(
            username='hro_an_login', email='hro_an_login@test.com', password='test',
            full_name='Nguyễn Văn An', role=UserRole.MANAGER, department='Ban giám đốc',
            status='active', staff_profile=self.an,
        )
        self._session([login], status=OvertimeSession.STATUS_OPEN, started_at=_dt(DAY, 18, 0))
        kt = self._day(after_hours=True)
        self.assertEqual([row['user_id'] for row in kt['ot_list']], [self.an.id])
        self.assertEqual(kt['on_site'], 1)

    def test_month_mode_exposes_focus_ot_list(self):
        self._session([self.an], status=OvertimeSession.STATUS_CLOSED,
                      started_at=_dt(DAY, 17, 30), ended_at=_dt(DAY, 20, 0))
        with patch('app.services.hr_overview_service.timezone.localdate', return_value=DAY), \
                patch('app.services.hr_overview_service._is_after_business_hours', return_value=False):
            data = HROverviewService.build_month(DAY.year, DAY.month)
        rows = data['ky_thuat']['ot_list']
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['state'], 'done')
        self.assertEqual((rows[0]['start'], rows[0]['end']), ('17:30', '20:00'))


class HrOverviewCompOffTests(TestCase):
    """Ô nghỉ bù B / BS / BC trên bảng công = nghỉ (không phải Văn phòng), ghi rõ là nghỉ bù."""

    def setUp(self):
        from app.models import Timesheet

        self.lieu = User.objects.create_user(
            username='hro_lieu', email='hro_lieu@test.com', password='test',
            full_name='Lê Văn Quốc Liêu', role=UserRole.TECHNICIAN, department='Kỹ thuật',
            status='active', employee_code='NV-CB1',
        )
        self.chi = User.objects.create_user(
            username='hro_chi', email='hro_chi@test.com', password='test',
            full_name='Võ Hoàng Chí', role=UserRole.TECHNICIAN, department='Kỹ thuật',
            status='active', employee_code='NV-CB2',
        )
        self.tinh = User.objects.create_user(
            username='hro_tinh', email='hro_tinh@test.com', password='test',
            full_name='Trần Hữu Tính', role=UserRole.TECHNICIAN, department='Kỹ thuật',
            status='active', employee_code='NV-CB3',
        )
        for user, status in ((self.lieu, 'COMP'), (self.chi, 'COMP_MORNING'), (self.tinh, 'FULL')):
            Timesheet.objects.create(employee=user, year=DAY.year, month=DAY.month, day=DAY.day, status=status)

    def test_comp_off_listed_as_leave_not_office(self):
        with patch('app.services.hr_overview_service.timezone.localdate', return_value=DAY), \
                patch('app.services.hr_overview_service._is_after_business_hours', return_value=False):
            data = HROverviewService.build_day(DAY, detailed=True)
        kt = data['ky_thuat']
        office = {p['user_id'] for p in kt['at_office_list']}
        self.assertEqual(office, {self.tinh.id})
        leave = {p['user_id']: p for p in kt['on_leave_list']}
        self.assertEqual(leave[self.lieu.id]['leave_type'], 'COMP')
        self.assertEqual(leave[self.chi.id]['leave_type'], 'COMP_MORNING')
        self.assertTrue(leave[self.lieu.id]['is_comp'])
        self.assertEqual(kt['on_leave'], 2)
        self.assertEqual(kt['on_comp'], 2)
        # Nghỉ bù không tính vào số nghỉ phép của bảng công
        self.assertEqual(data['attendance']['comp_off'], 2)
        self.assertEqual(data['attendance']['leave'], 0)
