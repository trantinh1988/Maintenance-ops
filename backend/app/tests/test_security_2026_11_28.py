"""Sửa bảo mật 2026-11-28 (BAO_CAO_KIEM_TRA_LAI_2026-11-28.md).

- N2: liên kết Telegram (nơi nhận mật khẩu tạm «Quên mật khẩu») — người không phải admin không lấy / tạo / gỡ
  được liên kết của tài khoản đăng nhập và của hồ sơ mà tài khoản quản lý trỏ tới; GET không lộ mã cho người
  không quản lý được.
- N3: tải tài liệu Dự án không với tới file ngoài thư mục tài liệu (backup CSDL trong media/backups/).
- #1: không nhận file đính kèm chạy được script (html, svg…); PDF xác nhận sự cố phải là PDF thật; tải xuống
  SVG / HTML luôn là octet-stream + attachment.
- N7: tải tài liệu lên dự án phải có quyền sửa dự án đó.
"""
import os
import shutil
import tempfile
from datetime import date, timedelta
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building, Incident, Organization, Project, SystemType, ProjectPhase, ProjectTask, ProjectTaskDocument, TelegramSettings, User,
)
from app.project_document_utils import build_document_download_response, resolve_project_document_path
from app.services.telegram_service import ensure_link_code
from app.tests.test_role_matrix_access import matrix, role_user

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'sec-1128'}}


def _user(role, **extra):
    suffix = uuid4().hex[:8]
    return User.objects.create_user(
        username=f'{role}_{suffix}', email=f'{role}_{suffix}@test.com', password='x',
        full_name=f'{role} {suffix}', role=role, **extra,
    )


@override_settings(CACHES=LOCMEM)
class TelegramLinkPermissionTests(TestCase):
    def setUp(self):
        TelegramSettings.objects.create(pk=1, is_active=True, bot_token='123:test', bot_username='maint_bot')
        self.client = APIClient()
        self.admin = _user(UserRole.ADMIN)
        self.hr = role_user('hr', matrix(hr_employees='VCED'))
        self.viewer = role_user('warehouse_keeper', matrix(materials='V'))
        self.staff = _user(UserRole.TECHNICIAN, employee_code=f'NV{uuid4().hex[:6]}')
        # Hồ sơ nhân viên mà một tài khoản admin trỏ tới (đường lùi của «Quên mật khẩu»)
        self.admin_profile = _user(UserRole.TECHNICIAN, employee_code=f'NV{uuid4().hex[:6]}')
        self.admin2 = _user(UserRole.ADMIN, staff_profile=self.admin_profile)

    def _post(self, actor, target, action='link'):
        self.client.force_authenticate(actor)
        return self.client.post(f'/api/users/{target.id}/telegram/', {'action': action}, format='json')

    def test_hr_cannot_link_admin_account_or_admin_profile(self):
        for target in (self.admin, self.admin2, self.admin_profile):
            for action in ('link', 'unlink', 'test'):
                res = self._post(self.hr, target, action)
                self.assertEqual(res.status_code, 403, (target.username, action, res.data))
        self.admin_profile.refresh_from_db()
        self.assertIsNone(self.admin_profile.telegram_link_code)

    def test_hr_can_still_link_plain_staff_profile(self):
        res = self._post(self.hr, self.staff)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['start_url'])
        self.assertTrue(res.data['can_manage'])

    def test_admin_can_link_admin_profile(self):
        res = self._post(self.admin, self.admin_profile)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['start_url'])

    def test_get_hides_pending_code_from_people_who_cannot_manage(self):
        ensure_link_code(self.admin_profile)
        ensure_link_code(self.staff)
        for actor, target in ((self.hr, self.admin_profile), (self.viewer, self.staff), (self.viewer, self.admin_profile)):
            self.client.force_authenticate(actor)
            res = self.client.get(f'/api/users/{target.id}/telegram/')
            self.assertEqual(res.status_code, 200, res.data)
            self.assertEqual(res.data['start_url'], '', (actor.username, target.username))
            self.assertFalse(res.data['can_manage'])
        self.client.force_authenticate(self.admin)
        res = self.client.get(f'/api/users/{self.admin_profile.id}/telegram/')
        self.assertIn(self.admin_profile.telegram_link_code, res.data['start_url'])


