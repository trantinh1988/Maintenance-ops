"""Cài đặt OT có phiên bản: hiệu lực theo ngày, lịch sử, kiểm tra dữ liệu, quyền, đồng bộ giờ hành chính."""
from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import (
    OvertimePayRate,
    OvertimePolicy,
    OvertimePolicyChange,
    PublicHoliday,
    User,
    WorkScheduleSettings,
)
from app.services import ot_policy

PERMS_ALL = {'ot_settings': {'view': True, 'edit': True, 'edit_pay': True},
             'hr_attendance': {'view': True, 'create': True, 'edit': True, 'delete': True}}


def _user(perms, name='Người dùng'):
    suffix = uuid4().hex[:8]
    return User.objects.create_user(
        username=f'otp_{suffix}', email=f'otp_{suffix}@t.com', password='x', full_name=name,
        role=f'otp_role_{suffix}', permissions=perms,
    )


class OvertimePolicyServiceTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        self.today = timezone.localdate()
        self.user = _user(PERMS_ALL, 'Quản lý')

    def test_defaults_without_any_version(self):
        row = ot_policy.policy_for(self.today)
        self.assertFalse(row.pk)
        self.assertEqual(row.weekday_hours, [['08:00', '11:30'], ['13:00', '17:00']])
        self.assertEqual(ot_policy.pay_rate_for(self.today).rest_day_rate, 2.0)

    def test_versions_apply_by_date_and_old_dates_keep_old_values(self):
        ot_policy.save_policy(self.user, date(2026, 1, 1), {'b2_threshold_minutes': 30})
        future = self.today + timedelta(days=10)
        ot_policy.save_policy(self.user, future, {'b2_threshold_minutes': 45})
        self.assertEqual(ot_policy.policy_for(self.today).b2_threshold_minutes, 30)
        self.assertEqual(ot_policy.policy_for(future).b2_threshold_minutes, 45)
        with self.assertRaises(ValueError):
            ot_policy.save_policy(self.user, self.today - timedelta(days=1), {'b2_threshold_minutes': 10})

    def test_pay_rate_change_from_first_of_month(self):
        """Tiêu chí 14: đổi hệ số ngày nghỉ hiệu lực 1/12 → tháng 11 giữ hệ số cũ."""
        ot_policy.save_pay_rate(self.user, date(2026, 1, 1), {'rest_day_rate': '2.0'})
        dec_first = max(self.today + timedelta(days=1), date(self.today.year, 12, 1))
        ot_policy.save_pay_rate(self.user, dec_first, {'rest_day_rate': '2.5'})
        self.assertEqual(ot_policy.pay_rate_for(dec_first - timedelta(days=1)).rest_day_rate, Decimal('2.00'))
        self.assertEqual(ot_policy.pay_rate_for(dec_first).rest_day_rate, Decimal('2.50'))

    def test_history_records_old_and_new_values(self):
        ot_policy.save_policy(self.user, self.today, {'weekday_hours': [['08:00', '12:00'], ['13:00', '17:30']]})
        change = OvertimePolicyChange.objects.get()
        self.assertEqual(change.changed_by, self.user)
        field, label, old, new = change.changes[0]
        self.assertEqual(field, 'weekday_hours')
        self.assertEqual(old, '08:00–11:30, 13:00–17:00')
        self.assertEqual(new, '08:00–12:00, 13:00–17:30')
        with self.assertRaisesMessage(ValueError, 'Không có thay đổi'):
            ot_policy.save_policy(self.user, self.today, {'weekday_hours': [['08:00', '12:00'], ['13:00', '17:30']]})

    def test_validation(self):
        bad = [
            {'weekday_hours': [['08:00', '12:00'], ['11:00', '17:00']]},
            {'weekday_hours': [['17:00', '08:00']]},
            {'weekday_hours': []},
            {'lunch_start': '13:00', 'lunch_end': '11:30'},
            {'b2_kinds': ['incident', 'warehouse']},
            {'quick_hours': [25]},
            {'b2_threshold_minutes': -5},
            {'weekly_off_days': [0, 1, 2, 3, 4, 5, 6]},
        ]
        for data in bad:
            with self.assertRaises(ValueError, msg=data):
                ot_policy.save_policy(self.user, self.today, data)
        self.assertFalse(OvertimePolicy.objects.exists())

    def test_saving_today_syncs_work_schedule_hours(self):
        ot_policy.save_policy(self.user, self.today, {
            'weekday_hours': [['07:30', '11:30'], ['13:00', '16:30']], 'saturday_hours': [],
            'lunch_start': '11:30', 'lunch_end': '13:00',
        })
        settings = WorkScheduleSettings.get_singleton()
        self.assertEqual(settings.business_hour_start.strftime('%H:%M'), '07:30')
        self.assertEqual(settings.business_hour_end.strftime('%H:%M'), '16:30')
        self.assertTrue(settings.saturday_off)
        self.assertEqual(settings.default_lunch_break_minutes, 90)

    def test_delete_only_future_version(self):
        future = self.today + timedelta(days=5)
        ot_policy.save_policy(self.user, self.today, {'b2_threshold_minutes': 20})
        ot_policy.save_policy(self.user, future, {'b2_threshold_minutes': 40})
        with self.assertRaises(ValueError):
            ot_policy.delete_version(self.user, 'policy', self.today)
        ot_policy.delete_version(self.user, 'policy', future)
        self.assertFalse(OvertimePolicy.objects.filter(effective_from=future).exists())
        self.assertTrue(OvertimePolicyChange.objects.filter(action='delete').exists())


class OvertimeSettingsApiTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        self.today = timezone.localdate().isoformat()

    def _client(self, perms):
        client = APIClient()
        client.force_authenticate(_user(perms))
        return client

    def test_operations_manager_cannot_edit_pay_rates(self):
        """Tiêu chí 15: quản lý vận hành mở mục Hệ số lương → không có quyền sửa."""
        client = self._client({'ot_settings': {'view': True, 'edit': True, 'edit_pay': False}})
        res = client.get('/api/hr/ot-settings/')
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data['permissions']['edit_pay'])
        res = client.post('/api/hr/ot-settings/policy/', {'effective_from': self.today, 'b2_threshold_minutes': 20}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        res = client.post('/api/hr/ot-settings/pay/', {'effective_from': self.today, 'rest_day_rate': 3}, format='json')
        self.assertEqual(res.status_code, 403)
        self.assertFalse(OvertimePayRate.objects.exists())

    def test_hr_edits_pay_but_not_operations(self):
        client = self._client({'ot_settings': {'view': True, 'edit': False, 'edit_pay': True}})
        res = client.post('/api/hr/ot-settings/pay/', {'effective_from': self.today, 'holiday_rate': '3'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data['pay']['current']['holiday_rate'], 3.0)
        res = client.post('/api/hr/ot-settings/policy/', {'effective_from': self.today, 'b2_threshold_minutes': 5}, format='json')
        self.assertEqual(res.status_code, 403)

    def test_no_view_permission(self):
        self.assertEqual(self._client({'ot_settings': {'view': False}}).get('/api/hr/ot-settings/').status_code, 403)

    def test_copy_holidays_from_previous_year(self):
        PublicHoliday.objects.create(date=date(2025, 9, 2), name='Quốc khánh')
        PublicHoliday.objects.create(date=date(2025, 4, 30), name='Giải phóng')
        PublicHoliday.objects.create(date=date(2026, 4, 30), name='Đã có')
        client = self._client(PERMS_ALL)
        res = client.post('/api/hr/holidays/copy-year/', {'from_year': 2025, 'to_year': 2026}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data['created'], ['2026-09-02'])
        res = client.get('/api/hr/ot-settings/?year=2026')
        self.assertEqual([item['date'] for item in res.data['holidays']['items']], ['2026-04-30', '2026-09-02'])
