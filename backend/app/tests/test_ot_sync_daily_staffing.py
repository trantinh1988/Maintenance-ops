"""OT sync phải tôn trọng phân công theo ngày — CN không gán thì không tính OT."""
from datetime import date, datetime, time
from decimal import Decimal
from uuid import uuid4

from django.test import TestCase

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Organization,
    OvertimeRecord,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    User,
    UserBuildingAssignment,
    WorkScheduleSettings,
)
from app.services.hr_services import OTSyncService


class OTSyncDailyStaffingTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org OT {suffix}', code=f'ORG-OT-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name=f'Chung Cư Âu Cơ {suffix}',
            code=f'BLD-OT-{suffix}',
            building_type='building',
        )
        self.worker = User.objects.create_user(
            username=f'ot_worker_{suffix}',
            email=f'ot_worker_{suffix}@test.com',
            password='test',
            full_name='Đàm Trung Phát',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
        )
        settings = WorkScheduleSettings.get_singleton()
        settings.sunday_off = True
        settings.business_hour_start = time(8, 0)
        settings.business_hour_end = time(17, 0)
        settings.default_lunch_break_minutes = 90
        settings.save()

    def test_personnel_task_skips_sunday_without_daily_assignment(self):
        # 22/07 (Wed) → 26/07 (Sun) 2026; chỉ gán ngày thường, CN trống
        task = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            execution_date=datetime(2026, 7, 22, 8, 0, 0),
            end_date=datetime(2026, 7, 26, 17, 0, 0),
            description='Bảo trì hệ thống PCCC',
            status='active',
            leader=self.worker,
        )
        UserBuildingAssignment.objects.create(
            personnel_task=task,
            user=self.worker,
            building=self.building,
            role='',
            status='active',
        )
        for day in (date(2026, 7, 22), date(2026, 7, 23), date(2026, 7, 24), date(2026, 7, 25)):
            PersonnelTaskDailyStaffing.objects.create(
                personnel_task=task,
                user=self.worker,
                work_date=day,
            )

        seen: set = set()
        OTSyncService.sync_personnel_tasks(year=2026, month=7, seen=seen)

        sunday_ot = OvertimeRecord.objects.filter(
            employee=self.worker,
            source_type=OvertimeRecord.SourceType.MAINTENANCE,
            source_id=task.pk,
            work_date=date(2026, 7, 26),
        )
        self.assertFalse(sunday_ot.exists())

    def test_personnel_task_creates_sunday_ot_when_assigned(self):
        task = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            execution_date=datetime(2026, 7, 25, 8, 0, 0),
            end_date=datetime(2026, 7, 26, 17, 0, 0),
            description='Bảo trì có làm CN',
            status='active',
            leader=self.worker,
        )
        UserBuildingAssignment.objects.create(
            personnel_task=task,
            user=self.worker,
            building=self.building,
            role='',
            status='active',
        )
        PersonnelTaskDailyStaffing.objects.create(
            personnel_task=task,
            user=self.worker,
            work_date=date(2026, 7, 26),
        )

        seen: set = set()
        OTSyncService.sync_personnel_tasks(year=2026, month=7, seen=seen)

        sunday_ot = OvertimeRecord.objects.get(
            employee=self.worker,
            source_type=OvertimeRecord.SourceType.MAINTENANCE,
            source_id=task.pk,
            work_date=date(2026, 7, 26),
        )
        self.assertTrue(sunday_ot.is_sunday)
        self.assertEqual(sunday_ot.ot_hours, Decimal('7.50'))

    def test_personnel_task_legacy_pool_still_gets_sunday_ot(self):
        # Chưa có phân công theo ngày → giữ hành vi cũ (pool)
        task = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            execution_date=datetime(2026, 7, 25, 8, 0, 0),
            end_date=datetime(2026, 7, 26, 17, 0, 0),
            description='Legacy không daily staffing',
            status='active',
            leader=self.worker,
        )
        UserBuildingAssignment.objects.create(
            personnel_task=task,
            user=self.worker,
            building=self.building,
            role='',
            status='active',
        )

        seen: set = set()
        OTSyncService.sync_personnel_tasks(year=2026, month=7, seen=seen)

        self.assertTrue(
            OvertimeRecord.objects.filter(
                employee=self.worker,
                source_id=task.pk,
                work_date=date(2026, 7, 26),
            ).exists()
        )

    def test_construction_work_skips_sunday_without_daily_assignment(self):
        cw = ConstructionWork.objects.create(
            name='Hạng mục nhỏ OT test',
            building_name=self.building.name,
            start_date=datetime(2026, 7, 22, 8, 0, 0),
            end_date=datetime(2026, 7, 26, 17, 0, 0),
            status='in_progress',
            employee_ids=[self.worker.id],
            employee=self.worker,
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=cw,
            user=self.worker,
            work_date=date(2026, 7, 22),
        )

        seen: set = set()
        OTSyncService.sync_construction_works(year=2026, month=7, seen=seen)

        self.assertFalse(
            OvertimeRecord.objects.filter(
                employee=self.worker,
                source_type=OvertimeRecord.SourceType.CONSTRUCTION,
                source_id=cw.pk,
                work_date=date(2026, 7, 26),
            ).exists()
        )
