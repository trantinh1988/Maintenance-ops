"""Chủ đề trang Đăng nhập theo ngày lễ — services/login_theme.py, services/lunar_calendar.py."""
import io
from datetime import date
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase
from PIL import Image
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import LoginTheme, User
from app.services import login_theme as lt
from app.services.lunar_calendar import lunar_to_solar


class LunarTests(SimpleTestCase):
    def test_known_dates(self):
        cases = {
            (1, 1, 2024): date(2024, 2, 10), (1, 1, 2025): date(2025, 1, 29), (1, 1, 2026): date(2026, 2, 17),
            (1, 1, 2027): date(2027, 2, 6), (1, 1, 2028): date(2028, 1, 26),
            (10, 3, 2025): date(2025, 4, 7), (10, 3, 2026): date(2026, 4, 26),
            (15, 8, 2023): date(2023, 9, 29), (15, 8, 2025): date(2025, 10, 6), (15, 8, 2026): date(2026, 9, 25),
        }
        for args, expected in cases.items():
            self.assertEqual(lunar_to_solar(*args), expected, args)


def _pick(today, mode='auto', manual_key='', items=None):
    settings = mock.Mock(mode=mode, manual_key=manual_key)
    item, _occ = lt.pick_active(items if items is not None else lt.themes({}), settings, today)
    return item['key'] if item else None


class PickTests(SimpleTestCase):
    def test_auto_by_date(self):
        self.assertEqual(_pick(date(2026, 2, 7)), 'tet')       # 10 ngày trước mùng 1 (17/2)
        self.assertIsNone(_pick(date(2026, 2, 6)))
        self.assertEqual(_pick(date(2026, 2, 23)), 'tet')      # mùng 3 = 19/2 + 4 ngày
        self.assertIsNone(_pick(date(2026, 2, 24)))
        self.assertEqual(_pick(date(2026, 4, 26)), 'hung')
        self.assertEqual(_pick(date(2026, 5, 2)), 'reunify')   # 30/4–1/5 + 1 ngày sau
        self.assertEqual(_pick(date(2026, 9, 25)), 'midautumn')
        self.assertEqual(_pick(date(2026, 10, 30)), 'halloween')
        self.assertEqual(_pick(date(2026, 12, 20)), 'noel')
        self.assertIsNone(_pick(date(2026, 6, 15)))

    def test_new_year_boundary(self):
        # Tết 2027 = 6/2 — trước 10 ngày từ 27/1
        self.assertEqual(_pick(date(2027, 1, 28)), 'tet')

    def test_nearest_wins_on_overlap(self):
        items = lt.themes({})
        for item in items:
            if item['key'] == 'hung':
                item['days_after'] = 10   # Giỗ Tổ 26/4/2026 kéo tới 6/5
        self.assertEqual(_pick(date(2026, 4, 30), items=items), 'reunify')  # đúng ngày lễ thắng
        self.assertEqual(_pick(date(2026, 4, 27), items=items), 'hung')     # cách Giỗ Tổ 1, cách 30/4 3

    def test_disabled_and_modes(self):
        items = lt.themes({})
        for item in items:
            if item['key'] == 'noel':
                item['enabled'] = False
        self.assertIsNone(_pick(date(2026, 12, 24), items=items))
        self.assertEqual(_pick(date(2026, 6, 15), mode='manual', manual_key='noel'), 'noel')
        self.assertIsNone(_pick(date(2026, 2, 17), mode='off'))


def _admin(username='lt_admin', role=UserRole.ADMIN):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456', full_name=username, role=role,
    )


def _jpeg(size=(2400, 1600)):
    buffer = io.BytesIO()
    Image.new('RGB', size, (200, 30, 30)).save(buffer, format='JPEG')
    return buffer.getvalue()


class LoginThemeApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(_admin())

    def test_public_shape(self):
        with mock.patch.object(lt, 'today_local', return_value=date(2026, 2, 17)):
            data = APIClient().get('/api/public/login-theme/').data
        self.assertEqual(data['theme']['key'], 'tet')
        self.assertEqual(data['theme']['decor'], 'tet')
        self.assertEqual(data['theme']['event_date'], '2026-02-17')
        self.assertEqual(set(data['theme']), {'key', 'name', 'decor', 'greeting', 'image_url', 'event_date', 'until'})
        with mock.patch.object(lt, 'today_local', return_value=date(2026, 6, 15)):
            self.assertIsNone(APIClient().get('/api/public/login-theme/').data['theme'])

    def test_edit_builtin_and_modes(self):
        res = self.client.put('/api/system/login-theme/', {
            'mode': 'auto',
            'themes': [{'key': 'tet', 'days_before': 3, 'greeting': 'Xuân mới'}, {'key': 'noel', 'enabled': False}],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        tet = next(item for item in res.data['themes'] if item['key'] == 'tet')
        self.assertEqual((tet['days_before'], tet['greeting']), (3, 'Xuân mới'))
        self.assertEqual(LoginTheme.objects.filter(builtin=True).count(), 2)
        with mock.patch.object(lt, 'today_local', return_value=date(2026, 2, 10)):
            self.assertIsNone(APIClient().get('/api/public/login-theme/').data['theme'])
        bad = self.client.put('/api/system/login-theme/', {'mode': 'manual', 'manual_key': 'khong_co'}, format='json')
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.client.put('/api/system/login-theme/', {
            'themes': [{'key': 'tet', 'days_before': 99}]}, format='json').status_code, 400)

    def test_custom_theme_crud(self):
        res = self.client.post('/api/system/login-theme/themes/', {
            'name': 'Kỷ niệm 15 năm thành lập', 'calendar': 'solar', 'month': 6, 'day': 15, 'year': 2026,
            'span_days': 1, 'days_before': 2, 'days_after': 1, 'decor': 'festive', 'greeting': 'Gia Bảo 15 năm',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        key = res.data['created_key']
        with mock.patch.object(lt, 'today_local', return_value=date(2026, 6, 14)):
            self.assertEqual(APIClient().get('/api/public/login-theme/').data['theme']['key'], key)
        with mock.patch.object(lt, 'today_local', return_value=date(2027, 6, 15)):
            self.assertIsNone(APIClient().get('/api/public/login-theme/').data['theme'])   # chỉ năm 2026
        bad = self.client.post('/api/system/login-theme/themes/', {
            'name': 'Sai', 'calendar': 'solar', 'month': 2, 'day': 30}, format='json')
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.client.put('/api/system/login-theme/', {
            'mode': 'manual', 'manual_key': key}, format='json').status_code, 200)
        self.assertEqual(self.client.delete(f'/api/system/login-theme/themes/{key}/').status_code, 200)
        self.assertEqual(self.client.get('/api/system/login-theme/').data['mode'], 'auto')
        self.assertEqual(self.client.delete('/api/system/login-theme/themes/tet/').status_code, 400)

    def test_image_upload(self):
        upload = SimpleUploadedFile('bg.jpg', _jpeg(), content_type='image/jpeg')
        res = self.client.post('/api/system/login-theme/themes/tet/image/', {'image': upload}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        url = next(item for item in res.data['themes'] if item['key'] == 'tet')['image_url']
        image = APIClient().get(url)
        self.assertEqual(image['Content-Type'], 'image/webp')
        self.assertIn('immutable', image['Cache-Control'])
        self.assertLessEqual(Image.open(io.BytesIO(image.content)).size[0], 1920)
        self.client.delete('/api/system/login-theme/themes/tet/image/')
        self.assertEqual(APIClient().get(url).status_code, 404)
        svg = SimpleUploadedFile('x.svg', b'<svg/>', content_type='image/svg+xml')
        self.assertEqual(self.client.post('/api/system/login-theme/themes/tet/image/', {'image': svg},
                                          format='multipart').status_code, 400)
        self.assertEqual(APIClient().get('/api/public/login-theme/image/../x/').status_code, 404)

    def test_permissions(self):
        office = APIClient()
        office.force_authenticate(_admin('lt_office', UserRole.OFFICE))
        self.assertEqual(office.get('/api/system/login-theme/').status_code, 403)
        self.assertEqual(office.put('/api/system/login-theme/', {'mode': 'off'}, format='json').status_code, 403)
        self.assertEqual(office.post('/api/system/login-theme/themes/', {}, format='json').status_code, 403)
