"""Tab Giám sát của trang Telegram + bộ lọc nhật ký."""
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import TelegramMessageLog, TelegramSettings, User
from app.services.telegram_health import build_health, hint_for, mark_update_received

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-health'}}


@override_settings(CACHES=LOCMEM)
class TelegramHealthTests(TestCase):
    def setUp(self):
        TelegramSettings.objects.create(pk=1, is_active=True, bot_token='123:test', bot_username='b', bot_ok=True)
        suffix = uuid4().hex[:6]
        self.linked = User.objects.create_user(
            username=f'th_l_{suffix}', email=f'l{suffix}@t.com', password='x', full_name='Đã nối',
            role=UserRole.TECHNICIAN, department='Kỹ thuật', telegram_chat_id=5001, employee_code=f'L{suffix}',
        )
        self.unlinked = User.objects.create_user(
            username=f'th_u_{suffix}', email=f'u{suffix}@t.com', password='x', full_name='Chưa nối',
            role=UserRole.TECHNICIAN, department='Đội ngoài', employee_code=f'U{suffix}',
        )
        # Hồ sơ chưa liên kết nhưng tài khoản đăng nhập của người đó đã liên kết → tính là đã liên kết, một người.
        self.profile = User.objects.create_user(
            username=f'th_p_{suffix}', email=f'p{suffix}@t.com', password='x', full_name='Qua tài khoản',
            role=UserRole.TECHNICIAN, department='Kỹ thuật', employee_code=f'P{suffix}',
        )
        User.objects.create_user(
            username=f'th_pa_{suffix}', email=f'pa{suffix}@t.com', password='x', full_name='Qua tài khoản',
            role=UserRole.PROJECT_MANAGER, department='Kỹ thuật', telegram_chat_id=5002, staff_profile=self.profile,
        )
        # Tài khoản đăng nhập phòng Kỹ thuật không phải hồ sơ nhân viên → không đếm.
        User.objects.create_user(
            username=f'th_acc_{suffix}', email=f'acc{suffix}@t.com', password='x', full_name='Tài khoản riêng',
            role=UserRole.MANAGER, department='Kỹ thuật',
        )
        TelegramMessageLog.objects.create(user=self.linked, recipient_name='Đã nối', kind='scheduled', status='sent', detail='ok')
        TelegramMessageLog.objects.create(user=self.linked, recipient_name='Đã nối', kind='immediate', status='failed',
                                          detail='Forbidden: bot was blocked by the user')
        old = TelegramMessageLog.objects.create(recipient_name='Cũ', kind='scheduled', status='sent', detail='old')
        TelegramMessageLog.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=10))

    @patch('app.services.telegram_actions.webhook_info', return_value={'url': '', 'active': False})
    def test_health_summary(self, _info):
        mark_update_received()
        data = build_health()
        self.assertEqual(data['receive']['mode'], 'tick')
        self.assertIsNotNone(data['receive']['last_update_at'])
        self.assertEqual(len(data['daily']), 7)
        self.assertEqual((data['today']['sent'], data['today']['failed']), (1, 1))
        self.assertEqual(sum(day['sent'] for day in data['daily']), 1, 'Tin 10 ngày trước không tính')
        self.assertIn('chặn bot', data['failures'][0]['hint'])
        self.assertIn('Chưa nối', data['staff']['unlinked'])
        self.assertNotIn('Đã nối', data['staff']['unlinked'])
        self.assertNotIn('Qua tài khoản', data['staff']['unlinked'])
        self.assertNotIn('Tài khoản riêng', data['staff']['unlinked'])
        self.assertEqual({row['kind'] for row in data['by_kind_24h']}, {'scheduled', 'immediate'})

    def test_hints(self):
        self.assertIn('Start', hint_for('Bad Request: chat not found'))
        self.assertEqual(hint_for('lỗi lạ'), '')

    @patch('app.services.telegram_actions.webhook_info', return_value={'url': '', 'active': False})
    def test_api_and_log_filters(self, _info):
        admin = User.objects.create_user(
            username=f'th_a_{uuid4().hex[:6]}', email=f'a{uuid4().hex[:6]}@t.com', password='x',
            full_name='Admin', role=UserRole.ADMIN,
        )
        client = APIClient()
        client.force_authenticate(admin)
        self.assertEqual(client.get('/api/system/telegram/health/').status_code, 200)
        res = client.get('/api/system/telegram/logs/', {'status': 'failed'})
        self.assertEqual(res.data['count'], 1)
        self.assertIn('chặn bot', res.data['results'][0]['hint'])
        res = client.get('/api/system/telegram/logs/', {'q': 'Cũ'})
        self.assertEqual(res.data['count'], 1)
        today = timezone.localdate().isoformat()
        res = client.get('/api/system/telegram/logs/', {'from': today, 'to': today})
        self.assertEqual(res.data['count'], 2)
        self.assertEqual(APIClient().get('/api/system/telegram/health/').status_code, 401)
