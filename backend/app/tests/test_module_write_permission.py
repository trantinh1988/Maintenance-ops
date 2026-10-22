"""API ghi phải tuân ma trận quyền; nhật ký / backup không lộ cho người không có quyền."""
import os
import tempfile
from datetime import datetime
from uuid import uuid4

from django.http import Http404
from django.test import RequestFactory, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import ConstructionWork, LoginHistory, User


def _user(role):
    suffix = uuid4().hex[:8]
    return User.objects.create_user(
        username=f'{role}_{suffix}',
        email=f'{role}_{suffix}@test.com',
        password='test',
        full_name=f'{role} {suffix}',
        role=role,
    )


class ModuleWritePermissionTests(TestCase):
    def setUp(self):
        self.office = _user('office')
        self.hr = _user('hr')
        self.manager = _user('manager')
        start = timezone.make_aware(datetime(2026, 10, 21, 8, 0, 0))
        self.work = ConstructionWork.objects.create(
            name='Sơn cửa',
            building_name='Chung cư ABC',
            description='Sơn lại cửa sảnh',
            start_date=start,
            end_date=start,
            status='in_progress',
        )
        self.url = f'/api/construction-works/{self.work.id}/'

    def _client(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def test_view_only_role_can_read_but_not_write(self):
        client = self._client(self.office)
        self.assertEqual(client.get('/api/construction-works/').status_code, 200)
        res = client.patch(self.url, {'description': 'Đổi mô tả'}, format='json')
        self.assertEqual(res.status_code, 403)
        self.assertEqual(client.delete(self.url).status_code, 403)
        self.work.refresh_from_db()
        self.assertEqual(self.work.description, 'Sơn lại cửa sảnh')

    def test_manager_can_write(self):
        res = self._client(self.manager).patch(self.url, {'description': 'Đổi mô tả'}, format='json')
        self.assertEqual(res.status_code, 200)

    def test_overtime_only_patch_allowed_for_hr(self):
        payload = {'overtime_dates': [], 'overtime_date_notes': {}}
        res = self._client(self.hr).patch(self.url, payload, format='json')
        self.assertEqual(res.status_code, 200)

    def test_overtime_patch_mixed_with_other_fields_blocked_for_hr(self):
        payload = {'overtime_dates': [], 'description': 'Lén sửa mô tả'}
        res = self._client(self.hr).patch(self.url, payload, format='json')
        self.assertEqual(res.status_code, 403)

    def test_overtime_patch_blocked_for_office(self):
        res = self._client(self.office).patch(self.url, {'overtime_dates': []}, format='json')
        self.assertEqual(res.status_code, 403)


class LogAccessTests(TestCase):
    def setUp(self):
        self.office = _user('office')
        self.admin = _user('admin')
        self.admin_session = LoginHistory.objects.create(user=self.admin, ip_address='10.0.0.1')

    def test_login_history_hidden_from_non_admin(self):
        client = APIClient()
        client.force_authenticate(self.office)
        self.assertEqual(client.get('/api/login-history/').status_code, 403)
        self.assertEqual(client.get('/api/system-logs/').status_code, 403)

    def test_login_history_visible_to_admin(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        self.assertEqual(client.get('/api/login-history/').status_code, 200)

    def test_record_logout_ignores_other_user_id(self):
        client = APIClient()
        client.force_authenticate(self.office)
        res = client.patch(
            '/api/login-history/record-logout/', {'user_id': self.admin.id}, format='json'
        )
        self.assertEqual(res.status_code, 404)
        self.admin_session.refresh_from_db()
        self.assertIsNone(self.admin_session.logout_time)

    def test_debug_sync_requires_admin(self):
        self.assertEqual(APIClient().get('/api/maintenance/plans/debug-sync/').status_code, 401)
        client = APIClient()
        client.force_authenticate(self.office)
        self.assertEqual(client.get('/api/maintenance/plans/debug-sync/').status_code, 403)


class MediaBackupExposureTests(TestCase):
    def test_backup_files_never_served_from_media(self):
        from maintenance_ops.urls import serve_media_unicode

        with tempfile.TemporaryDirectory() as media_root:
            os.makedirs(os.path.join(media_root, 'backups'))
            with open(os.path.join(media_root, 'backups', 'backup_20261006_020000.zip'), 'wb') as fh:
                fh.write(b'dump')
            with override_settings(MEDIA_ROOT=media_root):
                request = RequestFactory().get('/media/backups/backup_20261006_020000.zip')
                with self.assertRaises(Http404):
                    serve_media_unicode(request, 'backups/backup_20261006_020000.zip')


class IncidentWorkflowValidationTests(TestCase):
    def setUp(self):
        from app.models import Building, Incident, Organization, SystemType

        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org {suffix}', code=f'ORG{suffix}')
        building = Building.objects.create(organization=org, name='Tòa A', code=f'B{suffix}')
        system = SystemType.objects.create(name=f'Điện {suffix}', code=f'SY{suffix}')
        self.leader = _user('technician')
        self.incident = Incident.objects.create(
            title='Mất điện', building=building, system_type=system, status='open',
        )

    def test_assign_rejects_end_before_start(self):
        from rest_framework.exceptions import ValidationError
        from app.services.incident_workflow import assign_incident_work

        with self.assertRaises(ValidationError):
            assign_incident_work(
                self.incident,
                leader_id=self.leader.id,
                execution_start='2026-10-21T08:00:00',
                execution_end='2026-10-20T08:00:00',
            )

    def test_incident_save_bumps_list_cache(self):
        from app.services.list_cache import incidents_cache_version

        before = incidents_cache_version()
        with self.captureOnCommitCallbacks(execute=True):
            self.incident.title = 'Mất điện tầng 2'
            self.incident.save()
        self.assertNotEqual(incidents_cache_version(), before)


class RepairCreateStaffingTests(TestCase):
    def test_create_with_assignees_seeds_daily_staffing(self):
        from app.models import Repair, RepairDailyStaffing

        manager = _user('manager')
        tech = _user('technician')
        client = APIClient()
        client.force_authenticate(manager)
        res = client.post('/api/repairs/', {
            'description': 'Thay bo mạch',
            'building_name': 'Công trình A',
            'receive_date': '2026-10-21T08:00:00+07:00',
            'expected_return_date': '2026-10-22T17:00:00+07:00',
            'assigned_to_ids': [tech.id],
        }, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        repair = Repair.objects.get(pk=res.data['id'])
        self.assertTrue(RepairDailyStaffing.objects.filter(repair=repair, user=tech).exists())


class MaintenanceHistoryAccessTests(TestCase):
    def setUp(self):
        from app.models import Building, Organization, PersonnelTask, SystemType

        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org {suffix}', code=f'ORG{suffix}')
        building = Building.objects.create(organization=org, name='Tòa B', code=f'B{suffix}')
        system = SystemType.objects.create(name=f'PCCC {suffix}', code=f'SY{suffix}')
        self.owner = _user('technician')
        self.other_tech = _user('technician')
        self.office = _user('office')
        self.task = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            leader=self.owner,
            execution_date=timezone.make_aware(datetime(2026, 10, 21, 8, 0, 0)),
            status='completed',
        )
        self.url = f'/api/maintenance/history/{self.task.id}/'

    def test_view_only_role_cannot_delete_history(self):
        from app.models import PersonnelTask

        client = APIClient()
        client.force_authenticate(self.office)
        self.assertEqual(client.delete(self.url).status_code, 403)
        self.assertTrue(PersonnelTask.objects.filter(pk=self.task.pk).exists())

    def test_technician_cannot_read_other_technicians_history(self):
        client = APIClient()
        client.force_authenticate(self.other_tech)
        self.assertEqual(client.get(self.url).status_code, 404)

    def test_task_change_bumps_history_cache(self):
        from app.services.list_cache import maintenance_history_cache_version

        before = maintenance_history_cache_version()
        with self.captureOnCommitCallbacks(execute=True):
            self.task.status = 'in_progress'
            self.task.save()
        self.assertNotEqual(maintenance_history_cache_version(), before)


class MaintenancePlanCacheTests(TestCase):
    def test_cycle_change_bumps_plan_cache(self):
        from app.models import MaintenanceCycle
        from app.services.list_cache import from_schedules_cache_version

        before = from_schedules_cache_version()
        with self.captureOnCommitCallbacks(execute=True):
            MaintenanceCycle.objects.create(ten_chu_ky='Chu kỳ 3 tháng', so_thang_moi_dot=3, so_dot_trong_nam=4)
        self.assertNotEqual(from_schedules_cache_version(), before)
