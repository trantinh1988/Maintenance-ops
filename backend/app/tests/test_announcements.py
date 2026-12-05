"""Trang Thông báo — services/announcements.py, announcement_views.py."""
from datetime import date

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Announcement, AnnouncementTemplate, PublicHoliday, User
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
        self.assertEqual(content['logo_size'], an.LOGO_SIZE_DEFAULT)
        self.assertEqual(an.clean_content({'logo_size': 500})['logo_size'], an.LOGO_SIZE_MAX)
        self.assertEqual(an.clean_content({'logo_size': 10})['logo_size'], an.LOGO_SIZE_MIN)
        self.assertEqual(an.clean_content({'logo_size': 'x'})['logo_size'], an.LOGO_SIZE_DEFAULT)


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


def _png(color=(200, 30, 30)):
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.new('RGB', (64, 48), color).save(buf, format='PNG')
    buf.seek(0)
    buf.name = 'nen.png'
    return buf


class ReuseAndMediaTests(TestCase):
    """GĐ2: ảnh nền, «Mẫu của công ty», dùng lại thông báo năm trước."""

    def setUp(self):
        ot_policy.clear_cache()
        self.client = APIClient()
        self.admin = _user('ann_admin2')
        self.client.force_authenticate(self.admin)
        self.row = Announcement.objects.create(
            theme='tet', year=2027, title='Tết 2027', layout='tet-mai',
            content=an.clean_content({'head': 'NGHỈ TẾT', 'sub': 'XUÂN ĐINH MÙI 2027', 'hotline': '0909',
                                      'duty': [{'name': 'An', 'phone': '0911'}], 'wish_cust': ['Chúc', 'Mừng']}),
        )

    def test_background_upload_and_clear(self):
        res = self.client.post(f'/api/announcements/{self.row.id}/background/', {'image': _png()}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['background_version'])
        img = self.client.get(f'/api/announcements/{self.row.id}/background-image/')
        self.assertEqual(img.status_code, 200)
        self.assertEqual(img['Content-Type'], 'image/webp')
        res = self.client.post(f'/api/announcements/{self.row.id}/background/', {'image': SimpleUploadedFile('x.png', b'abc')}, format='multipart')
        self.assertEqual(res.status_code, 400)
        res = self.client.delete(f'/api/announcements/{self.row.id}/background/')
        self.assertEqual(res.data['background_version'], '')
        self.assertEqual(self.client.get(f'/api/announcements/{self.row.id}/background-image/').status_code, 404)

    def test_template_save_and_create_from_it(self):
        self.client.post(f'/api/announcements/{self.row.id}/background/', {'image': _png()}, format='multipart')
        res = self.client.post(f'/api/announcements/{self.row.id}/save-template/', {'name': ' Tết  đỏ '}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        tpl = AnnouncementTemplate.objects.get()
        self.assertEqual((tpl.name, tpl.theme, tpl.layout), ('Tết đỏ', 'tet', 'tet-mai'))
        self.assertNotIn('head', tpl.content)  # tiêu đề theo năm không lưu vào mẫu
        self.assertTrue(tpl.background_version)
        # Prefill của Tết năm sau thấy mẫu + thông báo năm trước; dịp khác không thấy mẫu của Tết
        pre = self.client.get('/api/announcements/prefill/', {'theme': 'tet', 'year': 2028}).data
        self.assertEqual([t['id'] for t in pre['templates']], [tpl.id])
        self.assertEqual(pre['previous']['id'], self.row.id)
        self.assertEqual(self.client.get('/api/announcements/prefill/', {'theme': 'hung', 'year': 2028}).data['templates'], [])
        res = self.client.post('/api/announcements/', {
            'theme': 'tet', 'year': 2028, 'title': 'Tết 2028', 'template_id': tpl.id,
            'content': pre['content'],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['layout'], 'tet-mai')
        self.assertEqual(res.data['content']['hotline'], '0909')
        self.assertEqual(res.data['content']['sub'], 'XUÂN MẬU THÂN 2028')
        self.assertEqual(res.data['background_version'], tpl.background_version)

    def test_copy_from_previous_and_template_admin(self):
        res = self.client.post('/api/announcements/', {
            'theme': 'tet', 'year': 2028, 'title': 'Tết 2028', 'copy_from': self.row.id, 'layout': 'tet-doi',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['layout'], 'tet-doi')  # mẫu chọn tay thắng
        self.assertEqual(res.data['content']['duty'], [{'name': 'An', 'phone': '0911'}])
        bad = self.client.post('/api/announcements/', {'theme': 'tet', 'year': 2028, 'title': 'x', 'template_id': 999999}, format='json')
        self.assertEqual(bad.status_code, 400)
        self.client.post(f'/api/announcements/{self.row.id}/save-template/', {'name': 'Chung', 'all_themes': True}, format='json')
        tpl = AnnouncementTemplate.objects.get()
        self.assertEqual(tpl.theme, '')
        listed = self.client.get('/api/announcement-templates/', {'theme': 'hung'}).data
        self.assertEqual(len(listed), 1)
        self.assertEqual(self.client.patch(f'/api/announcement-templates/{tpl.id}/', {'name': 'Mới'}, format='json').data['name'], 'Mới')
        self.assertEqual(self.client.post('/api/announcement-templates/', {'name': 'x'}, format='json').status_code, 405)
        self.assertEqual(self.client.delete(f'/api/announcement-templates/{tpl.id}/').status_code, 204)
