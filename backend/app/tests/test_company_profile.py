"""Thông tin công ty (Hệ thống → Cài đặt → Liên hệ) — services/company_profile.py, company_views.py."""
import io

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import CompanyProfile, User
from app.services import company_profile as cp


def _user(username, role=UserRole.ADMIN):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=username.title(), role=role,
    )


def _image(fmt='PNG', size=(1200, 600), mode='RGBA'):
    buffer = io.BytesIO()
    Image.new(mode, size, (20, 100, 200, 128) if mode == 'RGBA' else (20, 100, 200)).save(buffer, format=fmt)
    return buffer.getvalue()


class CompanyProfileTests(TestCase):
    def setUp(self):
        self.admin = _user('co_admin')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_public_defaults_without_login(self):
        data = APIClient().get('/api/public/company/').data
        self.assertEqual(data['name'], cp.DEFAULTS['name'])
        self.assertEqual(data['hotline'], cp.DEFAULTS['hotline'])
        self.assertIsNone(data['logo_url'])
        self.assertEqual(set(data), {
            'name', 'address', 'hotline', 'logo_url', 'version', 'app_title', 'app_short', 'website', 'login_logo_size',
        })
        self.assertEqual(data['app_title'], cp.DEFAULTS['app_title'])
        self.assertEqual(data['website'], cp.DEFAULTS['website'])
        self.assertEqual(data['login_logo_size'], cp.LOGO_SIZE_DEFAULT)
        self.assertEqual(APIClient().get('/api/public/company/logo/').status_code, 404)

    def test_public_ignores_bad_token(self):
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION='Bearer hong')
        self.assertEqual(client.get('/api/public/company/').status_code, 200)

    def test_save_text(self):
        res = self.client.put('/api/system/company/', {
            'name': '  Công ty   ABC ', 'address': '12 Lê Lợi, Q.1', 'hotline': '0909 000 000',
        }, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['name'], 'Công ty ABC')
        public = APIClient().get('/api/public/company/').data
        self.assertEqual(public['address'], '12 Lê Lợi, Q.1')
        self.assertEqual(public['hotline'], '0909 000 000')
        # Ô trống = về mặc định (tên, hotline)
        res = self.client.put('/api/system/company/', {'name': '', 'hotline': ''}, format='json')
        self.assertEqual(res.data['name'], cp.DEFAULTS['name'])
        self.assertEqual(res.data['hotline'], cp.DEFAULTS['hotline'])
        too_long = self.client.put('/api/system/company/', {'address': 'x' * 301}, format='json')
        self.assertEqual(too_long.status_code, 400)

    def test_branding_fields(self):
        res = self.client.put('/api/system/company/', {
            'app_title': 'Quản lý Bảo trì ABC', 'app_short': 'ABC', 'website': 'abc.vn', 'login_logo_size': 120,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        public = APIClient().get('/api/public/company/').data
        self.assertEqual(public['app_title'], 'Quản lý Bảo trì ABC')
        self.assertEqual(public['app_short'], 'ABC')
        self.assertEqual(public['website'], 'https://abc.vn')
        self.assertEqual(public['login_logo_size'], 120)
        # Website trống = không hiện; tên menu trống = mặc định
        res = self.client.put('/api/system/company/', {'website': '', 'app_title': ''}, format='json')
        self.assertEqual(res.data['website'], '')
        self.assertEqual(res.data['app_title'], cp.DEFAULTS['app_title'])
        for bad in ({'website': 'javascript:alert(1)'}, {'website': 'không phải web'},
                    {'login_logo_size': 10}, {'login_logo_size': 'to'}, {'app_short': 'x' * 13}):
            self.assertEqual(self.client.put('/api/system/company/', bad, format='json').status_code, 400, bad)

    def test_logo_upload_resized_and_cached(self):
        upload = SimpleUploadedFile('logo.png', _image(), content_type='image/png')
        res = self.client.post('/api/system/company/logo/', {'logo': upload}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        url = res.data['logo_url']
        self.assertTrue(url.startswith('/api/public/company/logo/?v='))
        logo = APIClient().get(url)
        self.assertEqual(logo.status_code, 200)
        self.assertEqual(logo['Content-Type'], 'image/png')
        self.assertIn('immutable', logo['Cache-Control'])
        image = Image.open(io.BytesIO(logo.content))
        self.assertEqual(max(image.size), cp.LOGO_MAX_SIDE)
        self.assertEqual(image.mode, 'RGBA')
        # Sai phiên bản → không cache lâu
        self.assertEqual(APIClient().get('/api/public/company/logo/?v=cu')['Cache-Control'], 'no-cache')
        # Gỡ logo → về logo mặc định
        res = self.client.delete('/api/system/company/logo/')
        self.assertIsNone(res.data['logo_url'])
        self.assertFalse(CompanyProfile.objects.get(pk=1).logo)

    def test_jpeg_accepted_svg_rejected(self):
        jpeg = SimpleUploadedFile('logo.jpg', _image('JPEG', (200, 100), 'RGB'), content_type='image/jpeg')
        self.assertEqual(self.client.post('/api/system/company/logo/', {'logo': jpeg}, format='multipart').status_code, 200)
        svg = SimpleUploadedFile(
            'logo.svg', b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
            content_type='image/svg+xml',
        )
        res = self.client.post('/api/system/company/logo/', {'logo': svg}, format='multipart')
        self.assertEqual(res.status_code, 400)
        gif = SimpleUploadedFile('logo.gif', _image('GIF', (50, 50), 'RGB'), content_type='image/gif')
        self.assertEqual(self.client.post('/api/system/company/logo/', {'logo': gif}, format='multipart').status_code, 400)

    def test_permissions(self):
        office = APIClient()
        office.force_authenticate(_user('co_office', role=UserRole.OFFICE))
        self.assertEqual(office.get('/api/system/company/').status_code, 403)
        self.assertEqual(office.put('/api/system/company/', {'name': 'X'}, format='json').status_code, 403)
        self.assertEqual(office.delete('/api/system/company/logo/').status_code, 403)
        self.assertEqual(APIClient().put('/api/system/company/', {'name': 'X'}, format='json').status_code, 401)
