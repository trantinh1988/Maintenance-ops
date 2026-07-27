"""Phân công sự cố: Nhân viên = đủ người trên lưới Phân công theo ngày."""
from uuid import uuid4

from django.test import TestCase

from app.constants import UserRole
from app.models import (
    Building,
    Incident,
    Organization,
    PersonnelTaskDailyStaffing,
    SystemType,
    User,
    UserBuildingAssignment,
)
from app.services.incident_workflow import assign_incident_work, get_linked_personnel_task
from app.services.personnel_task_daily_staffing import get_task_daily_staffing


class IncidentAssignDailyStaffingTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org Inc {suffix}', code=f'ORG-INC-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name=f'Building {suffix}',
            code=f'BLD-INC-{suffix}',
            building_type='building',
        )
        self.system = SystemType.objects.create(name=f'Sys {suffix}', code=f'SY-{suffix}')
        self.leader = User.objects.create_user(
            username=f'leader_{suffix}',
            email=f'leader_{suffix}@test.com',
            password='test',
            full_name='Nguyễn Văn Hoàng',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
        )
        self.staff = User.objects.create_user(
            username=f'staff_{suffix}',
            email=f'staff_{suffix}@test.com',
            password='test',
            full_name='Phạm Thanh Châu',
            role=UserRole.TECHNICIAN,
            department='Kỹ thuật',
        )
        self.incident = Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title=f'COP_CB-26-{suffix}',
            error_description='Lỗi test',
            status='open',
            priority='medium',
        )

    def test_leader_on_grid_is_kept_in_assigned_user_ids(self):
        """Người phụ trách cũng nằm trên lưới → vẫn là Nhân viên thực hiện."""
        work_date = '2026-07-27'
        assign_incident_work(
            self.incident,
            leader_id=self.leader.id,
            execution_start='2026-07-27T00:00:00',
            execution_end='2026-07-27T14:00:00',
            user_ids=[self.leader.id],
            days=[{
                'work_date': work_date,
                'assignments': [{'user_id': self.leader.id, 'shift': 'full'}],
            }],
            status='in_progress',
            actor=self.leader,
        )

        self.incident.refresh_from_db()
        self.assertEqual(self.incident.leader_id, self.leader.id)
        self.assertEqual(list(self.incident.assigned_user_ids or []), [self.leader.id])

        task = get_linked_personnel_task(self.incident)
        rows = list(
            PersonnelTaskDailyStaffing.objects.filter(personnel_task=task, work_date=work_date)
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].user_id, self.leader.id)

    def test_daily_grid_keeps_leader_and_staff_as_assignees(self):
        """Lưới 2 người (gồm phụ trách) → assigned_user_ids đủ 2."""
        work_date = '2026-07-27'
        assign_incident_work(
            self.incident,
            leader_id=self.leader.id,
            execution_start='2026-07-27T00:00:00',
            execution_end='2026-07-27T14:00:00',
            user_ids=[self.leader.id, self.staff.id],
            days=[{
                'work_date': work_date,
                'assignments': [
                    {'user_id': self.leader.id, 'shift': 'full'},
                    {'user_id': self.staff.id, 'shift': 'full'},
                ],
            }],
            status='in_progress',
            actor=self.leader,
        )

        self.incident.refresh_from_db()
        self.assertEqual(
            set(self.incident.assigned_user_ids or []),
            {self.leader.id, self.staff.id},
        )

        task = get_linked_personnel_task(self.incident)
        payload = get_task_daily_staffing(task)
        user_ids = set()
        for day in payload.get('days') or []:
            user_ids.update(day.get('user_ids') or [])
        self.assertEqual(user_ids, {self.staff.id, self.leader.id})

        self.assertTrue(
            UserBuildingAssignment.objects.filter(
                personnel_task=task, user_id=self.leader.id,
            ).exists()
        )
        self.assertTrue(
            UserBuildingAssignment.objects.filter(
                personnel_task=task, user_id=self.staff.id,
            ).exists()
        )
