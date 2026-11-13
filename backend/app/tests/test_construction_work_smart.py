"""Hạng mục nhỏ: bước chuyển trạng thái, gợi ý form, nhân sự bận việc khác."""
from datetime import date, timedelta

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from app.constants import UserRole
from django.utils import timezone

from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Incident,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Project,
    ProjectTask,
    ProjectTaskDailyStaffing,
    Repair,
    RepairDailyStaffing,
    SystemType,
    User,
)


class _Base(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='cws_admin', email='cws_admin@test.com', password='x',
            full_name='CWS Admin', role=UserRole.ADMIN,
        )
        self.worker = User.objects.create_user(
            username='cws_worker', email='cws_worker@test.com', password='x',
            full_name='CWS Worker', role=UserRole.TECHNICIAN, employee_code='CWS1',
        )
        self.client.force_authenticate(user=self.admin)


class StatusTransitionTests(_Base):
    def test_create_only_initial(self):
        res = self.client.post('/api/construction-works/', {
            'name': 'CWS-NEW', 'building_name': 'B', 'status': 'completed',
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('status', res.data)

    def test_cancelled_cannot_complete_but_can_reopen(self):
        w = ConstructionWork.objects.create(name='CWS-C', building_name='B', status='cancelled')
        res = self.client.patch(f'/api/construction-works/{w.id}/', {'status': 'completed'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        res = self.client.patch(f'/api/construction-works/{w.id}/', {'status': 'pending'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)


class FormHintsTests(_Base):
    def test_code_taken_and_building_prefill(self):
        ConstructionWork.objects.create(
            name='CWS-001', building_name='Tòa A', address='12 Lê Lợi', contact_person='Anh Nam',
            contact_phone='0901', system='PCCC', leader=self.worker, status='in_progress',
        )
        res = self.client.get('/api/construction-works/form-hints/', {'name': 'cws-001'})
        self.assertTrue(res.data['code_taken'])
        res = self.client.get('/api/construction-works/form-hints/', {'name': 'CWS-999'})
        self.assertFalse(res.data['code_taken'])

        res = self.client.get('/api/construction-works/form-hints/', {'building_name': 'tòa a'})
        last = res.data['building_last']
        self.assertEqual(last['address'], '12 Lê Lợi')
        self.assertEqual(last['leader'], self.worker.id)
        self.assertEqual(res.data['building_open_count'], 1)


class StaffingBusyTests(_Base):
    def test_busy_excludes_self_and_reports_other_jobs(self):
        day = date.today() + timedelta(days=1)
        me = ConstructionWork.objects.create(name='CWS-ME', building_name='B', status='in_progress')
        ConstructionWorkDailyStaffing.objects.create(construction_work=me, user=self.worker, work_date=day)
        project = Project.objects.create(code='CWS-P', name='P', status='in_progress')
        task = ProjectTask.objects.create(project=project, name='Lắp đặt')
        ProjectTaskDailyStaffing.objects.create(task=task, user=self.worker, work_date=day, shift='am')

        res = self.client.get('/api/staffing-busy/', {
            'user_ids': str(self.worker.id), 'from': day.isoformat(), 'to': day.isoformat(),
            'exclude_kind': 'construction', 'exclude_id': me.id,
        })
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        jobs = res.data['busy'][f'{self.worker.id}|{day.isoformat()}']
        self.assertEqual([j['kind'] for j in jobs], ['project'])
        self.assertEqual(jobs[0]['shift'], 'am')

    def test_busy_excludes_maintenance_incident_repair_being_edited(self):
        """Form Điều phối / Sự cố / Sửa chữa: bỏ chính phiếu đang sửa, vẫn báo các việc khác."""
        day = date.today() + timedelta(days=1)
        org = Organization.objects.create(name='CWS Org', code='CWS-ORG')
        building = Building.objects.create(organization=org, name='CWS Tòa', code='CWS-B', building_type='building')
        system = SystemType.objects.create(name='CWS Cam', code='CWS-CAM')
        maint = PersonnelTask.objects.create(
            building=building, system_type=system, work_type='maintenance',
            execution_date=timezone.now(), status='in_progress', leader=self.worker,
        )
        incident = Incident.objects.create(
            building=building, system_type=system, title='CWS-SC', status='in_progress',
            leader=self.worker, priority='medium',
        )
        inc_task = PersonnelTask.objects.create(
            building=building, system_type=system, work_type='incident', incident=incident,
            execution_date=timezone.now(), status='in_progress', leader=self.worker,
        )
        repair = Repair.objects.create(equipment_name='Bơm', status='in_progress', receive_date=timezone.now())
        PersonnelTaskDailyStaffing.objects.create(personnel_task=maint, user=self.worker, work_date=day, shift='am')
        PersonnelTaskDailyStaffing.objects.create(personnel_task=inc_task, user=self.worker, work_date=day, shift='pm')
        RepairDailyStaffing.objects.create(repair=repair, user=self.worker, work_date=day, shift='full')

        def kinds(exclude_kind, exclude_id):
            res = self.client.get('/api/staffing-busy/', {
                'user_ids': str(self.worker.id), 'from': day.isoformat(), 'to': day.isoformat(),
                'exclude_kind': exclude_kind, 'exclude_id': exclude_id,
            })
            self.assertEqual(res.status_code, status.HTTP_200_OK)
            return sorted(j['kind'] for j in res.data['busy'].get(f'{self.worker.id}|{day.isoformat()}', []))

        self.assertEqual(kinds('maintenance', maint.id), ['incident', 'repair'])
        self.assertEqual(kinds('incident', incident.id), ['maintenance', 'repair'])
        self.assertEqual(kinds('repair', repair.id), ['incident', 'maintenance'])

    def test_bad_params(self):
        res = self.client.get('/api/staffing-busy/', {'user_ids': '1', 'from': 'x'})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
