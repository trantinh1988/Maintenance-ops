"""Tests for role permission resolve + sync to users."""
from django.test import TestCase

from app.models import Role, User
from app.services.role_permissions import (
    get_role_permissions_by_code,
    resolve_effective_permissions,
    sync_users_permissions_for_role,
)


class RolePermissionSyncTests(TestCase):
    def setUp(self):
        self.role, _ = Role.objects.update_or_create(
            code='office',
            defaults={
                'name': 'Van phong',
                'permissions': {
                    'dashboard': {'view': True},
                    'projects': {'view': False, 'create': False, 'edit': False, 'delete': False},
                    'buildings': {'view': False, 'create': False, 'edit': False, 'delete': False},
                },
                'status': 'active',
            },
        )
        self.user = User.objects.create_user(
            username='office1',
            email='office1@example.com',
            password='test123456',
            full_name='Office User',
            role='office',
            permissions={
                'dashboard': {'view': True},
                'projects': {'view': True, 'create': False, 'edit': False, 'delete': False},
            },
        )

    def test_resolve_uses_role_not_stale_user_permissions(self):
        perms = resolve_effective_permissions(self.user)
        self.assertTrue(perms['dashboard']['view'])
        self.assertFalse(perms['projects']['view'])

    def test_sync_role_updates_users(self):
        self.role.permissions = {
            'dashboard': {'view': False},
            'projects': {'view': True, 'create': False, 'edit': False, 'delete': False},
        }
        self.role.save()
        synced = sync_users_permissions_for_role(self.role)
        self.assertEqual(synced, 1)
        self.user.refresh_from_db()
        self.assertFalse(self.user.permissions['dashboard']['view'])
        self.assertTrue(self.user.permissions['projects']['view'])

    def test_get_role_permissions_by_code(self):
        perms = get_role_permissions_by_code('office')
        self.assertEqual(perms['dashboard']['view'], True)
        self.assertEqual(perms['projects']['view'], False)


class LegacySeedRoleTests(TestCase):
    """Seed đời đầu được migration chèn thêm vài key mới vẫn phải dùng mẫu quyền hiện tại."""

    def test_hybrid_legacy_seed_falls_back_to_template(self):
        from app.services.role_permissions import ROLE_DEFAULT_PERMISSIONS

        Role.objects.update_or_create(
            code='sale',
            defaults={
                'name': 'Kinh doanh',
                'permissions': {
                    'maintenance': {'view': True},
                    'assignments': {'view': True},
                    'dashboard': {'view': True},
                    'system_telegram': {'view': False, 'edit': False},
                },
                'status': 'active',
            },
        )
        self.assertEqual(get_role_permissions_by_code('sale'), ROLE_DEFAULT_PERMISSIONS['sale']())
        self.assertTrue(get_role_permissions_by_code('sale')['repairs']['view'])

    def test_role_saved_with_current_keys_is_kept(self):
        Role.objects.update_or_create(
            code='sale',
            defaults={
                'name': 'Kinh doanh',
                'permissions': {'dashboard': {'view': True}, 'repairs': {'view': False}},
                'status': 'active',
            },
        )
        self.assertFalse(get_role_permissions_by_code('sale')['repairs']['view'])
