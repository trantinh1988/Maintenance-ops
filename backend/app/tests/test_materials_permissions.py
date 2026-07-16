"""Tests for HasModulePermission / materials RBAC helpers (no DB required)."""
from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory

from app.permissions import (
    HasModulePermission,
    resolve_required_module_action,
    user_has_module_action,
)


class _DummyView:
    def __init__(self, action=None, module_key='materials', module_action_map=None):
        self.action = action
        self.module_key = module_key
        self.module_action_map = module_action_map or {}


class ResolveRequiredModuleActionTests(SimpleTestCase):
    def setUp(self):
        self.factory = APIRequestFactory()

    def test_standard_crud_actions(self):
        req = self.factory.get('/')
        self.assertEqual(resolve_required_module_action(_DummyView('list'), req), 'view')
        self.assertEqual(resolve_required_module_action(_DummyView('create'), req), 'create')
        self.assertEqual(resolve_required_module_action(_DummyView('partial_update'), req), 'edit')
        self.assertEqual(resolve_required_module_action(_DummyView('destroy'), req), 'delete')

    def test_custom_action_map(self):
        req = self.factory.post('/')
        view = _DummyView(
            'checkout',
            module_action_map={'checkout': 'edit', 'delete_slip': 'delete'},
        )
        self.assertEqual(resolve_required_module_action(view, req), 'edit')
        view.action = 'delete_slip'
        self.assertEqual(resolve_required_module_action(view, req), 'delete')

    def test_unmapped_post_defaults_to_edit(self):
        req = self.factory.post('/')
        self.assertEqual(resolve_required_module_action(_DummyView('some_custom'), req), 'edit')


class UserHasModuleActionTests(SimpleTestCase):
    @patch('app.services.role_permissions.resolve_effective_permissions')
    def test_keeper_full_materials(self, mock_resolve):
        mock_resolve.return_value = {
            'materials': {'view': True, 'create': True, 'edit': True, 'delete': True},
        }
        user = SimpleNamespace(is_authenticated=True)
        self.assertTrue(user_has_module_action(user, 'materials', 'view'))
        self.assertTrue(user_has_module_action(user, 'materials', 'edit'))
        self.assertTrue(user_has_module_action(user, 'materials', 'delete'))

    @patch('app.services.role_permissions.resolve_effective_permissions')
    def test_view_only_cannot_edit(self, mock_resolve):
        mock_resolve.return_value = {
            'materials': {'view': True, 'create': False, 'edit': False, 'delete': False},
        }
        user = SimpleNamespace(is_authenticated=True)
        self.assertTrue(user_has_module_action(user, 'materials', 'view'))
        self.assertFalse(user_has_module_action(user, 'materials', 'edit'))
        self.assertFalse(user_has_module_action(user, 'materials', 'create'))

    @patch('app.services.role_permissions.resolve_effective_permissions')
    def test_permission_class_blocks_checkout_without_edit(self, mock_resolve):
        mock_resolve.return_value = {
            'materials': {'view': True, 'create': False, 'edit': False, 'delete': False},
        }
        factory = APIRequestFactory()
        user = SimpleNamespace(is_authenticated=True)
        request = factory.post('/equipment-movements/checkout/')
        request.user = user
        view = _DummyView('checkout', module_action_map={'checkout': 'edit'})
        perm = HasModulePermission()
        self.assertFalse(perm.has_permission(request, view))

        request_get = factory.get('/equipment-assets/stats/')
        request_get.user = user
        view_stats = _DummyView('stats', module_action_map={'stats': 'view'})
        self.assertTrue(perm.has_permission(request_get, view_stats))
