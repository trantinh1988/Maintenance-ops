"""Xóa phiếu nguồn → việc của nó biến mất khỏi Bảng công việc (kể cả việc đã xong / đã hủy)."""
from uuid import uuid4

from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import (
    Building,
    ConstructionWork,
    Incident,
    Organization,
    PersonnelTask,
    Project,
    Repair,
    RepairCode,
    StaffTask,
    SystemType,
    User,
)
from app.services.staff_task_service import sync_open_sources, sync_source


class StaffTaskSourceDeleteTests(TransactionTestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.suffix = suffix
        self.owner = User.objects.create_user(
            username=f'del_owner_{suffix}',
            email=f'del_owner_{suffix}@test.com',
            password='test',
            full_name='Người phụ trách',
            role=f'del_owner_{suffix}',
            permissions={'tasks': {'view': True, 'edit': False}},
        )
        org = Organization.objects.create(name=f'OrgDel {suffix}', code=f'OD-{suffix}')
        self.building = Building.objects.create(
            organization=org, name=f'Nhà {suffix}', code=f'ND-{suffix}', building_type='building',
        )
        self.system = SystemType.objects.create(name=f'Hệ {suffix}', code=f'HD-{suffix}')
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def _sources(self):
        now = timezone.now()
        return {
            'incident': Incident.objects.create(
                building=self.building, system_type=self.system, title=f'SC {self.suffix}',
                status='in_progress', leader=self.owner, priority='medium',
            ),
            'maintenance': PersonnelTask.objects.create(
                building=self.building, system_type=self.system, work_type='maintenance',
                execution_date=now, status='in_progress', leader=self.owner,
            ),
            'repair': Repair.objects.create(
                building_name=self.building.name, leader=self.owner,
                status='in_progress', receive_date=now,
            ),
            'construction': ConstructionWork.objects.create(
                name=f'HM {self.suffix}', building_name=self.building.name, leader=self.owner,
                start_date=now, end_date=now, status='in_progress',
            ),
            'project': Project.objects.create(
                name=f'DA {self.suffix}', code=f'DA-{self.suffix}', project_manager=self.owner,
            ),
        }

    def _listed(self):
        rows = []
        for status in ('assigned,in_progress', 'done,handed_over,cancelled'):
            res = self.client.get('/api/staff-tasks/', {'status': status})
            self.assertEqual(res.status_code, 200)
            rows.extend(res.data['results'])
        return {(row['source_type'], row['source_id']) for row in rows}

    def test_deleting_any_source_removes_its_tasks(self):
        sources = self._sources()
        for kind, obj in sources.items():
            sync_source(kind, obj.id)
            # Việc đã xong vẫn phải biến mất khi xóa phiếu (trước đây nằm lại ở «Đã kết thúc»).
            StaffTask.objects.filter(source_type=kind, source_id=obj.id).update(
                status=StaffTask.STATUS_DONE, completed_at=timezone.now(),
            )
        for kind, obj in sources.items():
            self.assertTrue(
                StaffTask.objects.filter(source_type=kind, source_id=obj.id).exists(), kind,
            )
        for obj in sources.values():
            obj.delete()
        for kind, obj in sources.items():
            self.assertFalse(
                StaffTask.objects.filter(source_type=kind, source_id=obj.id).exists(), kind,
            )
        listed = self._listed()
        for kind, obj in sources.items():
            self.assertNotIn((kind, obj.id), listed)

    def test_existing_orphans_are_purged_on_sync(self):
        repair = Repair.objects.create(
            building_name=self.building.name, leader=self.owner,
            status='completed', receive_date=timezone.now(),
        )
        orphan_id = repair.id
        # Xóa thẳng bằng SQL (không qua signal): mô phỏng việc mồ côi có từ trước khi có signal.
        # Mã phiếu (repair_codes, khóa ngoại tới repairs) xóa trước — ORM vốn xóa theo (CASCADE).
        RepairCode.objects.filter(repair_id=orphan_id)._raw_delete(RepairCode.objects.db)
        Repair.objects.filter(pk=orphan_id)._raw_delete(Repair.objects.db)
        StaffTask.objects.create(
            source_type='repair', source_id=orphan_id, assignee=self.owner,
            role=StaffTask.ROLE_LEAD, status=StaffTask.STATUS_DONE, title='Mồ côi',
            completed_at=timezone.now(),
        )
        sync_open_sources()
        self.assertFalse(StaffTask.objects.filter(source_type='repair', source_id=orphan_id).exists())

    def test_sync_source_of_deleted_source_purges(self):
        work = ConstructionWork.objects.create(
            name=f'HM2 {self.suffix}', building_name='X', leader=self.owner, status='in_progress',
        )
        wid = work.id
        ConstructionWork.objects.filter(pk=wid)._raw_delete(ConstructionWork.objects.db)
        StaffTask.objects.create(
            source_type='construction', source_id=wid, assignee=self.owner,
            role=StaffTask.ROLE_LEAD, status=StaffTask.STATUS_ASSIGNED, title='Mồ côi',
        )
        self.assertEqual(sync_source('construction', wid), 0)
        self.assertFalse(StaffTask.objects.filter(source_type='construction', source_id=wid).exists())
