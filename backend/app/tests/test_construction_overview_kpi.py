"""Tests for Construction Overview kpi-summary enrichment."""
from datetime import date, datetime, timedelta, time

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Project,
    ProjectItem,
    ProjectPhase,
    ProjectTask,
    ProjectTaskDailyStaffing,
    User,
)
from app.services.construction_overview_kpi import ATTENTION_LIMIT
from app.views import ConstructionWorkViewSet, ProjectViewSet


class ProjectKpiSummaryOverviewTests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.user = User.objects.create_user(
            username='ov_proj_admin',
            email='ov_proj_admin@test.com',
            password='test',
            full_name='Overview Project Admin',
            role='admin',
        )
        self.today = date.today()

        self.ending = Project.objects.create(
            code='OVEND01',
            name='Ending Soon Project',
            status='in_progress',
            overall_progress=40,
            planned_progress=50,
            start_date=self.today - timedelta(days=20),
            planned_end_date=self.today + timedelta(days=5),
        )
        phase = ProjectPhase.objects.create(project=self.ending, name='P1', order=1)
        item = ProjectItem.objects.create(phase=phase, name='I1', order=1)
        self.overdue_task = ProjectTask.objects.create(
            project=self.ending,
            phase=phase,
            item=item,
            name='Overdue Task',
            status='pending',
            progress_percent=0,
            start_date=self.today - timedelta(days=10),
            due_date=self.today - timedelta(days=2),
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.overdue_task,
            user=self.user,
            work_date=self.today - timedelta(days=1),
            shift='full',
        )
        ProjectTaskDailyStaffing.objects.create(
            task=self.overdue_task,
            user=self.user,
            work_date=self.today,
            shift='am',
        )

        self.behind = Project.objects.create(
            code='OVBEH01',
            name='Behind Schedule Project',
            status='in_progress',
            overall_progress=10,
            planned_progress=60,
            start_date=self.today - timedelta(days=30),
            planned_end_date=self.today - timedelta(days=1),
        )
        b_phase = ProjectPhase.objects.create(project=self.behind, name='BP', order=1)
        b_item = ProjectItem.objects.create(phase=b_phase, name='BI', order=1)
        ProjectTask.objects.create(
            project=self.behind,
            phase=b_phase,
            item=b_item,
            name='Behind overdue',
            status='pending',
            progress_percent=0,
            start_date=self.today - timedelta(days=20),
            due_date=self.today - timedelta(days=5),
        )

    def test_kpi_summary_includes_ops_fields_and_attention(self):
        request = self.factory.get('/api/projects/kpi-summary/')
        force_authenticate(request, user=self.user)
        response = ProjectViewSet.as_view({'get': 'kpi_summary'})(request)
        self.assertEqual(response.status_code, 200)
        data = response.data

        self.assertIn('ending_soon_count', data)
        self.assertIn('total_person_days', data)
        self.assertIn('attention', data)
        self.assertGreaterEqual(data['ending_soon_count'], 1)
        self.assertEqual(data['total_person_days'], 1.5)

        attention = data['attention']
        self.assertLessEqual(len(attention.get('behind_schedule', [])), ATTENTION_LIMIT)
        self.assertLessEqual(len(attention.get('overdue_tasks', [])), ATTENTION_LIMIT)
        self.assertLessEqual(len(attention.get('ending_soon', [])), ATTENTION_LIMIT)

        behind_codes = {row['code'] for row in attention['behind_schedule']}
        self.assertIn('OVBEH01', behind_codes)

        ending_codes = {row['code'] for row in attention['ending_soon']}
        self.assertIn('OVEND01', ending_codes)

        overdue_names = {row['name'] for row in attention['overdue_tasks']}
        self.assertIn('Overdue Task', overdue_names)
        self.assertGreaterEqual(data['overdue_tasks'], 1)
        self.assertGreaterEqual(data['behind_schedule_count'], 1)


class ConstructionWorkKpiSummaryOverviewTests(TestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.user = User.objects.create_user(
            username='ov_cw_admin',
            email='ov_cw_admin@test.com',
            password='test',
            full_name='Overview CW Admin',
            role='admin',
        )
        self.today = date.today()

        def _dt(d, hour=17):
            return timezone.make_aware(datetime.combine(d, time(hour=hour)))

        self.overdue = ConstructionWork.objects.create(
            name='CW Overdue',
            building_name='B1',
            leader=self.user,
            status='in_progress',
            start_date=_dt(self.today - timedelta(days=10), 8),
            end_date=_dt(self.today - timedelta(days=2)),
        )
        self.ending = ConstructionWork.objects.create(
            name='CW Ending',
            building_name='B2',
            leader=self.user,
            status='pending',
            start_date=_dt(self.today - timedelta(days=1), 8),
            end_date=_dt(self.today + timedelta(days=3)),
        )
        self.no_end = ConstructionWork.objects.create(
            name='CW No End',
            building_name='B3',
            leader=self.user,
            status='in_progress',
            start_date=_dt(self.today, 8),
            end_date=None,
        )
        ConstructionWork.objects.create(
            name='CW Done',
            building_name='B4',
            leader=self.user,
            status='completed',
            start_date=_dt(self.today - timedelta(days=20), 8),
            end_date=_dt(self.today - timedelta(days=10)),
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.overdue,
            user=self.user,
            work_date=self.today - timedelta(days=3),
            shift='full',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.ending,
            user=self.user,
            work_date=self.today,
            shift='pm',
        )

    def test_kpi_summary_includes_ops_fields_and_attention(self):
        year = self.today.year
        request = self.factory.get(
            '/api/construction-works/kpi-summary/',
            {'operating_year': year},
        )
        force_authenticate(request, user=self.user)
        response = ConstructionWorkViewSet.as_view({'get': 'kpi_summary'})(request)
        self.assertEqual(response.status_code, 200)
        data = response.data

        self.assertGreaterEqual(data['overdue_count'], 1)
        self.assertGreaterEqual(data['ending_soon_count'], 1)
        self.assertGreaterEqual(data['active_without_end_count'], 1)
        self.assertEqual(data['total_person_days'], 1.5)
        self.assertIn('completion_rate', data)

        attention = data['attention']
        self.assertLessEqual(len(attention['overdue']), ATTENTION_LIMIT)
        self.assertLessEqual(len(attention['ending_soon']), ATTENTION_LIMIT)
        self.assertLessEqual(len(attention['no_end_date']), ATTENTION_LIMIT)

        overdue_names = {row['name'] for row in attention['overdue']}
        self.assertIn('CW Overdue', overdue_names)
        ending_names = {row['name'] for row in attention['ending_soon']}
        self.assertIn('CW Ending', ending_names)
        no_end_names = {row['name'] for row in attention['no_end_date']}
        self.assertIn('CW No End', no_end_names)
