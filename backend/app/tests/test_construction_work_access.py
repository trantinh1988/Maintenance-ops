"""Tests for project_manager access on Hạng mục nhỏ (ConstructionWork)."""
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import ConstructionWork, User
from app.services.construction_work_access import (
    can_delete_construction_work,
    can_edit_construction_work,
    can_view_construction_work,
    filter_construction_works_queryset_for_user,
)


class ConstructionWorkAccessServiceTests(TestCase):
    def setUp(self):
        self.pm = User.objects.create_user(
            username='cw_pm',
            email='cw_pm@test.com',
            password='test',
            full_name='CW PM',
            role=UserRole.PROJECT_MANAGER,
        )
        self.other_pm = User.objects.create_user(
            username='cw_pm2',
            email='cw_pm2@test.com',
            password='test',
            full_name='CW PM 2',
            role=UserRole.PROJECT_MANAGER,
        )
        self.admin = User.objects.create_user(
            username='cw_admin',
            email='cw_admin@test.com',
            password='test',
            full_name='CW Admin',
            role=UserRole.ADMIN,
        )
        self.own = ConstructionWork.objects.create(
            name='OWN-CW',
            building_name='Building A',
            leader=self.pm,
            status='pending',
        )
        self.other = ConstructionWork.objects.create(
            name='OTH-CW',
            building_name='Building B',
            leader=self.other_pm,
            status='pending',
        )

    def test_queryset_only_own_works(self):
        qs = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), self.pm)
        names = set(qs.values_list('name', flat=True))
        self.assertEqual(names, {'OWN-CW'})

    def test_can_edit_own_only(self):
        self.assertTrue(can_edit_construction_work(self.pm, self.own))
        self.assertFalse(can_edit_construction_work(self.pm, self.other))
        self.assertFalse(can_view_construction_work(self.pm, self.other))

    def test_cannot_edit_own_after_completed(self):
        self.own.status = 'completed'
        self.own.save(update_fields=['status'])
        self.assertFalse(can_edit_construction_work(self.pm, self.own))
        self.assertTrue(can_view_construction_work(self.pm, self.own))
        self.assertTrue(can_edit_construction_work(self.admin, self.own))

    def test_cannot_delete(self):
        self.assertFalse(can_delete_construction_work(self.pm, self.own))
        self.assertTrue(can_delete_construction_work(self.admin, self.other))


class ConstructionWorkManagerAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.pm = User.objects.create_user(
            username='cw_api_pm',
            email='cw_api_pm@test.com',
            password='test',
            full_name='CW API PM',
            role=UserRole.PROJECT_MANAGER,
        )
        self.other_pm = User.objects.create_user(
            username='cw_api_pm2',
            email='cw_api_pm2@test.com',
            password='test',
            full_name='CW API PM 2',
            role=UserRole.PROJECT_MANAGER,
        )
        self.own = ConstructionWork.objects.create(
            name='API-OWN',
            building_name='Site A',
            leader=self.pm,
            status='in_progress',
        )
        self.other = ConstructionWork.objects.create(
            name='API-OTH',
            building_name='Site B',
            leader=self.other_pm,
            status='in_progress',
        )
        self.client.force_authenticate(user=self.pm)

    def test_list_only_own(self):
        response = self.client.get('/api/construction-works/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data
        rows = data.get('results', data) if isinstance(data, dict) else data
        names = {row['name'] for row in rows}
        self.assertIn('API-OWN', names)
        self.assertNotIn('API-OTH', names)

    def test_cannot_retrieve_other(self):
        response = self.client.get(f'/api/construction-works/{self.other.id}/')
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_can_patch_own(self):
        response = self.client.patch(
            f'/api/construction-works/{self.own.id}/',
            {'building_name': 'Updated Site'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.own.refresh_from_db()
        self.assertEqual(self.own.building_name, 'Updated Site')
        self.assertEqual(self.own.leader_id, self.pm.id)

    def test_can_complete_own(self):
        response = self.client.patch(
            f'/api/construction-works/{self.own.id}/',
            {'status': 'completed'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.own.refresh_from_db()
        self.assertEqual(self.own.status, 'completed')

    def test_cannot_patch_own_after_completed(self):
        self.own.status = 'completed'
        self.own.save(update_fields=['status'])
        response = self.client.patch(
            f'/api/construction-works/{self.own.id}/',
            {'building_name': 'Should Fail'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.own.refresh_from_db()
        self.assertEqual(self.own.building_name, 'Site A')

    def test_cannot_patch_other(self):
        response = self.client.patch(
            f'/api/construction-works/{self.other.id}/',
            {'building_name': 'Hacked'},
            format='json',
        )
        self.assertIn(response.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))

    def test_cannot_delete_own(self):
        response = self.client.delete(f'/api/construction-works/{self.own.id}/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_create_sets_self_as_leader(self):
        response = self.client.post(
            '/api/construction-works/',
            {
                'name': 'API-NEW',
                'building_name': 'New Site',
                'status': 'pending',
                'leader': self.other_pm.id,
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        work = ConstructionWork.objects.get(name='API-NEW')
        self.assertEqual(work.leader_id, self.pm.id)
