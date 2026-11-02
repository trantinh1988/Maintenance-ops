"""Ma trận tab Vai trò là nguồn sự thật cho mọi vai trò (kể cả manager).

- Có quyền xem module = xem toàn bộ dữ liệu, trừ technician / project_manager (chỉ việc của mình).
- Bảng công việc: thấy việc của mọi người cần thêm quyền «Xem tất cả» (tasks.view_all).
- Không còn quyền ngầm theo mã vai trò admin/manager trên trang Hệ thống, Nhân sự, Bảng công việc.
- Vài thao tác chỉ admin: khôi phục DB, sửa ma trận vai trò.
"""
from datetime import timedelta
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import ConstructionWork, Role, User
from app.services.role_permissions import MODULE_ACTIONS


def matrix(**grants):
    """matrix(tasks='V', system_telegram='VE') → ma trận đủ module, chỉ bật quyền được nêu."""
    letters = {'V': 'view', 'A': 'view_all', 'C': 'create', 'E': 'edit', 'D': 'delete'}
    perms = {module: {action: False for action in actions} for module, actions in MODULE_ACTIONS.items()}
    for module, codes in grants.items():
        for code in codes:
            perms[module][letters[code]] = True
    return perms


def role_user(code, perms, **extra):
    Role.objects.update_or_create(code=code, defaults={'name': code, 'permissions': perms, 'status': 'active'})
    suffix = uuid4().hex[:8]
    return User.objects.create_user(
        username=f'{code}_{suffix}', email=f'{code}_{suffix}@test.com', password='x',
        full_name=f'{code} {suffix}', role=code, **extra,
    )


class TaskBoardScopeTests(TestCase):
    """Bảng công việc: HR có quyền xem phải thấy việc của mọi người (lỗi người dùng báo 2026-10-26)."""

    def setUp(self):
        self.client = APIClient()
        suffix = uuid4().hex[:6]
        self.worker = User.objects.create_user(
            username=f'nv_{suffix}', email=f'nv_{suffix}@test.com', password='x',
            full_name='Nhân viên A', role='technician', employee_code=f'NV-{suffix}',
        )
        now = timezone.now()
        self.work = ConstructionWork.objects.create(
            name=f'Việc {suffix}', building_name='Nhà', status='in_progress', leader=self.worker,
            start_date=now - timedelta(days=1), end_date=now + timedelta(days=1),
        )

    def listed_ids(self, user):
        self.client.force_authenticate(user)
        response = self.client.get('/api/staff-tasks/')
        self.assertEqual(response.status_code, 200, response.data)
        return {row['source_id'] for row in response.data['results'] if row['source_type'] == 'construction'}

    def test_hr_with_view_all_sees_everyones_work(self):
        hr = role_user('hr', matrix(tasks='VA', hr_employees='V'))
        self.assertIn(self.work.id, self.listed_ids(hr))

    def test_hr_saved_before_view_all_existed_sees_everyones_work(self):
        perms = matrix(tasks='VE', hr_employees='V')
        del perms['tasks']['view_all']
        hr = role_user('hr', perms)
        self.assertIn(self.work.id, self.listed_ids(hr))
        role = self.client.get('/api/roles/').data
        rows = role if isinstance(role, list) else role.get('results', [])
        hr_row = next(row for row in rows if row['code'] == 'hr')
        self.assertTrue(hr_row['permissions']['tasks']['view_all'])

    def test_custom_role_with_view_all_sees_everyones_work(self):
        office = role_user('qa_office', matrix(tasks='VA'))
        self.assertIn(self.work.id, self.listed_ids(office))

    def test_custom_role_without_view_all_sees_only_own(self):
        field = role_user('qa_field', matrix(tasks='VE'))
        self.assertNotIn(self.work.id, self.listed_ids(field))

    def test_scoped_project_manager_sees_only_own(self):
        pm = role_user('project_manager', matrix(tasks='VAE'))
        self.assertNotIn(self.work.id, self.listed_ids(pm))

    def test_without_task_permission_is_forbidden(self):
        self.client.force_authenticate(role_user('qa_none', matrix(dashboard='V')))
        self.assertEqual(self.client.get('/api/staff-tasks/').status_code, 403)


class SystemPagesFollowMatrixTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_manager_without_log_permission_is_blocked(self):
        manager = role_user('manager', matrix(dashboard='V'))
        self.client.force_authenticate(manager)
        self.assertEqual(self.client.get('/api/activity-logs/').status_code, 403)
        self.assertEqual(self.client.get('/api/system/jobs/').status_code, 403)
        self.assertEqual(self.client.get('/api/system/telegram/').status_code, 403)

    def test_custom_role_granted_log_and_host_can_view(self):
        user = role_user('qa_ops', matrix(system_log='V', system_host='V'))
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get('/api/activity-logs/').status_code, 200)
        self.assertEqual(self.client.get('/api/login-history/').status_code, 200)
        self.assertEqual(self.client.get('/api/system/jobs/').status_code, 200)

    def test_telegram_view_reads_but_cannot_save(self):
        viewer = role_user('qa_tg_view', matrix(system_telegram='V'))
        self.client.force_authenticate(viewer)
        self.assertEqual(self.client.get('/api/system/telegram/').status_code, 200)
        self.assertEqual(self.client.put('/api/system/telegram/', {}, format='json').status_code, 403)

    def test_telegram_edit_can_save(self):
        editor = role_user('qa_tg_edit', matrix(system_telegram='VE'))
        self.client.force_authenticate(editor)
        response = self.client.put('/api/system/telegram/', {}, format='json')
        self.assertNotEqual(response.status_code, 403)

    def test_backup_view_lists_but_restore_stays_admin_only(self):
        operator = role_user('qa_backup', matrix(system_backup='VCED'))
        self.client.force_authenticate(operator)
        self.assertEqual(self.client.get('/api/backups/').status_code, 200)
        self.assertEqual(self.client.post('/api/backups/999999/restore/').status_code, 403)
        self.assertEqual(self.client.post('/api/backups/restore_from_file/').status_code, 403)

    def test_role_matrix_edit_stays_admin_only(self):
        user = role_user('qa_users', matrix(users_admin='VCED'))
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get('/api/roles/').status_code, 200)
        response = self.client.post('/api/roles/', {'code': 'evil', 'name': 'x', 'permissions': {}}, format='json')
        self.assertEqual(response.status_code, 403)


class HrAndCatalogFollowMatrixTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_manager_without_attendance_permission_cannot_read_timesheets(self):
        self.client.force_authenticate(role_user('manager', matrix(dashboard='V')))
        self.assertEqual(self.client.get('/api/hr/timesheets/').status_code, 403)

    def test_role_with_attendance_view_reads_timesheets(self):
        self.client.force_authenticate(role_user('qa_att', matrix(hr_attendance='V')))
        self.assertEqual(self.client.get('/api/hr/timesheets/').status_code, 200)

    def test_organization_write_follows_buildings_permission(self):
        payload = {'name': f'Chuỗi {uuid4().hex[:6]}', 'code': f'ORG-{uuid4().hex[:6]}'}
        self.client.force_authenticate(role_user('qa_view_bld', matrix(buildings='V')))
        self.assertEqual(self.client.post('/api/organizations/', payload, format='json').status_code, 403)
        self.client.force_authenticate(role_user('qa_edit_bld', matrix(buildings='VC')))
        self.assertEqual(self.client.post('/api/organizations/', payload, format='json').status_code, 201)
