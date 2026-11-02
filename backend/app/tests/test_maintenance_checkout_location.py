"""Thiết bị xuất cho công trình bảo trì không đi theo nhân viên sang công trình thi công."""
from datetime import date, datetime, timedelta
from uuid import uuid4

from django.test import TestCase

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    EquipmentAsset,
    EquipmentMovement,
    Organization,
    PersonnelTask,
    User,
)
from app.services.staff_presence_service import resolve_asset_live_location
from app.services.warehouse_attention import ATTENTION_WORK_DONE, attention_codes
from django.utils import timezone

from app.services.warehouse_service import (
    advance_assets_after_construction_work_completed,
    advance_assets_after_personnel_task_completed,
    resolve_borrower_assignment,
)


class MaintenanceCheckoutLocationTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org MT {suffix}', code=f'ORG-MT-{suffix}')
        self.maint_building = Building.objects.create(
            organization=self.org,
            name=f'Công trình bảo trì {suffix}',
            code=f'BLD-MT-{suffix}',
            building_type='building',
        )
        self.constr_building = Building.objects.create(
            organization=self.org,
            name=f'Công trình thi công {suffix}',
            code=f'BLD-TC-{suffix}',
            building_type='building',
        )
        self.worker = User.objects.create_user(
            username=f'mt_worker_{suffix}',
            email=f'mt_worker_{suffix}@test.com',
            password='test',
            full_name='Nhân viên giữ TB',
            role=UserRole.TECHNICIAN,
        )
        self.on_date = date(2026, 9, 30)
        self.suffix = suffix

    def _asset(self, code, *, building, holder, lifecycle):
        asset = EquipmentAsset.objects.create(
            asset_code=code,
            name=f'Thiết bị {code}',
            status='active',
            lifecycle_status=lifecycle,
            current_building=building,
            current_holder=holder,
        )
        return asset

    def _bind(self, asset, movement):
        asset.current_movement = movement
        asset.save(update_fields=['current_movement'])
        asset.refresh_from_db()
        return asset

    def test_stays_on_maintenance_when_employee_also_on_construction_same_day(self):
        task = PersonnelTask.objects.create(
            building=self.maint_building,
            work_type='maintenance',
            execution_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
            status='active',
            leader=self.worker,
        )
        ConstructionWork.objects.create(
            name='Hạng mục thi công cùng ngày',
            building_name='Công trình thi công ABC',
            status='in_progress',
            leader=self.worker,
            employee=self.worker,
            start_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
        )
        asset = self._asset(
            f'TB-MT-SAME-{self.suffix}',
            building=self.maint_building,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE,
        )
        movement = EquipmentMovement.objects.create(
            code=f'PM-SAME-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_MAINTENANCE,
            building=self.maint_building,
            personnel_task=task,
            work_context_type=EquipmentMovement.WORK_CONTEXT_PERSONNEL_TASK,
            work_context_id=task.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 30, 8, 0, 0),
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        loc = resolve_asset_live_location(asset, on_date=self.on_date)

        self.assertEqual(loc['building_name'], self.maint_building.name)
        self.assertNotIn('thi công', (loc.get('display_name') or '').lower())
        self.assertEqual(loc['priority_used'], 1)

    def test_does_not_follow_employee_to_construction_after_maintenance_day(self):
        task = PersonnelTask.objects.create(
            building=self.maint_building,
            work_type='maintenance',
            execution_date=datetime(2026, 9, 28, 8, 0, 0),
            end_date=datetime(2026, 9, 29, 17, 0, 0),
            status='active',
            leader=self.worker,
        )
        PersonnelTask.objects.create(
            building=self.constr_building,
            work_type='construction',
            execution_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
            status='active',
            leader=self.worker,
        )
        ConstructionWork.objects.create(
            name='Hạng mục thi công hôm nay',
            building_name='Công trình thi công XYZ',
            status='in_progress',
            leader=self.worker,
            start_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
        )
        asset = self._asset(
            f'TB-MT-NEXT-{self.suffix}',
            building=self.maint_building,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE,
        )
        movement = EquipmentMovement.objects.create(
            code=f'PM-NEXT-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_MAINTENANCE,
            building=self.maint_building,
            personnel_task=task,
            work_context_type=EquipmentMovement.WORK_CONTEXT_PERSONNEL_TASK,
            work_context_id=task.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 28, 8, 0, 0),
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        loc = resolve_asset_live_location(asset, on_date=self.on_date)

        self.assertEqual(loc['building_id'], self.maint_building.id)
        self.assertEqual(loc['building_name'], self.maint_building.name)
        self.assertNotEqual(loc.get('display_name'), 'Công trình thi công XYZ')
        self.assertNotEqual(loc.get('building_name'), self.constr_building.name)

    def test_construction_checkout_still_follows_construction_site(self):
        work = ConstructionWork.objects.create(
            name='Hạng mục được xuất kho',
            building_name='Công trình thi công đích',
            status='in_progress',
            leader=self.worker,
            start_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
        )
        asset = self._asset(
            f'TB-TC-{self.suffix}',
            building=None,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
        )
        movement = EquipmentMovement.objects.create(
            code=f'PM-TC-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_CONSTRUCTION,
            construction_work=work,
            work_context_type=EquipmentMovement.WORK_CONTEXT_CONSTRUCTION,
            work_context_id=work.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 30, 8, 0, 0),
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        loc = resolve_asset_live_location(asset, on_date=self.on_date)

        self.assertEqual(loc['display_name'], 'Công trình thi công đích')
        self.assertEqual(loc['priority_used'], 1)

    def test_construction_checkout_follows_next_construction_not_maintenance(self):
        ConstructionWork.objects.create(
            name='Thi công 1 đã xong',
            building_name='Công trình thi công 1',
            status='completed',
            leader=self.worker,
            start_date=datetime(2026, 9, 28, 8, 0, 0),
            end_date=datetime(2026, 9, 29, 17, 0, 0),
        )
        work2 = ConstructionWork.objects.create(
            name='Thi công 2',
            building_name='Công trình thi công 2',
            status='in_progress',
            leader=self.worker,
            start_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
        )
        PersonnelTask.objects.create(
            building=self.maint_building,
            work_type='maintenance',
            execution_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
            status='active',
            leader=self.worker,
        )
        asset = self._asset(
            f'TB-TC-NEXT-{self.suffix}',
            building=None,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
        )
        done = ConstructionWork.objects.get(name='Thi công 1 đã xong')
        movement = EquipmentMovement.objects.create(
            code=f'PM-TC-NEXT-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_CONSTRUCTION,
            construction_work=done,
            work_context_type=EquipmentMovement.WORK_CONTEXT_CONSTRUCTION,
            work_context_id=done.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 28, 8, 0, 0),
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        loc = resolve_asset_live_location(asset, on_date=self.on_date)

        self.assertEqual(loc['display_name'], 'Công trình thi công 2')
        self.assertEqual(loc['extra'].get('construction_work_id'), work2.id)
        self.assertNotEqual(loc.get('building_name'), self.maint_building.name)

    def test_construction_checkout_stays_on_last_site_when_no_next_work(self):
        done = ConstructionWork.objects.create(
            name='Thi công cuối',
            building_name='Công trình thi công cuối',
            status='completed',
            leader=self.worker,
            start_date=datetime(2026, 9, 28, 8, 0, 0),
            end_date=datetime(2026, 9, 29, 17, 0, 0),
        )
        PersonnelTask.objects.create(
            building=self.maint_building,
            work_type='maintenance',
            execution_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
            status='active',
            leader=self.worker,
        )
        asset = self._asset(
            f'TB-TC-LAST-{self.suffix}',
            building=None,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
        )
        movement = EquipmentMovement.objects.create(
            code=f'PM-TC-LAST-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_CONSTRUCTION,
            construction_work=done,
            work_context_type=EquipmentMovement.WORK_CONTEXT_CONSTRUCTION,
            work_context_id=done.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 28, 8, 0, 0),
            expected_return_at=datetime(2026, 9, 29, 17, 0, 0),
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        loc = resolve_asset_live_location(asset, on_date=self.on_date)

        self.assertEqual(loc['display_name'], 'Công trình thi công cuối')
        self.assertNotEqual(loc.get('building_name'), self.maint_building.name)

    def test_completed_construction_keeps_slip_and_flags_work_done(self):
        done = ConstructionWork.objects.create(
            name='Thi công hoàn thành',
            building_name='Công trình thi công A',
            status='completed',
            leader=self.worker,
            start_date=datetime(2026, 9, 29, 8, 0, 0),
            end_date=datetime(2026, 9, 29, 17, 0, 0),
        )
        nxt = ConstructionWork.objects.create(
            name='Thi công kế tiếp',
            building_name='Công trình thi công B',
            status='in_progress',
            leader=self.worker,
            start_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
        )
        asset = self._asset(
            f'TB-TC-ADV-{self.suffix}',
            building=None,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
        )
        movement = EquipmentMovement.objects.create(
            code=f'PM-TC-ADV-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_CONSTRUCTION,
            construction_work=done,
            work_context_type=EquipmentMovement.WORK_CONTEXT_CONSTRUCTION,
            work_context_id=done.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 29, 8, 0, 0),
            expected_return_at=datetime(2026, 9, 29, 17, 0, 0),
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        updated = advance_assets_after_construction_work_completed(done)

        movement.refresh_from_db()
        # Phiếu không bị sửa ngầm sang hạng mục kế tiếp; thủ kho thấy "Việc đã xong" để thu hồi / chuyển
        self.assertEqual(updated, 1)
        self.assertEqual(movement.construction_work_id, done.id)
        self.assertEqual(timezone.localtime(movement.expected_return_at).date(), date(2026, 9, 29))
        self.assertIn(ATTENTION_WORK_DONE, attention_codes(movement))
        self.assertNotEqual(nxt.id, movement.construction_work_id)

    def test_locked_maintenance_stays_when_next_maintenance_exists(self):
        done = PersonnelTask.objects.create(
            building=self.maint_building,
            work_type='maintenance',
            execution_date=datetime(2026, 9, 28, 8, 0, 0),
            end_date=datetime(2026, 9, 29, 17, 0, 0),
            status='completed',
            leader=self.worker,
        )
        nxt_building = Building.objects.create(
            organization=self.org,
            name=f'Bảo trì kế tiếp {self.suffix}',
            code=f'BLD-NEXT-{self.suffix}',
            building_type='building',
        )
        PersonnelTask.objects.create(
            building=nxt_building,
            work_type='maintenance',
            execution_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 10, 5, 17, 0, 0),
            status='active',
            leader=self.worker,
        )
        ConstructionWork.objects.create(
            name='Thi công cùng người',
            building_name='Công trình thi công khác',
            status='in_progress',
            leader=self.worker,
            employee=self.worker,
            start_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
        )
        asset = self._asset(
            f'TB-LOCK-MT-{self.suffix}',
            building=self.maint_building,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE,
        )
        movement = EquipmentMovement.objects.create(
            code=f'PM-LOCK-MT-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_MAINTENANCE,
            building=self.maint_building,
            personnel_task=done,
            work_context_type=EquipmentMovement.WORK_CONTEXT_PERSONNEL_TASK,
            work_context_id=done.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 28, 8, 0, 0),
            expected_return_at=datetime(2026, 9, 29, 17, 0, 0),
            location_locked=True,
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        updated = advance_assets_after_personnel_task_completed(done)
        movement.refresh_from_db()
        loc = resolve_asset_live_location(asset, on_date=self.on_date)

        self.assertEqual(updated, 1)
        self.assertEqual(movement.building_id, self.maint_building.id)
        self.assertEqual(loc['display_name'], self.maint_building.name)
        self.assertNotEqual(loc['display_name'], nxt_building.name)
        self.assertEqual(loc['source_label'], 'Cố định tại công trình')
        self.assertTrue(loc['location_locked'])

    def test_unlocked_maintenance_keeps_slip_site_after_task_done(self):
        done = PersonnelTask.objects.create(
            building=self.maint_building,
            work_type='maintenance',
            execution_date=datetime(2026, 9, 28, 8, 0, 0),
            end_date=datetime(2026, 9, 29, 17, 0, 0),
            status='completed',
            leader=self.worker,
        )
        nxt_building = Building.objects.create(
            organization=self.org,
            name=f'Bảo trì mở {self.suffix}',
            code=f'BLD-OPEN-{self.suffix}',
            building_type='building',
        )
        nxt = PersonnelTask.objects.create(
            building=nxt_building,
            work_type='maintenance',
            execution_date=datetime(2026, 10, 1, 8, 0, 0),
            end_date=timezone.now() + timedelta(days=5),
            status='active',
            leader=self.worker,
        )
        asset = self._asset(
            f'TB-OPEN-MT-{self.suffix}',
            building=self.maint_building,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE,
        )
        movement = EquipmentMovement.objects.create(
            code=f'PM-OPEN-MT-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_MAINTENANCE,
            building=self.maint_building,
            personnel_task=done,
            work_context_type=EquipmentMovement.WORK_CONTEXT_PERSONNEL_TASK,
            work_context_id=done.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 28, 8, 0, 0),
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        updated = advance_assets_after_personnel_task_completed(done)
        movement.refresh_from_db()

        self.assertEqual(updated, 1)
        self.assertEqual(movement.building_id, self.maint_building.id)
        self.assertEqual(movement.personnel_task_id, done.id)
        self.assertIn(ATTENTION_WORK_DONE, attention_codes(movement))
        # Lịch hôm nay của người giữ là công trình kế tiếp → gợi ý "Theo lịch", không đổi phiếu
        self.assertNotEqual(nxt.building_id, movement.building_id)

    def test_locked_construction_stays_on_slip_site(self):
        done = ConstructionWork.objects.create(
            name='Thi công đã ghim',
            building_name='Công trình ghim',
            status='completed',
            leader=self.worker,
            start_date=datetime(2026, 9, 28, 8, 0, 0),
            end_date=datetime(2026, 9, 29, 17, 0, 0),
        )
        ConstructionWork.objects.create(
            name='Thi công hôm nay',
            building_name='Công trình khác hôm nay',
            status='in_progress',
            leader=self.worker,
            start_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
        )
        PersonnelTask.objects.create(
            building=self.maint_building,
            work_type='maintenance',
            execution_date=datetime(2026, 9, 30, 8, 0, 0),
            end_date=datetime(2026, 9, 30, 17, 0, 0),
            status='active',
            leader=self.worker,
        )
        asset = self._asset(
            f'TB-LOCK-TC-{self.suffix}',
            building=None,
            holder=self.worker,
            lifecycle=EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
        )
        movement = EquipmentMovement.objects.create(
            code=f'PM-LOCK-TC-{self.suffix}',
            asset=asset,
            destination_type=EquipmentMovement.DEST_CONSTRUCTION,
            construction_work=done,
            work_context_type=EquipmentMovement.WORK_CONTEXT_CONSTRUCTION,
            work_context_id=done.id,
            borrower=self.worker,
            checkout_at=datetime(2026, 9, 28, 8, 0, 0),
            location_locked=True,
            status=EquipmentMovement.STATUS_OPEN,
        )
        self._bind(asset, movement)

        updated = advance_assets_after_construction_work_completed(done)
        movement.refresh_from_db()
        loc = resolve_asset_live_location(asset, on_date=self.on_date)

        self.assertEqual(updated, 1)
        self.assertEqual(movement.construction_work_id, done.id)
        self.assertEqual(loc['display_name'], 'Công trình ghim')
        self.assertEqual(loc['source_label'], 'Cố định tại công trình')
        self.assertTrue(loc['location_locked'])

    def test_construction_borrower_context_fills_assigned_work(self):
        now = timezone.now()
        ConstructionWork.objects.create(
            name='Hạng mục cũ',
            building_name='Công trình cũ',
            status='in_progress',
            leader=self.worker,
            start_date=now - timedelta(days=20),
            end_date=now - timedelta(days=2),
        )
        current = ConstructionWork.objects.create(
            name='Hạng mục đang giao',
            building_name='Công trình đang giao',
            status='in_progress',
            employee=self.worker,
            start_date=now - timedelta(hours=2),
            end_date=now + timedelta(days=3),
        )

        data = resolve_borrower_assignment(self.worker.id, EquipmentMovement.DEST_CONSTRUCTION)

        self.assertEqual(data['construction_work_id'], current.id)
        self.assertEqual(data['building_name'], 'Công trình đang giao')
        self.assertIn('Công trình đang giao', data['purpose_label'])
