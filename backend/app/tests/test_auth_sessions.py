"""Duy trì đăng nhập (refresh token), Quên mật khẩu qua Telegram, bắt đổi mật khẩu."""
from datetime import timedelta
from unittest import mock
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from app.models import Role, TelegramMessageLog, User, UserPasswordState
from app.services import auth_sessions, password_reset

STRONG = 'Kh0a-Bao-Tri!2026'
NEW_STRONG = 'Moi#Matkhau9'
LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'auth-session-tests'}}


def make_user(**extra):
    suffix = uuid4().hex[:8]
    extra.setdefault('username', f'u_{suffix}')
    extra.setdefault('email', f'u_{suffix}@test.com')
    extra.setdefault('full_name', f'Người {suffix}')
    extra.setdefault('role', 'manager')
    password = extra.pop('password', STRONG)
    return User.objects.create_user(password=password, **extra)


def days_left(raw_refresh):
    token = RefreshToken(raw_refresh)
    return (token['exp'] - timezone.now().timestamp()) / 86400


@override_settings(CACHES=LOCMEM)
class RememberLoginTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user = make_user()

    def login(self, remember=False, user=None, password=STRONG):
        return self.client.post('/api/auth/login/', {
            'username': (user or self.user).username, 'password': password, 'remember': remember,
        }, format='json')

    def refresh(self, raw):
        return self.client.post('/api/auth/refresh/', {'refresh': raw}, format='json')

    def test_without_remember_session_lasts_hours(self):
        res = self.login(remember=False)
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data['remember'])
        self.assertAlmostEqual(days_left(res.data['refresh']) * 24, 8, delta=0.1)

    def test_remember_keeps_30_days_and_admin_7(self):
        res = self.login(remember=True)
        self.assertTrue(res.data['remember'])
        self.assertAlmostEqual(days_left(res.data['refresh']), 30, delta=0.1)
        admin = make_user(role='admin')
        res = self.login(remember=True, user=admin)
        self.assertAlmostEqual(days_left(res.data['refresh']), 7, delta=0.1)

    def test_refresh_rotates_and_old_token_dies_after_grace(self):
        first = self.login(remember=True).data['refresh']
        res = self.refresh(first)
        self.assertEqual(res.status_code, 200)
        self.assertIn('access', res.data)
        self.assertNotEqual(res.data['refresh'], first)
        self.assertAlmostEqual(days_left(res.data['refresh']), 30, delta=0.1)
        # Hai tab làm mới cùng lúc: dùng lại trong vài giây vẫn được.
        self.assertEqual(self.refresh(first).status_code, 200)
        later = timezone.now() + timedelta(seconds=auth_sessions.REUSE_GRACE_SECONDS + 5)
        with mock.patch('app.services.auth_sessions.timezone.now', return_value=later):
            self.assertEqual(self.refresh(first).status_code, 401)

    def test_absolute_cap_from_password_entry(self):
        started = int((timezone.now() - timedelta(days=89, hours=23)).timestamp())
        tokens = auth_sessions.issue_tokens(self.user, remember=True, auth_time=started)
        # Còn < 1 giờ tới mốc 90 ngày: không được kéo dài thêm 30 ngày.
        self.assertLess(days_left(tokens['refresh']), 0.05)

    def test_inactive_account_cannot_refresh(self):
        raw = self.login(remember=True).data['refresh']
        User.objects.filter(pk=self.user.pk).update(status='inactive')
        self.assertEqual(self.refresh(raw).status_code, 401)

    def test_logout_revokes_refresh_token(self):
        raw = self.login(remember=True).data['refresh']
        self.assertEqual(self.client.post('/api/auth/logout/', {'refresh': raw}, format='json').status_code, 200)
        later = timezone.now() + timedelta(seconds=auth_sessions.REUSE_GRACE_SECONDS + 5)
        with mock.patch('app.services.auth_sessions.timezone.now', return_value=later):
            self.assertEqual(self.refresh(raw).status_code, 401)

    def test_password_change_revokes_other_sessions(self):
        other_device = self.login(remember=True).data
        this_device = self.login(remember=True).data
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {this_device['access']}")
        res = self.client.post('/api/users/me/change-password/', {
            'current_password': STRONG, 'new_password': NEW_STRONG, 'confirm_password': NEW_STRONG,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['remember'])
        # Thiết bị khác: access + refresh hết hiệu lực.
        self.assertEqual(self.refresh(other_device['refresh']).status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {other_device['access']}")
        self.assertEqual(self.client.get('/api/users/me/').status_code, 401)
        # Thiết bị vừa đổi dùng token mới.
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        self.assertEqual(self.client.get('/api/users/me/').status_code, 200)
        self.assertEqual(self.refresh(res.data['refresh']).status_code, 200)

    def test_self_chosen_password_needs_four_groups(self):
        access = self.login().data['access']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
        res = self.client.post('/api/users/me/change-password/', {
            'current_password': STRONG, 'new_password': 'matkhaumoi2026', 'confirm_password': 'matkhaumoi2026',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('chữ hoa', res.data['detail'])


class CapTests(TestCase):
    def test_token_past_cap_is_rejected(self):
        user = make_user()
        started = int((timezone.now() - timedelta(days=91)).timestamp())
        token = RefreshToken()
        token['user_id'] = user.pk
        token['hash_password'] = auth_sessions.get_md5_hash_password(user.password)
        token['remember'] = True
        token['auth_time'] = started
        with self.assertRaises(auth_sessions.SessionExpired):
            auth_sessions.rotate_refresh(str(token))


class GeneratorTests(TestCase):
    def test_generated_passwords_follow_rule(self):
        for _ in range(300):
            pw = password_reset.generate_password()
            self.assertEqual(len(pw), 8)
            self.assertEqual(password_reset.strength_errors(pw), [])
            self.assertFalse(set(pw) & set('Il1O0o'))

    def test_phone_normalization(self):
        for raw in ('0912 345 678', '+84 912.345.678', '84912345678', '912345678'):
            self.assertEqual(password_reset.normalize_phone(raw), '0912345678')
        self.assertEqual(password_reset.normalize_phone('12'), '')


@override_settings(CACHES=LOCMEM)
class ForgotPasswordTests(TestCase):
    def setUp(self):
        cache.clear()
        password_reset.RUN_INLINE = True
        password_reset._tables_checked.update(ok=True)
        self.client = APIClient()
        self.user = make_user(phone='0912 345 678', telegram_chat_id=5551)
        self.sent = []
        self.deleted = []

        def fake_api(token, method, payload=None, timeout=20):
            if method == 'sendMessage':
                self.sent.append(payload)
                return {'ok': True, 'result': {'message_id': 900 + len(self.sent)}}
            if method == 'deleteMessage':
                self.deleted.append(payload)
            return {'ok': True, 'result': True}

        patches = [
            mock.patch('app.services.telegram_service.telegram_api', side_effect=fake_api),
            mock.patch('app.services.telegram_service.bot_token', return_value='123:abc'),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(setattr, password_reset, 'RUN_INLINE', False)

    def forgot(self, phone='0912345678'):
        return self.client.post('/api/auth/forgot-password/', {'phone': phone}, format='json')

    def login(self, password, username=None):
        return self.client.post('/api/auth/login/', {
            'username': username or self.user.username, 'password': password,
        }, format='json')

    def temp_password(self):
        text = self.sent[-1]['text']
        return text.split('Mật khẩu tạm: <code>')[1].split('</code>')[0].replace('&amp;', '&')

    def test_full_flow(self):
        res = self.forgot('+84912345678')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['code'], 'sent')
        self.assertTrue(res.data['sent'])
        self.assertIn(self.user.full_name, res.data['detail'])
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0]['chat_id'], 5551)
        temp = self.temp_password()
        # Mật khẩu không nằm trong nhật ký.
        for log in TelegramMessageLog.objects.all():
            self.assertNotIn(temp, log.detail)

        # Mật khẩu cũ vẫn dùng được (người khác bấm hộ không khóa được ai).
        self.assertEqual(self.login(STRONG).status_code, 200)

        res = self.login(temp)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['must_change_password'])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        blocked = self.client.get('/api/buildings/')
        self.assertEqual(blocked.status_code, 403)
        self.assertEqual(blocked.data.get('code') or getattr(blocked.data.get('detail'), 'code', ''),
                         'password_change_required')
        me = self.client.get('/api/users/me/')
        self.assertEqual(me.status_code, 200)
        self.assertTrue(me.data['must_change_password'])

        res = self.client.post('/api/users/me/change-password/', {
            'current_password': temp, 'new_password': NEW_STRONG, 'confirm_password': NEW_STRONG,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.deleted, [{'chat_id': 5551, 'message_id': 901}])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        self.assertEqual(self.client.get('/api/buildings/').status_code, 200)
        self.assertFalse(UserPasswordState.objects.get(user=self.user).must_change_password)
        self.client.credentials()
        self.assertEqual(self.login(temp).status_code, 401)
        self.assertEqual(self.login(STRONG).status_code, 401)
        self.assertFalse(self.login(NEW_STRONG).data['must_change_password'])

    def test_expired_temp_password_fails(self):
        self.forgot()
        temp = self.temp_password()
        UserPasswordState.objects.filter(user=self.user).update(
            temp_expires_at=timezone.now() - timedelta(minutes=1),
        )
        self.assertEqual(self.login(temp).status_code, 401)

    def test_unknown_phone_says_not_found(self):
        res = self.forgot('0988000111')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['code'], 'no_account')
        self.assertFalse(res.data['sent'])
        self.assertEqual(self.sent, [])

    def test_technician_login_account_with_matrix_gets_password(self):
        """Kỹ thuật phụ trách: tài khoản role technician (có quyền trên ma trận) trỏ tới hồ sơ có Telegram."""
        Role.objects.update_or_create(code='technician', defaults={
            'name': 'Kỹ thuật', 'permissions': {'tasks': {'view': True, 'edit': True}},
        })
        profile = make_user(role='technician', phone='0907 082 402', employee_code=f'NV{uuid4().hex[:5]}',
                            telegram_chat_id=8881, password=None)
        account = make_user(role='technician', phone='0907082402', staff_profile=profile)
        res = self.forgot('0907082402')
        self.assertEqual(res.data['code'], 'sent', res.data)
        self.assertEqual(self.sent[0]['chat_id'], 8881)
        self.assertIn(account.username, self.sent[0]['text'])

    def test_technician_without_any_permission_is_not_a_login_account(self):
        Role.objects.update_or_create(code='technician', defaults={'name': 'Kỹ thuật', 'permissions': {}})
        make_user(role='technician', phone='0907000111', telegram_chat_id=8882)
        res = self.forgot('0907000111')
        self.assertEqual(res.data['code'], 'no_account')
        self.assertEqual(self.sent, [])

    def test_send_failure_is_reported_and_temp_cleared(self):
        with mock.patch('app.services.telegram_service.telegram_api',
                        side_effect=RuntimeError('Forbidden: bot was blocked by the user')):
            res = self.forgot()
        self.assertEqual(res.data['code'], 'send_failed')
        state = UserPasswordState.objects.get(user=self.user)
        self.assertEqual(state.temp_password, '')

    def test_phone_on_staff_profile_resolves_linked_account(self):
        profile = make_user(role='technician', phone='0977111222', employee_code=f'NV{uuid4().hex[:5]}',
                            telegram_chat_id=7771)
        account = make_user(role='office', staff_profile=profile)
        self.forgot('0977111222')
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0]['chat_id'], 7771)
        self.assertIn(account.username, self.sent[0]['text'])

    def test_ambiguous_phone_sends_nothing(self):
        make_user(phone='0912345678', telegram_chat_id=5552)
        self.assertEqual(self.forgot().data['code'], 'ambiguous')
        self.assertEqual(self.sent, [])

    def test_not_linked_to_telegram_is_reported(self):
        User.objects.filter(pk=self.user.pk).update(telegram_chat_id=None)
        res = self.forgot()
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['code'], 'no_telegram')
        self.assertIn('chưa liên kết Telegram', res.data['detail'])
        self.assertEqual(self.sent, [])

    def test_cooldown_per_phone(self):
        self.forgot()
        self.assertEqual(self.forgot().data['code'], 'rate_limited')
        self.assertEqual(len(self.sent), 1)

    def test_admin_request_alerts_other_admins(self):
        User.objects.filter(pk=self.user.pk).update(role='admin')
        other = make_user(role='admin', telegram_chat_id=6661)
        self.forgot()
        chats = [m['chat_id'] for m in self.sent]
        self.assertEqual(chats, [5551, 6661])
        self.assertNotIn(self.temp_password_from(self.sent[0]), self.sent[1]['text'])
        self.assertTrue(other.pk)

    def temp_password_from(self, payload):
        return payload['text'].split('Mật khẩu tạm: <code>')[1].split('</code>')[0]


@override_settings(CACHES=LOCMEM)
class AdminSetPasswordTests(TestCase):
    def setUp(self):
        cache.clear()
        password_reset._tables_checked.update(ok=True)
        self.admin = make_user(role='admin')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_admin_set_password_forces_change(self):
        target = make_user(role='office')
        res = self.client.patch(f'/api/users/{target.pk}/', {'password': NEW_STRONG}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(password_reset.must_change(target))
        login = APIClient().post('/api/auth/login/', {'username': target.username, 'password': NEW_STRONG},
                                 format='json')
        self.assertTrue(login.data['must_change_password'])

    def test_admin_new_account_with_password_forces_change(self):
        res = self.client.post('/api/users/', {
            'username': f'acc_{uuid4().hex[:6]}', 'full_name': 'Tài khoản mới', 'role': 'office',
            'password': NEW_STRONG,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertTrue(password_reset.must_change(User.objects.get(pk=res.data['id'])))

    def test_admin_changing_own_password_is_not_forced(self):
        res = self.client.patch(f'/api/users/{self.admin.pk}/', {'password': NEW_STRONG}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(password_reset.must_change(self.admin))
