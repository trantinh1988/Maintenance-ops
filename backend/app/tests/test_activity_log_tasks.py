"""Activity log phải ghi từng task, có mô tả, và không nhân bản khi không đổi."""
from datetime import timedelta
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone

from app.models import (
    ActivityLog,
    Building,
    ConstructionWork,
    Organization,
    PersonnelTask,
    Project,
    ProjectTask,
    SystemType,
)


class TaskActivityLogTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org Log {suffix}', code=f'ORG-LOG-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name='Co.opmart Hóc Môn',
            code=f'BLD-LOG-{suffix}',
            building_type='building',
        )
        self.camera = SystemType.objects.create(code=f'CAM-{suffix}', name='Camera')
        self.pccc = SystemType.objects.create(code=f'PCCC-{suffix}', name='PCCC')
        self.project = Project.objects.create(code=f'DH-{suffix}', name='Coopmart Thủ Thừa')

    def _logs(self, **filters):
        return list(ActivityLog.objects.filter(**filters).order_by('id'))

    def test_project_rollup_save_does_not_log_duplicate_project_update(self):
        before = ActivityLog.objects.filter(module='projects', action='update', object_id=str(self.project.pk)).count()
        self.project.overall_progress = 40
        self.project.planned_progress = 30
        self.project.save(update_fields=['overall_progress', 'planned_progress', 'updated_at'])
        after = ActivityLog.objects.filter(module='projects', action='update', object_id=str(self.project.pk)).count()
        self.assertEqual(after, before)

    def test_project_task_log_includes_description_and_skips_unchanged_save(self):
        task = ProjectTask.objects.create(
            project=self.project,
            name='Thi công dây ống hệ thống camera',
            description='Kéo dây camera tầng 1 và tầng 2',
            status='pending',
            progress_percent=0,
        )
        created = [
            row for row in self._logs(module='projects', action='create')
            if row.object_name == task.name
        ]
        self.assertEqual(len(created), 1)
        self.assertIn('Kéo dây camera tầng 1 và tầng 2', created[0].description)
        self.assertIn('Thi công dây ống hệ thống camera', created[0].description)
        self.assertEqual(created[0].object_name, 'Thi công dây ống hệ thống camera')

        task.description = 'Kéo dây camera tầng 1, 2 và 3'
        task.status = 'in_progress'
        task.progress_percent = 10
        task.save()

        updates = [
            row for row in self._logs(module='projects', action='update')
            if row.object_name == task.name
        ]
        self.assertEqual(len(updates), 1)
        text = updates[0].description
        self.assertIn('Kéo dây camera tầng 1, 2 và 3', text)
        self.assertIn('Thi công dây ống hệ thống camera', text)
        self.assertIn('Đang thực hiện', text)
        self.assertNotIn('\n', text)

        task.save()
        updates_again = [
            row for row in self._logs(module='projects', action='update')
            if row.object_name == task.name
        ]
        self.assertEqual(len(updates_again), 1)

    def test_personnel_tasks_same_building_are_not_logged_as_duplicates(self):
        when = timezone.now()
        camera_task = PersonnelTask.objects.create(
            building=self.building,
            system_type=self.camera,
            work_type='maintenance',
            so_thu_tu_dot=2,
            description='Bảo trì camera đợt 2',
            status='in_progress',
            execution_date=when,
            end_date=when + timedelta(days=2),
        )
        pccc_task = PersonnelTask.objects.create(
            building=self.building,
            system_type=self.pccc,
            work_type='maintenance',
            so_thu_tu_dot=3,
            description='Bảo trì PCCC đợt 3',
            status='in_progress',
            execution_date=when,
            end_date=when + timedelta(days=2),
        )

        camera_task.status = 'completed'
        camera_task.save()
        pccc_task.status = 'completed'
        pccc_task.save()

        camera_logs = self._logs(module='assignments', action='update', object_id=str(camera_task.pk))
        pccc_logs = self._logs(module='assignments', action='update', object_id=str(pccc_task.pk))
        self.assertEqual(len(camera_logs), 1)
        self.assertEqual(len(pccc_logs), 1)
        self.assertIn('Camera', camera_logs[0].object_name)
        self.assertIn('Đợt 2', camera_logs[0].object_name)
        self.assertIn('Bảo trì camera đợt 2', camera_logs[0].description)
        self.assertIn('PCCC', pccc_logs[0].object_name)
        self.assertIn('Đợt 3', pccc_logs[0].object_name)
        self.assertIn('Bảo trì PCCC đợt 3', pccc_logs[0].description)
        self.assertNotEqual(camera_logs[0].description, pccc_logs[0].description)

        camera_task.save()
        self.assertEqual(
            ActivityLog.objects.filter(module='assignments', action='update', object_id=str(camera_task.pk)).count(),
            1,
        )

    def test_same_task_update_is_not_duplicated(self):
        task = ProjectTask.objects.create(
            project=self.project,
            name='Khoan giếng',
            description='Khoan giếng kỹ thuật',
            status='pending',
        )
        task.status = 'in_progress'
        task.progress_percent = 20
        task.save()
        task.progress_percent = 40
        task.save()
        updates = ActivityLog.objects.filter(
            module='projects', action='update', object_id=str(task.pk),
        )
        self.assertEqual(updates.count(), 1)
        self.assertIn('Khoan giếng kỹ thuật', updates.first().description)

    def test_construction_work_is_logged_once(self):
        work = ConstructionWork.objects.create(
            name='Lắp camera sảnh',
            building_name='BV Từ Dũ',
            system='Camera',
            status='in_progress',
            description='Lắp 4 mắt camera sảnh chính',
        )
        created = ActivityLog.objects.filter(module='construction', action='create', object_id=str(work.pk))
        self.assertEqual(created.count(), 1)
        text = created.first().description
        self.assertIn('Lắp camera sảnh', text)
        self.assertIn('BV Từ Dũ', text)
        self.assertIn('Lắp 4 mắt camera sảnh chính', text)
        self.assertEqual(created.first().module_display, 'Hạng mục nhỏ')

        work.status = 'completed'
        work.save()
        work.save()
        updates = ActivityLog.objects.filter(module='construction', action='update', object_id=str(work.pk))
        self.assertEqual(updates.count(), 1)
        self.assertIn('Hoàn thành hạng mục nhỏ', updates.first().description)
