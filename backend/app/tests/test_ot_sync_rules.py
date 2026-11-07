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


class ManagedScopeTests(TestCase):
    """Phạm vi phiếu OT dùng chung: Lịch công tác (job.ot_managed → chỉ xem phiếu) và Bảng OT (ẩn nút đồng bộ)."""

    setUp = OtSyncRulesTests.setUp
    _repair = OtSyncRulesTests._repair

    def test_scope_helpers(self):
        from app.services.overtime_settings import clear_cache
        from app.services.ot_sync_rules import managed_scope, month_fully_managed, scope_covers

        clear_cache()
        scope = managed_scope()
        self.assertIsNone(scope.start)  # chưa bật → mọi ngày ghi giờ kiểu cũ
        self.assertFalse(scope_covers(scope, {('repair', 1)}, SUNDAY))
        self.assertFalse(month_fully_managed(scope, 2026, 10))

        enable_ot(self, sessions_from=date(2026, 10, 5))
        scope = managed_scope()
        self.assertTrue(scope.all)
        self.assertFalse(scope_covers(scope, {('repair', 1)}, SUNDAY))  # trước ngày bắt đầu
        self.assertTrue(scope_covers(scope, {('repair', 1)}, date(2026, 10, 5)))
        self.assertFalse(month_fully_managed(scope, 2026, 10))  # tháng còn ngày trước ngày bắt đầu
        self.assertTrue(month_fully_managed(scope, 2026, 11))

        enable_ot(self, sessions_from=date(2026, 10, 1), pilot_lead_ids=[self.other.id])
        StaffTask.objects.create(
            source_type='repair', source_id=77, assignee=self.other, role=StaffTask.ROLE_LEAD,
            status=StaffTask.STATUS_IN_PROGRESS, title='SC',
        )
        scope = managed_scope()
        self.assertTrue(scope_covers(scope, {('repair', 77)}, SUNDAY))
        self.assertFalse(scope_covers(scope, {('repair', 78)}, SUNDAY))  # việc ngoài phạm vi
        self.assertFalse(month_fully_managed(scope, 2026, 11))  # chỉ một số người → còn việc ghi giờ kiểu cũ

    def test_schedule_board_marks_managed_job_days(self):
        from app.services.work_schedule_board import build_board

        self._repair('Nhà Chị Nhiên', grid_days=[(SUNDAY, self.worker), (date(2026, 10, 5), self.worker)])
        enable_ot(self, sessions_from=date(2026, 10, 5))
        board = build_board(date_from=SUNDAY, date_to=date(2026, 10, 5))
        flags = {day['date']: [job['ot_managed'] for job in day['jobs']] for day in board['days']}
        self.assertEqual(board['ot_managed_from'], '2026-10-05')
        self.assertEqual(flags['2026-10-04'], [False])
        self.assertEqual(flags['2026-10-05'], [True])

    def test_ot_board_scope(self):
        from app.services.overtime_board import build_board

        enable_ot(self, sessions_from=date(2026, 10, 5))
        self.assertFalse(build_board(2026, 10)['ot_scope']['month_managed'])
        self.assertTrue(build_board(2026, 11)['ot_scope']['month_managed'])
