"""Một người = một hồ sơ nhân viên (services/people, 2026-11-13).

Tài khoản đăng nhập của kỹ thuật viên mang cùng vai trò / phòng với hồ sơ; trước đây mỗi chỗ tự lọc «nhân viên»
nên tài khoản lọt vào danh sách phân công, khởi tạo chấm công, đếm phòng ban, gợi ý giao việc…
"""
import io
import re
from datetime import datetime, time
from pathlib import Path

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import Department, Incident, Building, Organization, Repair, RepairDailyStaffing, StaffTask, SystemType, Timesheet, User
from app.services.people import (
    is_profile,
    person_ids,
    same_person_ids,
    staff_profiles,
    to_person_list,
)

APP_DIR = Path(__file__).resolve().parents[1]
AD_HOC = re.compile(r"filter\([^()]*?role\s*=\s*(UserRole\.TECHNICIAN|['\"]technician['\"])", re.S)


def make(username, *, code=None, profile=None, role=UserRole.TECHNICIAN, department='Kỹ thuật'):
    user = User.objects.create_user(
        username=username, email=f'{username}@test.com', password='x', full_name='Lê Văn Quốc Liêu',
        role=role, employee_code=code, department=department,
    )
    if profile:
        user.staff_profile = profile
        user.save()
    return user


class PeopleTests(TestCase):
    def setUp(self):
        self.profile = make('pp_profile', code='NV-PP1')
        self.account = make('pp_account', profile=self.profile)  # cùng vai trò + phòng, không mã NV

    def test_listing_excludes_linked_login_account(self):
        from app.services.staff_task_service import assignment_staff

        self.assertTrue(is_profile(self.profile))
        self.assertFalse(is_profile(self.account))
        self.assertIn(self.profile, staff_profiles())
        self.assertNotIn(self.account, staff_profiles())
        ids = [u.id for u in assignment_staff()]
        self.assertIn(self.profile.id, ids)
        self.assertNotIn(self.account.id, ids)

    def test_person_mapping(self):
        self.assertEqual(person_ids([self.account.id, self.profile.id]),
                         {self.account.id: self.profile.id, self.profile.id: self.profile.id})
        self.assertEqual(to_person_list([self.account.id, self.profile.id, 'x']), [self.profile.id])
        self.assertEqual(same_person_ids(self.account), {self.account.id, self.profile.id})
        self.assertEqual(same_person_ids(self.profile), {self.account.id, self.profile.id})

    def test_timesheet_init_only_profiles(self):
        from app.services.hr_services import TimesheetInitService

        today = timezone.localdate()
        TimesheetInitService.init_month(today.year, today.month)
        self.assertTrue(Timesheet.objects.filter(employee=self.profile).exists())
        self.assertFalse(Timesheet.objects.filter(employee=self.account).exists())

    def test_department_count_excludes_accounts(self):
        from app.serializers import DepartmentSerializer

        dept = Department.objects.create(name='Kỹ thuật')
        self.assertEqual(DepartmentSerializer().get_employee_count(dept), 1)

    def test_writes_are_stored_on_profile(self):
        from app.services.repair_daily_staffing import bulk_set_repair_daily_staffing

        org = Organization.objects.create(name='PP Org', code='PP-ORG')
        building = Building.objects.create(organization=org, name='PP Tòa', code='PP-B', building_type='building')
        system = SystemType.objects.create(name='PP Cam', code='PP-CAM')
        incident = Incident.objects.create(
            building=building, system_type=system, title='PP-SC', status='open', priority='low',
            assigned_user_ids=[self.account.id],
        )
        self.assertEqual(Incident.objects.get(pk=incident.pk).assigned_user_ids, [self.profile.id])

        # Giờ nhận cố định 08:00: nhận sau 12:00 thì ca N bị đưa về C (ca trong khung giờ) — test phụ thuộc giờ chạy
        day = timezone.localdate()
        repair = Repair.objects.create(
            equipment_name='Bơm', status='in_progress',
            receive_date=timezone.make_aware(datetime.combine(day, time(8, 0))),
        )
        bulk_set_repair_daily_staffing(repair, days=[{
            'work_date': day.isoformat(),
            'assignments': [{'user_id': self.account.id, 'shift': 'full'}, {'user_id': self.profile.id, 'shift': 'am'}],
        }])
        rows = list(RepairDailyStaffing.objects.filter(repair=repair).values_list('user_id', 'shift'))
        self.assertEqual(rows, [(self.profile.id, 'full')])

    def test_merge_account_records_command(self):
        today = timezone.localdate()
        Timesheet.objects.create(employee=self.profile, year=today.year, month=today.month, day=today.day, status='FULL')
        Timesheet.objects.create(employee=self.account, year=today.year, month=today.month, day=today.day, status='FULL')
        repair = Repair.objects.create(equipment_name='Bơm', status='completed', receive_date=timezone.now())
        StaffTask.objects.filter().delete()
        task = StaffTask.objects.create(source_type='repair', source_id=repair.id, assignee=self.account,
                                        status=StaffTask.STATUS_DONE)
        out = io.StringIO()
        call_command('merge_account_records', stdout=out)  # chạy thử: không đổi
        self.assertIn('xóa bản trùng — 1', out.getvalue())
        self.assertTrue(Timesheet.objects.filter(employee=self.account).exists())
        call_command('merge_account_records', '--apply', stdout=io.StringIO())
        self.assertFalse(Timesheet.objects.filter(employee=self.account).exists())
        self.assertEqual(Timesheet.objects.filter(employee=self.profile).count(), 1)
        task.refresh_from_db()
        self.assertEqual(task.assignee_id, self.profile.id)

    def test_no_ad_hoc_technician_queries(self):
        """Liệt kê nhân viên phải qua services/people (staff_profiles / profile_q), không lọc theo vai trò."""
        offenders = []
        for path in APP_DIR.rglob('*.py'):
            rel = path.relative_to(APP_DIR).as_posix()
            if rel.startswith(('tests/', 'migrations/')) or rel == 'services/people.py':
                continue
            text = path.read_text(encoding='utf-8')
            for match in AD_HOC.finditer(text):
                offenders.append(f'{rel}:{text[:match.start()].count(chr(10)) + 1}')
        self.assertEqual(offenders, [], 'Dùng services.people.staff_profiles() thay vì lọc role=technician')
