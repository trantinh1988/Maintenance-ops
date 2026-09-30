"""Khoản OT qua đêm: 22:00 hôm nay → 02:00 hôm sau = 4 giờ, không trừ nghỉ ngày thường."""
from datetime import time
from decimal import Decimal
from types import SimpleNamespace

from django.test import SimpleTestCase

from app.services.hr_services import OTSyncService


class OvernightOvertimeHoursTests(SimpleTestCase):
    def _settings(self):
        return SimpleNamespace(
            business_hour_start=time(8, 0),
            business_hour_end=time(17, 0),
            default_lunch_break_minutes=90,
            auto_break_min_ot_minutes=360,
        )

    def test_hours_between_22_to_02_is_four(self):
        self.assertEqual(
            OTSyncService._hours_between(time(22, 0), time(2, 0)),
            Decimal('4.0'),
        )
        self.assertEqual(OTSyncService._gross_minutes(time(22, 0), time(2, 0)), 240)

    def test_same_evening_range_stays_within_the_day(self):
        self.assertEqual(
            OTSyncService._hours_between(time(18, 0), time(22, 0)),
            Decimal('4.0'),
        )

    def test_weekday_overnight_auto_break_is_zero(self):
        ot, gross, break_m = OTSyncService._compute_ot_hours(
            time(22, 0),
            time(2, 0),
            self._settings(),
            is_off_day=False,
            note_entry={'break_mode': 'auto'},
        )
        self.assertEqual(gross, Decimal('4.0'))
        self.assertEqual(break_m, 0)
        self.assertEqual(ot, Decimal('4.0'))

    def test_off_day_four_hour_overnight_does_not_auto_deduct_lunch(self):
        ot, gross, break_m = OTSyncService._compute_ot_hours(
            time(22, 0),
            time(2, 0),
            self._settings(),
            is_off_day=True,
            note_entry={'break_mode': 'auto'},
        )
        self.assertEqual(gross, Decimal('4.0'))
        self.assertEqual(break_m, 0)
        self.assertEqual(ot, Decimal('4.0'))
