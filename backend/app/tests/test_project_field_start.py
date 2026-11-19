"""Công việc dự án 0% có ảnh / «Đã làm hôm nay» vào ngày có lịch = Đang thực hiện (services/project_field_start.py),
và giờ của việc Dự án theo ca trên lưới (services/project_day_display.shift_label)."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import (
    Building, Organization, Project, ProjectPhase, ProjectTask, ProjectTaskDailyStaffing, User, WorkDailyNote,
)
from app.services.project_day_display import shift_label
from app.services.project_field_start import field_started_task_ids, mark_field_started
from app.services.project_rollup import recalculate_project


class ProjectFieldStartTests(TestCase):
    def setUp(self):
        self.today = timezone.localdate()
        org = Organization.objects.create(name='Org PFS', code='ORG-PFS')
        building = Building.objects.create(name='CT PFS', code='CT-PFS', organization=org)
        self.worker = User.objects.create_user(
            username='pfs_tech', email='pfs_tech@test.com', password='x', full_name='KT PFS',
            role=UserRole.TECHNICIAN, employee_code='PFS1', department='Kỹ thuật',
        )
        self.project = Project.objects.create(code='PFS-1', name='Dự án PFS', building=building, status='in_progress')
        phase = ProjectPhase.objects.create(project=self.project, name='GĐ', order=1)
        due = self.today + timedelta(days=5)
        self.parent = ProjectTask.objects.create(
            project=self.project, phase=phase, name='Cha', start_date=self.today, due_date=due,
        )
        self.task = ProjectTask.objects.create(
            project=self.project, phase=phase, parent_task=self.parent, name='Lắp camera',
            start_date=self.today, due_date=due,
        )
        self.other = ProjectTask.objects.create(
            project=self.project, phase=phase, name='Chưa có lịch', start_date=self.today, due_date=due,
        )
        ProjectTaskDailyStaffing.objects.create(task=self.task, user=self.worker, work_date=self.today)

    def _day_done(self):
        with self.captureOnCommitCallbacks(execute=True):
            WorkDailyNote.objects.create(
                source_type='project', source_id=self.project.id, work_date=self.today, done_at=timezone.now(),
            )

    def test_no_field_sign_stays_pending(self):
        recalculate_project(self.project.id)
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, 'pending')
        self.assertEqual(field_started_task_ids(self.project.id, [self.task.id], self.today), set())

    def test_day_done_marks_staffed_task_and_parent(self):
        self._day_done()
        for t in (self.task, self.parent, self.other):
            t.refresh_from_db()
        self.assertEqual(self.task.status, 'in_progress')
        self.assertEqual(self.task.progress_percent, 0)
        self.assertEqual(self.parent.status, 'in_progress')
        self.assertEqual(self.other.status, 'pending')

    def test_rollup_keeps_in_progress(self):
        self._day_done()
        recalculate_project(self.project.id)
        self.task.refresh_from_db()
        self.parent.refresh_from_db()
        self.assertEqual(self.task.status, 'in_progress')
        self.assertEqual(self.parent.status, 'in_progress')

    def test_note_without_done_does_nothing(self):
        WorkDailyNote.objects.create(source_type='project', source_id=self.project.id, work_date=self.today, body='x')
        self.assertEqual(mark_field_started(self.project.id, self.today), 0)

    def test_shift_label_uses_ot_settings_hours(self):
        from datetime import date

        from app.services import ot_policy

        ot_policy.clear_cache()
        thu, sat = date(2026, 11, 19), date(2026, 11, 21)
        # Mặc định Cài đặt OT: T2–T6 08:00–11:30 · 13:00–17:00, T7 08:00–11:30 · 13:00–16:00
        self.assertEqual(shift_label(['am', 'am'], thu), '08:00–11:30')
        self.assertEqual(shift_label(['pm'], thu), '13:00–17:00')
        self.assertEqual(shift_label(['am', 'pm'], thu), '08:00–17:00')
        self.assertEqual(shift_label([], sat), '08:00–16:00')
        self.assertEqual(shift_label(['pm'], sat), '13:00–16:00')
