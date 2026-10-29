"""Trang Điều phối bảo trì: GET /api/maintenance-overview/dispatch/ và ?attention= của personnel/tasks."""
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import User

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'mo-dispatch-tests'}}


@override_settings(CACHES=LOCMEM)
class DispatchApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='mdp_admin', email='mdp_admin@test.com', password='x',
            full_name='MDP Admin', role=UserRole.ADMIN,
        )
        self.client.force_authenticate(user=self.admin)

    def test_dispatch_summary(self):
        res = self.client.get('/api/maintenance-overview/dispatch/', {'cache_ttl': 0})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        for key in ('today', 'tasks', 'need'):
            self.assertIn(key, res.data)

    def test_dispatch_requires_login(self):
        self.client.force_authenticate(user=None)
        res = self.client.get('/api/maintenance-overview/dispatch/')
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_task_attention_filters(self):
        for key in ('active', 'today', 'upcoming', 'late', 'no_staff'):
            res = self.client.get('/api/personnel/tasks/', {'work_type': 'maintenance', 'attention': key})
            self.assertEqual(res.status_code, status.HTTP_200_OK, key)
