"""API trang Log: lọc, phân trang và số đếm theo hành động trên toàn bộ kết quả lọc."""
from uuid import uuid4

from django.test import TestCase
from rest_framework.test import APIClient

from app.models import ActivityLog, User


def make_user(**extra):
    suffix = uuid4().hex[:8]
    extra.setdefault('username', f'u_{suffix}')
    extra.setdefault('email', f'u_{suffix}@test.com')
    extra.setdefault('full_name', f'Người {suffix}')
    return User.objects.create_user(password='Kh0a-Bao-Tri!2026', **extra)


class ActivityLogApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = make_user(role='admin')
        self.tag = f'LOGT-{uuid4().hex[:8]}'
        rows = [('create', 3), ('update', 2), ('delete', 1)]
        for action, n in rows:
            for i in range(n):
                ActivityLog.objects.create(
                    action=action,
                    module='repair',
                    object_name=f'{self.tag} {action} {i}',
                    ip_address='10.1.2.3',
                )

    def get(self, **params):
        self.client.force_authenticate(self.admin)
        return self.client.get('/api/activity-logs/', {'search': self.tag, **params})

    def test_action_counts_cover_all_pages(self):
        res = self.get(page_size=2)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['count'], 6)
        self.assertEqual(len(res.data['results']), 2)
        self.assertEqual(res.data['action_counts'], {'create': 3, 'update': 2, 'delete': 1})

    def test_action_filter_keeps_counts_for_other_actions(self):
        res = self.get(action='update')
        self.assertEqual(res.data['count'], 2)
        self.assertTrue(all(r['action'] == 'update' for r in res.data['results']))
        self.assertEqual(res.data['action_counts'].get('create'), 3)

    def test_invalid_paging_params_fall_back(self):
        res = self.get(page='abc', page_size='9999')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['page'], 1)
        self.assertEqual(res.data['page_size'], 200)

    def test_role_without_log_permission_is_forbidden(self):
        # Vai trò HR mặc định không có quyền Log (system_log) → bị chặn theo ma trận
        self.client.force_authenticate(make_user(role='hr'))
        res = self.client.get('/api/activity-logs/')
        self.assertEqual(res.status_code, 403)
