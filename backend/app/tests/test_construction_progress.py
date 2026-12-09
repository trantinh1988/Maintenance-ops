"""% tiến độ Hạng mục nhỏ (services/construction_progress.py, người dùng chốt 2026-12-09)."""
from datetime import date, datetime, time, timedelta
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import ConstructionWork, ConstructionWorkProgress, User
from app.services import construction_progress as cp


def _aware(d, hour=8):
    return timezone.make_aware(datetime.combine(d, time(hour, 0)))


def _profile(code, name):
    return User.objects.create_user(
        username=f'hm_{code}', email=f'{code}@t.vn', password=None, full_name=name,
        role=UserRole.TECHNICIAN, employee_code=code, department='Kỹ thuật',
    )


class ConstructionProgressTests(TestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.admin = User.objects.create_user(
            username='hm_admin', email='hm_admin@t.vn', password='x', full_name='Admin', role=UserRole.ADMIN,
        )
        self.lead = _profile('HM1', 'Phụ trách')
        self.other = _profile('HM2', 'Người khác')
        # Tài khoản đăng nhập trỏ tới hồ sơ người phụ trách
        self.lead_login = User.objects.create_user(
            username='hm_lead_login', email='hm_ll@t.vn', password='x', full_name='Phụ trách',
            role=UserRole.TECHNICIAN, staff_profile=self.lead,
        )
        self.work = ConstructionWork.objects.create(
            name='HM-01', building_name='Công trình A', leader=self.lead, status='pending',
            start_date=_aware(self.today - timedelta(days=2)), end_date=_aware(self.today + timedelta(days=1), 17),
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_planned_today_same_rule_as_projects(self):
        # 4 ngày, hôm nay là ngày thứ 3 → 2 ngày đã qua trọn = 50%
        self.assertEqual(cp.planned_today(self.work, self.today), 50)

    def test_leader_sets_progress_and_starts_work(self):
        self.assertTrue(cp.can_update(self.lead_login, self.work))
        cp.set_progress(self.lead_login, self.work.id, 30, today=self.today)
        self.work.refresh_from_db()
        self.assertEqual(self.work.status, 'in_progress')
        row = ConstructionWorkProgress.objects.get(work=self.work)
        self.assertEqual((row.progress_before, row.progress_after), (0, 30))
        # Cùng ngày sửa lại = một dòng, giữ % đầu ngày
        cp.set_progress(self.lead_login, self.work.id, 45, today=self.today)
        row.refresh_from_db()
        self.assertEqual((row.progress_before, row.progress_after), (0, 45))
        self.assertEqual(ConstructionWorkProgress.objects.count(), 1)

    def test_next_day_keeps_history_and_latest_wins(self):
        ConstructionWorkProgress.objects.create(
            work=self.work, work_date=self.today - timedelta(days=1), progress_before=0, progress_after=20,
        )
        cp.set_progress(self.admin, self.work.id, 60, today=self.today)
        latest = cp.progress_map([self.work.id])[self.work.id]
        self.assertEqual(latest['percent'], 60)
        row = ConstructionWorkProgress.objects.get(work=self.work, work_date=self.today)
        self.assertEqual(row.progress_before, 20)

    def test_hundred_does_not_complete(self):
        self.work.status = 'in_progress'
        self.work.save()
        cp.set_progress(self.admin, self.work.id, 100, today=self.today)
        self.work.refresh_from_db()
        self.assertEqual(self.work.status, 'in_progress')

    def test_rules(self):
        with self.assertRaises(cp.ProgressError):
            cp.set_progress(self.admin, self.work.id, 120, today=self.today)
        with self.assertRaises(cp.ProgressError):
            cp.set_progress(self.admin, self.work.id, 10, work_date=self.today - timedelta(days=1), today=self.today)
        other_login = User.objects.create_user(
            username='hm_other_login', email='hm_ol@t.vn', password='x', full_name='Khác',
            role=UserRole.TECHNICIAN, staff_profile=self.other,
        )
        with mock.patch('app.services.staff_task_service.user_manages_tasks', return_value=False):
            self.assertFalse(cp.can_update(other_login, self.work))
            with self.assertRaises(PermissionError):
                cp.set_progress(other_login, self.work.id, 10, today=self.today)
        self.work.status = 'completed'
        self.work.save()
        with self.assertRaises(cp.ProgressError):
            cp.set_progress(self.admin, self.work.id, 10, today=self.today)

    def test_summary_completed_is_hundred_and_behind_flag(self):
        s = cp.summary(self.work, {'percent': 20}, today=self.today)
        self.assertEqual(s['planned'], 50)
        self.assertEqual(s['behind'], 30)
        self.assertIsNone(cp.summary(self.work, None, today=self.today)['percent'])
        self.work.status = 'completed'
        self.assertEqual(cp.summary(self.work, None, today=self.today)['percent'], 100)

    def test_api_post_and_list_field(self):
        res = self.client.post('/api/staff-tasks/construction-progress/',
                               {'work_id': self.work.id, 'progress': 40}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['percent'], 40)
        self.assertTrue(res.data['can_update'])
        self.assertEqual(len(res.data['history']), 1)

        res = self.client.get('/api/construction-works/')
        rows = res.data.get('results', res.data) if isinstance(res.data, dict) else res.data
        row = next(r for r in rows if r['id'] == self.work.id)
        self.assertEqual(row['progress']['percent'], 40)
        res = self.client.get(f'/api/construction-works/{self.work.id}/')
        self.assertEqual(res.data['progress']['percent'], 40)

    def test_api_rejects_bad_value(self):
        res = self.client.post('/api/staff-tasks/construction-progress/',
                               {'work_id': self.work.id, 'progress': 'abc'}, format='json')
        self.assertEqual(res.status_code, 400)
