"""Bảo mật tài khoản đăng nhập: chặn tài khoản ngừng, khóa khi sai nhiều lần, chống leo quyền, liên kết hồ sơ."""
import importlib
from uuid import uuid4

from django.apps import apps as django_apps
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from django.test import override_settings

from app.auth_views import LOCK_AFTER, LOCK_TOTAL_AFTER, _fail_key, _total_key, client_ip
from app.models import ConstructionWork, User

STRONG = 'Kh0a-Bao-Tri!2026'


def make_user(**extra):
    suffix = uuid4().hex[:8]
    extra.setdefault('username', f'u_{suffix}')
    extra.setdefault('email', f'u_{suffix}@test.com')
    extra.setdefault('full_name', f'Người {suffix}')
    password = extra.pop('password', STRONG)
    return User.objects.create_user(password=password, **extra)


class LoginSecurityTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user(role='manager')
        cache.delete_many([_fail_key(self.user.username, '127.0.0.1'), _total_key(self.user.username)])

    def login(self, password=STRONG, username=None, ip='127.0.0.1'):
        return self.client.post(
            '/api/auth/login/',
            {'username': username or self.user.username, 'password': password},
            format='json', REMOTE_ADDR=ip,
        )

    def test_active_account_logs_in(self):
        self.assertEqual(self.login().status_code, 200)

    def test_inactive_account_cannot_log_in(self):
        self.user.status = 'inactive'
        self.user.save()
        self.assertEqual(self.login().status_code, 401)

    def test_terminated_account_cannot_log_in(self):
        self.user.is_terminated = True
        self.user.save()
        self.assertEqual(self.login().status_code, 401)

    def test_token_stops_working_after_account_is_stopped(self):
        token = str(AccessToken.for_user(self.user))
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(self.client.get('/api/users/me/').status_code, 200)
        User.objects.filter(pk=self.user.pk).update(status='inactive')
        self.assertEqual(self.client.get('/api/users/me/').status_code, 401)

    def test_repeated_failures_lock_the_username(self):
        for _ in range(LOCK_AFTER):
            self.assertEqual(self.login('sai-mat-khau').status_code, 401)
        locked = self.login()
        self.assertEqual(locked.status_code, 429)
        self.assertEqual(locked.data['code'], 'login_locked')

    def test_lock_from_one_ip_does_not_lock_owner_elsewhere(self):
        # Người ngoài nhập sai 5 lần không khóa được chủ tài khoản ở IP khác (lỗi khóa admin từ xa, 2026-11-28)
        for _ in range(LOCK_AFTER):
            self.login('sai-mat-khau', ip='203.0.113.9')
        self.assertEqual(self.login(ip='203.0.113.9').status_code, 429)
        self.assertEqual(self.login(ip='198.51.100.7').status_code, 200)
        cache.delete(_fail_key(self.user.username, '198.51.100.7'))

    def test_many_ips_lock_the_username(self):
        for n in range(LOCK_TOTAL_AFTER):
            self.login('sai-mat-khau', ip=f'192.0.2.{n % 200 + 1}')
        self.assertEqual(self.login(ip='198.51.100.8').data['code'], 'login_locked')
        cache.delete_many([_total_key(self.user.username)])

    def test_success_resets_failure_counter(self):
        for _ in range(LOCK_AFTER - 1):
            self.login('sai-mat-khau')
        self.assertEqual(self.login().status_code, 200)
        self.assertEqual(self.login('sai-mat-khau').status_code, 401)
        self.assertEqual(self.login().status_code, 200)


class ClientIpTests(TestCase):
    """IP dùng cho khóa đăng nhập / lịch sử: không lấy phần X-Forwarded-For do khách tự gửi."""

    def _request(self, forwarded, remote='172.18.0.5'):
        from rest_framework.test import APIRequestFactory

        return APIRequestFactory().post('/api/auth/login/', HTTP_X_FORWARDED_FOR=forwarded, REMOTE_ADDR=remote)

    def test_num_proxies_picks_ip_added_by_trusted_proxy(self):
        from rest_framework.settings import api_settings

        with override_settings(REST_FRAMEWORK={'NUM_PROXIES': 2}):
            api_settings.reload()
            try:
                # proxy host ghi đè → «khách, IP nginx Docker»; khách tự thêm giá trị giả ở đầu cũng không đổi
                self.assertEqual(client_ip(self._request('115.78.1.2, 172.18.0.1')), '115.78.1.2')
                self.assertEqual(client_ip(self._request('1.2.3.4, 115.78.1.2, 172.18.0.1')), '115.78.1.2')
                self.assertEqual(client_ip(self._request('115.78.1.2')), '115.78.1.2')
                self.assertEqual(client_ip(self._request('')), '172.18.0.5')
            finally:
                api_settings.reload()


class AccountWriteRulesTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = make_user(role='admin')
        self.manager = make_user(role='manager')
        self.profile = make_user(role='technician', employee_code=f'NV-{uuid4().hex[:5]}')

    def test_employee_created_without_password_cannot_log_in(self):
        self.client.force_authenticate(self.manager)
        created = self.client.post('/api/users/', {
            'full_name': 'Nhân viên mới', 'phone': '0900000999', 'department': 'Kỹ thuật',
            'role': 'technician', 'status': 'active',
        }, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        user = User.objects.get(pk=created.data['id'])
        self.assertFalse(user.has_usable_password())

    def test_non_admin_cannot_grant_admin_role(self):
        self.client.force_authenticate(self.manager)
        response = self.client.patch(f'/api/users/{self.manager.id}/', {'role': 'admin'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.manager.refresh_from_db()
        self.assertEqual(self.manager.role, 'manager')

    def test_non_admin_cannot_reset_admin_password(self):
        self.client.force_authenticate(self.manager)
        response = self.client.patch(f'/api/users/{self.admin.id}/', {'password': 'Moi-Hoan-Toan!99'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.check_password(STRONG))

    def test_non_admin_cannot_delete_login_account(self):
        self.client.force_authenticate(self.manager)
        response = self.client.delete(f'/api/users/{self.admin.id}/')
        self.assertEqual(response.status_code, 403)
        self.assertTrue(User.objects.filter(pk=self.admin.pk).exists())

    def test_non_admin_still_edits_employee_profile(self):
        self.client.force_authenticate(self.manager)
        response = self.client.patch(f'/api/users/{self.profile.id}/', {'department': 'Đội ngoài'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)

    def test_weak_password_is_rejected(self):
        self.client.force_authenticate(self.admin)
        response = self.client.post('/api/users/', {
            'username': 'yeu_qua', 'password': '12345678', 'full_name': 'Yếu', 'phone': '0900000111',
            'department': 'Kỹ thuật', 'role': 'office', 'status': 'active',
        }, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('password', response.data)

    def test_admin_cannot_demote_or_stop_self(self):
        self.client.force_authenticate(self.admin)
        for payload in ({'role': 'manager'}, {'status': 'inactive'}):
            response = self.client.patch(f'/api/users/{self.admin.id}/', payload, format='json')
            self.assertEqual(response.status_code, 400)
        self.admin.refresh_from_db()
        self.assertEqual((self.admin.role, self.admin.status), ('admin', 'active'))

    def test_admin_links_account_to_profile_once(self):
        self.client.force_authenticate(self.admin)
        account = make_user(role='project_manager')
        linked = self.client.patch(f'/api/users/{account.id}/', {'staff_profile': self.profile.id}, format='json')
        self.assertEqual(linked.status_code, 200, linked.data)
        self.assertEqual(linked.data['staff_profile_detail']['id'], self.profile.id)

        second = make_user(role='office')
        taken = self.client.patch(f'/api/users/{second.id}/', {'staff_profile': self.profile.id}, format='json')
        self.assertEqual(taken.status_code, 400)
        not_profile = self.client.patch(f'/api/users/{second.id}/', {'staff_profile': self.manager.id}, format='json')
        self.assertEqual(not_profile.status_code, 400)


class LinkMigrationTests(TestCase):
    """Data migration 0175: nối tài khoản trùng người và chuyển Người phụ trách sang hồ sơ."""

    def run_migration(self):
        module = importlib.import_module('app.migrations.0175_user_staff_profile')
        module.link_accounts_to_profiles(django_apps, None)

    def test_links_unique_name_and_moves_leader(self):
        profile = make_user(role='technician', employee_code='NV-901', full_name='Trần  Văn Một', phone='0901 000 001')
        account = make_user(role='manager', full_name='Trần Văn Một')
        now = timezone.now()
        work = ConstructionWork.objects.create(
            name='Việc', building_name='Nhà', status='in_progress', start_date=now, end_date=now,
        )
        ConstructionWork.objects.filter(pk=work.pk).update(leader_id=account.id)

        self.run_migration()

        account.refresh_from_db()
        work.refresh_from_db()
        profile.refresh_from_db()
        self.assertEqual(account.staff_profile_id, profile.id)
        self.assertEqual(work.leader_id, profile.id)
        self.assertFalse(profile.has_usable_password())
        self.assertTrue(account.has_usable_password())

    def test_ambiguous_name_is_left_unlinked(self):
        make_user(role='technician', employee_code='NV-911', full_name='Lê Hai', phone='0901')
        make_user(role='technician', employee_code='NV-912', full_name='Lê Hai', phone='0902')
        account = make_user(role='office', full_name='Lê Hai', phone='0999')
        self.run_migration()
        account.refresh_from_db()
        self.assertIsNone(account.staff_profile_id)

    def test_same_name_resolved_by_phone(self):
        make_user(role='technician', employee_code='NV-921', full_name='Võ Ba', phone='0901')
        wanted = make_user(role='technician', employee_code='NV-922', full_name='Võ Ba', phone='0902 000')
        account = make_user(role='office', full_name='Võ Ba', phone='0902000')
        self.run_migration()
        account.refresh_from_db()
        self.assertEqual(account.staff_profile_id, wanted.id)
