"""Quản lý công trình: vòng đời dự án, lọc theo kỳ, bộ lọc ?due=, Tổng quan, khóa hạng mục hoàn thành."""
from datetime import date, datetime, time, timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import ConstructionWork, ConstructionWorkDailyStaffing, Project, ProjectTask, User


def _rows(data):
    return data.get('results', data) if isinstance(data, dict) else data


def _aware(d, hour=8):
    return timezone.make_aware(datetime.combine(d, time(hour, 0)))


class _Base(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.today = date.today()
        self.admin = User.objects.create_user(
            username='cm_admin', email='cm_admin@test.com', password='x',
            full_name='CM Admin', role=UserRole.ADMIN,
        )
        self.pm = User.objects.create_user(
            username='cm_pm', email='cm_pm@test.com', password='x',
            full_name='CM PM', role=UserRole.PROJECT_MANAGER,
        )
        self.client.force_authenticate(user=self.admin)


class ProjectLifecycleTests(_Base):
    def _project(self, **kw):
        defaults = dict(code='LC01', name='Lifecycle', status='planning')
        defaults.update(kw)
        return Project.objects.create(**defaults)

    def test_cannot_jump_from_planning_to_closed(self):
        p = self._project()
        res = self.client.patch(f'/api/projects/{p.id}/', {'status': 'closed'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('status', res.data)
        p.refresh_from_db()
        self.assertEqual(p.status, 'planning')

    def test_start_fills_start_date(self):
        p = self._project(start_date=None)
        res = self.client.patch(f'/api/projects/{p.id}/', {'status': 'in_progress'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        p.refresh_from_db()
        self.assertEqual(p.start_date, self.today)

    def test_accept_and_close_stamp_dates(self):
        p = self._project(status='pending_acceptance', start_date=self.today - timedelta(days=10))
        res = self.client.patch(f'/api/projects/{p.id}/', {'status': 'accepted'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        p.refresh_from_db()
        self.assertEqual(p.acceptance_date, self.today)
        self.assertEqual(p.accepted_by_id, self.admin.id)

        res = self.client.patch(f'/api/projects/{p.id}/', {'status': 'closed'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        p.refresh_from_db()
        self.assertEqual(p.closed_date, self.today)
        self.assertEqual(p.actual_end_date, self.today)

        # Mở lại dự án đã đóng: bỏ mốc đóng
        res = self.client.patch(f'/api/projects/{p.id}/', {'status': 'accepted'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        p.refresh_from_db()
        self.assertIsNone(p.closed_date)
        self.assertIsNone(p.actual_end_date)

    def test_create_only_initial_status(self):
        res = self.client.post('/api/projects/', {'code': 'LC02', 'name': 'X', 'status': 'closed'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        res = self.client.post('/api/projects/', {'code': 'LC03', 'name': 'Y'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data['status'], 'planning')

    def test_end_before_start_rejected(self):
        res = self.client.post('/api/projects/', {
            'code': 'LC04', 'name': 'Z',
            'start_date': '2026-05-10', 'planned_end_date': '2026-05-01',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('planned_end_date', res.data)

    def test_progress_not_writable(self):
        p = self._project(overall_progress=10)
        self.client.patch(f'/api/projects/{p.id}/', {'overall_progress': 90, 'name': 'Renamed'}, format='json')
        p.refresh_from_db()
        self.assertEqual(p.overall_progress, 10)
        self.assertEqual(p.name, 'Renamed')

    def test_pm_cannot_edit_accepted_project(self):
        p = self._project(status='accepted', project_manager=self.pm)
        self.client.force_authenticate(user=self.pm)
        res = self.client.patch(f'/api/projects/{p.id}/', {'name': 'Hack'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)


class PeriodFilterTests(_Base):
    def test_running_project_from_last_year_shows_this_year(self):
        y = self.today.year
        Project.objects.create(
            code='CARRY', name='Carry', status='in_progress',
            start_date=date(y - 1, 11, 1), planned_end_date=date(y - 1, 12, 20),
        )
        Project.objects.create(
            code='DONEOLD', name='Done old', status='closed',
            start_date=date(y - 1, 3, 1), planned_end_date=date(y - 1, 4, 1),
            actual_end_date=date(y - 1, 4, 1),
        )
        Project.objects.create(
            code='SPAN', name='Span', status='accepted',
            start_date=date(y - 1, 12, 1), planned_end_date=date(y, 1, 15),
            actual_end_date=date(y, 1, 20),
        )
        res = self.client.get('/api/projects/', {'year': y})
        codes = {r['code'] for r in _rows(res.data)}
        self.assertIn('CARRY', codes)
        self.assertIn('SPAN', codes)
        self.assertNotIn('DONEOLD', codes)

    def test_construction_in_progress_carries_over(self):
        y = self.today.year
        ConstructionWork.objects.create(
            name='CW-CARRY', building_name='B', status='in_progress',
            start_date=_aware(date(y - 1, 12, 1)), end_date=_aware(date(y - 1, 12, 5), 17),
        )
        ConstructionWork.objects.create(
            name='CW-OLD', building_name='B', status='completed',
            start_date=_aware(date(y - 1, 5, 1)), end_date=_aware(date(y - 1, 5, 3), 17),
        )
        res = self.client.get('/api/construction-works/', {'operating_year': y})
        rows = _rows(res.data)
        names = {r['name'] for r in rows}
        self.assertIn('CW-CARRY', names)
        self.assertNotIn('CW-OLD', names)


class DueFilterTests(_Base):
    def test_project_due_filters(self):
        Project.objects.create(
            code='OVD', name='Overdue', status='in_progress', overall_progress=40,
            start_date=self.today - timedelta(days=30), planned_end_date=self.today - timedelta(days=2),
        )
        Project.objects.create(
            code='RDY', name='Ready', status='in_progress', overall_progress=100,
            start_date=self.today - timedelta(days=30), planned_end_date=self.today + timedelta(days=2),
        )
        Project.objects.create(
            code='LATE', name='Late start', status='planning',
            start_date=self.today - timedelta(days=3),
        )

        def codes(due):
            res = self.client.get('/api/projects/', {'due': due})
            return {r['code'] for r in _rows(res.data)}

        self.assertEqual(codes('overdue'), {'OVD'})
        self.assertEqual(codes('ready_for_acceptance'), {'RDY'})
        self.assertEqual(codes('late_start'), {'LATE'})

    def test_project_list_overdue_days(self):
        Project.objects.create(
            code='OVD2', name='Overdue 2', status='in_progress', overall_progress=10,
            start_date=self.today - timedelta(days=30), planned_end_date=self.today - timedelta(days=4),
        )
        res = self.client.get('/api/projects/')
        row = next(r for r in _rows(res.data) if r['code'] == 'OVD2')
        self.assertEqual(row['overdue_days'], 4)

    def test_construction_due_filters(self):
        overdue = ConstructionWork.objects.create(
            name='CW-OVD', building_name='B', status='in_progress',
            start_date=_aware(self.today - timedelta(days=5)),
            end_date=_aware(self.today - timedelta(days=1), 17),
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=overdue, user=self.admin, work_date=self.today - timedelta(days=2),
        )
        ConstructionWork.objects.create(
            name='CW-LATE', building_name='B', status='pending',
            start_date=_aware(self.today - timedelta(days=2)),
            end_date=_aware(self.today + timedelta(days=3), 17),
        )

        def names(due):
            res = self.client.get('/api/construction-works/', {'due': due})
            return {r['name'] for r in _rows(res.data)}

        self.assertEqual(names('overdue'), {'CW-OVD'})
        self.assertEqual(names('late_start'), {'CW-LATE'})
        self.assertEqual(names('unstaffed'), {'CW-LATE'})


class ConstructionWorkRuleTests(_Base):
    def test_end_before_start_rejected(self):
        res = self.client.post('/api/construction-works/', {
            'name': 'CW-BAD', 'building_name': 'B',
            'start_date': '2026-05-10T08:00:00', 'end_date': '2026-05-01T17:00:00',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('end_date', res.data)

    def test_create_records_creator_read_only(self):
        res = self.client.post('/api/construction-works/', {
            'name': 'CW-NEW', 'building_name': 'B',
            'created_by': self.pm.id,  # không ghi đè được người tạo qua API
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertEqual(res.data['created_by'], self.admin.id)
        self.assertEqual(res.data['created_by_name'], 'CM Admin')
        w = ConstructionWork.objects.get(pk=res.data['id'])
        self.assertEqual(w.created_by_id, self.admin.id)

        res = self.client.patch(f'/api/construction-works/{w.id}/', {'created_by': self.pm.id}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        w.refresh_from_db()
        self.assertEqual(w.created_by_id, self.admin.id)

        rows = _rows(self.client.get('/api/construction-works/').data)
        row = next(r for r in rows if r['id'] == w.id)
        self.assertEqual(row['created_by_name'], 'CM Admin')

    def test_complete_fills_end_date(self):
        w = ConstructionWork.objects.create(
            name='CW-DONE', building_name='B', status='in_progress',
            start_date=_aware(self.today - timedelta(days=1)),
        )
        res = self.client.patch(f'/api/construction-works/{w.id}/', {'status': 'completed'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        w.refresh_from_db()
        self.assertIsNotNone(w.end_date)

    def test_pm_cannot_edit_completed(self):
        w = ConstructionWork.objects.create(
            name='CW-PM', building_name='B', status='completed', leader=self.pm,
        )
        self.client.force_authenticate(user=self.pm)
        res = self.client.patch(f'/api/construction-works/{w.id}/', {'description': 'x'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)


class ConstructionOverviewApiTests(_Base):
    def test_overview_payload(self):
        p = Project.objects.create(
            code='OV1', name='Overview 1', status='in_progress', overall_progress=20, planned_progress=60,
            start_date=self.today - timedelta(days=20), planned_end_date=self.today + timedelta(days=5),
            project_manager=self.pm,
        )
        ProjectTask.objects.create(
            project=p, name='Late task', status='pending',
            start_date=self.today - timedelta(days=10), due_date=self.today - timedelta(days=1),
        )
        ConstructionWork.objects.create(
            name='OV-CW', building_name='Site', status='in_progress',
            start_date=_aware(self.today - timedelta(days=3)),
            end_date=_aware(self.today - timedelta(days=1), 17),
        )
        res = self.client.get('/api/construction-overview/', {'year': self.today.year})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        data = res.data
        self.assertEqual(data['projects']['active'], 1)
        self.assertEqual(data['projects']['behind'], 1)
        self.assertEqual(data['construction']['overdue'], 1)
        self.assertEqual(data['health'][0]['health'], 'behind')
        keys = {i['key'] for i in data['insights']}
        self.assertIn('project_behind', keys)
        self.assertIn('cw_overdue', keys)
        self.assertEqual(len(data['workload']['months']), 12)
        self.assertTrue(any(d['kind'] == 'project' for d in data['deadlines']))
        self.assertEqual(data['owners'][0]['projects_active'], 1)

    def test_pm_sees_only_own_scope(self):
        Project.objects.create(code='OTHER', name='Other', status='in_progress')
        Project.objects.create(code='MINE', name='Mine', status='in_progress', project_manager=self.pm)
        self.client.force_authenticate(user=self.pm)
        res = self.client.get('/api/construction-overview/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual({h['code'] for h in res.data['health']}, {'MINE'})
