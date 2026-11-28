"""Sửa đợt 3 (2026-11-28, BAO_CAO_KIEM_TRA_LAI_2026-11-28.md).

- N9: PATCH Sửa chữa không đổi được người tạo.
- #5: xóa Sự cố giữ ô Tăng ca của tháng đã chốt OT.
- N12: đồng bộ pool người làm quy tài khoản đăng nhập về hồ sơ nhân viên.
- N11: file Office nở quá lớn khi giải nén bị từ chối trước khi đọc.
"""
import io
import zipfile
from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import (
    Building, ConstructionWork, ConstructionWorkAssignment, Incident, Organization, OvertimeMonthLock,
    OvertimePlanCell, Repair, SystemType, User,
)
from app.services import ot_lock
from app.services.office_text import zip_bomb_reason


def _user(role, **extra):
    suffix = uuid4().hex[:8]
    return User.objects.create_user(
        username=f'{role}_{suffix}', email=f'{role}_{suffix}@t.com', password='x', role=role,
        full_name=f'{role} {suffix}', **extra,
    )


class RepairCreatedByTests(TestCase):
    def test_patch_cannot_change_creator(self):
        admin = _user('admin')
        other = _user('admin')
        repair = Repair.objects.create(
            building_name='Nhà A', description='SC-1 hỏng', status='received', created_by=admin,
            receive_date=timezone.now(),
        )
        client = APIClient()
        client.force_authenticate(admin)
        res = client.patch(f'/api/repairs/{repair.id}/', {'created_by': other.id}, format='json')
        self.assertIn(res.status_code, (200, 400), res.data)
        repair.refresh_from_db()
        self.assertEqual(repair.created_by_id, admin.id)


class IncidentDeleteLockedOtTests(TestCase):
    def setUp(self):
        ot_lock.clear_cache()
        self.addCleanup(ot_lock.clear_cache)

    def test_cells_of_locked_month_are_kept(self):
        org = Organization.objects.create(name='Org', code=f'O-{uuid4().hex[:6]}')
        building = Building.objects.create(organization=org, name='Nhà', code=f'B-{uuid4().hex[:6]}', building_type='building')
        system = SystemType.objects.create(code=f'S-{uuid4().hex[:6]}', name='Điện')
        incident = Incident.objects.create(building=building, system_type=system, title=f'SC-{uuid4().hex[:6]}', status='open')
        worker = _user('technician', employee_code=f'NV-{uuid4().hex[:5]}')
        locked_day = date(2026, 9, 15)
        open_day = timezone.localdate() + timedelta(days=1)
        OvertimeMonthLock.objects.create(year=locked_day.year, month=locked_day.month, is_locked=True)
        ot_lock.clear_cache()
        kept = OvertimePlanCell.objects.create(source_type='incident', source_id=incident.id, user=worker, work_date=locked_day)
        gone = OvertimePlanCell.objects.create(source_type='incident', source_id=incident.id, user=worker, work_date=open_day)

        incident.delete()

        self.assertTrue(OvertimePlanCell.objects.filter(pk=kept.pk).exists(), 'Tháng đã chốt không bị sửa')
        self.assertFalse(OvertimePlanCell.objects.filter(pk=gone.pk).exists())


class PersonnelPoolProfileTests(TestCase):
    def test_login_account_id_is_stored_as_profile(self):
        profile = _user('technician', employee_code=f'NV-{uuid4().hex[:5]}')
        account = _user('technician', staff_profile=profile)
        now = timezone.now()
        work = ConstructionWork.objects.create(
            name=f'HM {uuid4().hex[:5]}', building_name='Nhà', status='in_progress', leader=profile,
            start_date=now - timedelta(days=1), end_date=now + timedelta(days=1),
        )
        from app.services.construction_work_daily_staffing import sync_work_personnel_pool

        sync_work_personnel_pool(work, [account.id, profile.id])
        users = list(ConstructionWorkAssignment.objects.filter(construction_work=work).values_list('user_id', flat=True))
        self.assertEqual(users, [profile.id])


class ZipBombTests(TestCase):
    @staticmethod
    def _zip(size):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
            zf.writestr('word/document.xml', b'0' * size)
        return buf.getvalue()

    def test_oversized_archive_rejected(self):
        data = self._zip(2 * 1024 * 1024)
        self.assertIsNone(zip_bomb_reason(data))
        with patch('app.services.office_text.MAX_UNZIPPED_BYTES', 1024 * 1024):
            self.assertIn('quá lớn', zip_bomb_reason(data))
        with patch('app.services.office_text.RATIO_FROM_BYTES', 1024 * 1024):
            self.assertIn('quá lớn', zip_bomb_reason(data), 'Tỉ lệ nén ~1000 lần')

    def test_non_zip_is_left_to_reader(self):
        self.assertIsNone(zip_bomb_reason(b'not a zip'))

    def test_invite_import_rejects_bomb(self):
        from app.services.invite_import import ImportError_, parse

        with patch('app.services.office_text.MAX_UNZIPPED_BYTES', 1024):
            with self.assertRaises(ImportError_):
                parse(self._zip(4096), None)
