"""OT sync từ Incident (Sự cố) — nguồn sự thật lịch công tác."""
from datetime import date, datetime, time
from decimal import Decimal
from uuid import uuid4

from django.test import TestCase

from app.constants import UserRole
from app.models import (
    Building,
    Incident,
    Organization,
    OvertimeRecord,
    SystemType,
    User,
    WorkScheduleSettings,
)
from app.services.hr_services import OTSyncService


class OTSyncIncidentTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org INC {suffix}', code=f'ORG-INC-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name=f'Khách Sạn Sheraton {suffix}',
            code=f'BLD-INC-{suffix}',
            building_type='building',
        )
        self.system = SystemType.objects.create(name=f'Camera {suffix}', code=f'CAM-{suffix}')
        self.worker = User.objects.create_user(
            username=f'inc_ot_{suffix}',
            email=f'inc_ot_{suffix}@test.com',
            password='test',
            full_name='Nguyễn Phạm Giang',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
        )
        settings = WorkScheduleSettings.get_singleton()
        settings.sunday_off = True
        settings.saturday_off = False
        settings.business_hour_start = time(8, 0)
        settings.business_hour_end = time(17, 0)
        settings.default_lunch_break_minutes = 90
        settings.save()

    def test_incident_khoan_ot_syncs_to_overtime_record(self):
        # Thứ 7 01/08/2026 17:31–20:00 — sau giờ HC, cần Khoản ngoài giờ để sync
        incident = Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Sự cố camera Sheraton',
            status='resolved',
            leader=self.worker,
            assigned_user_ids=[self.worker.id],
            execution_start=datetime(2026, 8, 1, 17, 31, 0),
            execution_end=datetime(2026, 8, 1, 20, 0, 0),
            overtime_dates=['2026-08-01'],
            overtime_date_notes={
                '2026-08-01': {
                    'time_from': '17:31',
                    'time_to': '20:00',
                    'break_mode': 'none',
                    'break_minutes': 0,
                    'note': 'Xử lý sự cố ngoài giờ',
                },
            },
        )

        seen: set = set()
        count = OTSyncService.sync_incidents(year=2026, month=8, seen=seen)

        self.assertGreaterEqual(count, 1)
        ot = OvertimeRecord.objects.get(
            employee=self.worker,
            source_type=OvertimeRecord.SourceType.INCIDENT,
            source_id=incident.pk,
            work_date=date(2026, 8, 1),
        )
        self.assertEqual(ot.work_type, 'incident')
        self.assertTrue(ot.is_after_hours)
        self.assertEqual(ot.ot_hours, Decimal('2.48'))
        self.assertIn('Xử lý sự cố ngoài giờ', ot.note or '')

    def test_sync_all_includes_incidents(self):
        Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='OT sync_all',
            status='in_progress',
            leader=self.worker,
            assigned_user_ids=[self.worker.id],
            execution_start=datetime(2026, 8, 1, 17, 31, 0),
            execution_end=datetime(2026, 8, 1, 20, 0, 0),
            overtime_date_notes={
                '2026-08-01': {
                    'time_from': '17:31',
                    'time_to': '20:00',
                    'break_mode': 'none',
                },
            },
        )
        result = OTSyncService.sync_all(year=2026, month=8)
        self.assertIn('incidents', result)
        self.assertGreaterEqual(result['incidents'], 1)
        self.assertGreaterEqual(result['total'], 1)

    def test_external_team_not_synced(self):
        external = User.objects.create_user(
            username=f'ext_{uuid4().hex[:6]}',
            email=f'ext_{uuid4().hex[:6]}@test.com',
            password='test',
            full_name='Đội ngoài',
            role=UserRole.TECHNICIAN,
            department='Đội ngoài',
        )
        Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Đội ngoài không OT',
            status='resolved',
            leader=external,
            assigned_user_ids=[external.id],
            execution_start=datetime(2026, 8, 1, 17, 31, 0),
            execution_end=datetime(2026, 8, 1, 20, 0, 0),
            overtime_date_notes={
                '2026-08-01': {'time_from': '17:31', 'time_to': '20:00', 'break_mode': 'none'},
            },
        )
        seen: set = set()
        OTSyncService.sync_incidents(year=2026, month=8, seen=seen)
        self.assertFalse(
            OvertimeRecord.objects.filter(employee=external, work_date=date(2026, 8, 1)).exists()
        )
