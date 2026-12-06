"""Dự án: tab Tổng quan, tab Nhân sự (một nguồn số liệu) và Phụ trách dự án = hồ sơ nhân viên."""
from datetime import date, timedelta
from unittest import mock

from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Project,
    ProjectAssignment,
    ProjectPhase,
    ProjectTask,
    ProjectTaskAssignment,
    ProjectTaskDailyStaffing,
    User,
    WorkDailyNote,
)
from app.services.project_access import can_edit_project, can_view_project, filter_projects_queryset_for_user
from app.services.project_overview import _phase_verdict, build_project_overview, task_state
from app.services.project_team import build_project_team


def _profile(code, name, **extra):
    return User.objects.create_user(
        username=f'nv_{code}', email=f'{code}@t.vn', password=None, full_name=name,
        role=UserRole.TECHNICIAN, employee_code=code, department='Kỹ thuật', **extra,
    )


class _Base(TestCase):
    def setUp(self):
        self.today = date(2026, 11, 12)
        self.admin = User.objects.create_user(
            username='po_admin', email='po_admin@t.vn', password='x', full_name='Admin', role=UserRole.ADMIN,
        )
        self.lead_profile = _profile('PO1', 'Trần Phụ Trách')
        self.lead_account = User.objects.create_user(
            username='po_pm', email='po_pm@t.vn', password='x', full_name='Trần Phụ Trách',
            role=UserRole.PROJECT_MANAGER, staff_profile=self.lead_profile,
        )
        self.worker = _profile('PO2', 'Lê Thợ')
        self.helper = _profile('PO3', 'Phạm Phụ')
        self.project = Project.objects.create(
            code='PO-1', name='Dự án A', status='in_progress', project_manager=self.lead_account,
            start_date=self.today - timedelta(days=9), planned_end_date=self.today + timedelta(days=10),
            overall_progress=20, planned_progress=50,
        )
        self.phase = ProjectPhase.objects.create(project=self.project, name='Thi công', order=1)
        t = self.today
        self.parent = ProjectTask.objects.create(project=self.project, phase=self.phase, name='Nhóm')
        self.done = ProjectTask.objects.create(
            project=self.project, phase=self.phase, parent_task=self.parent, name='Đi dây',
            status='completed', progress_percent=100, start_date=t - timedelta(days=9), due_date=t - timedelta(days=5),
        )
        self.late = ProjectTask.objects.create(
            project=self.project, phase=self.phase, parent_task=self.parent, name='Lắp camera',
            status='in_progress', progress_percent=40, start_date=t - timedelta(days=4), due_date=t - timedelta(days=1),
        )
        self.soon = ProjectTask.objects.create(
            project=self.project, phase=self.phase, name='Cấu hình', status='pending',
            start_date=t - timedelta(days=1), due_date=t + timedelta(days=3),
        )
        self.loose = ProjectTask.objects.create(project=self.project, phase=self.phase, name='Bàn giao')


class LeadNormalizationTests(_Base):
    def test_account_saved_as_linked_profile_and_scope_still_works(self):
        self.project.refresh_from_db()
        self.assertEqual(self.project.project_manager_id, self.lead_profile.id)
        visible = filter_projects_queryset_for_user(Project.objects.all(), self.lead_account)
        self.assertEqual(list(visible.values_list('id', flat=True)), [self.project.id])
        self.assertTrue(can_view_project(self.lead_account, self.project))
        self.assertTrue(can_edit_project(self.lead_account, self.project))

    def test_pm_role_creating_project_keeps_access(self):
        client = APIClient()
        client.force_authenticate(user=self.lead_account)
        with mock.patch('app.permissions.user_has_module_action', return_value=True):
            res = client.post('/api/projects/', {'code': 'PO-NEW', 'name': 'Mới', 'status': 'planning'}, format='json')
        self.assertIn(res.status_code, (200, 201), res.data)
        created = Project.objects.get(code='PO-NEW')
        self.assertEqual(created.project_manager_id, self.lead_profile.id)
        self.assertTrue(can_edit_project(self.lead_account, created))

    def test_pm_actor_uses_linked_account(self):
        from app.services.telegram_project_actions import pm_actor
        with mock.patch('app.permissions.user_has_module_action', return_value=True):
            self.assertEqual(pm_actor(self.lead_profile, self.project), self.lead_account)
            self.assertIsNone(pm_actor(self.worker, self.project))


