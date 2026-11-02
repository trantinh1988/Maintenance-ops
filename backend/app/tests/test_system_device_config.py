import os
import time
from unittest.mock import patch
from uuid import uuid4

from django.test import SimpleTestCase, TransactionTestCase
from rest_framework.test import APIClient

from app.models import Building, BuildingSystemType, Organization, SystemDeviceConfig, SystemType, User
from app.secret_box import decrypt_secret, encrypt_secret
from app.system_config_service import parse_port
from app.xlsx_download import pop_ticket, save_ticket, ticket_dir


class SecretBoxTests(SimpleTestCase):
    def test_roundtrip_hides_plaintext(self):
        token = encrypt_secret('P@ss w0rd')
        self.assertNotIn('P@ss', token)
        self.assertEqual(decrypt_secret(token), 'P@ss w0rd')

    def test_blank_and_garbage(self):
        self.assertEqual(encrypt_secret(''), '')
        self.assertEqual(decrypt_secret(''), '')
        self.assertEqual(decrypt_secret('not-a-token'), '')


class ParsePortTests(SimpleTestCase):
    def test_optional_and_bounds(self):
        self.assertEqual(parse_port(None), (None, None))
        self.assertEqual(parse_port(''), (None, None))
        self.assertEqual(parse_port('443'), (443, None))
        self.assertEqual(parse_port(80), (80, None))
        self.assertEqual(parse_port(80.0), (80, None))
        self.assertIsNotNone(parse_port('0')[1])
        self.assertIsNotNone(parse_port('abc')[1])
        self.assertIsNotNone(parse_port(70000)[1])


class SystemDeviceConfigApiTests(TransactionTestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org {suffix}', code=f'ORG-{suffix}')
        self.building = Building.objects.create(
            organization=org,
            name='Bệnh viện Đa khoa',
            code=f'BLD-{suffix}',
            building_type='building',
        )
        self.system = SystemType.objects.create(code=f'CAM-{suffix}', name='Camera')
        self.other = SystemType.objects.create(code=f'PCCC-{suffix}', name='PCCC')
        BuildingSystemType.objects.create(building=self.building, system_type=self.system, is_active=True)
        self.user = User.objects.create_user(
            username=f'cfg_{suffix}',
            email=f'cfg_{suffix}@test.com',
            password='test',
            full_name='Config Admin',
            role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_create_search_and_keep_blank_password(self):
        created = self.client.post('/api/system-device-configs/', {
            'site_name': 'Bệnh viện Đa khoa',
            'system_type': self.system.id,
            'device_name': 'Đầu ghi',
            'host': '192.168.1.10',
            'port': None,
            'username': 'admin',
            'password': 'secret-1',
            'note': '  Gọi ngoài giờ  ',
        }, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertNotIn('password', created.data)
        self.assertTrue(created.data['has_password'])
        self.assertEqual(created.data['note'], 'Gọi ngoài giờ')
        self.assertIsNone(created.data['port'])
        item_id = created.data['id']

        stored = SystemDeviceConfig.objects.get(pk=item_id)
        self.assertNotIn('secret', stored.search_text)
        self.assertIn('dau ghi', stored.search_text)
        self.assertIn('goi ngoai gio', stored.search_text)

        listed = self.client.get('/api/system-device-configs/', {'search': 'dau ghi 192.168'})
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data['count'], 1)
        self.assertNotIn('password', listed.data['results'][0])

        unlinked = self.client.post('/api/system-device-configs/', {
            'site_name': 'Bệnh viện Đa khoa',
            'system_type': self.other.id,
            'device_name': 'Tủ',
            'host': '10.0.0.2',
            'username': 'admin',
            'password': 'secret-2',
        }, format='json')
        self.assertEqual(unlinked.status_code, 201, unlinked.data)
        self.assertEqual(unlinked.data['system_type'], self.other.id)
        self.assertEqual(unlinked.data['building_name'], 'Bệnh viện Đa khoa')

        patched = self.client.patch(f'/api/system-device-configs/{item_id}/', {
            'port': 554,
            'username': 'root',
            'password': '',
        }, format='json')
        self.assertEqual(patched.status_code, 200, patched.data)
        self.assertEqual(patched.data['port'], 554)
        self.assertEqual(patched.data['username'], 'root')
        revealed = self.client.post(f'/api/system-device-configs/{item_id}/reveal/')
        self.assertEqual(revealed.status_code, 200)
        self.assertEqual(revealed.data['password'], 'secret-1')

    def _make_item(self):
        return self.client.post('/api/system-device-configs/', {
            'site_name': 'Bệnh viện Đa khoa',
            'system_type': self.system.id,
            'device_name': 'NVR',
            'host': '10.0.0.9',
            'username': 'admin',
            'password': 'pw-9',
        }, format='json').data['id']

    def test_export_with_secrets_needs_edit_permission(self):
        self._make_item()
        listed = self.client.get('/api/system-device-configs/', {'with_secrets': '1'})
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data['results'][0]['password'], 'pw-9')

        def view_only(user, module, action='view'):
            return module == 'resources_system_config' and action == 'view'

        with patch('app.permissions.user_has_module_action', view_only),                 patch('app.system_config_views.user_has_module_action', view_only):
            plain = self.client.get('/api/system-device-configs/')
            self.assertEqual(plain.status_code, 200, plain.data)
            self.assertNotIn('password', plain.data['results'][0])
            denied = self.client.get('/api/system-device-configs/', {'with_secrets': '1'})
            self.assertEqual(denied.status_code, 403)


class XlsxTicketTests(SimpleTestCase):
    def test_save_and_pop_once(self):
        ticket = save_ticket(b'PK\x03\x04hello', 'CauHinhHeThong.xlsx')
        found = pop_ticket(ticket)
        self.assertIsNotNone(found)
        data, filename = found
        self.assertEqual(data, b'PK\x03\x04hello')
        self.assertEqual(filename, 'CauHinhHeThong.xlsx')
        self.assertIsNone(pop_ticket(ticket))

    def test_rejects_non_xlsx_and_expired(self):
        with self.assertRaises(ValueError):
            save_ticket(b'not-excel', 'a.xlsx')
        ticket = save_ticket(b'PK\x03\x04x', 'a.xlsx')
        path = ticket_dir() / ticket
        os.utime(path, (time.time() - 300, time.time() - 300))
        self.assertIsNone(pop_ticket(ticket))
        self.assertFalse(path.exists())
