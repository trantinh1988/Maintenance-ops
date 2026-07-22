"""Tests for personnel contribution report (Sprint 8)."""
from datetime import date

from django.test import TestCase

from app.models import (
    Project,
    ProjectAssignment,
    ProjectItem,
    ProjectPhase,
    ProjectTask,
    ProjectTaskAssignment,
    ProjectTaskDailyStaffing,
    User,
)
from app.services.project_personnel_contribution import compute_personnel_contribution


class PersonnelContributionTests(TestCase):
    def setUp(self):
        self.manager = User.objects.create_user(
            username='pm1', email='pm1@test.com', password='test', full_name='PM One',
        )
        self.worker = User.objects.create_user(
            username='worker1', email='worker1@test.com', password='test', full_name='Worker One',
        )
        self.workspace_only = User.objects.create_user(
            username='ws1', email='ws1@test.com', password='test', full_name='Workspace Only',
        )
        self.project = Project.objects.create(
            code='PC01',
            name='Personnel Test',
            start_date=date(2026, 1, 1),
            planned_end_date=date(2026, 6, 30),
            project_manager=self.manager,
        )
        ProjectAssignment.objects.create(
            project=self.project,
            user=self.manager,
            role='manager',
            status='active',
        )
        ProjectAssignment.objects.create(
            project=self.project,
            user=self.worker,
            role='technician',
            status='active',
        )
        self.phase = ProjectPhase.objects.create(
            project=self.project, name='Giai đoạn 1', order=1,
        )
        self.item = ProjectItem.objects.create(
            phase=self.phase, name='Hạng mục A', order=1,
        )
        self.task = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='Task chung',
            duration_days=11,
            weight=50,
            progress_percent=100,
            start_date=date(2026, 1, 5),
            due_date=date(2026, 1, 15),
            completed_date=date(2026, 1, 14),
            status='completed',
        )
        ProjectTaskAssignment.objects.create(task=self.task, user=self.worker)
        ProjectTaskAssignment.objects.create(task=self.task, user=self.workspace_only)

    def test_includes_registered_and_workspace_only(self):
        data = compute_personnel_contribution(self.project.id)
        self.assertEqual(data['summary']['total_personnel'], 3)
        self.assertEqual(data['summary']['workspace_only_count'], 1)
        user_ids = {p['user_id'] for p in data['personnel']}
        self.assertIn(self.workspace_only.id, user_ids)
        self.assertIn(self.manager.id, user_ids)

    def test_effort_split_among_assignees(self):
        data = compute_personnel_contribution(self.project.id)
        worker = next(p for p in data['personnel'] if p['user_id'] == self.worker.id)
        self.assertEqual(worker['tasks_count'], 1)
        # 11 ngày KH / 2 người → 6 + 5
        self.assertEqual(worker['planned_days'], 6)
        # 10 ngày TH (05/01→14/01) / 2 người → 5 + 5
        self.assertEqual(worker['actual_days'], 5)
        self.assertEqual(worker['tasks_completed'], 1)

    def test_phase_and_item_breakdown(self):
        data = compute_personnel_contribution(self.project.id)
        worker = next(p for p in data['personnel'] if p['user_id'] == self.worker.id)
        self.assertEqual(len(worker['phases']), 1)
        self.assertEqual(worker['phases'][0]['phase_name'], 'Giai đoạn 1')
        self.assertEqual(len(worker['items']), 1)
        self.assertEqual(worker['items'][0]['item_name'], 'Hạng mục A')
        task_row = worker['tasks'][0]
        self.assertEqual(task_row['task_name'], 'Task chung')
        self.assertEqual(task_row['phase_name'], 'Giai đoạn 1')
        self.assertEqual(task_row['item_name'], 'Hạng mục A')

    def test_workspace_only_flag(self):
        data = compute_personnel_contribution(self.project.id)
        ws = next(p for p in data['personnel'] if p['user_id'] == self.workspace_only.id)
        self.assertTrue(ws['workspace_only'])
        self.assertEqual(ws['role_source'], 'workspace_only')

    def test_weighted_contribution_scaled_to_100(self):
        self.project.overall_progress = 100
        self.project.save(update_fields=['overall_progress'])
        data = compute_personnel_contribution(self.project.id)
        worker = next(p for p in data['personnel'] if p['user_id'] == self.worker.id)
        ws = next(p for p in data['personnel'] if p['user_id'] == self.workspace_only.id)
        # Ngày HT = 05/01→14/01 = 10; không có staffing → dùng khoảng tham gia = 10 → 100%
        self.assertEqual(worker['weighted_contribution'], 100)
        self.assertEqual(ws['weighted_contribution'], 100)
        self.assertIsInstance(worker['weighted_contribution'], int)
        manager = next(p for p in data['personnel'] if p['user_id'] == self.manager.id)
        self.assertEqual(manager['weighted_contribution'], 0)
        self.assertEqual(data['summary']['total_tasks_assigned'], 1)
        self.assertEqual(data['summary']['total_actual_days'], 10)

    def test_weighted_contribution_scaled_by_overall_progress(self):
        """% tham gia theo ngày tham gia / Ngày HT — không phụ thuộc overall_progress."""
        self.project.overall_progress = 80
        self.project.save(update_fields=['overall_progress'])
        data = compute_personnel_contribution(self.project.id)
        worker = next(p for p in data['personnel'] if p['user_id'] == self.worker.id)
        ws = next(p for p in data['personnel'] if p['user_id'] == self.workspace_only.id)
        self.assertEqual(worker['weighted_contribution'], 100)
        self.assertEqual(ws['weighted_contribution'], 100)

    def test_planned_days_prefers_dates_over_stale_duration_cache(self):
        """Khớp cột Số ngày Workspace — tính từ ngày, không dùng duration_days cache cũ."""
        self.task.duration_days = 5
        self.task.save(update_fields=['duration_days'])
        data = compute_personnel_contribution(self.project.id)
        worker = next(p for p in data['personnel'] if p['user_id'] == self.worker.id)
        # 05/01→15/01 = 11 ngày / 2 người → 6 + 5
        self.assertEqual(worker['planned_days'], 6)
        task_row = worker['tasks'][0]
        self.assertEqual(task_row['planned_days'], 6)

    def test_summary_uses_project_calendar_days_not_person_sum(self):
        """Ngày HT dự án = khoảng bắt đầu sớm nhất → kết thúc muộn nhất (không cộng từng CV)."""
        self.project.start_date = date(2026, 6, 29)
        self.project.planned_end_date = date(2026, 6, 30)
        self.project.save(update_fields=['start_date', 'planned_end_date'])
        # Loại CV setUp (01/2026) để span chỉ tính 2 CV tháng 6
        ProjectTaskAssignment.objects.filter(task=self.task).delete()
        self.task.delete()

        task_a = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='CV A',
            duration_days=2,
            start_date=date(2026, 6, 29),
            due_date=date(2026, 6, 29),
            completed_date=date(2026, 6, 29),
            status='completed',
            progress_percent=100,
        )
        task_b = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='CV B',
            duration_days=2,
            start_date=date(2026, 6, 30),
            due_date=date(2026, 6, 30),
            status='in_progress',
            progress_percent=50,
        )
        ProjectTaskAssignment.objects.create(task=task_a, user=self.manager)
        ProjectTaskAssignment.objects.create(task=task_b, user=self.workspace_only)

        data = compute_personnel_contribution(self.project.id)
        summary = data['summary']
        # Dòng dự án Workspace: 29/06→30/06 = 2 ngày
        self.assertEqual(summary['total_planned_days'], 2)
        # Span CV: sớm nhất 29/06 → muộn nhất 30/06 = 2 ngày (không cộng 1+1)
        self.assertEqual(summary['total_actual_days'], 2)
        # Mỗi CV 1 ngày → tổng ngày KH theo NS = Ngày KH dự án (không nhân đôi)
        person_planned_sum = sum(p['planned_days'] for p in data['personnel'])
        self.assertEqual(person_planned_sum, summary['total_planned_days'])

    def test_participation_dates_from_workspace_not_stale_team_dates(self):
        """Tham gia từ/đến lấy từ ngày CV Workspace — không bị ghi đè bởi ngày team cũ."""
        pa = ProjectAssignment.objects.get(project=self.project, user=self.manager)
        pa.participation_from = date(2026, 6, 30)
        pa.participation_to = date(2026, 6, 30)
        pa.save(update_fields=['participation_from', 'participation_to'])

        task_early = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='CV sớm',
            start_date=date(2026, 6, 29),
            due_date=date(2026, 6, 29),
            status='completed',
            progress_percent=100,
        )
        task_late = ProjectTask.objects.create(
            project=self.project,
            phase=self.phase,
            item=self.item,
            name='CV muộn',
            start_date=date(2026, 6, 30),
            due_date=date(2026, 6, 30),
            status='in_progress',
            progress_percent=50,
        )
        ProjectTaskAssignment.objects.create(task=task_early, user=self.manager)
        ProjectTaskAssignment.objects.create(task=task_late, user=self.manager)

        data = compute_personnel_contribution(self.project.id)
        manager = next(p for p in data['personnel'] if p['user_id'] == self.manager.id)

        self.assertEqual(manager['participation_from'], '2026-06-29')
        self.assertEqual(manager['participation_to'], '2026-06-30')

    def test_daily_staffing_overrides_equal_split(self):
        """Ngày công KH lấy từ lịch phân công theo ngày — không chia đều."""
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.worker, work_date=date(2026, 1, 5),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.worker, work_date=date(2026, 1, 6),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.worker, work_date=date(2026, 1, 7),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.workspace_only, work_date=date(2026, 1, 5),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.workspace_only, work_date=date(2026, 1, 6),
        )

        data = compute_personnel_contribution(self.project.id)
        worker = next(p for p in data['personnel'] if p['user_id'] == self.worker.id)
        ws = next(p for p in data['personnel'] if p['user_id'] == self.workspace_only.id)

        self.assertEqual(worker['planned_days'], 3)
        self.assertEqual(ws['planned_days'], 2)
        task_row = worker['tasks'][0]
        self.assertEqual(task_row['staffing_source'], 'daily')
        self.assertEqual(len(task_row['work_dates']), 3)
        self.assertEqual(data['summary']['total_person_days'], 5)
        self.assertEqual(data['summary']['tasks_with_daily_staffing'], 1)

    def test_participation_percent_uses_person_days_over_project_span(self):
        """% Tham Gia = Ngày công / Ngày HT dự án."""
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.worker, work_date=date(2026, 1, 5),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.worker, work_date=date(2026, 1, 6),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.task, user=self.workspace_only, work_date=date(2026, 1, 5),
        )

        data = compute_personnel_contribution(self.project.id)
        # Ngày HT = 05/01→14/01 = 10
        self.assertEqual(data['summary']['total_actual_days'], 10)
        worker = next(p for p in data['personnel'] if p['user_id'] == self.worker.id)
        ws = next(p for p in data['personnel'] if p['user_id'] == self.workspace_only.id)
        self.assertEqual(worker['person_days'], 2)
        self.assertEqual(ws['person_days'], 1)
        self.assertEqual(worker['weighted_contribution'], 20)  # 2/10
        self.assertEqual(ws['weighted_contribution'], 10)  # 1/10
