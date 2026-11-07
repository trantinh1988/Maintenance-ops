"""Quy đổi OT ra ngày công theo NGHỈ BÙ THỰC TẾ (services/ot_convert.py) — người dùng chốt 2026-11-07 (lần 3):
chỉ phần giờ OT ngày thường được Bảng OT phân cho ô nghỉ bù B / BS / BC mới đổi ra công
(1 công = 7,5h hệ số 1 = 7,5 ÷ hệ số ngày thường giờ OT); phần còn lại giữ hệ số."""
from decimal import Decimal
from types import SimpleNamespace

from django.test import SimpleTestCase

from app.services.ot_convert import convert, hours_text, minutes_per_day


def pay(enabled=True, threshold=450, weekday=1.5, rest=2.0, holiday=3.0, night=None):
    return SimpleNamespace(
        weekday_rate=Decimal(str(weekday)), rest_day_rate=Decimal(str(rest)),
        holiday_rate=None if holiday is None else Decimal(str(holiday)),
        convert_enabled=enabled, convert_threshold_minutes=threshold,
        night_allowance_percent=None if night is None else Decimal(str(night)),
    )


class OtConvertTests(SimpleTestCase):
    def test_no_comp_off_means_plain_ot(self):
        """Không nghỉ bù → không đổi gì, 9h vẫn là OT hệ số 1,5."""
        result = convert({'weekday': 540}, 0, pay())
        self.assertEqual((result['comp_days'], result['left']['weekday']), (0, 540))
        self.assertEqual(result['note'], 'Ngày thường 9h × hệ số 1,5')

    def test_full_day_comp_off_uses_five_hours(self):
        """21:00 → 06:00 = 9h hệ số 1,5; nghỉ bù B → dùng 5h, còn 4h hệ số 1,5."""
        result = convert({'weekday': 540}, 0, pay(), comp_minutes=300)
        self.assertEqual(result['per_day'], 300)
        self.assertEqual((result['comp_days'], result['comp_used'], result['left']['weekday']), (1, 300, 240))
        self.assertEqual(result['note'], 'Ngày thường 9h × hệ số 1,5. Nghỉ bù: 1 công × 7,5h = 7,5h (hệ số 1) ÷ 1,5 = 5h OT. '
                                         'Còn lại: 9h − 5h = 4h × hệ số 1,5')

    def test_half_day_comp_off(self):
        result = convert({'weekday': 540}, 0, pay(), comp_minutes=150)
        self.assertEqual((result['comp_days'], result['left']['weekday']), (0.5, 390))
        self.assertIn('0,5 công × 7,5h = 3,75h (hệ số 1) ÷ 1,5 = 2,5h OT', result['note'])

    def test_comp_capped_by_weekday_minutes_and_switch(self):
        self.assertEqual(convert({'weekday': 120}, 0, pay(), comp_minutes=300)['comp_used'], 120)
        self.assertEqual(convert({'weekday': 540}, 0, pay(enabled=False), comp_minutes=300)['comp_used'], 0)
        self.assertEqual(convert({'rest_day': 480}, 0, pay(), comp_minutes=300)['comp_used'], 0)

    def test_minutes_per_day_from_settings(self):
        self.assertEqual(minutes_per_day(450, Decimal('1.5')), 300)
        self.assertEqual(minutes_per_day(480, Decimal('1.5')), 320)
        self.assertEqual(minutes_per_day(450, Decimal('2')), 225)

    def test_callout_bonus_and_night_allowance_in_note(self):
        result = convert({'weekday': 20}, 100, pay(night=30), night_minutes=60)
        self.assertEqual(result['done']['weekday'], 120)
        self.assertIn('bù tối thiểu', result['note'])
        self.assertIn('phụ cấp đêm 30%', result['note'])

    def test_holiday_rate_missing_says_so(self):
        result = convert({'holiday': 60}, 0, pay(holiday=None))
        self.assertEqual(result['rates']['holiday'], 2.0)
        self.assertIn('chưa đặt hệ số lễ', result['note'])

    def test_hours_text(self):
        self.assertEqual([hours_text(m) for m in (450, 480, 600, 25)], ['7,5', '8', '10', '0,42'])
