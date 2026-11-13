"""Bảng công việc: thứ tự việc đã kết thúc, ngày ghi chú, ngày cuối theo giờ địa phương, quyền sửa."""
from datetime import date, datetime, timedelta
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import ConstructionWork, Role, StaffTask, User, WorkDailyNote
from app.services.staff_task_service import (
    StaffTaskError,
    handover_task,
    save_daily_note,
    sync_source,
)


class StaffTaskBoardTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.suffix = suffix
        self.owner = User.objects.create_user(
            username=f'sb_owner_{suffix}',
            email=f'sb_owner_{suffix}@test.com',
            password='test',
            full_name='Người giữ việc',
            role=f'sb_owner_{suffix}',
            permissions={'tasks': {'view': True, 'edit': False}},
        )
        self.admin = User.objects.create_user(
            username=f'sb_admin_{suffix}',
            email=f'sb_admin_{suffix}@test.com',
            password='test',
            full_name='Quản trị',
            role='admin',
        )
        self.client = APIClient()

    def _work(self, start, end, **extra):
        work = ConstructionWork.objects.create(
            name=f'Hạng mục {uuid4().hex[:6]}',
            building_name='Công trình B',
            leader=self.owner,
            employee_ids=[self.owner.id],
            start_date=start,
            end_date=end,
            status='in_progress',
            **extra,
        )
        sync_source('construction', work.id)
        return work

    def test_closed_tasks_newest_first_and_closed_from(self):
        now = timezone.now()
        # Phiếu nguồn phải tồn tại: việc của phiếu đã xóa bị dọn khi đồng bộ.
        old_src = ConstructionWork.objects.create(name=f'Cũ {self.suffix}', building_name='B', status='completed')
        new_src = ConstructionWork.objects.create(name=f'Mới {self.suffix}', building_name='B', status='completed')
        old = StaffTask.objects.create(
            source_type='construction', source_id=old_src.id, assignee=self.owner,
            status=StaffTask.STATUS_DONE, completed_at=now - timedelta(days=40),
            due_at=now - timedelta(days=41),
        )
        recent = StaffTask.objects.create(
            source_type='construction', source_id=new_src.id, assignee=self.owner,
            status=StaffTask.STATUS_DONE, completed_at=now - timedelta(days=1),
            due_at=now - timedelta(days=60),
        )
        self.client.force_authenticate(self.admin)
        rows = self.client.get('/api/staff-tasks/', {'status': 'done'}).data['results']
        ids = [row['id'] for row in rows]
        self.assertLess(ids.index(recent.id), ids.index(old.id))

        since = (timezone.localdate() - timedelta(days=7)).isoformat()
        rows = self.client.get('/api/staff-tasks/', {'status': 'done', 'closed_from': since}).data['results']
        ids = [row['id'] for row in rows]
        self.assertIn(recent.id, ids)
        self.assertNotIn(old.id, ids)

    def test_invalid_query_values_do_not_crash(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get('/api/staff-tasks/', {'source_id': 'abc'}).status_code, 400)
        response = self.client.get('/api/staff-tasks/', {'status': 'bogus', 'light': '1'})
        self.assertEqual(response.status_code, 200)

    def test_note_dates_and_last_note(self):
        start = timezone.make_aware(datetime(2026, 10, 10, 8, 0))
        work = self._work(start, start + timedelta(days=2))
        WorkDailyNote.objects.create(
            source_type='construction', source_id=work.id, work_date=date(2026, 10, 10),
            body='Đi dây tầng 1', updated_by=self.owner,
        )
        WorkDailyNote.objects.create(
            source_type='construction', source_id=work.id, work_date=date(2026, 10, 11),
            body='', done_at=timezone.now(), done_by=self.owner, updated_by=self.owner,
        )
        self.client.force_authenticate(self.admin)
        rows = self.client.get('/api/staff-tasks/', {'source_type': 'construction', 'source_id': work.id}).data['results']
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row['note_dates'], ['2026-10-10'])
        self.assertEqual(row['done_dates'], ['2026-10-11'])
        self.assertEqual(row['last_note'], {'work_date': '2026-10-10', 'body': 'Đi dây tầng 1'})

    def test_note_allowed_on_last_day_at_local_midnight(self):
        # Hạn 00:00 ngày 12 theo giờ VN là 17:00 ngày 11 theo UTC: ngày 12 vẫn trong hạn.
        start = timezone.make_aware(datetime(2026, 10, 10, 0, 0))
        end = timezone.make_aware(datetime(2026, 10, 12, 0, 0))
        work = self._work(start, end)
        note = save_daily_note(
            self.owner,
            source_type='construction',
            source_id=work.id,
            work_date=date(2026, 10, 12),
            body='Nghiệm thu',
        )
        self.assertEqual(note.body, 'Nghiệm thu')
        with self.assertRaises(StaffTaskError):
            save_daily_note(
                self.owner,
                source_type='construction',
                source_id=work.id,
                work_date=date(2026, 10, 13),
                body='Ngoài hạn',
            )

    def test_manager_needs_edit_permission_to_change_others_work(self):
        start = timezone.make_aware(datetime(2026, 10, 10, 8, 0))
        work = self._work(start, start + timedelta(days=1))
        task = StaffTask.objects.get(source_type='construction', source_id=work.id, status__in=StaffTask.OPEN_STATUSES)
        viewer = User.objects.create_user(
            username=f'sb_mgr_{self.suffix}',
            email=f'sb_mgr_{self.suffix}@test.com',
            password='test',
            full_name='Quản lý xem',
            role='manager',
        )
        Role.objects.update_or_create(
            code='manager',
            defaults={'name': 'Quản lý', 'permissions': {'tasks': {'view': True, 'edit': False}}},
        )
        self.client.force_authenticate(viewer)
        blocked = self.client.post(f'/api/staff-tasks/{task.id}/status/', {'status': 'in_progress'}, format='json')
        self.assertEqual(blocked.status_code, 400)

        self.client.force_authenticate(self.admin)
        allowed = self.client.post(f'/api/staff-tasks/{task.id}/status/', {'status': 'in_progress'}, format='json')
        self.assertEqual(allowed.status_code, 200, allowed.data)

    def test_done_twice_keeps_completion_time(self):
        start = timezone.make_aware(datetime(2026, 10, 10, 8, 0))
        work = self._work(start, start + timedelta(days=1))
        task = StaffTask.objects.get(source_type='construction', source_id=work.id, status__in=StaffTask.OPEN_STATUSES)
        self.client.force_authenticate(self.owner)
        first = self.client.post(f'/api/staff-tasks/{task.id}/status/', {'status': 'done'}, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        again = self.client.post(f'/api/staff-tasks/{task.id}/status/', {'status': 'done', 'progress_note': 'Bổ sung'}, format='json')
        self.assertEqual(again.status_code, 200, again.data)
        self.assertEqual(again.data['completed_at'], first.data['completed_at'])

    def test_handover_to_login_account_lands_on_staff_profile(self):
        start = timezone.make_aware(datetime(2026, 10, 10, 8, 0))
        work = self._work(start, start + timedelta(days=1))
        task = StaffTask.objects.get(source_type='construction', source_id=work.id, status__in=StaffTask.OPEN_STATUSES)
        profile = User.objects.create_user(
            username=f'sb_prof_{self.suffix}',
            email=f'sb_prof_{self.suffix}@test.com',
            password='test',
            full_name='Hồ sơ nhận',
            role='technician',
            employee_code=f'NV{self.suffix}',
        )
        login = User.objects.create_user(
            username=f'sb_login_{self.suffix}',
            email=f'sb_login_{self.suffix}@test.com',
            password='test',
            full_name='Tài khoản nhận',
            role=f'sb_login_{self.suffix}',
            staff_profile=profile,
        )
        handed, child = handover_task(task, login.id, actor=self.owner, reason='Đổi ca')
        self.assertEqual(handed.handed_over_to_id, profile.id)
        self.assertIsNotNone(child)
        self.assertEqual(child.assignee_id, profile.id)
        work.refresh_from_db()
        self.assertEqual(work.leader_id, profile.id)


class OtOnlyDatesTests(TestCase):
    """Ngày «Chỉ OT»: có ô Tăng ca trên lưới mà không có ca → API trả `ot_dates` (2026-11-12)."""

    def setUp(self):
        from app.models import ConstructionWorkDailyStaffing, OvertimePlanCell

        suffix = uuid4().hex[:8]
        perms = {'tasks': {'view': True, 'edit': False}}
        self.owner = User.objects.create_user(
            username=f'oto_owner_{suffix}', email=f'oto_owner_{suffix}@test.com', password='x',
            full_name='Phụ trách', role=f'oto_owner_{suffix}', permissions=perms,
        )
        self.helper = User.objects.create_user(
            username=f'oto_helper_{suffix}', email=f'oto_helper_{suffix}@test.com', password='x',
            full_name='Chỉ tăng ca', role=f'oto_helper_{suffix}', permissions=perms,
        )
        today = timezone.localdate()
        self.work_day = today + timedelta(days=1)
        self.ot_day = today + timedelta(days=2)
        self.work = ConstructionWork.objects.create(
            name=f'OTO {suffix}', building_name='Công trình OT', leader=self.owner,
            employee_ids=[self.owner.id], start_date=self.work_day, end_date=self.ot_day, status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work, user=self.owner, work_date=self.work_day,
        )
        OvertimePlanCell.objects.create(
            source_type='construction', source_id=self.work.id, user=self.helper, work_date=self.ot_day,
        )
        sync_source('construction', self.work.id)
        self.client = APIClient()

    def _row(self, user):
        self.client.force_authenticate(user)
        rows = self.client.get('/api/staff-tasks/').data['results']
        return next((row for row in rows if row['source_id'] == self.work.id), None)

    def test_lead_sees_ot_only_day_separately(self):
        row = self._row(self.owner)
        self.assertEqual(row['work_dates'], [self.work_day.isoformat()])
        self.assertEqual(row['ot_dates'], [self.ot_day.isoformat()])

    def test_ot_only_member_sees_task_without_work_days(self):
        row = self._row(self.helper)
        self.assertIsNotNone(row)
        self.assertEqual(row['viewer_role'], 'executor')
        self.assertEqual(row['work_dates'], [])
        self.assertEqual(row['ot_dates'], [self.ot_day.isoformat()])
