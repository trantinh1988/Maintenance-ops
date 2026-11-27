"""Task nhân viên: chỉ thấy việc của mình, bàn giao, ảnh theo ngày."""
import io
import shutil
import tempfile
from datetime import date, datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from app.models import (
    ActivityLog,
    BellEvent,
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Incident,
    Organization,
    PersonnelTask,
    Project,
    Repair,
    StaffTask,
    SystemType,
    User,
    WorkPhoto,
)
from app.services.staff_task_service import (
    add_work_photo,
    mark_work_day,
    set_task_status,
    sync_open_sources,
    sync_source,
)


def _jpeg_bytes(color=(20, 90, 160)):
    buffer = io.BytesIO()
    Image.new('RGB', (16, 16), color).save(buffer, format='JPEG')
    return buffer.getvalue()


class StaffTaskFlowTests(TransactionTestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.owner = User.objects.create_user(
            username=f'st_owner_{suffix}',
            email=f'st_owner_{suffix}@test.com',
            password='test',
            full_name='Người giữ việc',
            role=f'staff_task_owner_{suffix}',
            permissions={'tasks': {'view': True, 'edit': False}},
        )
        self.other = User.objects.create_user(
            username=f'st_other_{suffix}',
            email=f'st_other_{suffix}@test.com',
            password='test',
            full_name='Người khác',
            role=f'staff_task_other_{suffix}',
            permissions={'tasks': {'view': True, 'edit': False}},
        )
        self.recipient = User.objects.create_user(
            username=f'st_next_{suffix}',
            email=f'st_next_{suffix}@test.com',
            password='test',
            full_name='Người nhận',
            role=f'staff_task_next_{suffix}',
            permissions={'tasks': {'view': True, 'edit': False}},
        )
        self.worker = User.objects.create_user(
            username=f'st_worker_{suffix}',
            email=f'st_worker_{suffix}@test.com',
            password='test',
            full_name='Người thực hiện',
            role=f'staff_task_worker_{suffix}',
            permissions={'tasks': {'view': True, 'edit': False}},
        )
        start = timezone.make_aware(datetime(2026, 10, 10, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 10, 12, 17, 0, 0))
        self.work = ConstructionWork.objects.create(
            name=f'Lắp đặt {suffix}',
            building_name='Công trình A',
            leader=self.owner,
            employee_ids=[self.owner.id, self.worker.id],
            start_date=start,
            end_date=end,
            status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work,
            user=self.owner,
            work_date=date(2026, 10, 10),
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work,
            user=self.worker,
            work_date=date(2026, 10, 10),
        )
        self.client = APIClient()

    def test_sync_and_visibility(self):
        stale = StaffTask.objects.create(
            source_type=StaffTask.SOURCE_CONSTRUCTION,
            source_id=self.work.id,
            assignee=self.worker,
            role=StaffTask.ROLE_WORKER,
            status=StaffTask.STATUS_ASSIGNED,
            title='Việc cũ của người thực hiện',
        )
        sync_source('construction', self.work.id)
        owner_task = StaffTask.objects.get(assignee=self.owner, status__in=StaffTask.OPEN_STATUSES)
        self.assertEqual(owner_task.source_id, self.work.id)
        self.assertEqual(owner_task.role, StaffTask.ROLE_LEAD)
        self.assertEqual(owner_task.site_name, 'Công trình A')
        stale.refresh_from_db()
        self.assertEqual(stale.status, StaffTask.STATUS_CANCELLED)
        self.assertFalse(
            StaffTask.objects.filter(assignee=self.worker, status__in=StaffTask.OPEN_STATUSES).exists()
        )

        self.client.force_authenticate(self.other)
        denied = self.client.get('/api/staff-tasks/')
        self.assertEqual(denied.status_code, 200)
        self.assertEqual(denied.data['results'], [])

        self.work.employee_ids = [self.owner.id, self.worker.id, self.other.id]
        self.work.save(update_fields=['employee_ids'])
        self.client.force_authenticate(self.owner)
        allowed = self.client.get('/api/staff-tasks/')
        self.assertEqual(allowed.status_code, 200)
        ids = [row['id'] for row in allowed.data['results']]
        self.assertIn(owner_task.id, ids)
        self.assertTrue(all(row['assignee_id'] == self.owner.id for row in allowed.data['results']))
        owner_row = next(row for row in allowed.data['results'] if row['id'] == owner_task.id)
        self.assertEqual(owner_row['work_dates'], ['2026-10-10'])
        self.assertEqual(
            set(owner_row['executors_by_date']['2026-10-10']),
            {'Người giữ việc', 'Người thực hiện'},
        )
        listed = {name for names in owner_row['executors_by_date'].values() for name in names}
        self.assertNotIn('Người khác', listed)

        hidden = self.client.get(f'/api/staff-tasks/{owner_task.id}/')
        self.client.force_authenticate(self.other)
        hidden = self.client.get(f'/api/staff-tasks/{owner_task.id}/')
        self.assertEqual(hidden.status_code, 404)

    def test_executor_sees_lead_task_read_only(self):
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=self.work,
            user=self.owner,
            work_date=date(2026, 10, 12),
        )
        sync_source('construction', self.work.id)
        owner_task = StaffTask.objects.get(assignee=self.owner, status__in=StaffTask.OPEN_STATUSES)

        self.client.force_authenticate(self.worker)
        listed = self.client.get('/api/staff-tasks/')
        self.assertEqual(listed.status_code, 200)
        rows = [row for row in listed.data['results'] if row['source_id'] == self.work.id and row['source_type'] == 'construction']
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['id'], owner_task.id)
        self.assertEqual(rows[0]['viewer_role'], 'executor')
        self.assertEqual(rows[0]['work_dates'], ['2026-10-10'])

        self.client.force_authenticate(self.owner)
        own = self.client.get('/api/staff-tasks/')
        own_row = next(row for row in own.data['results'] if row['id'] == owner_task.id)
        self.assertEqual(own_row['viewer_role'], 'lead')
        self.assertEqual(own_row['work_dates'], ['2026-10-10', '2026-10-12'])

        self.client.force_authenticate(self.worker)
        denied = self.client.post(
            f'/api/staff-tasks/{owner_task.id}/status/',
            {'status': 'in_progress'},
            format='json',
        )
        self.assertEqual(denied.status_code, 404)
        note = self.client.post(
            '/api/staff-tasks/notes/',
            {
                'source_type': 'construction',
                'source_id': self.work.id,
                'work_date': '2026-10-10',
                'body': 'không được ghi',
            },
            format='json',
        )
        self.assertEqual(note.status_code, 400)
        seen = self.client.get('/api/staff-tasks/notes/', {
            'source_type': 'construction',
            'source_id': self.work.id,
        })
        self.assertEqual(seen.status_code, 200)

        self.client.force_authenticate(self.other)
        empty = self.client.get('/api/staff-tasks/')
        self.assertEqual(empty.data['results'], [])

    def test_leader_login_sees_only_assigned_work(self):
        suffix = uuid4().hex[:8]
        technician = User.objects.create_user(
            username=f'lead_{suffix}',
            email=f'lead_{suffix}@test.com',
            password='test',
            full_name='Người phụ trách',
            role='technician',
            employee_code=f'NV{suffix[:6]}',
            permissions={'tasks': {'view': True, 'edit': False}},
        )
        leader = User.objects.create_user(
            username=f'lead_{suffix}.pm',
            email=f'leadpm_{suffix}@test.com',
            password='test',
            full_name='Người phụ trách',
            role='project_manager',
            permissions={'tasks': {'view': True, 'edit': True}},
            staff_profile=technician,
        )
        start = timezone.make_aware(datetime(2026, 10, 13, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 10, 13, 17, 0, 0))
        own = ConstructionWork.objects.create(
            name=f'Việc của mình {suffix}',
            building_name='Công trình B',
            leader=technician,
            start_date=start,
            end_date=end,
            status='in_progress',
        )
        other = ConstructionWork.objects.create(
            name=f'Việc người khác {suffix}',
            building_name='Công trình C',
            leader=self.owner,
            start_date=start,
            end_date=end,
            status='in_progress',
        )
        sync_source('construction', own.id)
        sync_source('construction', other.id)

        self.client.force_authenticate(leader)
        listed = self.client.get('/api/staff-tasks/')
        self.assertEqual(listed.status_code, 200)
        source_ids = {
            row['source_id']
            for row in listed.data['results']
            if row['source_type'] == 'construction'
        }
        self.assertIn(own.id, source_ids)
        self.assertNotIn(other.id, source_ids)
        self.assertNotIn(self.work.id, source_ids)
        self.assertTrue(all(
            row['assignee_id'] in (leader.id, technician.id)
            for row in listed.data['results']
        ))

    def test_linked_login_sees_maintenance_on_employee_profile(self):
        suffix = uuid4().hex[:8]
        name = f'Cùng tên {suffix}'
        technician = User.objects.create_user(
            username=f'mt_{suffix}',
            email=f'mt_{suffix}@test.com',
            password='test',
            full_name=name,
            role='technician',
            employee_code=f'MT{suffix[:6]}',
        )
        leader = User.objects.create_user(
            username=f'web_{suffix}',
            email=f'web_{suffix}@test.com',
            password='test',
            full_name=name,
            role='project_manager',
            permissions={'tasks': {'view': True, 'edit': True}},
            staff_profile=technician,
        )
        namesake = User.objects.create_user(
            username=f'same_{suffix}',
            email=f'same_{suffix}@test.com',
            password='test',
            full_name=name,
            role='project_manager',
            permissions={'tasks': {'view': True, 'edit': True}},
        )
        stranger = User.objects.create_user(
            username=f'other_{suffix}',
            email=f'other_{suffix}@test.com',
            password='test',
            full_name=f'Người khác {suffix}',
            role='technician',
            employee_code=f'OX{suffix[:6]}',
        )
        org = Organization.objects.create(name=f'OrgM {suffix}', code=f'ORGM-{suffix}')
        building = Building.objects.create(
            organization=org,
            name=f'Nhà {suffix}',
            code=f'BD-{suffix}',
            building_type='building',
        )
        system = SystemType.objects.create(name=f'Camera {suffix}', code=f'CAM-{suffix}')
        own = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=technician,
        )
        foreign = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=stranger,
        )
        sync_source('maintenance', own.id)
        sync_source('maintenance', foreign.id)

        self.client.force_authenticate(leader)
        listed = self.client.get('/api/staff-tasks/')
        self.assertEqual(listed.status_code, 200)
        source_ids = {
            row['source_id']
            for row in listed.data['results']
            if row['source_type'] == 'maintenance'
        }
        self.assertIn(own.id, source_ids)
        self.assertNotIn(foreign.id, source_ids)

        # Trùng họ tên mà chưa liên kết thì không phải cùng một người
        self.client.force_authenticate(namesake)
        listed = self.client.get('/api/staff-tasks/')
        self.assertNotIn(own.id, {
            row['source_id']
            for row in listed.data['results']
            if row['source_type'] == 'maintenance'
        })

    def test_technician_login_without_employee_code_sees_linked_profile(self):
        suffix = uuid4().hex[:8]
        name = f'Đàm Trung Phát {suffix}'
        technician = User.objects.create_user(
            username=f'nv_{suffix}',
            email=f'nv_{suffix}@test.com',
            password='test',
            full_name=name,
            role='technician',
            department='Kỹ thuật',
            employee_code=f'NV{suffix[:6]}',
        )
        login = User.objects.create_user(
            username=f'nv_{suffix}.web',
            email=f'web_{suffix}@test.com',
            password='test',
            full_name=name,
            role='technician',
            department='Kỹ thuật',
            permissions={'tasks': {'view': True, 'edit': False}},
            staff_profile=technician,
        )
        org = Organization.objects.create(name=f'OrgT {suffix}', code=f'ORGT-{suffix}')
        building = Building.objects.create(
            organization=org,
            name=f'Nhà {suffix}',
            code=f'BT-{suffix}',
            building_type='building',
        )
        system = SystemType.objects.create(name=f'Camera {suffix}', code=f'CM-{suffix}')
        own = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=technician,
        )
        sync_source('maintenance', own.id)
        self.client.force_authenticate(login)
        listed = self.client.get('/api/staff-tasks/')
        self.assertEqual(listed.status_code, 200)
        self.assertIn(own.id, {
            row['source_id']
            for row in listed.data['results']
            if row['source_type'] == 'maintenance'
        })

    def test_custom_role_from_external_team_sees_assigned_work_types(self):
        suffix = uuid4().hex[:8]
        name = f'Đội ngoài {suffix}'
        technician = User.objects.create_user(
            username=f'ext_{suffix}',
            email=f'ext_{suffix}@test.com',
            password='test',
            full_name=name,
            role='technician',
            department='Đội ngoài',
            employee_code=f'EX{suffix[:6]}',
        )
        login = User.objects.create_user(
            username=f'extweb_{suffix}',
            email=f'extweb_{suffix}@test.com',
            password='test',
            full_name=name,
            role='project_full',
            department='Đội ngoài',
            permissions={'tasks': {'view': True, 'edit': True}},
            staff_profile=technician,
        )
        stranger = User.objects.create_user(
            username=f'extother_{suffix}',
            email=f'extother_{suffix}@test.com',
            password='test',
            full_name=f'Người khác {suffix}',
            role='technician',
            department='Đội ngoài',
            employee_code=f'EY{suffix[:6]}',
        )
        org = Organization.objects.create(name=f'OrgE {suffix}', code=f'ORGE-{suffix}')
        building = Building.objects.create(
            organization=org,
            name=f'Nhà ngoài {suffix}',
            code=f'BE-{suffix}',
            building_type='building',
        )
        system = SystemType.objects.create(name=f'Báo động {suffix}', code=f'AL-{suffix}')
        own = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=technician,
        )
        foreign = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=stranger,
        )
        start = timezone.make_aware(datetime(2026, 10, 14, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 10, 14, 17, 0, 0))
        own_work = ConstructionWork.objects.create(
            name=f'Hạng mục ngoài {suffix}',
            building_name='Công trình ngoài',
            leader=technician,
            start_date=start,
            end_date=end,
            status='in_progress',
        )
        sync_source('maintenance', own.id)
        sync_source('maintenance', foreign.id)
        sync_source('construction', own_work.id)

        self.client.force_authenticate(login)
        listed = self.client.get('/api/staff-tasks/')
        self.assertEqual(listed.status_code, 200)
        by_type = {}
        for row in listed.data['results']:
            by_type.setdefault(row['source_type'], set()).add(row['source_id'])
        self.assertIn(own.id, by_type.get('maintenance', set()))
        self.assertNotIn(foreign.id, by_type.get('maintenance', set()))
        self.assertIn(own_work.id, by_type.get('construction', set()))

    def test_project_keeps_its_own_status(self):
        suffix = uuid4().hex[:8]
        manager = User.objects.create_user(
            username=f'pm_{suffix}',
            email=f'pm_{suffix}@test.com',
            password='test',
            full_name='Quản lý dự án',
            role='project_manager',
            permissions={'tasks': {'view': True, 'edit': True}},
        )
        today = timezone.localdate()
        own = Project.objects.create(
            code=f'PRJ-{suffix}',
            name=f'Dự án {suffix}',
            status='planning',
            project_manager=manager,
            building_name='Công trình dự án',
            start_date=today,
            planned_end_date=today,
        )
        foreign = Project.objects.create(
            code=f'OTH-{suffix}',
            name=f'Dự án khác {suffix}',
            status='in_progress',
            project_manager=self.owner,
            start_date=today,
            planned_end_date=today,
        )
        sync_source('project', own.id)
        sync_source('project', foreign.id)

        self.client.force_authenticate(manager)
        listed = self.client.get('/api/staff-tasks/')
        self.assertEqual(listed.status_code, 200)
        rows = [row for row in listed.data['results'] if row['source_type'] == 'project']
        source_ids = {row['source_id'] for row in rows}
        self.assertIn(own.id, source_ids)
        self.assertNotIn(foreign.id, source_ids)
        own_row = next(row for row in rows if row['source_id'] == own.id)
        self.assertEqual(own_row['source_status'], 'planning')
        self.assertEqual(own_row['source_status_label'], 'Lập kế hoạch')

        moved = self.client.post(
            f"/api/staff-tasks/{own_row['id']}/status/",
            {'status': 'in_progress'},
            format='json',
        )
        self.assertEqual(moved.status_code, 200, moved.data)
        self.assertEqual(moved.data['source_status'], 'in_progress')
        self.assertEqual(moved.data['source_status_label'], 'Đang thực hiện')
        own.refresh_from_db()
        self.assertEqual(own.status, 'in_progress')

        blocked = self.client.post(
            f"/api/staff-tasks/{own_row['id']}/status/",
            {'status': 'done'},
            format='json',
        )
        self.assertEqual(blocked.status_code, 400)
        own.refresh_from_db()
        self.assertEqual(own.status, 'in_progress')

        own.status = 'accepted'
        own.save(update_fields=['status', 'updated_at'])
        sync_source('project', own.id)
        done = self.client.get('/api/staff-tasks/', {'status': 'done'})
        done_ids = {
            row['source_id']
            for row in done.data['results']
            if row['source_type'] == 'project'
        }
        self.assertIn(own.id, done_ids)
        done_row = next(row for row in done.data['results'] if row['source_id'] == own.id)
        self.assertEqual(done_row['source_status_label'], 'Đã nghiệm thu')
        still_open = self.client.get('/api/staff-tasks/')
        open_ids = {
            row['source_id']
            for row in still_open.data['results']
            if row['source_type'] == 'project'
        }
        self.assertNotIn(own.id, open_ids)

    def test_status_and_handover(self):
        sync_source('construction', self.work.id)
        task = StaffTask.objects.get(assignee=self.owner, status__in=StaffTask.OPEN_STATUSES)
        self.client.force_authenticate(self.owner)
        updated = self.client.post(
            f'/api/staff-tasks/{task.id}/status/',
            {'status': 'in_progress', 'progress_note': 'Đã khảo sát'},
            format='json',
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.data['status'], 'in_progress')

        blocked = self.client.post(
            f'/api/staff-tasks/{task.id}/handover/',
            {'to_user_id': self.recipient.id, 'reason': ''},
            format='json',
        )
        self.assertEqual(blocked.status_code, 400)

        moved = self.client.post(
            f'/api/staff-tasks/{task.id}/handover/',
            {'to_user_id': self.recipient.id, 'reason': 'Bận công trình khác', 'note': 'Đã đi dây tầng 1'},
            format='json',
        )
        self.assertEqual(moved.status_code, 200, moved.data)
        task.refresh_from_db()
        self.work.refresh_from_db()
        self.assertEqual(task.status, StaffTask.STATUS_HANDED_OVER)
        self.assertEqual(self.work.leader_id, self.recipient.id)
        self.assertEqual(self.work.employee_ids, [self.owner.id, self.worker.id])
        self.assertTrue(
            ConstructionWorkDailyStaffing.objects.filter(
                construction_work=self.work, user=self.owner,
            ).exists()
        )
        self.assertTrue(
            ConstructionWorkDailyStaffing.objects.filter(
                construction_work=self.work, user=self.worker,
            ).exists()
        )
        self.assertFalse(
            ConstructionWorkDailyStaffing.objects.filter(
                construction_work=self.work, user=self.recipient,
            ).exists()
        )
        child = StaffTask.objects.get(assignee=self.recipient, status__in=StaffTask.OPEN_STATUSES)
        self.assertEqual(child.role, StaffTask.ROLE_LEAD)
        self.assertEqual(child.parent_task_id, task.id)

        # Người bàn giao vẫn còn trong lưới phân công nên thấy việc ở vai trò người thực hiện (chỉ đọc),
        # không còn là người phụ trách.
        self.client.force_authenticate(self.owner)
        own_open = self.client.get('/api/staff-tasks/')
        own_rows = [row for row in own_open.data['results'] if row['id'] == child.id]
        self.assertTrue(all(row['viewer_role'] == 'executor' for row in own_rows))

        self.client.force_authenticate(self.recipient)
        received = self.client.get('/api/staff-tasks/')
        self.assertTrue(any(row['id'] == child.id for row in received.data['results']))

    def test_status_survives_resync(self):
        sync_source('construction', self.work.id)
        task = StaffTask.objects.get(assignee=self.owner, status__in=StaffTask.OPEN_STATUSES)
        self.client.force_authenticate(self.owner)

        started = self.client.post(
            f'/api/staff-tasks/{task.id}/status/',
            {'status': 'in_progress', 'progress_note': 'Đang lắp'},
            format='json',
        )
        self.assertEqual(started.status_code, 200, started.data)
        self.assertEqual(started.data['status'], 'in_progress')

        listed = self.client.get('/api/staff-tasks/')
        row = next(item for item in listed.data['results'] if item['id'] == task.id)
        self.assertEqual(row['status'], 'in_progress')
        self.assertEqual(
            StaffTask.objects.filter(
                source_type='construction', source_id=self.work.id, status__in=StaffTask.OPEN_STATUSES,
            ).count(),
            1,
        )

        finished = self.client.post(
            f'/api/staff-tasks/{task.id}/status/',
            {'status': 'done', 'progress_note': 'Xong phần việc'},
            format='json',
        )
        self.assertEqual(finished.status_code, 200, finished.data)
        self.assertEqual(finished.data['status'], 'done')
        sync_source('construction', self.work.id)
        sync_open_sources()
        task.refresh_from_db()
        self.assertEqual(task.status, StaffTask.STATUS_DONE)
        self.assertFalse(
            StaffTask.objects.filter(
                source_type='construction', source_id=self.work.id, status__in=StaffTask.OPEN_STATUSES,
            ).exists()
        )

        # 2026-11-27: Hoàn thành chỉ mở lại về Đang làm, kèm lý do (người phụ trách trong 30 phút)
        refused = self.client.post(f'/api/staff-tasks/{task.id}/status/', {'status': 'assigned'}, format='json')
        self.assertEqual(refused.status_code, 400, refused.data)
        reopened = self.client.post(
            f'/api/staff-tasks/{task.id}/status/',
            {'status': 'in_progress', 'reason': 'Bấm nhầm'},
            format='json',
        )
        self.assertEqual(reopened.status_code, 200, reopened.data)
        self.assertEqual(reopened.data['status'], 'in_progress')

    def test_done_workflow_resolves_incident(self):
        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org {suffix}', code=f'ORG-{suffix}')
        building = Building.objects.create(
            organization=org,
            name=f'Building {suffix}',
            code=f'BLD-{suffix}',
            building_type='building',
        )
        system = SystemType.objects.create(name=f'Sys {suffix}', code=f'SY-{suffix}')
        incident = Incident.objects.create(
            building=building,
            system_type=system,
            title=f'T_{suffix}',
            status='in_progress',
            leader=self.owner,
            priority='medium',
        )
        sync_source('incident', incident.id)
        task = StaffTask.objects.get(assignee=self.owner, source_id=incident.id, status__in=StaffTask.OPEN_STATUSES)
        self.client.force_authenticate(self.owner)
        done = self.client.post(
            f'/api/staff-tasks/{task.id}/status/',
            {'status': 'done', 'progress_note': 'Đã xử lý camera'},
            format='json',
        )
        self.assertEqual(done.status_code, 200, done.data)
        incident.refresh_from_db()
        self.assertEqual(incident.status, 'resolved')
        self.assertEqual(incident.solution, 'Đã xử lý camera')
        self.assertIsNotNone(incident.resolved_at)

        reopened = self.client.post(
            f'/api/staff-tasks/{task.id}/status/',
            {'status': 'in_progress', 'reason': 'Khách báo còn lỗi'},
            format='json',
        )
        self.assertEqual(reopened.status_code, 200, reopened.data)
        incident.refresh_from_db()
        self.assertEqual(incident.status, 'in_progress')
        self.assertIsNone(incident.resolved_at)

    def test_source_page_completion_is_recorded_as_done(self):
        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'OrgDone {suffix}', code=f'OD-{suffix}')
        building = Building.objects.create(
            organization=org,
            name=f'Nhà xong {suffix}',
            code=f'NX-{suffix}',
            building_type='building',
        )
        system = SystemType.objects.create(name=f'Hệ {suffix}', code=f'HX-{suffix}')
        incident = Incident.objects.create(
            building=building,
            system_type=system,
            title=f'Sự cố {suffix}',
            status='in_progress',
            leader=self.owner,
            priority='medium',
        )
        maintenance = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='in_progress',
            leader=self.owner,
        )
        repair = Repair.objects.create(
            building_name=building.name,
            leader=self.owner,
            status='in_progress',
            receive_date=timezone.now(),
        )
        dropped = StaffTask.objects.create(
            source_type=StaffTask.SOURCE_CONSTRUCTION,
            source_id=self.work.id,
            assignee=self.worker,
            role=StaffTask.ROLE_WORKER,
            status=StaffTask.STATUS_ASSIGNED,
            title='Người không còn phụ trách',
        )
        for source_type, source in (
            ('incident', incident),
            ('maintenance', maintenance),
            ('repair', repair),
            ('construction', self.work),
        ):
            sync_source(source_type, source.id)

        incident.status = 'resolved'
        incident.save(update_fields=['status', 'updated_at'])
        maintenance.status = 'completed'
        maintenance.save(update_fields=['status', 'updated_at'])
        repair.status = 'completed'
        repair.save(update_fields=['status', 'updated_at'])
        self.work.status = 'completed'
        self.work.save(update_fields=['status', 'updated_at'])
        sync_open_sources()

        self.client.force_authenticate(self.owner)
        listed = self.client.get('/api/staff-tasks/', {'status': 'done'})
        self.assertEqual(listed.status_code, 200)
        recorded = {
            (row['source_type'], row['source_id'])
            for row in listed.data['results']
            if row['assignee_id'] == self.owner.id
        }
        self.assertIn(('incident', incident.id), recorded)
        self.assertIn(('maintenance', maintenance.id), recorded)
        self.assertIn(('repair', repair.id), recorded)
        self.assertIn(('construction', self.work.id), recorded)
        dropped.refresh_from_db()
        self.assertEqual(dropped.status, StaffTask.STATUS_CANCELLED)

        wiped = StaffTask.objects.get(
            source_type='maintenance', source_id=maintenance.id, assignee=self.owner,
        )
        wiped.status = StaffTask.STATUS_CANCELLED
        wiped.completed_at = None
        wiped.save(update_fields=['status', 'completed_at', 'updated_at'])
        sync_open_sources()
        wiped.refresh_from_db()
        self.assertEqual(wiped.status, StaffTask.STATUS_DONE)
        self.assertIsNotNone(wiped.completed_at)

        cancelled = ConstructionWork.objects.create(
            name=f'Hủy {suffix}',
            building_name='Công trình hủy',
            leader=self.owner,
            status='in_progress',
            start_date=self.work.start_date,
            end_date=self.work.end_date,
        )
        sync_source('construction', cancelled.id)
        cancelled.status = 'cancelled'
        cancelled.save(update_fields=['status', 'updated_at'])
        sync_open_sources()
        cancelled_task = StaffTask.objects.get(
            source_type='construction', source_id=cancelled.id, assignee=self.owner,
        )
        self.assertEqual(cancelled_task.status, StaffTask.STATUS_CANCELLED)

    def test_in_progress_syncs_each_source(self):
        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org2 {suffix}', code=f'ORG2-{suffix}')
        building = Building.objects.create(
            organization=org,
            name=f'Building2 {suffix}',
            code=f'BLD2-{suffix}',
            building_type='building',
        )
        system = SystemType.objects.create(name=f'Sys2 {suffix}', code=f'SY2-{suffix}')
        incident = Incident.objects.create(
            building=building,
            system_type=system,
            title=f'T2_{suffix}',
            status='pending',
            leader=self.owner,
            priority='medium',
        )
        maintenance = PersonnelTask.objects.create(
            building=building,
            system_type=system,
            work_type='maintenance',
            execution_date=timezone.now(),
            status='pending',
            leader=self.owner,
        )
        repair = Repair.objects.create(
            building_name=building.name,
            leader=self.owner,
            status='received',
            receive_date=timezone.now(),
        )
        self.work.status = 'pending'
        self.work.save(update_fields=['status', 'updated_at'])
        self.client.force_authenticate(self.owner)

        pairs = [
            ('incident', incident, 'in_progress', 'pending'),
            ('maintenance', maintenance, 'in_progress', 'pending'),
            ('repair', repair, 'in_progress', 'received'),
            ('construction', self.work, 'in_progress', 'pending'),
        ]
        for source_type, source, doing, waiting in pairs:
            sync_source(source_type, source.id)
            task = StaffTask.objects.get(
                assignee=self.owner,
                source_type=source_type,
                source_id=source.id,
                status__in=StaffTask.OPEN_STATUSES,
            )
            started = self.client.post(
                f'/api/staff-tasks/{task.id}/status/',
                {'status': 'in_progress'},
                format='json',
            )
            self.assertEqual(started.status_code, 200, started.data)
            source.refresh_from_db()
            self.assertEqual(source.status, doing, source_type)
            waiting_resp = self.client.post(
                f'/api/staff-tasks/{task.id}/status/',
                {'status': 'assigned'},
                format='json',
            )
            self.assertEqual(waiting_resp.status_code, 200, waiting_resp.data)
            source.refresh_from_db()
            self.assertEqual(source.status, waiting, source_type)

    def test_daily_photo_is_shared_and_deduped(self):
        media_root = tempfile.mkdtemp()
        self.addCleanup(lambda: shutil.rmtree(media_root, ignore_errors=True))
        with override_settings(MEDIA_ROOT=media_root):
            self._assert_daily_photo()

    def _assert_daily_photo(self):
        sync_source('construction', self.work.id)
        payload = SimpleUploadedFile('site.jpg', _jpeg_bytes(), content_type='image/jpeg')
        photo = add_work_photo(
            self.owner,
            source_type='construction',
            source_id=self.work.id,
            work_date=date(2026, 10, 10),
            phase='during',
            caption='Tủ điện',
            uploaded=payload,
        )
        self.assertGreater(photo.file_size, 0)
        self.assertTrue(photo.thumb)
        again = add_work_photo(
            self.owner,
            source_type='construction',
            source_id=self.work.id,
            work_date=date(2026, 10, 10),
            phase='during',
            caption='Trùng',
            uploaded=SimpleUploadedFile('site2.jpg', _jpeg_bytes(), content_type='image/jpeg'),
        )
        self.assertEqual(again.id, photo.id)
        self.assertEqual(
            WorkPhoto.objects.filter(source_id=self.work.id, deleted_at__isnull=True).count(),
            1,
        )

        self.client.force_authenticate(self.other)
        denied = self.client.get('/api/staff-tasks/photos/', {
            'source_type': 'construction',
            'source_id': self.work.id,
        })
        self.assertEqual(denied.status_code, 404)

        self.client.force_authenticate(self.owner)
        listed = self.client.get('/api/staff-tasks/photos/', {
            'source_type': 'construction',
            'source_id': self.work.id,
        })
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(len(listed.data), 1)
        self.assertTrue(listed.data[0]['created_at'])
        self.assertIsNotNone(photo.taken_at)
        image = self.client.get(f'/api/staff-tasks/photos/{photo.id}/file/', {'variant': 'thumb'})
        self.assertEqual(image.status_code, 200)
        body = b''.join(image.streaming_content)
        self.assertTrue(body.startswith(b'\xff\xd8'))

        # 2026-11-16: người tải lên không tự xóa ảnh — chỉ vai trò có ô «Xóa ảnh» (tasks.delete)
        gone = self.client.delete(f'/api/staff-tasks/photos/{photo.id}/')
        self.assertEqual(gone.status_code, 400, getattr(gone, 'data', None))
        self.assertTrue(WorkPhoto.objects.filter(pk=photo.pk, deleted_at__isnull=True).exists())
        from unittest.mock import patch as _patch
        with _patch('app.services.staff_task_service.user_can_delete_photos', return_value=True):
            gone = self.client.delete(f'/api/staff-tasks/photos/{photo.id}/')
        self.assertEqual(gone.status_code, 204)
        self.assertFalse(WorkPhoto.objects.filter(pk=photo.pk, deleted_at__isnull=True).exists())

    def test_daily_note_stays_on_its_day(self):
        sync_source('construction', self.work.id)
        self.client.force_authenticate(self.owner)
        first = self.client.post('/api/staff-tasks/notes/', {
            'source_type': 'construction',
            'source_id': self.work.id,
            'work_date': '2026-10-10',
            'body': 'Ngày đầu',
        }, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        second = self.client.post('/api/staff-tasks/notes/', {
            'source_type': 'construction',
            'source_id': self.work.id,
            'work_date': '2026-10-11',
            'body': 'Ngày sau',
        }, format='json')
        self.assertEqual(second.status_code, 200, second.data)
        listed = self.client.get('/api/staff-tasks/notes/', {
            'source_type': 'construction',
            'source_id': self.work.id,
        })
        self.assertEqual(listed.status_code, 200)
        bodies = {row['work_date']: row['body'] for row in listed.data}
        self.assertEqual(bodies['2026-10-10'], 'Ngày đầu')
        self.assertEqual(bodies['2026-10-11'], 'Ngày sau')

        self.client.force_authenticate(self.other)
        hidden = self.client.get('/api/staff-tasks/notes/', {
            'source_type': 'construction',
            'source_id': self.work.id,
        })
        self.assertEqual(hidden.status_code, 404)

    def test_day_mark_closes_only_the_last_work_day(self):
        suffix = uuid4().hex[:8]
        today = timezone.localdate()
        past = today - timedelta(days=2)
        future = today + timedelta(days=2)
        start = timezone.make_aware(datetime.combine(past, datetime.min.time()))
        end = timezone.make_aware(datetime.combine(future, datetime.max.time().replace(microsecond=0)))
        ongoing = ConstructionWork.objects.create(
            name=f'Đang làm {suffix}',
            building_name='Công trình ngày',
            leader=self.owner,
            start_date=start,
            end_date=end,
            status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=ongoing, user=self.owner, work_date=past,
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=ongoing, user=self.owner, work_date=future,
        )
        finished = ConstructionWork.objects.create(
            name=f'Ngày cuối {suffix}',
            building_name='Công trình cuối',
            leader=self.owner,
            start_date=start,
            end_date=start,
            status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=finished, user=self.owner, work_date=past,
        )
        sync_source('construction', ongoing.id)
        sync_source('construction', finished.id)
        self.client.force_authenticate(self.owner)

        blocked = self.client.post('/api/staff-tasks/day-done/', {
            'source_type': 'construction',
            'source_id': ongoing.id,
            'work_date': future.isoformat(),
            'done': True,
        }, format='json')
        self.assertEqual(blocked.status_code, 400, blocked.data)

        earlier = self.client.post('/api/staff-tasks/day-done/', {
            'source_type': 'construction',
            'source_id': ongoing.id,
            'work_date': past.isoformat(),
            'done': True,
        }, format='json')
        self.assertEqual(earlier.status_code, 200, earlier.data)
        self.assertTrue(earlier.data['done'])
        self.assertNotIn('task', earlier.data)
        listed = self.client.get('/api/staff-tasks/')
        row = next(item for item in listed.data['results'] if item['source_id'] == ongoing.id)
        self.assertIn(past.isoformat(), row['done_dates'])
        self.assertNotIn(future.isoformat(), row['done_dates'])
        ongoing.refresh_from_db()
        self.assertEqual(ongoing.status, 'in_progress')
        open_task = StaffTask.objects.get(
            source_type='construction', source_id=ongoing.id, assignee=self.owner,
        )
        self.assertIn(open_task.status, StaffTask.OPEN_STATUSES)

        cleared = self.client.post('/api/staff-tasks/notes/', {
            'source_type': 'construction',
            'source_id': ongoing.id,
            'work_date': past.isoformat(),
            'body': '',
        }, format='json')
        self.assertEqual(cleared.status_code, 200, cleared.data)
        self.assertTrue(cleared.data['done'])

        last = self.client.post('/api/staff-tasks/day-done/', {
            'source_type': 'construction',
            'source_id': finished.id,
            'work_date': past.isoformat(),
            'done': True,
        }, format='json')
        self.assertEqual(last.status_code, 200, last.data)
        self.assertEqual(last.data['task']['status'], 'done')
        finished.refresh_from_db()
        self.assertEqual(finished.status, 'completed')

        today = timezone.localdate()
        project = Project.objects.create(
            code=f'DAY-{suffix}',
            name=f'Dự án ngày {suffix}',
            status='planning',
            project_manager=self.owner,
            building_name='Công trình dự án',
            start_date=today,
            planned_end_date=today,
        )
        sync_source('project', project.id)
        marked = self.client.post('/api/staff-tasks/day-done/', {
            'source_type': 'project',
            'source_id': project.id,
            'work_date': today.isoformat(),
            'done': True,
        }, format='json')
        self.assertEqual(marked.status_code, 200, marked.data)
        self.assertTrue(marked.data['done'])
        self.assertNotIn('task', marked.data)
        project.refresh_from_db()
        self.assertEqual(project.status, 'planning')

    def test_lead_actions_write_bell_and_log(self):
        media_root = tempfile.mkdtemp()
        self.addCleanup(lambda: shutil.rmtree(media_root, ignore_errors=True))
        with override_settings(MEDIA_ROOT=media_root):
            sync_source('construction', self.work.id)
            task = StaffTask.objects.get(assignee=self.owner, source_id=self.work.id)
            photo = add_work_photo(
                self.owner,
                source_type='construction',
                source_id=self.work.id,
                work_date=date(2026, 10, 10),
                phase='during',
                caption='Hiện trường',
                uploaded=SimpleUploadedFile('site.jpg', _jpeg_bytes(), content_type='image/jpeg'),
            )
            add_work_photo(
                self.owner,
                source_type='construction',
                source_id=self.work.id,
                work_date=date(2026, 10, 10),
                phase='during',
                caption='Trùng',
                uploaded=SimpleUploadedFile('site2.jpg', _jpeg_bytes(), content_type='image/jpeg'),
            )
            self.assertEqual(photo.id, WorkPhoto.objects.get(source_id=self.work.id).id)
            self._assert_lead_notice('work_photo_uploaded', 'Đã tải ảnh hiện trường ngày 10/10/2026')

            set_task_status(task, StaffTask.STATUS_IN_PROGRESS, actor=self.owner)
            self.assertFalse(BellEvent.objects.filter(event_type='work_completed').exists())

            set_task_status(task, StaffTask.STATUS_DONE, actor=self.owner)
            # Chuông «Hoàn thành» do phiếu nguồn phát (một sự kiện), log vẫn là work_completed.
            self.assertFalse(BellEvent.objects.filter(event_type='work_completed').exists())
            self._assert_lead_notice(
                'work_completed', 'Đã xác nhận hoàn thành', bell_type='construction_work_completed',
            )
            set_task_status(task, StaffTask.STATUS_DONE, actor=self.owner)
            self.assertEqual(BellEvent.objects.filter(event_type='construction_work_completed').count(), 1)

        today = timezone.localdate()
        past = today - timedelta(days=1)
        start = timezone.make_aware(datetime.combine(past, datetime.min.time()))
        end = timezone.make_aware(datetime.combine(today, datetime.max.time().replace(microsecond=0)))
        ongoing = ConstructionWork.objects.create(
            name='Việc nhiều ngày',
            building_name='Công trình ngày',
            leader=self.owner,
            start_date=start,
            end_date=end,
            status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=ongoing, user=self.owner, work_date=past,
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=ongoing, user=self.owner, work_date=today,
        )
        sync_source('construction', ongoing.id)
        before_complete = BellEvent.objects.filter(event_type='work_completed').count()
        note, completed = mark_work_day(
            self.owner,
            source_type='construction',
            source_id=ongoing.id,
            work_date=past,
            done=True,
        )
        self.assertIsNotNone(note)
        self.assertIsNone(completed)
        self._assert_lead_notice('work_day_done', f'Đã xác nhận đã làm ngày {past.strftime("%d/%m/%Y")}')
        mark_work_day(
            self.owner,
            source_type='construction',
            source_id=ongoing.id,
            work_date=past,
            done=True,
        )
        self.assertEqual(
            BellEvent.objects.filter(event_type='work_day_done', entity_id=ongoing.id).count(),
            1,
        )
        self.assertEqual(BellEvent.objects.filter(event_type='work_completed').count(), before_complete)

    def test_photo_bells_group_per_person_job_day(self):
        """Nhiều ảnh cùng người + việc + ngày = một chuông «N ảnh», chỉ ảnh đầu gửi thông báo đẩy."""
        media_root = tempfile.mkdtemp()
        self.addCleanup(lambda: shutil.rmtree(media_root, ignore_errors=True))
        with override_settings(MEDIA_ROOT=media_root),                 patch('app.services.web_push.queue_bell_event') as queued:
            sync_source('construction', self.work.id)

            def upload(index, day):
                add_work_photo(
                    self.owner,
                    source_type='construction',
                    source_id=self.work.id,
                    work_date=day,
                    phase='during',
                    caption=f'Ảnh {index}',
                    uploaded=SimpleUploadedFile(
                        f'p{index}.jpg', _jpeg_bytes((10 * index, 60, 120)), content_type='image/jpeg',
                    ),
                )

            for index in range(1, 4):
                upload(index, date(2026, 10, 10))
            rows = BellEvent.objects.filter(event_type='work_photo_uploaded', entity_id=self.work.id)
            self.assertEqual(rows.count(), 1)
            self.assertEqual(rows.get().metadata.get('photo_count'), 3)
            self.assertEqual(queued.call_count, 1)

            # Ngày khác = chuông riêng (và một thông báo đẩy mới).
            upload(4, date(2026, 10, 11))
            self.assertEqual(rows.count(), 2)
            self.assertEqual(queued.call_count, 2)

            # Ngoài cửa sổ 30 phút = nhóm mới.
            BellEvent.objects.filter(event_type='work_photo_uploaded').update(
                created_at=timezone.now() - timedelta(minutes=31),
            )
            upload(5, date(2026, 10, 10))
            self.assertEqual(rows.count(), 3)
            self.assertEqual(rows.order_by('-id').first().metadata.get('photo_count'), 1)

    def _assert_lead_notice(self, event_type, description, bell_type=None):
        bell = BellEvent.objects.filter(event_type=bell_type or event_type).latest('id')
        log = ActivityLog.objects.filter(description=description).latest('id')
        self.assertEqual(bell.actor_id, self.owner.id)
        self.assertEqual(bell.actor_name, 'Người giữ việc')
        if bell_type is None:
            self.assertEqual(bell.metadata.get('source_label'), 'Hạng mục nhỏ')
        self.assertEqual(log.user_id, self.owner.id)
        self.assertEqual(log.module, 'construction')
        expected = 'Việc nhiều ngày' if event_type == 'work_day_done' else 'Lắp đặt'
        self.assertIn(expected, bell.entity_label)
