"""Tests for task assignment timestamp sync (Sprint 8)."""
from datetime import date

from django.test import TestCase
from django.utils import timezone

from app.models import Project, ProjectPhase, ProjectTask, ProjectTaskAssignment, User
from app.services.project_task_assignment_sync import sync_task_assignment_timestamps


class TaskAssignmentSyncTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='u1', email='u1@test.com', password='test', full_name='User 1',
        )
        self.project = Project.objects.create(code='TS01', name='Sync Test')
        self.phase = ProjectPhase.objects.create(project=self.project, name='P1', order=1)
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            name='Task',
            status='pending',
        )
        self.assignment = ProjectTaskAssignment.objects.create(
            task=self.task, user=self.user,
        )

    def test_in_progress_sets_started_at(self):
        self.task.status = 'in_progress'
        self.task.save()
        sync_task_assignment_timestamps(self.task)
        self.assignment.refresh_from_db()
        self.assertIsNotNone(self.assignment.started_at)

    def test_completed_sets_completed_at(self):
        self.task.status = 'completed'
        self.task.completed_date = date.today()
        self.task.save()
        sync_task_assignment_timestamps(self.task)
        self.assignment.refresh_from_db()
        self.assertIsNotNone(self.assignment.completed_at)
        self.assertEqual(self.assignment.status, 'completed')
