"""Nghỉ bù từ giờ OT theo CA NGHỈ THỰC TẾ (services/ot_convert.py) — người dùng chốt 2026-11-07 (lần 4):
giờ OT ngày thường dùng = giờ hành chính của ca nghỉ (sáng 3,5h · chiều 4h · chiều T7 3h) ÷ hệ số ngày thường;
phần còn lại giữ hệ số."""
from datetime import date, time
from decimal import Decimal
from types import SimpleNamespace

from django.test import SimpleTestCase

from app.services.ot_convert import comp_need, comp_shift, convert, hours_text

MONDAY, SATURDAY, SUNDAY = date(2026, 11, 2), date(2026, 11, 7), date(2026, 11, 8)
POLICY = SimpleNamespace(
    weekday_hours=[['08:00', '11:30'], ['13:00', '17:00']], saturday_hours=[['08:00', '11:30'], ['13:00', '16:00']],
    weekly_off_days=[6], lunch_start=time(11, 30), lunch_end=time(13, 0),
)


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

    def _part(self, code, day, minutes=None, cell_days=0.5):
        shift = comp_shift(day, code, POLICY)
        need = comp_need(shift['minutes'], Decimal('1.5'))
        return {'label': f'{code} {day:%d/%m}', 'shift_label': shift['label'], 'shift_minutes': shift['minutes'],
                'need': need, 'minutes': need if minutes is None else minutes, 'cell_days': cell_days}

    def test_user_examples_comp_off_by_shift(self):
        """3 ví dụ người dùng chốt: OT ngày thường 3,5h, hệ số 1,5."""
        cases = [
            ('BS', MONDAY, 140, 70, 'Nghỉ bù BS 02/11 (ca sáng 08:00–11:30 = 3,5h): 3,5h ÷ 1,5 = 2,33h OT. '
                                    'Còn lại: 3,5h − 2,33h = 1,17h × hệ số 1,5'),
            ('BC', MONDAY, 160, 50, 'Nghỉ bù BC 02/11 (ca chiều 13:00–17:00 = 4h): 4h ÷ 1,5 = 2,67h OT. '
                                    'Còn lại: 3,5h − 2,67h = 0,83h × hệ số 1,5'),
            ('BC', SATURDAY, 120, 90, 'Nghỉ bù BC 07/11 (ca chiều 13:00–16:00 = 3h): 3h ÷ 1,5 = 2h OT. '
                                      'Còn lại: 3,5h − 2h = 1,5h × hệ số 1,5'),
        ]
        for code, day, need, left, note in cases:
            part = self._part(code, day)
            self.assertEqual(part['need'], need)
            result = convert({'weekday': 210}, 0, pay(), comp_minutes=need, comp_parts=[part])
            self.assertEqual((result['comp_used'], result['left']['weekday'], result['comp_days']), (need, left, 0.5))
            self.assertIn(note, result['note'])

    def test_shift_hours_from_business_hours(self):
        self.assertEqual(comp_shift(SATURDAY, 'BS', POLICY)['minutes'], 210)
        self.assertEqual(comp_shift(MONDAY, 'B', POLICY), {'minutes': 450, 'label': 'cả ngày 08:00–11:30, 13:00–17:00'})
        self.assertEqual(comp_shift(SATURDAY, 'B', POLICY)['minutes'], 390)
        self.assertIsNone(comp_shift(SUNDAY, 'BS', POLICY), 'ngày nghỉ tuần không nghỉ bù')
        self.assertIsNone(comp_shift(MONDAY, 'BS', POLICY, holidays={MONDAY}), 'ngày lễ không nghỉ bù')
        no_saturday = SimpleNamespace(**{**vars(POLICY), 'saturday_hours': []})
        self.assertIsNone(comp_shift(SATURDAY, 'BC', no_saturday))
        self.assertEqual(comp_need(450, Decimal('2')), 225)

    def test_part_of_a_cell_from_this_row(self):
        """Ô BC cần 2,67h, lượt này chỉ còn 1h → ghi rõ phần còn lại lấy từ lượt OT khác."""
        part = self._part('BC', MONDAY, minutes=60)
        result = convert({'weekday': 60}, 0, pay(), comp_minutes=60, comp_parts=[part])
        self.assertIn('lấy 1h từ lượt này, phần còn lại từ lượt OT khác', result['note'])
        self.assertEqual(result['comp_days'], round(60 / 160 * 0.5, 2))

    def test_comp_capped_by_weekday_minutes_and_switch(self):
        self.assertEqual(convert({'weekday': 120}, 0, pay(), comp_minutes=300)['comp_used'], 120)
        self.assertEqual(convert({'weekday': 540}, 0, pay(enabled=False), comp_minutes=300)['comp_used'], 0)
        self.assertEqual(convert({'rest_day': 480}, 0, pay(), comp_minutes=300)['comp_used'], 0)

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
