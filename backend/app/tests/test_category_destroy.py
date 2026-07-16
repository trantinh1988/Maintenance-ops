"""Tests for equipment asset category delete (PROTECT + soft-deleted assets)."""
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from app.models import EquipmentAsset, EquipmentAssetCategory, Role, User
from app.services.role_permissions import warehouse_keeper_permissions
from app.warehouse_views import EquipmentAssetCategoryViewSet


class CategoryDestroyTests(TestCase):
    def setUp(self):
        Role.objects.update_or_create(
            code='warehouse_keeper',
            defaults={
                'name': 'Thu kho',
                'permissions': warehouse_keeper_permissions(),
                'status': 'active',
            },
        )
        self.user = User.objects.create_user(
            username='keeper_del',
            email='keeper_del@example.com',
            password='test123456',
            full_name='Keeper',
            role='warehouse_keeper',
            permissions=warehouse_keeper_permissions(),
        )
        self.factory = APIRequestFactory()

    def _delete(self, pk):
        req = self.factory.delete(f'/api/equipment-asset-categories/{pk}/')
        force_authenticate(req, user=self.user)
        view = EquipmentAssetCategoryViewSet.as_view({'delete': 'destroy'})
        return view(req, pk=str(pk))

    def test_blocks_delete_when_active_assets_exist(self):
        cat = EquipmentAssetCategory.objects.create(name='Cat Active', code='CATA')
        EquipmentAsset.objects.create(
            category=cat,
            asset_code='CATA-001',
            name='Drill 1',
            status='active',
            lifecycle_status=EquipmentAsset.LIFECYCLE_IN_STOCK,
        )
        resp = self._delete(cat.id)
        self.assertEqual(resp.status_code, 400)
        self.assertIn('thiết bị đang dùng', resp.data['detail'])
        self.assertTrue(EquipmentAssetCategory.objects.filter(pk=cat.id).exists())

    def test_deletes_category_after_detaching_disposed_assets(self):
        cat = EquipmentAssetCategory.objects.create(name='Cat Empty', code='CATE')
        asset = EquipmentAsset.objects.create(
            category=cat,
            asset_code='CATE-001',
            name='Old drill',
            status='disposed',
            lifecycle_status=EquipmentAsset.LIFECYCLE_IN_STOCK,
        )
        resp = self._delete(cat.id)
        self.assertEqual(resp.status_code, 204)
        self.assertFalse(EquipmentAssetCategory.objects.filter(pk=cat.id).exists())
        asset.refresh_from_db()
        self.assertIsNone(asset.category_id)

    def test_deletes_empty_category(self):
        cat = EquipmentAssetCategory.objects.create(name='Cat Blank', code='CATB')
        resp = self._delete(cat.id)
        self.assertEqual(resp.status_code, 204)
        self.assertFalse(EquipmentAssetCategory.objects.filter(pk=cat.id).exists())
