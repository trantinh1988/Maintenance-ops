"""Thông báo GĐ4 — dải trên trang Hôm nay (announcements-current) + lời chúc trên trang Đăng nhập."""
import io
from datetime import date
from unittest import mock

from django.test import TestCase
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Announcement, User
from app.services import announce_share as sh
from app.services import announcements as an
from app.services import login_theme as lt
from app.services import ot_policy


def _user(username, role=UserRole.ADMIN, **extra):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=username.title(), role=role, **extra,
    )


def _jpeg():
    from PIL import Image
    buf = io.BytesIO()
    Image.new('RGB', (54, 67), (200, 30, 30)).save(buf, format='JPEG')
    return buf.getvalue()


def _row(**kw):
    data = dict(theme='reunify', year=2027, title='Nghỉ lễ 30/4', status='ready',
                start_date=date(2027, 4, 30), end_date=date(2027, 5, 2), return_date=date(2027, 5, 3),
                content=an.clean_content({'wish_staff': ['Chúc anh chị em', 'nghỉ lễ vui'],
                                          'duty': [{'name': 'Nam', 'phone': '0909'}]}))
    data.update(kw)
    return Announcement.objects.create(**data)


class BannerTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()
        self.client = APIClient()
        # Người không có quyền Thông báo vẫn thấy dải trên trang Hôm nay
        self.office = _user('disp_office', role=UserRole.OFFICE)
        self.client.force_authenticate(self.office)
        self.row = _row()
        sh.set_images(self.row, _jpeg(), _jpeg())

    def test_window(self):
        self.assertEqual(an.banner_rows(date(2027, 4, 19)), [])           # trước 10 ngày
        self.assertEqual(an.banner_rows(date(2027, 4, 20)), [self.row])   # từ 10 ngày trước
        self.assertEqual(an.banner_rows(date(2027, 5, 2)), [self.row])    # tới hết ngày nghỉ cuối
        self.assertEqual(an.banner_rows(date(2027, 5, 3)), [])
        _row(title='Nháp', status='draft')
        self.assertEqual(len(an.banner_rows(date(2027, 4, 25))), 1)        # nháp không hiện
        tri_an = _row(theme='martyrs', title='27/7', start_date=None, end_date=None, return_date=None)
        self.assertEqual(an.banner_rows(date(2027, 7, 20)), [tri_an])     # không có ngày nghỉ = theo ngày kỷ niệm

    def test_api_and_poster(self):
        with mock.patch('app.services.announcements.timezone.localdate', return_value=date(2027, 4, 25)):
            res = self.client.get('/api/announcements-current/')
            self.assertEqual(res.status_code, 200)
            item = res.data['items'][0]
            self.assertEqual(item['span'], 'Nghỉ 30/04 → 02/05 · đi làm lại Thứ Hai 03/05')
            self.assertEqual(item['duty'], 'Nam · 0909')
            self.assertFalse(res.data['can_open'])
            poster = self.client.get(f'/api/announcements-current/{self.row.id}/poster/')
            self.assertEqual(poster.status_code, 200)
            self.assertEqual(poster['Content-Type'], 'image/jpeg')
            other = _row(title='Năm sau', year=2028, start_date=date(2028, 4, 30), end_date=date(2028, 5, 1))
            self.assertEqual(self.client.get(f'/api/announcements-current/{other.id}/poster/').status_code, 404)
        self.assertEqual(APIClient().get('/api/announcements-current/').status_code, 401)


class LoginOverlayTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()
        lt.get_settings()

    def test_login_greeting_uses_ready_announcement(self):
        before = lt.active_payload(date(2027, 4, 29))['theme']
        self.assertEqual(before['key'], 'reunify')
        self.assertNotIn('notice', before)
        _row()
        theme = lt.active_payload(date(2027, 4, 29))['theme']
        self.assertEqual(theme['greeting'], 'Chúc anh chị em nghỉ lễ vui')
        self.assertEqual(theme['notice'], 'Nghỉ 30/04 → 02/05 · đi làm lại Thứ Hai 03/05')
        # Thông báo nháp không đổi trang Đăng nhập
        Announcement.objects.update(status='draft')
        self.assertNotIn('notice', lt.active_payload(date(2027, 4, 29))['theme'])
