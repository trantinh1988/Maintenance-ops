"""Tests for project_manager role access rules."""
from datetime import date

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Project, User
from app.services.project_access import (
    can_delete_project,
    can_edit_project,
    can_view_project,
    filter_projects_queryset_for_user,
    is_project_manager_role,
)


class ProjectAccessServiceTests(TestCase):
    def setUp(self):
        self.pm = User.objects.create_user(
            username='pm_role',
            email='pm_role@test.com',
            password='test',
            full_name='Project Manager',
            role=UserRole.PROJECT_MANAGER,
        )
        self.other_pm = User.objects.create_user(
            username='pm_other',
            email='pm_other@test.com',
            password='test',
            full_name='Other PM',
            role=UserRole.PROJECT_MANAGER,
        )
        self.admin = User.objects.create_user(
            username='admin1',
            email='admin1@test.com',
            password='test',
            full_name='Admin',
            role=UserRole.ADMIN,
        )
        self.own_project = Project.objects.create(
            code='OWN01',
            name='Own Project',
            project_manager=self.pm,
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 6, 30),
        )
        self.other_project = Project.objects.create(
            code='OTH01',
            name='Other Project',
            project_manager=self.other_pm,
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 6, 30),
        )

    def test_role_constant(self):
        self.assertTrue(is_project_manager_role(self.pm))

    def test_can_edit_own_project(self):
        self.assertTrue(can_edit_project(self.pm, self.own_project))

    def test_cannot_edit_other_project(self):
        self.assertFalse(can_edit_project(self.pm, self.other_project))

    def test_cannot_view_other_project(self):
        self.assertFalse(can_view_project(self.pm, self.other_project))

    def test_queryset_only_own_projects(self):
        qs = filter_projects_queryset_for_user(Project.objects.all(), self.pm)
        codes = set(qs.values_list('code', flat=True))
        self.assertEqual(codes, {'OWN01'})

    def test_cannot_delete_any_project(self):
        self.assertFalse(can_delete_project(self.pm, self.own_project))
        self.assertFalse(can_delete_project(self.pm, self.other_project))

    def test_admin_can_edit_and_delete(self):
        self.assertTrue(can_edit_project(self.admin, self.other_project))
        self.assertTrue(can_delete_project(self.admin, self.other_project))


class ProjectManagerAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.pm = User.objects.create_user(
            username='pm_api',
            email='pm_api@test.com',
            password='test',
            full_name='PM API',
            role=UserRole.PROJECT_MANAGER,
        )
        self.other_pm = User.objects.create_user(
            username='pm_api2',
            email='pm_api2@test.com',
            password='test',
            full_name='PM API 2',
            role=UserRole.PROJECT_MANAGER,
        )
        self.own = Project.objects.create(
            code='API01',
            name='API Own',
            project_manager=self.pm,
        )
        self.other = Project.objects.create(
            code='API02',
            name='API Other',
            project_manager=self.other_pm,
        )
        self.client.force_authenticate(user=self.pm)

    def test_list_only_own_projects(self):
        response = self.client.get('/api/projects/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        codes = {p['code'] for p in response.data.get('results', response.data)}
        self.assertIn('API01', codes)
        self.assertNotIn('API02', codes)

    def test_cannot_retrieve_other_project(self):
        response = self.client.get(f'/api/projects/{self.other.id}/')
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_can_patch_own_project(self):
        response = self.client.patch(f'/api/projects/{self.own.id}/', {'name': 'Updated Own'})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.own.refresh_from_db()
        self.assertEqual(self.own.name, 'Updated Own')

    def test_cannot_patch_other_project(self):
        # Dự án ngoài phạm vi bị lọc khỏi queryset nên trả 404 (giống khi xem), không lộ là có tồn tại.
        response = self.client.patch(f'/api/projects/{self.other.id}/', {'name': 'Hacked'})
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.other.refresh_from_db()
        self.assertNotEqual(self.other.name, 'Hacked')

    def test_cannot_delete_own_project(self):
        response = self.client.delete(f'/api/projects/{self.own.id}/')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_create_sets_self_as_manager(self):
        response = self.client.post('/api/projects/', {
            'code': 'NEW01',
            'name': 'New Project',
            'status': 'planning',
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        project = Project.objects.get(code='NEW01')
        self.assertEqual(project.project_manager_id, self.pm.id)
