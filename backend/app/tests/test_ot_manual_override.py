"""OT chỉnh tay trên Tab Ngoài giờ — khóa chống sync ghi đè."""
from datetime import date, datetime, time
from decimal import Decimal
from uuid import uuid4

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from app.constants import UserRole
from app.hr_views import OvertimeRecordViewSet
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkAssignment,
    ConstructionWorkDailyStaffing,
    Organization,
    OvertimeRecord,
    User,
    WorkScheduleSettings,
)
from app.services.hr_services import OTSyncService


class OTManualOverrideTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org OT-MO {suffix}', code=f'ORG-MO-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name=f'Melinh Point {suffix}',
            code=f'MLP-{suffix}',
            building_type='building',
        )
        self.worker = User.objects.create_user(
            username=f'ot_mo_worker_{suffix}',
            email=f'ot_mo_worker_{suffix}@test.com',
            password='test',
            full_name='Nguyễn Văn Hoàng',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
        )
        self.admin = User.objects.create_user(
            username=f'ot_mo_admin_{suffix}',
            email=f'ot_mo_admin_{suffix}@test.com',
            password='test',
            full_name='Admin OT',
            role=UserRole.ADMIN,
            department='Kỹ thuật',
        )
        settings = WorkScheduleSettings.get_singleton()
        settings.sunday_off = True
        settings.business_hour_start = time(8, 0)
        settings.business_hour_end = time(18, 0)
        settings.default_lunch_break_minutes = 90
        settings.save()

        # Chủ nhật 02/08/2026 — khoản OT full ngày trên công việc
        self.work = ConstructionWork.objects.create(
            name='Hỗ trợ thay gạch',
            building_name=self.building.name,
            system='Car_Parking',
            status='completed',
            start_date=datetime(2026, 7, 25, 8, 0, 0),
            end_date=datetime(2026, 8, 2, 17, 0, 0),
            employee_ids=[self.worker.id],
            employee=self.worker,
            overtime_dates=['2026-08-02'],
            overtime_date_notes={
                '2026-08-02': {
                    'time_from': '08:00',
                    'time_to': '18:00',
                    'break_mode': 'auto',
                    'note': 'Thi công BX B3 MLP',
                },
            },
        )
        ConstructionWorkAssignment.objects.create(
            construction_work=self.work,
            user=self.worker,
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work,
            user=self.worker,
            work_date=date(2026, 8, 2),
            shift='pm',
        )
        self.factory = APIRequestFactory()

    def _sync(self):
        return OTSyncService.sync_all(2026, 8)

    def _patch_ot(self, record_id, payload):
        request = self.factory.patch(f'/api/hr/overtime/{record_id}/', payload, format='json')
        force_authenticate(request, user=self.admin)
        view = OvertimeRecordViewSet.as_view({'patch': 'partial_update'})
        return view(request, pk=record_id)

    def _unlock_ot(self, record_id):
        request = self.factory.post(f'/api/hr/overtime/{record_id}/unlock/')
        force_authenticate(request, user=self.admin)
        view = OvertimeRecordViewSet.as_view({'post': 'unlock'})
        return view(request, pk=record_id)

    def test_sync_creates_full_day_ot(self):
        self._sync()
        rec = OvertimeRecord.objects.get(
            employee=self.worker,
            work_date=date(2026, 8, 2),
            source_type=OvertimeRecord.SourceType.CONSTRUCTION,
            source_id=self.work.pk,
        )
        self.assertEqual(rec.ot_start_time, time(8, 0))
        self.assertEqual(rec.ot_end_time, time(18, 0))
        self.assertFalse(rec.manual_override)

    def test_patch_sets_manual_override_and_hours(self):
        self._sync()
        rec = OvertimeRecord.objects.get(employee=self.worker, work_date=date(2026, 8, 2))
        res = self._patch_ot(rec.id, {
            'ot_start_time': '16:00:00',
            'ot_end_time': '18:00:00',
            'break_minutes': 0,
            'note': 'Hỗ trợ 16h-18h',
        })
        self.assertEqual(res.status_code, 200, res.data)
        rec.refresh_from_db()
        self.assertTrue(rec.manual_override)
        self.assertEqual(rec.ot_start_time, time(16, 0))
        self.assertEqual(rec.ot_end_time, time(18, 0))
        self.assertEqual(rec.break_minutes, 0)
        self.assertEqual(rec.ot_hours, Decimal('2.00'))
        self.assertEqual(rec.note, 'Hỗ trợ 16h-18h')

    def test_sync_does_not_overwrite_manual_override(self):
        self._sync()
        rec = OvertimeRecord.objects.get(employee=self.worker, work_date=date(2026, 8, 2))
        rec.ot_start_time = time(16, 0)
        rec.ot_end_time = time(18, 0)
        rec.break_minutes = 0
        rec.gross_hours = Decimal('2.00')
        rec.ot_hours = Decimal('2.00')
        rec.manual_override = True
        rec.note = 'locked'
        rec.save()

        self._sync()
        rec.refresh_from_db()
        self.assertTrue(rec.manual_override)
        self.assertEqual(rec.ot_start_time, time(16, 0))
        self.assertEqual(rec.ot_end_time, time(18, 0))
        self.assertEqual(rec.ot_hours, Decimal('2.00'))
        self.assertEqual(rec.note, 'locked')

    def test_unlock_clears_override_and_resyncs(self):
        self._sync()
        rec = OvertimeRecord.objects.get(employee=self.worker, work_date=date(2026, 8, 2))
        rec.ot_start_time = time(16, 0)
        rec.ot_end_time = time(18, 0)
        rec.break_minutes = 0
        rec.gross_hours = Decimal('2.00')
        rec.ot_hours = Decimal('2.00')
        rec.manual_override = True
        rec.save()

        res = self._unlock_ot(rec.id)
        self.assertEqual(res.status_code, 200, res.data)
        rec.refresh_from_db()
        self.assertFalse(rec.manual_override)
        self.assertEqual(rec.ot_start_time, time(8, 0))
        self.assertEqual(rec.ot_end_time, time(18, 0))
