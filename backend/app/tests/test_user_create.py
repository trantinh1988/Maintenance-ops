"""Tests for UserSerializer create (project_manager + duplicate email)."""
from django.test import TestCase
from rest_framework import serializers

from app.constants import UserRole
from app.models import User
from app.serializers import UserSerializer


class UserCreateSerializerTests(TestCase):
    def setUp(self):
        self.technician = User.objects.create_user(
            username='tech1',
            email='worker@company.com',
            password='test123456',
            full_name='Nguyen Van A',
            phone='0900000001',
            department='Ky thuat',
            role=UserRole.TECHNICIAN,
        )

    def test_project_manager_duplicate_email_gets_unique(self):
        ser = UserSerializer(data={
            'username': 'pm_login',
            'password': 'Secret123!',
            'full_name': 'Nguyen Van A',
            'phone': '0900000001',
            'department': 'Ky thuat',
            'role': UserRole.PROJECT_MANAGER,
            'status': 'active',
            'email': 'worker@company.com',
            'permissions': {'projects': {'view': True, 'create': True, 'edit': True, 'delete': False}},
        })
        self.assertTrue(ser.is_valid(), ser.errors)
        user = ser.save()
        self.assertEqual(user.role, UserRole.PROJECT_MANAGER)
        self.assertNotEqual(user.email, self.technician.email)
        self.assertTrue(user.email.endswith('@company.com'))

    def test_duplicate_username_rejected(self):
        ser = UserSerializer(data={
            'username': 'tech1',
            'password': 'Secret123!',
            'full_name': 'Another',
            'phone': '0900000002',
            'department': 'IT',
            'role': UserRole.PROJECT_MANAGER,
            'status': 'active',
            'email': 'other@company.com',
        })
        self.assertTrue(ser.is_valid(), ser.errors)
        with self.assertRaises(serializers.ValidationError):
            ser.save()
