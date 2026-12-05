"""Nhật ký công trình GĐ2 (services/project_daily_log.save_entry / record_progress): quyền ghi, Đã làm theo
Công việc ↔ «Đã làm hôm nay» của dự án, lịch sử sửa, % trước → sau, «bắt đầu ở hiện trường» đúng Công việc."""
from datetime import date, timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.middleware.current_user import set_current_user
from app.models import (
    ActivityLog,
    Project,
    ProjectPhase,
    ProjectTask,
    ProjectTaskDailyStaffing,
    ProjectTaskLog,
    User,
    WorkDailyNote,
)
from app.services.project_daily_log import DailyLogError, day_entries, save_entry, set_progress
from app.services.project_overview import task_updates


def _profile(code, name):
    return User.objects.create_user(
        username=f'nw_{code}', email=f'{code}@t.vn', password=None, full_name=name,
        role=UserRole.TECHNICIAN, employee_code=code, department='Kỹ thuật',
    )


class DailyLogWriteTests(TestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.d1 = self.today - timedelta(days=1)
        self.admin = User.objects.create_user(
            username='nw_admin', email='nw_admin@t.vn', password='x', full_name='Admin', role=UserRole.ADMIN,
        )
        self.lead = _profile('NW1', 'Lâm')
        self.worker = _profile('NW2', 'Bình')
        self.project = Project.objects.create(
            code='NW-1', name='Dự án NW', status='in_progress', project_manager=self.lead,
        )
        phase = ProjectPhase.objects.create(project=self.project, name='Thi công', order=1)
        self.cam = ProjectTask.objects.create(project=self.project, phase=phase, name='Lắp camera')
        self.wire = ProjectTask.objects.create(project=self.project, phase=phase, name='Đi dây')
        for task, user in ((self.cam, self.worker), (self.wire, self.worker)):
            ProjectTaskDailyStaffing.objects.create(task=task, user=user, work_date=self.d1, shift='full')
        set_current_user(None)

    def tearDown(self):
        set_current_user(None)

    def test_lead_writes_note_and_done_syncs_project_day(self):
        with self.captureOnCommitCallbacks(execute=True):
            save_entry(self.lead, self.project, self.cam.id, self.d1, body='Xong 4 mắt', done=True)
        log = ProjectTaskLog.objects.get(task=self.cam, work_date=self.d1)
        self.assertEqual(log.body, 'Xong 4 mắt')
        self.assertEqual(log.done_by, self.lead)
        note = WorkDailyNote.objects.get(source_type='project', source_id=self.project.id, work_date=self.d1)
        self.assertIsNotNone(note.done_at)
        # Bỏ tick + xóa ghi chú → dòng nhật ký và «Đã làm» của dự án cùng mất
        save_entry(self.lead, self.project, self.cam.id, self.d1, body='', done=False)
        self.assertFalse(ProjectTaskLog.objects.filter(task=self.cam).exists())
        self.assertFalse(WorkDailyNote.objects.filter(source_id=self.project.id, work_date=self.d1).exists())

    def test_project_done_kept_while_another_task_ticked(self):
        save_entry(self.lead, self.project, self.cam.id, self.d1, done=True)
        save_entry(self.lead, self.project, self.wire.id, self.d1, done=True)
        save_entry(self.lead, self.project, self.cam.id, self.d1, done=False)
        note = WorkDailyNote.objects.get(source_type='project', source_id=self.project.id, work_date=self.d1)
        self.assertIsNotNone(note.done_at)

    def test_only_lead_or_project_editor_can_write(self):
        with self.assertRaises(PermissionError):
            save_entry(self.worker, self.project, self.cam.id, self.d1, body='x')
        save_entry(self.admin, self.project, self.cam.id, self.d1, body='Quản lý bổ sung')
        self.assertEqual(ProjectTaskLog.objects.get(task=self.cam).updated_by, self.admin)

    def test_rejects_future_day_and_foreign_task(self):
        with self.assertRaises(DailyLogError):
            save_entry(self.lead, self.project, self.cam.id, self.today + timedelta(days=1), body='x')
        other = Project.objects.create(code='NW-2', name='Khác', status='in_progress')
        foreign = ProjectTask.objects.create(project=other, name='Việc khác')
        with self.assertRaises(DailyLogError):
            save_entry(self.lead, self.project, foreign.id, self.d1, body='x')

    def test_editing_past_note_keeps_history(self):
        save_entry(self.lead, self.project, self.cam.id, self.d1, body='Nội dung đầu')
        save_entry(self.admin, self.project, self.cam.id, self.d1, body='Nội dung sửa')
        log = ActivityLog.objects.filter(module='projects', object_id=str(self.cam.id)).first()
        self.assertIsNotNone(log)
        self.assertIn('Nội dung đầu', log.description)

    def test_progress_change_records_before_after_of_today(self):
        set_current_user(self.admin)
        self.cam.progress_percent = 30
        self.cam.save()
        self.cam.progress_percent = 60
        self.cam.save()
        log = ProjectTaskLog.objects.get(task=self.cam, work_date=self.today)
        self.assertEqual((log.progress_before, log.progress_after), (0, 60))
        self.assertEqual(log.progress_by, self.admin)

    def test_set_progress_from_task_board(self):
        set_current_user(self.lead)
        set_progress(self.lead, self.project, self.cam.id, 40)
        self.cam.refresh_from_db()
        self.assertEqual((self.cam.progress_percent, self.cam.status), (40, 'in_progress'))
        set_progress(self.lead, self.project, self.cam.id, 100)
        self.cam.refresh_from_db()
        self.assertEqual(self.cam.status, 'completed')
        self.assertEqual(self.cam.completed_date, self.today)
        log = ProjectTaskLog.objects.get(task=self.cam, work_date=self.today)
        self.assertEqual((log.progress_before, log.progress_after), (0, 100))
        # Giảm lại (nhập nhầm) → mở lại Công việc
        set_progress(self.lead, self.project, self.cam.id, 80)
        self.cam.refresh_from_db()
        self.assertEqual((self.cam.progress_percent, self.cam.status), (80, 'in_progress'))
        self.assertIsNone(self.cam.completed_date)

    def test_set_progress_rules(self):
        with self.assertRaises(PermissionError):
            set_progress(self.worker, self.project, self.cam.id, 50)
        with self.assertRaises(DailyLogError):
            set_progress(self.lead, self.project, self.cam.id, 50, work_date=self.d1)
        with self.assertRaises(DailyLogError):
            set_progress(self.lead, self.project, self.cam.id, 120)
        ProjectTask.objects.create(project=self.project, parent_task=self.wire, name='Đi dây con')
        with self.assertRaises(DailyLogError):
            set_progress(self.lead, self.project, self.wire.id, 50)
        self.project.status = 'closed'
        self.project.save(update_fields=['status'])
        with self.assertRaises(DailyLogError):
            set_progress(self.lead, self.project, self.cam.id, 50)

    def test_parent_progress_not_recorded(self):
        child = ProjectTask.objects.create(project=self.project, parent_task=self.cam, name='Lắp camera con')
        self.cam.progress_percent = 50
        self.cam.save()
        self.assertFalse(ProjectTaskLog.objects.filter(task=self.cam).exists())
        child.progress_percent = 40
        child.save()
        self.assertTrue(ProjectTaskLog.objects.filter(task=child).exists())

    def test_field_start_only_marks_logged_task(self):
        with self.captureOnCommitCallbacks(execute=True):
            save_entry(self.lead, self.project, self.cam.id, self.d1, done=True)
        self.cam.refresh_from_db()
        self.wire.refresh_from_db()
        self.assertEqual(self.cam.status, 'in_progress')
        self.assertEqual(self.wire.status, 'pending')

    def test_task_updates_read_log(self):
        save_entry(self.lead, self.project, self.wire.id, self.d1, body='Thiếu 20 m cáp')
        upd = task_updates(self.project)
        self.assertEqual(upd[self.wire.id]['kind'], 'note')
        self.assertIn('Thiếu 20 m cáp', upd[self.wire.id]['text'])

    def test_day_entries_worker_sees_own_tasks_read_only(self):
        ProjectTaskDailyStaffing.objects.filter(task=self.wire).delete()
        data = day_entries(self.project, self.d1, user=self.worker)
        self.assertFalse(data['can_write'])
        self.assertEqual([e['task_id'] for e in data['entries']], [self.cam.id])
        self.assertEqual(data['tasks'], [])
        lead_data = day_entries(self.project, self.d1, user=self.lead)
        self.assertTrue(lead_data['can_write'])
        # «Ghi cho Công việc khác» chỉ gợi ý Công việc có kế hoạch phủ ngày đó
        self.assertEqual(lead_data['tasks'], [])
        ProjectTask.objects.filter(pk=self.wire.pk).update(start_date=self.d1, due_date=self.today)
        ProjectTask.objects.filter(pk=self.cam.pk).update(start_date=self.today, due_date=self.today)
        lead_data = day_entries(self.project, self.d1, user=self.lead)
        self.assertEqual([t['id'] for t in lead_data['tasks']], [self.wire.id])

    def test_day_entries_planned_today(self):
        # Việc 3 ngày bắt đầu hôm qua: ngày 2 = 33% (calc_planned_progress), không có ngày = None
        ProjectTask.objects.filter(pk=self.cam.pk).update(start_date=self.d1, due_date=self.today + timedelta(days=1))
        data = day_entries(self.project, self.d1, user=self.lead)
        planned = {e['task_id']: e['planned_today'] for e in data['entries']}
        self.assertEqual(planned[self.cam.id], 0)
        self.assertIsNone(planned[self.wire.id])
        ProjectTaskDailyStaffing.objects.create(task=self.cam, user=self.worker, work_date=self.today, shift='full')
        data = day_entries(self.project, self.today, user=self.lead)
        planned = {e['task_id']: e['planned_today'] for e in data['entries']}
        self.assertEqual(planned[self.cam.id], 33)

    def test_api_put_entry(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        url = f'/api/projects/{self.project.id}/daily-log/{self.cam.id}/{self.d1.isoformat()}/'
        res = client.put(url, {'body': 'Từ tab Nhật ký', 'done': True}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data['body'], 'Từ tab Nhật ký')
        self.assertTrue(res.data['done'])
        res = client.put(url.replace(self.d1.isoformat(), (self.today + timedelta(days=2)).isoformat()),
                         {'body': 'x'}, format='json')
        self.assertEqual(res.status_code, 400)


class StaffTaskProjectLogApiTests(TestCase):
    """Bảng công việc: GET / POST staff-tasks/project-log/ và ảnh gửi kèm project_task_id."""

    def setUp(self):
        self.today = timezone.localdate()
        self.admin = User.objects.create_user(
            username='nw_api_admin', email='nw_api@t.vn', password='x', full_name='Admin', role=UserRole.ADMIN,
        )
        self.worker = _profile('NW9', 'Thợ')
        self.project = Project.objects.create(code='NW-API', name='Dự án API', status='in_progress')
        self.task = ProjectTask.objects.create(project=self.project, name='Lắp tủ')
        ProjectTaskDailyStaffing.objects.create(task=self.task, user=self.worker, work_date=self.today, shift='full')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_post_and_get_day(self):
        res = self.client.post('/api/staff-tasks/project-log/', {
            'project_id': self.project.id, 'task_id': self.task.id,
            'work_date': self.today.isoformat(), 'body': 'Đã lắp xong tủ', 'done': True,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.data['can_write'])
        entry = res.data['entries'][0]
        self.assertEqual((entry['task_id'], entry['body'], entry['done']), (self.task.id, 'Đã lắp xong tủ', True))
        res = self.client.get('/api/staff-tasks/project-log/', {
            'project_id': self.project.id, 'work_date': self.today.isoformat(),
        })
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['entries'][0]['people'][0]['name'], 'Thợ')

    def test_post_progress(self):
        res = self.client.post('/api/staff-tasks/project-log/', {
            'project_id': self.project.id, 'task_id': self.task.id,
            'work_date': self.today.isoformat(), 'progress': 55,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.task.refresh_from_db()
        self.assertEqual(self.task.progress_percent, 55)
        entry = res.data['entries'][0]
        self.assertEqual(entry['progress_now'], 55)
        self.assertTrue(res.data['can_progress'])
        self.assertTrue(entry['progress_editable'])
        self.assertEqual(entry['progress']['after'], 55)
        res = self.client.post('/api/staff-tasks/project-log/', {
            'project_id': self.project.id, 'task_id': self.task.id,
            'work_date': (self.today - timedelta(days=1)).isoformat(), 'progress': 60,
        }, format='json')
        self.assertEqual(res.status_code, 400)

    def test_photo_with_project_task_is_linked(self):
        import io

        from django.core.files.uploadedfile import SimpleUploadedFile
        from PIL import Image

        from app.models import ProjectTaskLogLink

        buf = io.BytesIO()
        Image.new('RGB', (40, 30), (200, 10, 10)).save(buf, format='JPEG')
        upload = SimpleUploadedFile('a.jpg', buf.getvalue(), content_type='image/jpeg')
        res = self.client.post('/api/staff-tasks/photos/', {
            'source_type': 'project', 'source_id': self.project.id, 'work_date': self.today.isoformat(),
            'phase': 'during', 'project_task_id': self.task.id, 'file': upload,
        }, format='multipart')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(ProjectTaskLogLink.objects.get(photo_id=res.data['id']).task_id, self.task.id)
        other = Project.objects.create(code='NW-O', name='Khác', status='in_progress')
        foreign = ProjectTask.objects.create(project=other, name='Khác')
        res = self.client.post('/api/staff-tasks/photos/', {
            'source_type': 'project', 'source_id': self.project.id, 'work_date': self.today.isoformat(),
            'phase': 'during', 'project_task_id': foreign.id,
            'file': SimpleUploadedFile('b.jpg', buf.getvalue(), content_type='image/jpeg'),
        }, format='multipart')
        self.assertEqual(res.status_code, 400)
