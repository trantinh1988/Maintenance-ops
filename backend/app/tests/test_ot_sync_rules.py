"""Luật lọc khi đồng bộ OT từ Lịch công tác (services/ot_sync_rules.py)."""
from datetime import date, datetime, time
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import (
    OvertimeRecord,
    OvertimeSession,
    OvertimeSessionMember,
    Repair,
    RepairDailyStaffing,
    StaffTask,
    User,
    WorkScheduleSettings,
)
from app.services.hr_services import OTSyncService
from app.services.ot_sync_rules import interval, uncovered
from app.tests.test_overtime_sessions import enable_ot

SUNDAY = date(2026, 10, 4)


def _dt(day, hh=8):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hh, 0), timezone.get_current_timezone())


class IntervalTests(TestCase):
    def test_overnight_and_uncovered(self):
        self.assertEqual(interval(time(20, 0), time(2, 0)), (1200, 1560))
        self.assertEqual(uncovered((480, 1020), [(480, 1020)]), 0)
        self.assertEqual(uncovered((480, 1020), [(720, 1200)]), 240)
        self.assertEqual(uncovered((480, 1020), []), 540)


class OtSyncRulesTests(TestCase):
    def setUp(self):
        settings = WorkScheduleSettings.get_singleton()
        settings.sunday_off = True
        settings.business_hour_start = time(8, 0)
        settings.business_hour_end = time(17, 0)
        settings.save()
        key = uuid4().hex[:8]
        self.worker = User.objects.create_user(
            username=f'otr_{key}', email=f'otr{key}@t.com', password='x', full_name='Đinh Thành Công',
            role=UserRole.TECHNICIAN, department='Kỹ thuật', employee_code=f'R{key}',
        )
        self.other = User.objects.create_user(
            username=f'otr2_{key}', email=f'otr2{key}@t.com', password='x', full_name='Đỗ Kim Duẩn',
            role=UserRole.TECHNICIAN, department='Kỹ thuật', employee_code=f'S{key}',
        )

    def _repair(self, name, *, grid_days=(), people=None):
        repair = Repair.objects.create(
            building_name=name, equipment_name='Cửa', status='in_progress', repair_location='at_site',
            receive_date=_dt(date(2026, 10, 1)), actual_return_date=_dt(date(2026, 10, 6), 17),
            assigned_to_ids=[p.id for p in (people or [self.worker])],
        )
        for day, person in grid_days:
            RepairDailyStaffing.objects.create(repair=repair, user=person, work_date=day)
        return repair

    def _sync(self):
        OTSyncService.sync_all(2026, 10)
        return OvertimeRecord.objects.filter(work_date=SUNDAY)

    def test_not_on_grid_that_day_gets_no_sunday_ot(self):
        # Tình huống thật 04/10: 3 phiếu sửa chữa có lưới nhưng không có tên ngày CN → trước đây 22,5 giờ.
        for name in ('Nhà Chị Nhiên', 'Tân Cảng Hiệp Phước', 'Đông Hoa'):
            self._repair(name, grid_days=[(date(2026, 10, 2), self.worker)])
        self.assertFalse(self._sync().filter(employee=self.worker).exists())

    def test_on_grid_counts_once_per_day(self):
        for name in ('Nhà Chị Nhiên', 'Tân Cảng Hiệp Phước', 'Đông Hoa'):
            self._repair(name, grid_days=[(SUNDAY, self.worker)])
        rows = self._sync().filter(employee=self.worker)
        self.assertEqual(rows.count(), 1)
        self.assertEqual(str(rows.get().ot_hours), '7.50')

    def test_source_without_any_grid_keeps_old_rule(self):
        self._repair('Phiếu cũ chưa có lưới')
        self.assertEqual(self._sync().filter(employee=self.worker).count(), 1)

    def test_grid_per_person(self):
        self._repair('Nhà Chị Nhiên', people=[self.worker, self.other], grid_days=[(SUNDAY, self.other)])
        rows = self._sync()
        self.assertFalse(rows.filter(employee=self.worker).exists())
        self.assertTrue(rows.filter(employee=self.other).exists())

    def test_person_with_ot_session_that_day_skips_schedule_ot(self):
        self._repair('Nhà Chị Nhiên', grid_days=[(SUNDAY, self.worker)])
        session = OvertimeSession.objects.create(
            source_type='repair', source_id=999, lead=self.worker, work_date=SUNDAY, started_at=_dt(SUNDAY, 9),
            ended_at=_dt(SUNDAY, 12), status=OvertimeSession.STATUS_CLOSED,
        )
        OvertimeSessionMember.objects.create(session=session, user=self.worker, started_at=_dt(SUNDAY, 9))
        self.assertFalse(self._sync().filter(employee=self.worker).exists())

    def test_managed_sources_skip_schedule_ot_from_sessions_from(self):
        repair = self._repair('Nhà Chị Nhiên', grid_days=[(SUNDAY, self.worker)])
        StaffTask.objects.create(
            source_type='repair', source_id=repair.id, assignee=self.other, role=StaffTask.ROLE_LEAD,
            status=StaffTask.STATUS_IN_PROGRESS, title='SC',
        )
        enable_ot(self, sessions_from=date(2026, 10, 5))
        self.assertTrue(self._sync().filter(employee=self.worker).exists())  # trước ngày bật: giữ
        enable_ot(self, sessions_from=date(2026, 10, 1), pilot_lead_ids=[self.worker.id])
        self.assertTrue(self._sync().filter(employee=self.worker).exists())  # người phụ trách không trong danh sách
        enable_ot(self, sessions_from=date(2026, 10, 1), pilot_lead_ids=[self.other.id])
        self.assertFalse(self._sync().filter(employee=self.worker).exists())
