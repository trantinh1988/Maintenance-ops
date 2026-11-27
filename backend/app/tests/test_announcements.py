"""Trang Thông báo — services/announcements.py, announcement_views.py."""
from datetime import date

from django.test import TestCase

from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Announcement, PublicHoliday, User
from app.services import announcements as an
from app.services import ot_policy
from app.services.lunar_calendar import solar_to_lunar
from app.services.role_permissions import ROLE_DEFAULT_PERMISSIONS, apply_permission_defaults


def _user(username, role=UserRole.ADMIN):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456', full_name=username.title(), role=role,
    )


class LunarTests(TestCase):
    def test_solar_to_lunar(self):
        self.assertEqual(solar_to_lunar(date(2027, 2, 6))[:3], (1, 1, 2027))
        self.assertEqual(solar_to_lunar(date(2027, 2, 4))[:3], (28, 12, 2026))
        self.assertEqual(solar_to_lunar(date(2026, 4, 26))[:3], (10, 3, 2026))
        self.assertEqual(solar_to_lunar(date(2025, 8, 1)), (8, 6, 2025, True))  # tháng 6 nhuận

    def test_labels(self):
        self.assertEqual(an.lunar_label(date(2027, 2, 4)), '28 tháng Chạp')
        self.assertEqual(an.lunar_label(date(2027, 2, 10)), 'Mùng 5 Tết')
        self.assertEqual(an.date_label(date(2027, 4, 30))['dow'], 'Thứ Sáu')
        self.assertEqual(an.can_chi(2027), 'Đinh Mùi')


class SpanTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()

    def test_occurrences(self):
        self.assertEqual(an.occurrence('tet', 2027), date(2027, 2, 6))
        self.assertEqual(an.occurrence('hung', 2027), date(2027, 4, 16))
        self.assertIsNone(an.occurrence('team_building', 2027))

    def test_law_span_extends_to_weekend(self):
        # 30/4/2027 Thứ Sáu, 1/5 Thứ Bảy (ngày làm việc), 2/5 Chủ nhật = nghỉ tuần
        span = an.holiday_span('reunify', 2027)
        self.assertEqual((span['start'], span['end'], span['return_date']), (date(2027, 4, 30), date(2027, 5, 2), date(2027, 5, 3)))
        self.assertEqual(span['source'], 'law')

    def test_law_compensation_when_holiday_on_rest_day(self):
        # Tết 2027 theo luật: 05/02 → 09/02, có Chủ nhật 07/02 → nghỉ bù 10/02
        span = an.holiday_span('tet', 2027)
        self.assertEqual((span['start'], span['end'], span['return_date']), (date(2027, 2, 5), date(2027, 2, 10), date(2027, 2, 11)))

    def test_declared_holidays_win(self):
        for d in range(4, 11):
            PublicHoliday.objects.create(date=date(2027, 2, d), name='Tết Nguyên đán')
        PublicHoliday.objects.create(date=date(2027, 1, 1), name='Tết Dương lịch')
        span = an.holiday_span('tet', 2027)
        self.assertEqual((span['start'], span['end'], span['return_date']), (date(2027, 2, 4), date(2027, 2, 10), date(2027, 2, 11)))
        self.assertEqual(span['source'], 'holidays')
        self.assertEqual(span['names'], ['Tết Nguyên đán'])

    def test_observance_without_holiday_has_no_span(self):
        span = an.holiday_span('martyrs', 2027)
        self.assertIsNone(span['start'])
        PublicHoliday.objects.create(date=date(2027, 11, 24), name='Ngày Văn hóa Việt Nam')
        self.assertEqual(an.holiday_span('culture_day', 2027)['start'], date(2027, 11, 24))

    def test_calendar_weeks(self):
        info = an.calendar_info(date(2027, 2, 4), date(2027, 2, 10), date(2027, 2, 11))
        self.assertEqual(len(info['weeks']), 2)
        first = info['weeks'][0][0]
        self.assertEqual(first['iso'], '2027-02-01')
        offs = [d['iso'] for w in info['weeks'] for d in w if d['off']]
        self.assertEqual(offs[0], '2027-02-04')
        self.assertEqual(len(offs), 7)
        self.assertEqual(info['dates']['start']['lunar'], '28 tháng Chạp')

    def test_clean_content(self):
        content = an.clean_content({
            'head': '  THÔNG   BÁO ', 'bogus': 'x', 'wish_staff': ['a', 'b', 'c'],
            'duty': [{'name': 'An', 'phone': '0909'}, {'name': ''}, 'bad'],
        })
        self.assertEqual(content['head'], 'THÔNG BÁO')
        self.assertNotIn('bogus', content)
        self.assertEqual(content['wish_staff'], ['a', 'b'])
        self.assertEqual(content['duty'], [{'name': 'An', 'phone': '0909'}])


class AnnouncementApiTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()
        self.client = APIClient()
        self.admin = _user('ann_admin')
        self.client.force_authenticate(self.admin)

    def test_prefill_and_create(self):
        res = self.client.get('/api/announcements/prefill/', {'theme': 'tet', 'year': 2027})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['content']['sub'], 'XUÂN ĐINH MÙI 2027')
        self.assertEqual(res.data['source'], 'law')
        payload = {k: res.data[k] for k in ('theme', 'year', 'title', 'start_date', 'end_date', 'return_date', 'content')}
        payload['layout'] = 'tet-doi'
        res = self.client.post('/api/announcements/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        row = Announcement.objects.get()
        self.assertEqual(row.created_by, self.admin)
        self.assertEqual(res.data['calendar']['dates']['start']['dm'], '05/02')

    def test_return_date_auto_and_validation(self):
        res = self.client.post('/api/announcements/', {
            'theme': 'team_building', 'year': 2027, 'title': 'Team building Phú Quốc',
            'start_date': '2027-06-11', 'end_date': '2027-06-13',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['return_date'], '2027-06-14')  # 13/6 Chủ nhật → Thứ Hai
        bad = self.client.post('/api/announcements/', {
            'theme': 'team_building', 'year': 2027, 'title': 'x', 'start_date': '2027-06-11', 'end_date': '2027-06-01',
        }, format='json')
        self.assertEqual(bad.status_code, 400)
        bad = self.client.post('/api/announcements/', {'theme': 'nope', 'year': 2027, 'title': 'x'}, format='json')
        self.assertEqual(bad.status_code, 400)
        bad = self.client.post('/api/announcements/', {'theme': 'custom', 'year': 2027, 'title': 'x', 'layout': '<svg>'}, format='json')
        self.assertEqual(bad.status_code, 400)

    def test_year_overview(self):
        Announcement.objects.create(theme='reunify', year=2027, title='30/4', content={})
        Announcement.objects.create(theme='team_building', year=2027, title='TB', content={})
        res = self.client.get('/api/announcements/year/', {'year': 2027})
        self.assertEqual(res.status_code, 200)
        keys = [it['theme'] for it in res.data['items']]
        self.assertEqual(keys, ['new_year', 'tet', 'hung', 'reunify', 'martyrs', 'national_day', 'culture_day'])
        reunify = next(it for it in res.data['items'] if it['theme'] == 'reunify')
        self.assertEqual(len(reunify['announcements']), 1)
        self.assertEqual([o['title'] for o in res.data['others']], ['TB'])

    def test_calendar_endpoint(self):
        res = self.client.get('/api/announcements/calendar/', {'start': '2027-04-30', 'end': '2027-05-02'})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['suggested_return'].isoformat(), '2027-05-03')

    def test_permissions(self):
        office = _user('ann_office', role=UserRole.OFFICE)
        self.client.force_authenticate(office)
        self.assertEqual(self.client.get('/api/announcements/year/').status_code, 403)
        self.assertTrue(ROLE_DEFAULT_PERMISSIONS['hr']()['announcements']['create'])
        self.assertFalse(ROLE_DEFAULT_PERMISSIONS['sale']()['announcements']['view'])
        saved = {'dashboard': {'view': True}}
        self.assertTrue(apply_permission_defaults('manager', dict(saved))['announcements']['delete'])
        self.assertFalse(apply_permission_defaults('office', dict(saved))['announcements']['view'])