class _MediaCase(TestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp(prefix='sec1128_')
        self.addCleanup(shutil.rmtree, self.media, ignore_errors=True)
        override = override_settings(MEDIA_ROOT=self.media)
        override.enable()
        self.addCleanup(override.disable)
        os.makedirs(os.path.join(self.media, 'backups'))
        with open(os.path.join(self.media, 'backups', 'backup_20261127_082300.zip'), 'wb') as fh:
            fh.write(b'PK secret db')
        self.client = APIClient()
        self.today = date.today()
        self.admin = _user(UserRole.ADMIN)
        self.pm = role_user('project_manager', matrix(projects='VCED'))
        self.project = Project.objects.create(
            code=f'SEC-{uuid4().hex[:5]}', name='Dự án A', status='in_progress', project_manager=self.pm,
            start_date=self.today - timedelta(days=3), planned_end_date=self.today + timedelta(days=30),
        )
        self.other = Project.objects.create(
            code=f'SEC-{uuid4().hex[:5]}', name='Dự án khác', status='in_progress',
            start_date=self.today - timedelta(days=3), planned_end_date=self.today + timedelta(days=30),
        )
        phase = ProjectPhase.objects.create(project=self.project, name='P1', order=1)
        self.task = ProjectTask.objects.create(
            project=self.project, phase=phase, name='Việc 1',
            start_date=self.today, due_date=self.today + timedelta(days=5),
        )


class DocumentPathTests(_MediaCase):
    def test_link_document_cannot_reach_backups(self):
        for name, url in (
            ('backup_20261127_082300.zip', ''),
            ('x', 'backups/backup_20261127_082300.zip'),
            ('x', '/media/backups/backup_20261127_082300.zip'),
            ('x', 'project_tasks/../backups/backup_20261127_082300.zip'),
        ):
            doc = ProjectTaskDocument.objects.create(task=self.task, doc_type='link', name=name, url=url)
            self.assertIsNone(resolve_project_document_path(doc), (name, url))
            self.client.force_authenticate(self.admin)
            res = self.client.get(f'/api/project-task-documents/{doc.id}/download/')
            self.assertEqual(res.status_code, 404, (name, url))

    def test_legacy_relative_url_inside_document_dirs_still_works(self):
        os.makedirs(os.path.join(self.media, 'project_tasks', '2026', '11'))
        with open(os.path.join(self.media, 'project_tasks', '2026', '11', 'bien-ban.pdf'), 'wb') as fh:
            fh.write(b'%PDF-1.4 test')
        doc = ProjectTaskDocument.objects.create(
            task=self.task, doc_type='file', name='bien-ban.pdf', url='/media/project_tasks/2026/11/bien-ban.pdf',
        )
        self.assertTrue(resolve_project_document_path(doc))
        response = build_document_download_response(doc, inline=True)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertTrue(response['Content-Disposition'].startswith('inline'))
        self.assertIn("filename*=UTF-8''bien-ban.pdf", response['Content-Disposition'])

    def test_svg_and_html_download_as_binary_attachment(self):
        os.makedirs(os.path.join(self.media, 'project_tasks'))
        for name in ('x.svg', 'x.html'):
            with open(os.path.join(self.media, 'project_tasks', name), 'wb') as fh:
                fh.write(b'<svg onload="alert(1)"></svg>')
            doc = ProjectTaskDocument.objects.create(task=self.task, doc_type='file', name=name, url=f'project_tasks/{name}')
            response = build_document_download_response(doc, inline=True)
            self.assertEqual(response['Content-Type'], 'application/octet-stream', name)
            self.assertTrue(response['Content-Disposition'].startswith('attachment'), name)
            self.assertEqual(response['X-Content-Type-Options'], 'nosniff')


class AttachmentUploadTests(_MediaCase):
    def _upload(self, actor, project, name, content):
        self.client.force_authenticate(actor)
        return self.client.post('/api/project-files/', {
            'project': project.id, 'name': name, 'file': SimpleUploadedFile(name, content),
        }, format='multipart')

    def test_script_capable_files_rejected(self):
        for name in ('x.html', 'x.HTM', 'x.svg', 'a.xhtml', 'x.js'):
            res = self._upload(self.admin, self.project, name, b'<script>alert(1)</script>')
            self.assertEqual(res.status_code, 400, (name, res.data))

    def test_normal_engineering_files_accepted(self):
        for name, content in (('ban-ve.dwg', b'AC1027 dwg'), ('ho-so.zip', b'PK\x03\x04'), ('a.pdf', b'%PDF-1.4')):
            res = self._upload(self.admin, self.project, name, content)
            self.assertEqual(res.status_code, 201, (name, res.data))

    def test_project_manager_cannot_upload_to_someone_elses_project(self):
        res = self._upload(self.pm, self.other, 'a.pdf', b'%PDF-1.4')
        self.assertIn(res.status_code, (403, 404), res.data)
        res = self._upload(self.pm, self.project, 'a.pdf', b'%PDF-1.4')
        self.assertEqual(res.status_code, 201, res.data)

    def test_project_manager_cannot_add_task_document_to_other_project(self):
        other_phase = ProjectPhase.objects.create(project=self.other, name='OP', order=1)
        other_task = ProjectTask.objects.create(
            project=self.other, phase=other_phase, name='Việc khác',
            start_date=self.today, due_date=self.today + timedelta(days=5),
        )
        self.client.force_authenticate(self.pm)
        res = self.client.post('/api/project-task-documents/', {
            'task': other_task.id, 'doc_type': 'link', 'name': 'x', 'url': 'https://example.com',
        }, format='json')
        self.assertIn(res.status_code, (403, 404), res.data)


class IncidentConfirmationPdfTests(_MediaCase):
    def test_complete_rejects_non_pdf_confirmation(self):
        org = Organization.objects.create(name='Org', code=f'ORG-{uuid4().hex[:6]}')
        building = Building.objects.create(organization=org, name='Nhà A', code=f'A-{uuid4().hex[:6]}', building_type='building')
        system = SystemType.objects.create(code=f'S-{uuid4().hex[:6]}', name='Điện')
        incident = Incident.objects.create(
            building=building, system_type=system, title=f'SC-{uuid4().hex[:6]}', status='in_progress',
        )
        self.client.force_authenticate(self.admin)
        res = self.client.post(f'/api/incidents/{incident.id}/complete/', {
            'solution': 'Đã xử lý',
            'customer_confirmation_pdf': SimpleUploadedFile('bien-ban.pdf', b'<html><script>alert(1)</script>'),
        }, format='multipart')
        self.assertEqual(res.status_code, 400, res.data)
        incident.refresh_from_db()
        self.assertFalse(incident.customer_confirmation_pdf)
