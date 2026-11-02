"""Bộ tính giờ OT (đặc tả OT v1.0 mục 9): 8 ví dụ của mục 9.6 + làm tròn, qua đêm, ngày lễ, Thứ 7 nghỉ."""
from datetime import date, datetime

from django.test import SimpleTestCase
from django.utils import timezone

from app.models import OvertimePolicy
from app.services.ot_calc import (
    HOLIDAY,
    NORMAL,
    REST,
    business_end,
    cluster_bonus,
    compute,
    day_type,
    hours_text,
    is_business_time,
    split_minutes,
)

THU = date(2026, 10, 29)   # Thứ Năm
SAT = date(2026, 10, 31)   # Thứ Bảy
SUN = date(2026, 11, 1)    # Chủ nhật


def at(day, hour, minute=0):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour, minute))


def policy(**overrides):
    row = OvertimePolicy(effective_from=date(2000, 1, 1))
    for name, value in overrides.items():
        setattr(row, name, value)
    return row


class SpecExamplesTests(SimpleTestCase):
    """Bảng 9.6 của đặc tả (cài đặt mặc định)."""

    def test_b2_weekday_overrun(self):
        result = compute('B2', at(THU, 16), at(THU, 19), policy())
        self.assertFalse(result.cancelled)
        self.assertEqual((result.normal, result.total), (120, 120))

    def test_b2_below_threshold_is_cancelled(self):
        self.assertTrue(compute('B2', at(THU, 16, 30), at(THU, 17, 20), policy()).cancelled)

    def test_b1_callout_minimum(self):
        result = compute('B1', at(THU, 21), at(THU, 21, 20), policy())
        self.assertEqual((result.actual, result.bonus, result.total), (20, 100, 120))
        self.assertEqual(result.bonus_type, NORMAL)

    def test_b1_two_calls_merge_into_one_cluster(self):
        first = compute('B1', at(THU, 20), at(THU, 20, 20), policy())
        second = compute('B1', at(THU, 21), at(THU, 22, 30), policy(), cluster_prior_actual=first.actual)
        self.assertEqual(second.actual, 90)
        self.assertEqual(second.bonus, 10)
        self.assertEqual(first.actual + second.actual + second.bonus, 120)
        self.assertEqual(cluster_bonus([20, 90], 120), 10)

    def test_saturday_planned(self):
        result = compute('A', at(SAT, 15), at(SAT, 18), policy())
        self.assertEqual((result.normal, result.total), (120, 120))

    def test_sunday_with_and_without_lunch_deduction(self):
        self.assertEqual(compute('A', at(SUN, 8), at(SUN, 12), policy()).rest, 210)
        self.assertEqual(compute('A', at(SUN, 8), at(SUN, 12), policy(deduct_lunch_off_days=False)).rest, 240)

    def test_overnight_splits_two_days_and_counts_night(self):
        result = compute('A', at(THU, 21), at(date(2026, 10, 30), 1), policy())
        self.assertEqual((result.normal, result.night), (240, 180))
        self.assertEqual([d['minutes'] for d in result.days], [180, 60])

    def test_lunch_break_is_not_overtime(self):
        self.assertTrue(compute('B2', at(THU, 11, 45), at(THU, 12, 30), policy()).cancelled)


class RulesTests(SimpleTestCase):
    def test_rounding_down_and_no_rounding(self):
        self.assertEqual(compute('B2', at(THU, 17), at(THU, 19, 7), policy()).total, 120)
        self.assertEqual(compute('B2', at(THU, 17), at(THU, 19, 7), policy(rounding_minutes=0)).total, 127)

    def test_holiday_counts_whole_day(self):
        result = compute('A', at(THU, 9), at(THU, 11), policy(), holidays={THU})
        self.assertEqual((result.holiday, result.normal), (120, 0))
        self.assertEqual(day_type(THU, policy(), {THU}), HOLIDAY)

    def test_early_morning_before_business_hours(self):
        result = split_minutes(at(THU, 6), at(THU, 8, 30), policy())
        self.assertEqual((result.normal, result.night), (120, 0))

    def test_saturday_without_hours_is_rest_day(self):
        self.assertEqual(day_type(SAT, policy(saturday_hours=[]), set()), REST)
        self.assertIsNone(business_end(SAT, policy(saturday_hours=[])))
        self.assertEqual(business_end(SAT, policy()).strftime('%H:%M'), '16:00')

    def test_callout_rules_by_source(self):
        self.assertEqual(compute('A', at(THU, 21), at(THU, 21, 20), policy()).bonus, 0)
        self.assertEqual(compute('B2', at(THU, 17), at(THU, 18), policy()).bonus, 0)
        self.assertEqual(compute('B3', at(THU, 21), at(THU, 21, 30), policy()).bonus, 0)
        self.assertEqual(compute('B3', at(THU, 21), at(THU, 21, 30), policy(), must_travel=True).bonus, 90)

    def test_business_time_and_hours_text(self):
        self.assertTrue(is_business_time(at(THU, 9), policy()))
        self.assertFalse(is_business_time(at(THU, 12), policy()))
        self.assertFalse(is_business_time(at(SUN, 9), policy()))
        self.assertEqual(hours_text(100), '1 giờ 40')
        self.assertEqual(hours_text(120), '2 giờ')
        self.assertEqual(hours_text(20), '20 phút')
