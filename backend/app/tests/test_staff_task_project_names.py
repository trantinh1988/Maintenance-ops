"""Thẻ việc Dự án ở Bảng công việc: dòng dưới công trình = tên Công việc (staff_task_service.project_task_names_for_tasks)."""
from datetime import timedelta
from types import SimpleNamespace

from django.test import TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import Building, Organization, Project, ProjectPhase, ProjectTask, ProjectTaskDailyStaffing, StaffTask, User
from app.services.staff_task_service import project_task_names_for_tasks


class ProjectTaskNamesTests(TestCase):
    def setUp(self):
        self.today = timezone.localdate()
        org = Organization.objects.create(name='Org PTN', code='ORG-PTN')
        building = Building.objects.create(name='CT PTN', code='CT-PTN', organization=org)
        self.a = User.objects.create_user(
            username='ptn_a', email='ptn_a@test.com', password='x', full_name='KT A',
            role=UserRole.TECHNICIAN, employee_code='PTN1',
        )
        self.b = User.objects.create_user(
            username='ptn_b', email='ptn_b@test.com', password='x', full_name='KT B',
            role=UserRole.TECHNICIAN, employee_code='PTN2',
        )
        self.project = Project.objects.create(code='PTN-1', name='Dự án PTN', building=building, status='in_progress')
        phase = ProjectPhase.objects.create(project=self.project, name='GĐ', order=1)
        due = self.today + timedelta(days=10)
        mk = lambda name: ProjectTask.objects.create(project=self.project, phase=phase, name=name, start_date=self.today - timedelta(days=5), due_date=due)
        self.cam, self.cable, self.old = mk('Lắp camera'), mk('Kéo cáp'), mk('Khảo sát')
        ProjectTaskDailyStaffing.objects.create(task=self.old, user=self.a, work_date=self.today - timedelta(days=3))
        ProjectTaskDailyStaffing.objects.create(task=self.cam, user=self.a, work_date=self.today + timedelta(days=1))
        ProjectTaskDailyStaffing.objects.create(task=self.cable, user=self.b, work_date=self.today + timedelta(days=1))
        self.tasks = [SimpleNamespace(source_type=StaffTask.SOURCE_PROJECT, source_id=self.project.id)]

    def test_nearest_upcoming_day_for_lead_and_executor(self):
        names = project_task_names_for_tasks(self.tasks, viewer_ids={self.a.id}, today=self.today)
        self.assertEqual(names[('project', self.project.id, 'lead')], ['Lắp camera', 'Kéo cáp'])
        self.assertEqual(names[('project', self.project.id, 'executor')], ['Lắp camera'])

    def test_falls_back_to_latest_past_day(self):
        ProjectTaskDailyStaffing.objects.filter(work_date__gt=self.today).delete()
        names = project_task_names_for_tasks(self.tasks, today=self.today)
        self.assertEqual(names[('project', self.project.id, 'lead')], ['Khảo sát'])
