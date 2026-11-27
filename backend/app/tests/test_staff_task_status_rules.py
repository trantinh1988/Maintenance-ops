"""Luật chuyển trạng thái Bảng công việc (người dùng chốt 2026-11-27): đi tới tự do, lùi có điều kiện,
mở lại việc đã hoàn thành cần lý do + quyền Sửa (người phụ trách: 30 phút sau khi bấm)."""
from datetime import date, datetime, timedelta
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import ActivityLog, ConstructionWork, OvertimeSession, Repair, StaffTask, User, WorkDailyNote
from app.services.staff_task_service import (
    REOPEN_GRACE_MINUTES,
    StaffTaskError,
    set_task_status,
    status_options,
    sync_source,
)


class TaskStatusRuleTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.lead = User.objects.create_user(
            username=f'sr_lead_{suffix}', email=f'sr_lead_{suffix}@t.com', password='x', full_name='Phụ trách',
            role=f'sr_lead_{suffix}', permissions={'tasks': {'view': True}},
        )
        self.manager = User.objects.create_user(
            username=f'sr_mgr_{suffix}', email=f'sr_mgr_{suffix}@t.com', password='x', full_name='Quản lý',
            role=f'sr_mgr_{suffix}', permissions={'tasks': {'view': True}, 'repairs': {'view': True, 'edit': True}},
        )
        self.repair = Repair.objects.create(
            building_name=f'CT {suffix}', leader=self.lead, status='in_progress', receive_date=timezone.now(),
        )
        sync_source('repair', self.repair.id)
        self.task = StaffTask.objects.get(source_type='repair', source_id=self.repair.id, assignee=self.lead)
        self.task.status = StaffTask.STATUS_IN_PROGRESS
        self.task.save(update_fields=['status'])

    def _done(self, minutes_ago=0):
        set_task_status(self.task, StaffTask.STATUS_DONE, actor=self.lead)
        if minutes_ago:
            StaffTask.objects.filter(pk=self.task.pk).update(
                completed_at=timezone.now() - timedelta(minutes=minutes_ago))
        self.task.refresh_from_db()

    def test_done_never_goes_back_to_waiting(self):
        self._done()
        with self.assertRaisesMessage(StaffTaskError, 'chỉ mở lại về Đang làm'):
            set_task_status(self.task, StaffTask.STATUS_ASSIGNED, actor=self.lead)

    def test_reopen_needs_reason(self):
        self._done()
        with self.assertRaisesMessage(StaffTaskError, 'lý do'):
            set_task_status(self.task, StaffTask.STATUS_IN_PROGRESS, actor=self.manager)

    def test_lead_reopens_within_grace_then_not(self):
        self._done(minutes_ago=5)
        options = status_options(self.task, self.lead)
        self.assertTrue(options['reopen']['allowed'])
        self.assertIsNotNone(options['reopen']['until'])
        set_task_status(self.task, StaffTask.STATUS_IN_PROGRESS, actor=self.lead, reason='Bấm nhầm')
        self.assertEqual(self.task.status, StaffTask.STATUS_IN_PROGRESS)
        self.assertTrue(ActivityLog.objects.filter(description__contains='Lý do: Bấm nhầm').exists())

        self._done(minutes_ago=REOPEN_GRACE_MINUTES + 5)
        self.assertFalse(status_options(self.task, self.lead)['reopen']['allowed'])
        with self.assertRaises(StaffTaskError):
            set_task_status(self.task, StaffTask.STATUS_IN_PROGRESS, actor=self.lead, reason='Mở lại')
        # Người có quyền Sửa module nguồn vẫn mở lại được
        set_task_status(self.task, StaffTask.STATUS_IN_PROGRESS, actor=self.manager, reason='Khách báo còn lỗi')
        self.assertEqual(self.task.status, StaffTask.STATUS_IN_PROGRESS)

    def test_returned_repair_cannot_reopen(self):
        self._done()
        Repair.objects.filter(pk=self.repair.pk).update(status='returned')
        allowed = status_options(self.task, self.manager)['reopen']
        self.assertFalse(allowed['allowed'])
        self.assertIn('trả khách', allowed['reason'])

    def test_construction_reopen_needs_delete_permission_and_no_warranty(self):
        work = ConstructionWork.objects.create(
            name=f'HM {uuid4().hex[:6]}', building_name='CT', leader=self.lead, status='in_progress',
            start_date=timezone.make_aware(datetime(2026, 11, 20, 8)),
            end_date=timezone.make_aware(datetime(2026, 11, 21, 17)),
        )
        sync_source('construction', work.id)
        task = StaffTask.objects.get(source_type='construction', source_id=work.id, assignee=self.lead)
        set_task_status(task, StaffTask.STATUS_DONE, actor=self.lead)
        StaffTask.objects.filter(pk=task.pk).update(completed_at=timezone.now() - timedelta(hours=2))
        task.refresh_from_db()
        editor = User.objects.create_user(
            username=f'sr_ed_{uuid4().hex[:6]}', email=f'sr_ed_{uuid4().hex[:6]}@t.com', password='x',
            role=f'sr_ed_{uuid4().hex[:6]}',
            permissions={'tasks': {'view': True}, 'assignments_construction': {'view': True, 'edit': True}},
        )
        self.assertFalse(status_options(task, editor)['reopen']['allowed'], 'Hạng mục: cần quyền Xóa như trang nguồn')
        deleter = User.objects.create_user(
            username=f'sr_del_{uuid4().hex[:6]}', email=f'sr_del_{uuid4().hex[:6]}@t.com', password='x',
            role=f'sr_del_{uuid4().hex[:6]}',
            permissions={'tasks': {'view': True},
                         'assignments_construction': {'view': True, 'edit': True, 'delete': True}},
        )
        self.assertTrue(status_options(task, deleter)['reopen']['allowed'])
        ConstructionWork.objects.filter(pk=work.pk).update(converted_to_warranty=True)
        self.assertFalse(status_options(task, deleter)['reopen']['allowed'])

    def test_back_to_waiting_only_without_field_traces(self):
        self.assertTrue(status_options(self.task, self.lead)['back']['allowed'])
        WorkDailyNote.objects.create(source_type='repair', source_id=self.repair.id, work_date=date.today(),
                                     done_at=timezone.now(), done_by=self.lead)
        options = status_options(self.task, self.lead)['back']
        self.assertFalse(options['allowed'])
        with self.assertRaisesMessage(StaffTaskError, 'Đã làm'):
            set_task_status(self.task, StaffTask.STATUS_ASSIGNED, actor=self.lead)
        WorkDailyNote.objects.all().delete()
        OvertimeSession.objects.create(source_type='repair', source_id=self.repair.id, lead=self.lead,
                                       work_date=date.today(), status=OvertimeSession.STATUS_PLANNED)
        self.assertFalse(status_options(self.task, self.lead)['back']['allowed'])
        OvertimeSession.objects.update(status=OvertimeSession.STATUS_CANCELLED)
        set_task_status(self.task, StaffTask.STATUS_ASSIGNED, actor=self.lead)
        self.assertEqual(self.task.status, StaffTask.STATUS_ASSIGNED)

    def test_api_status_options_and_reason(self):
        client = APIClient()
        client.force_authenticate(self.lead)
        data = client.get(f'/api/staff-tasks/{self.task.id}/status-options/').json()
        self.assertTrue(data['back']['allowed'])
        self._done()
        response = client.post(f'/api/staff-tasks/{self.task.id}/status/', {'status': 'in_progress'}, format='json')
        self.assertEqual(response.status_code, 400)
        response = client.post(f'/api/staff-tasks/{self.task.id}/status/',
                               {'status': 'in_progress', 'reason': 'Bấm nhầm'}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
