"""Quy đổi OT ra ngày công (services/ot_convert.py) — luật người dùng chốt 2026-11-06 (sửa lần 2):
1 công bù = tỉ lệ quy đổi (7,5h hệ số 1) = 7,5 ÷ hệ số ngày thường giờ OT thực làm; phần còn lại giữ hệ số."""
from decimal import Decimal
from types import SimpleNamespace

from django.test import SimpleTestCase

from app.services.ot_convert import convert, hours_text, minutes_per_day


def pay(enabled=True, threshold=450, weekday=1.5, rest=2.0, holiday=3.0):
    return SimpleNamespace(
        weekday_rate=Decimal(str(weekday)), rest_day_rate=Decimal(str(rest)),
        holiday_rate=None if holiday is None else Decimal(str(holiday)),
        convert_enabled=enabled, convert_threshold_minutes=threshold,
    )


class OtConvertTests(SimpleTestCase):
    def test_night_example_from_spec(self):
        """21:00 → 06:00 = 9h hệ số 1,5. Nghỉ bù 7,5h hệ số 1 = 7,5 ÷ 1,5 = 5h → còn 4h hệ số 1,5."""
        result = convert({'weekday': 540}, 0, pay())
        self.assertEqual(result['per_day'], 300)
        self.assertEqual((result['comp_days'], result['comp_used']), (1, 300))
        self.assertEqual(result['left']['weekday'], 240)
        self.assertIn('dùng 5h (7,5h ÷ 1,5 = 5h) = 1 công bù; còn 4h hệ số 1,5', result['note'])

    def test_below_one_day_is_normal_ot(self):
        """17:00 → 20:00 = 3h < 5h → OT thường, không công bù."""
        result = convert({'weekday': 180}, 0, pay())
        self.assertEqual((result['comp_days'], result['left']['weekday']), (0, 180))
        self.assertIn('chưa đủ', result['note'])

    def test_exactly_one_day_leaves_nothing(self):
        result = convert({'weekday': 300}, 0, pay())
        self.assertEqual((result['comp_days'], result['left']['weekday']), (1, 0))

    def test_two_days(self):
        """13h hệ số 1,5 = 2 công (10h) + 3h."""
        result = convert({'weekday': 780}, 0, pay())
        self.assertEqual((result['comp_days'], result['comp_used'], result['left']['weekday']), (2, 600, 180))

    def test_threshold_and_rate_from_settings(self):
        self.assertEqual(minutes_per_day(480, Decimal('1.5')), 320)  # 8h ÷ 1,5
        self.assertEqual(minutes_per_day(450, Decimal('2')), 225)
        result = convert({'weekday': 540}, 0, pay(threshold=480))
        self.assertEqual((result['comp_days'], result['left']['weekday']), (1, 220))

    def test_rest_and_holiday_never_convert(self):
        result = convert({'rest_day': 480, 'holiday': 120}, 0, pay())
        self.assertEqual(result['comp_days'], 0)
        self.assertEqual(result['left'], {'weekday': 0, 'rest_day': 480, 'holiday': 120})
        self.assertIn('không quy đổi công', result['note'])

    def test_disabled_keeps_hours(self):
        result = convert({'weekday': 540}, 0, pay(enabled=False))
        self.assertEqual((result['comp_days'], result['left']['weekday']), (0, 540))
        self.assertNotIn('công', result['note'])

    def test_overnight_into_sunday_only_weekday_part_converts(self):
        """Thứ Bảy 20:00 → Chủ nhật 06:00: 4h thường (chưa đủ 5h) + 6h nghỉ."""
        result = convert({'weekday': 240, 'rest_day': 360}, 0, pay())
        self.assertEqual(result['comp_days'], 0)
        self.assertEqual(result['left'], {'weekday': 240, 'rest_day': 360, 'holiday': 0})

    def test_callout_bonus_goes_to_main_day_kind(self):
        result = convert({'weekday': 20}, 100, pay())
        self.assertEqual(result['done']['weekday'], 120)
        self.assertIn('bù tối thiểu', result['note'])

    def test_holiday_rate_missing_says_so(self):
        result = convert({'holiday': 60}, 0, pay(holiday=None))
        self.assertEqual(result['rates']['holiday'], 2.0)
        self.assertIn('chưa đặt hệ số lễ', result['note'])

    def test_hours_text(self):
        self.assertEqual([hours_text(m) for m in (450, 480, 600, 25)], ['7,5', '8', '10', '0,42'])
