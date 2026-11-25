"""Khởi tạo quản trị viên lần đầu từ trang Đăng nhập (services/first_setup.py, /api/auth/setup/)."""
import io
from unittest import mock

from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from app.auth_views import FirstSetupView
from app.constants import Status, UserRole
from app.models import User
from app.services import first_setup

STRONG_KEY = 'k' * 20 + 'Xy9!long-random-secret-for-tests'
GOOD_PASSWORD = 'Quan-Tri#2026'


@override_settings(SECRET_KEY=STRONG_KEY)
@mock.patch.object(FirstSetupView, 'get_throttles', lambda self: [])
class FirstSetupApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def _post(self, **overrides):
        payload = {'code': first_setup.setup_code(), 'username': 'quantri',
                   'full_name': 'Quản trị', 'password': GOOD_PASSWORD}
        payload.update(overrides)
        return self.client.post('/api/auth/setup/', payload, format='json')

    def test_status_needed_without_admin(self):
        res = self.client.get('/api/auth/setup/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {'needed': True, 'blocked_reason': ''})

    def test_creates_first_admin_then_closes(self):
        res = self._post()
        self.assertEqual(res.status_code, 201, res.data)
        user = User.objects.get(username='quantri')
        self.assertEqual(user.role, UserRole.ADMIN)
        self.assertEqual(user.status, Status.ACTIVE)
        self.assertTrue(user.check_password(GOOD_PASSWORD))

        self.assertFalse(self.client.get('/api/auth/setup/').data['needed'])
        again = self._post(username='nguoikhac')
        self.assertEqual(again.status_code, 409)
        self.assertFalse(User.objects.filter(username='nguoikhac').exists())

    def test_wrong_code_rejected(self):
        res = self._post(code='AAAA-BBBB-CCCC')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data['field'], 'code')
        self.assertFalse(User.objects.filter(role=UserRole.ADMIN).exists())

    def test_code_ignores_case_and_dashes(self):
        code = first_setup.setup_code().lower().replace('-', ' ')
        self.assertEqual(self._post(code=code).status_code, 201)

    def test_weak_password_rejected(self):
        res = self._post(password='abc12345')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data['field'], 'password')

    def test_existing_admin_closes_setup(self):
        User.objects.create(username='cu', email='cu@x.vn', full_name='Cũ',
                            role=UserRole.ADMIN, status=Status.INACTIVE)
        self.assertFalse(self.client.get('/api/auth/setup/').data['needed'])
        self.assertEqual(self._post().status_code, 409)

    @override_settings(SECRET_KEY='your-secret-key-change-in-production')
    def test_weak_secret_blocks_setup(self):
        status = self.client.get('/api/auth/setup/').data
        self.assertTrue(status['needed'])
        self.assertIn('SECRET_KEY', status['blocked_reason'])
        res = self._post()
        self.assertEqual(res.status_code, 403)
        self.assertFalse(User.objects.filter(role=UserRole.ADMIN).exists())


@override_settings(SECRET_KEY=STRONG_KEY)
class EnsureDefaultAdminTests(TestCase):
    def _run(self, *args):
        out = io.StringIO()
        call_command('ensure_default_admin', *args, stdout=out, stderr=out)
        return out.getvalue()

    @mock.patch('app.config.AppConfig.DEFAULT_ADMIN_PASSWORD', '')
    def test_no_password_prints_setup_code(self):
        out = self._run()
        self.assertIn(first_setup.setup_code(), out)
        self.assertFalse(User.objects.exists())

    @mock.patch('app.config.AppConfig.DEFAULT_ADMIN_PASSWORD', 'Tam-Thoi#123')
    def test_password_creates_admin_that_must_change(self):
        from app.services.password_reset import get_state
        self._run()
        user = User.objects.get(username='admin')
        self.assertTrue(user.check_password('Tam-Thoi#123'))
        self.assertTrue(get_state(user).must_change_password)

    @mock.patch('app.config.AppConfig.DEFAULT_ADMIN_PASSWORD', 'Tam-Thoi#123')
    def test_existing_admin_untouched(self):
        User.objects.create(username='quantri', email='q@x.vn', full_name='Q',
                            role=UserRole.ADMIN, status=Status.ACTIVE)
        self._run()
        self.assertFalse(User.objects.filter(username='admin').exists())