class OverviewTests(_Base):
    def setUp(self):
        super().setUp()
        t = self.today
        rows = [
            (self.late, self.worker, t - timedelta(days=2), 'full'),
            (self.late, self.worker, t, 'am'),
            (self.soon, self.worker, t, 'pm'),          # cùng ngày → tối đa 1 công
            (self.late, self.helper, t - timedelta(days=1), 'full'),
            (self.soon, self.helper, t + timedelta(days=2), 'full'),
        ]
        for task, user, day, shift in rows:
            ProjectTaskDailyStaffing.objects.create(task=task, user=user, work_date=day, shift=shift)

    def test_states_are_exclusive_over_leaf_tasks(self):
        data = build_project_overview(self.project, today=self.today)
        states = {s['key']: s['count'] for s in data['tasks']['states']}
        self.assertEqual(data['tasks']['total'], 4)  # việc cha «Nhóm» không đếm
        self.assertEqual(sum(states.values()), 4)
        self.assertEqual(states, {'done': 1, 'overdue': 1, 'on_hold': 0, 'in_progress': 0, 'not_started': 2})
        self.assertEqual(data['tasks']['done_percent'], 25)

    def test_attention_groups(self):
        data = build_project_overview(self.project, today=self.today)
        names = {k: [r['name'] for r in v] for k, v in data['attention'].items()}
        self.assertEqual(names['overdue'], ['Lắp camera'])
        self.assertEqual(names['due_soon'], ['Cấu hình'])
        self.assertEqual(names['late_start'], ['Cấu hình'])
        self.assertEqual(names['unassigned'], ['Bàn giao'])
        self.assertEqual(names['no_dates'], ['Bàn giao'])
        self.assertEqual(data['attention_counts']['overdue'], 1)

    def test_health_verdict_and_forecast(self):
        h = build_project_overview(self.project, today=self.today)['health']
        self.assertEqual(h['verdict']['key'], 'behind')
        self.assertEqual(h['variance'], -30)
        self.assertEqual(h['total_days'], 20)
        self.assertEqual(h['elapsed_days'], 10)
        self.assertEqual(h['time_percent'], 50)
        self.assertEqual(h['days_left'], 10)
        # 20% sau 10 ngày = 2%/ngày → còn 40 ngày
        self.assertEqual(h['forecast_end'], self.today + timedelta(days=40))
        self.assertEqual(h['forecast_delay_days'], 30)

    def test_labor_person_days(self):
        lab = build_project_overview(self.project, today=self.today)['labor']
        # worker: 1 (t-2) + 1 (t: 0.5 + 0.5) ; helper: 1 (t-1) đã làm, 1 sắp tới
        self.assertEqual(lab['done_days'], 3)
        self.assertEqual(lab['upcoming_days'], 1)
        self.assertEqual(lab['today_count'], 1)
        self.assertEqual(lab['today_names'], ['Lê Thợ'])
        self.assertEqual(lab['people'], 2)

    def test_activity_lists_staff_updates(self):
        WorkDailyNote.objects.create(
            source_type='project', source_id=self.project.id, work_date=self.today,
            body='Thiếu vật tư ống', updated_by=self.worker,
        )
        data = build_project_overview(self.project)
        kinds = [(e['kind'], e['user_name']) for e in data['activity']]
        self.assertIn(('note', 'Lê Thợ'), kinds)
        self.assertEqual(data['updates']['last_by'], 'Lê Thợ')

    def test_api_scoped(self):
        client = APIClient()
        other_pm = User.objects.create_user(
            username='po_pm2', email='po_pm2@t.vn', password='x', full_name='Khác', role=UserRole.PROJECT_MANAGER,
        )
        client.force_authenticate(user=other_pm)
        self.assertEqual(client.get(f'/api/projects/{self.project.id}/overview/').status_code, 404)
        client.force_authenticate(user=self.admin)
        res = client.get(f'/api/projects/{self.project.id}/overview/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['lead']['name'], 'Trần Phụ Trách')


class TeamTests(_Base):
    def setUp(self):
        super().setUp()
        t = self.today
        ProjectAssignment.objects.create(project=self.project, user=self.worker, role='supervisor')
        for day, shift in ((t - timedelta(days=2), 'full'), (t - timedelta(days=1), 'am'), (t + timedelta(days=3), 'full')):
            ProjectTaskDailyStaffing.objects.create(task=self.late, user=self.worker, work_date=day, shift=shift)
        ProjectTaskDailyStaffing.objects.create(task=self.late, user=self.helper, work_date=t, shift='full')
        ProjectTaskAssignment.objects.create(task=self.soon, user=self.helper)
        # Phụ trách có thêm dòng nhóm bằng tài khoản → gộp vào hồ sơ, không thành 2 người
        ProjectAssignment.objects.create(project=self.project, user=self.lead_account, role='manager')

    def test_people_roles_and_days(self):
        data = build_project_team(self.project, today=self.today)
        people = {p['name']: p for p in data['people']}
        self.assertEqual([p['name'] for p in data['people']][0], 'Trần Phụ Trách')
        self.assertEqual(len(data['people']), 3)
        lead = people['Trần Phụ Trách']
        self.assertTrue(lead['is_lead'])
        self.assertEqual(lead['role_label'], 'Phụ trách dự án')

        w = people['Lê Thợ']
        self.assertEqual(w['role_label'], 'Giám sát')
        self.assertEqual(w['done_days'], 1.5)
        self.assertEqual(w['upcoming_days'], 1)
        self.assertEqual(w['next_work_date'], self.today + timedelta(days=3))
        self.assertEqual(w['tasks_overdue'], 1)

        h = people['Phạm Phụ']
        self.assertTrue(h['not_in_team'])
        self.assertTrue(h['today'])
        self.assertEqual(h['done_days'], 1)
        self.assertEqual({t['name'] for t in h['tasks']}, {'Lắp camera', 'Cấu hình'})

        self.assertEqual(data['summary']['done_days'], 2.5)
        self.assertEqual(data['summary']['not_in_team'], 1)
        self.assertEqual(w['share_percent'] + h['share_percent'], 100)

    def test_shares_sum_to_100(self):
        from app.services.project_team import _shares
        self.assertEqual(sum(_shares({1: 1, 2: 1, 3: 1}).values()), 100)
        self.assertEqual(_shares({1: 0, 2: 0}), {1: 0, 2: 0})

    def test_task_days_split_when_two_tasks_same_day(self):
        day = self.today - timedelta(days=5)
        ProjectTaskDailyStaffing.objects.create(task=self.late, user=self.helper, work_date=day, shift='full')
        ProjectTaskDailyStaffing.objects.create(task=self.soon, user=self.helper, work_date=day, shift='full')
        data = build_project_team(self.project, today=self.today)
        h = next(p for p in data['people'] if p['name'] == 'Phạm Phụ')
        self.assertEqual(h['done_days'], 2)
        self.assertEqual(sum(t['done_days'] for t in h['tasks']), 2)

    def test_state_helper(self):
        self.assertEqual(task_state({'status': 'pending', 'progress_percent': 100}, self.today), 'done')
        self.assertEqual(task_state({'status': 'on_hold', 'due_date': self.today}, self.today), 'on_hold')
        self.assertEqual(task_state({'status': 'pending', 'progress_percent': 10}, self.today), 'in_progress')


class TaskUpdatesTests(_Base):
    """Bảng tiến độ: lần cập nhật gần nhất theo từng công việc."""

    def test_notes_photos_and_edits_attach_to_tasks(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        from django.utils import timezone
        from app.middleware.current_user import set_current_user
        from app.models import WorkPhoto
        from app.services.project_overview import task_updates

        today = timezone.localdate()
        WorkDailyNote.objects.create(
            source_type='project', source_id=self.project.id, work_date=today,
            body='07:10 Lắp camera: thiếu 2 đầu nối\n07:30 Ghi chú chung không gắn việc', updated_by=self.worker,
        )
        WorkPhoto.objects.create(
            source_type='project', source_id=self.project.id, work_date=today,
            file=SimpleUploadedFile('a.jpg', b'x', content_type='image/jpeg'),
            caption='Cấu hình: xong tủ', uploaded_by=self.helper,
        )
        set_current_user(self.lead_account)
        try:
            self.loose.progress_percent = 30
            self.loose.save()
        finally:
            set_current_user(None)

        ups = task_updates(self.project)
        self.assertEqual(ups[self.late.id]['kind'], 'note')
        self.assertEqual(ups[self.late.id]['by'], 'Lê Thợ')
        self.assertEqual(ups[self.late.id]['text'], 'thiếu 2 đầu nối')
        self.assertEqual(ups[self.soon.id]['kind'], 'photo')
        self.assertEqual(ups[self.soon.id]['by'], 'Phạm Phụ')
        self.assertEqual(ups[self.loose.id]['by_id'], self.lead_account.id)
        self.assertNotIn(self.done.id, ups)

        data = build_project_overview(self.project)
        self.assertIn(str(self.late.id), data['task_updates'])


class ProjectListSignalsTests(_Base):
    """Danh sách Dự án: cột «Cần chú ý» + thẻ «Đã xong» + KPI «Có việc quá hạn»."""

    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)
        WorkDailyNote.objects.create(
            source_type='project', source_id=self.project.id, work_date=self.today,
            body='Đã kéo dây xong tầng 1', updated_by=self.worker,
        )
        self.closed = Project.objects.create(code='PO-2', name='Đã đóng', status='closed')

    def test_list_rows_carry_signals(self):
        from app.services.project_overview import project_list_signals
        sig = project_list_signals([self.project.id], today=self.today)[self.project.id]
        self.assertEqual(sig['overdue_tasks'], 1)  # «Lắp camera» quá hạn; việc cha không đếm
        self.assertEqual(sig['open_tasks'], 3)
        self.assertEqual(sig['last_update_by'], 'Lê Thợ')
        self.assertEqual(sig['recent_updates'], 1)

        res = self.client.get('/api/projects/')
        self.assertEqual(res.status_code, 200)
        rows = res.data.get('results', res.data)
        mine = next(r for r in rows if r['id'] == self.project.id)
        self.assertIn('signals', mine)
        self.assertEqual(mine['signals']['last_update_by'], 'Lê Thợ')

    def test_status_group_done(self):
        res = self.client.get('/api/projects/', {'status_group': 'done'})
        rows = res.data.get('results', res.data)
        self.assertEqual([r['code'] for r in rows], ['PO-2'])

    def test_kpi_overdue_tasks_projects(self):
        res = self.client.get('/api/projects/kpi-summary/')
        self.assertEqual(res.status_code, 200)
        self.assertIn('overdue_tasks_projects_count', res.data)

    def test_edit_without_status_keeps_status(self):
        res = self.client.patch(f'/api/projects/{self.project.id}/', {'name': 'Dự án A mới'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.project.refresh_from_db()
        self.assertEqual(self.project.status, 'in_progress')
        self.assertEqual(self.project.name, 'Dự án A mới')


class PlanIncompleteTests(_Base):
    """Lộ trình G2: kế hoạch chưa đủ thì không kết luận Chậm / Vượt theo % kế hoạch."""

    def _phases(self, n):
        return [ProjectPhase.objects.create(project=self.project, name=f'GĐ {i}', order=10 + i) for i in range(n)]

    def test_empty_phases_flag_plan_incomplete(self):
        self._phases(3)  # 4 giai đoạn, chỉ «Thi công» có việc
        data = build_project_overview(self.project, today=self.today)
        plan = data['health']['plan']
        self.assertTrue(plan['incomplete'])
        self.assertEqual(len(plan['empty_phases']), 3)
        self.assertEqual(data['health']['verdict']['key'], 'plan_incomplete')
        self.assertIn('3 giai đoạn chưa có công việc', data['health']['verdict']['label'])
        self.assertNotIn('Chậm', data['health']['verdict']['label'])
        self.assertEqual(data['attention_counts']['plan_incomplete'], 1)

    def test_full_plan_keeps_schedule_verdict(self):
        t = self.today
        for ph in self._phases(3):
            ProjectTask.objects.create(
                project=self.project, phase=ph, name=f'Việc {ph.name}', status='pending',
                start_date=t, due_date=t + timedelta(days=5),
            )
        data = build_project_overview(self.project, today=self.today)
        self.assertFalse(data['health']['plan']['incomplete'])
        self.assertEqual(data['health']['verdict']['key'], 'behind')
        self.assertEqual(data['attention_counts']['plan_incomplete'], 0)

    def test_low_coverage_flags_plan_incomplete(self):
        self.project.planned_end_date = self.today + timedelta(days=200)
        self.project.save(update_fields=['planned_end_date'])
        data = build_project_overview(self.project, today=self.today)
        plan = data['health']['plan']
        self.assertTrue(plan['incomplete'])
        self.assertLess(plan['coverage_percent'], 50)
        self.assertIn('phủ', data['health']['verdict']['label'])

    def test_list_signals_match_overview_plan(self):
        """Danh sách Dự án dùng cùng luật: không hiện «Chậm X%» khi kế hoạch chưa đủ (DH26/1014, 05/12/2026)."""
        from app.services.project_overview import project_list_signals
        self.project.planned_end_date = self.today + timedelta(days=200)
        self.project.save(update_fields=['planned_end_date'])
        sig = project_list_signals([self.project.id], today=self.today)[self.project.id]
        overview = build_project_overview(self.project, today=self.today)['health']['plan']
        self.assertTrue(sig['plan_incomplete'])
        self.assertEqual(sig['plan_incomplete'], overview['incomplete'])
        self.assertEqual(sig['plan_label'], overview['label'])


class PhaseVerdictTests(SimpleTestCase):
    """Chủ app chốt 2026-12-06: giai đoạn chưa làm không báo «Đúng tiến độ»."""

    today = date(2026, 12, 6)

    def _v(self, states, actual=0, planned=0, start=None, finish=None):
        tasks = [{}] * len(states)
        return _phase_verdict(tasks, states, actual, planned, start, finish, self.today)

    def test_not_started_phases(self):
        t = self.today
        self.assertEqual(self._v([])['key'], 'empty')
        self.assertEqual(self._v(['not_started'] * 4)['key'], 'unscheduled')
        v = self._v(['not_started'], start=t + timedelta(days=1), finish=t + timedelta(days=6))
        self.assertEqual((v['key'], v['label']), ('upcoming', 'Bắt đầu 07/12'))
        self.assertEqual(self._v(['not_started'], start=t, finish=t + timedelta(days=3))['key'], 'starting')
        v = self._v(['not_started'], start=t - timedelta(days=2), finish=t + timedelta(days=8))
        self.assertEqual((v['key'], v['label']), ('late_start', 'Trễ bắt đầu 2 ngày'))
        v = self._v(['not_started'], planned=30, start=t - timedelta(days=3), finish=t + timedelta(days=7))
        self.assertEqual((v['key'], v['label']), ('behind', 'Chậm 30%'))
        for v in (self._v(['not_started'] * 2), self._v(['not_started'], start=t + timedelta(days=1))):
            self.assertNotEqual(v['key'], 'on_track')

    def test_started_and_finished_phases(self):
        t = self.today
        self.assertEqual(self._v(['done', 'done'], actual=100)['key'], 'done')
        self.assertEqual(self._v(['in_progress'], actual=40, planned=42, start=t - timedelta(days=4),
                                 finish=t + timedelta(days=5))['key'], 'on_track')
        self.assertEqual(self._v(['in_progress'], actual=40, start=t - timedelta(days=9),
                                 finish=t - timedelta(days=1))['label'], 'Trễ 1 ngày')


class OverviewRedesignTests(_Base):
    """Tab Tổng quan làm lại 2026-12-06: Hôm nay + nhật ký gần đây, tỉ trọng giai đoạn, ước tính ngày xong."""

    def test_today_tasks_and_recent_log(self):
        from app.models import ProjectTaskLog

        data = build_project_overview(self.project, today=self.today)
        names = [r['name'] for r in data['today']['tasks']]
        self.assertIn('Cấu hình', names)
        self.assertNotIn('Đi dây', names)
        self.assertEqual(data['today']['logged'], 0)
        ProjectTaskLog.objects.create(
            project=self.project, task=self.soon, work_date=self.today, body='Đã đi ống', updated_by=self.admin,
        )
        data = build_project_overview(self.project, today=self.today)
        row = next(r for r in data['today']['tasks'] if r['name'] == 'Cấu hình')
        self.assertTrue(row['has_log'])
        self.assertEqual(data['today']['logged'], 1)
        day = data['recent_log']['days'][0]
        self.assertEqual(day['date'], self.today.isoformat())
        self.assertEqual(day['items'][0]['text'], 'Đã đi ống')

    def test_phase_share_and_early_forecast_hidden(self):
        data = build_project_overview(self.project, today=self.today)
        self.assertEqual(data['phases'][0]['share'], 100.0)
        self.project.start_date = self.today - timedelta(days=1)
        self.project.planned_end_date = self.today + timedelta(days=60)
        self.project.save(update_fields=['start_date', 'planned_end_date'])
        h = build_project_overview(self.project, today=self.today)['health']
        self.assertIsNone(h['forecast_end'])
        self.assertTrue(h['forecast_note'])
