"""
Renewed maintenance contracts must not inherit đợt dates from the previous HĐ.
"""
from datetime import date, datetime
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from app.constants import UserRole
from app.models import (
    Building,
    MaintenancePlan,
    MaintenancePlanItem,
    MaintenanceSchedule,
    Organization,
    PersonnelTask,
    SystemType,
    User,
)
from app.views import (
    BuildingViewSet,
    _build_contract_maintenance_batches,
    _build_schedule_tasks_dot_map,
    _expand_schedule_contract_period_index,
    _plan_item_usable_for_contract_batches,
)


class RenewedContractBatchesTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org RN {suffix}', code=f'ORG-RN-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name=f'Building RN {suffix}',
            code=f'BLD-RN-{suffix}',
            building_type='building',
        )
        self.system = SystemType.objects.create(
            code=f'SYS-RN-{suffix}',
            name=f'System RN {suffix}',
        )
        self.admin = User.objects.create_user(
            username=f'rn_admin_{suffix}',
            email=f'rn_admin_{suffix}@test.com',
            password='test',
            full_name='RN Admin',
            role=UserRole.ADMIN,
        )

        # HĐ cũ: 2025-01-01 → 2025-12-31, chu kỳ 3 tháng
        self.old_schedule = MaintenanceSchedule.objects.create(
            building=self.building,
            system_type=self.system,
            cycle_months=3,
            last_maintenance_date=date(2025, 1, 1),
            next_maintenance_date=date(2025, 12, 31),
            status='active',
        )
        self.old_plan = MaintenancePlan.objects.create(
            schedule=self.old_schedule,
            start_date=date(2025, 1, 1),
            end_date=date(2025, 12, 31),
            status='active',
        )
        MaintenancePlanItem.objects.create(
            plan=self.old_plan,
            so_thu_tu_dot=1,
            chu_ky_thang=3,
            ngay_du_kien=date(2025, 1, 1),
            trang_thai='done',
        )
        self.old_task = PersonnelTask.objects.create(
            building=self.building,
            system_type=self.system,
            work_type='maintenance',
            so_thu_tu_dot=1,
            execution_date=timezone.make_aware(datetime(2025, 1, 5, 8, 0, 0)),
            end_date=timezone.make_aware(datetime(2025, 1, 6, 17, 0, 0)),
            status='completed',
            leader=self.admin,
            description='Old contract batch 1',
        )

        # HĐ gia hạn: 2026-01-01 → 2026-12-31
        self.new_schedule = MaintenanceSchedule.objects.create(
            building=self.building,
            system_type=self.system,
            cycle_months=3,
            last_maintenance_date=date(2026, 1, 1),
            next_maintenance_date=date(2026, 12, 31),
            status='active',
        )
        self.new_plan = MaintenancePlan.objects.create(
            schedule=self.new_schedule,
            start_date=date(2026, 1, 1),
            end_date=date(2026, 12, 31),
            status='active',
        )
        # Plan item bị nhiễm ngày HĐ cũ (bug trước khi fix)
        self.polluted_item = MaintenancePlanItem.objects.create(
            plan=self.new_plan,
            so_thu_tu_dot=1,
            chu_ky_thang=3,
            ngay_du_kien=date(2025, 1, 5),
            trang_thai='done',
            ghi_chu='polluted from old HĐ',
        )

    def test_expand_index_includes_sister_schedule_outside_year_filter(self):
        # Chỉ đưa HĐ mới vào tập "đã lọc năm 2026"
        plan_map = {self.new_schedule.id: self.new_plan}
        index = _expand_schedule_contract_period_index([self.new_schedule], plan_map)
        periods = index.get((self.building.id, self.system.id), [])
        schedule_ids = {p['schedule_id'] for p in periods}
        self.assertIn(self.old_schedule.id, schedule_ids)
        self.assertIn(self.new_schedule.id, schedule_ids)

    def test_old_task_not_attached_to_renewed_schedule(self):
        index = _expand_schedule_contract_period_index(
            [self.new_schedule],
            {self.new_schedule.id: self.new_plan},
        )
        self.assertTrue(any(
            p['schedule_id'] == self.old_schedule.id
            for p in index[(self.building.id, self.system.id)]
        ))

        pair_key = (self.building.id, self.system.id)
        active_tasks_map = {pair_key: [self.old_task]}
        historical_tasks_map = {pair_key: [self.old_task]}
        dot_map = _build_schedule_tasks_dot_map(
            pair_key,
            active_tasks_map,
            historical_tasks_map,
            self.new_schedule,
            date(2026, 1, 1),
            date(2026, 12, 31),
            index.get(pair_key, []),
        )
        self.assertIsNone(dot_map.get(1))

    def test_polluted_plan_item_not_usable_for_new_contract(self):
        usable = _plan_item_usable_for_contract_batches(
            self.polluted_item,
            date(2026, 1, 1),
            date(2026, 12, 31),
            schedule=self.new_schedule,
            building=self.building,
            system_type=self.system,
            max_dots=4,
        )
        self.assertFalse(usable)

    def test_build_batches_uses_new_contract_anchor(self):
        batches = _build_contract_maintenance_batches(
            date(2026, 1, 1),
            date(2026, 12, 31),
            3,
            {},
            {},
        )
        self.assertGreaterEqual(len(batches), 1)
        self.assertEqual(batches[0]['so_thu_tu_dot'], 1)
        self.assertEqual(batches[0]['start_date'], date(2026, 1, 1))
        self.assertFalse(batches[0]['is_completed'])

    def test_system_details_card_shows_new_contract_dates(self):
        factory = APIRequestFactory()
        request = factory.get(
            f'/api/buildings/{self.building.id}/systems/{self.system.id}/details/',
            {'schedule_id': self.new_schedule.id},
        )
        force_authenticate(request, user=self.admin)
        view = BuildingViewSet.as_view({'get': 'system_details'})
        response = view(request, pk=str(self.building.id), system_type_id=str(self.system.id))
        self.assertEqual(response.status_code, 200)
        batches = response.data.get('maintenance_batches') or []
        self.assertGreaterEqual(len(batches), 1)
        first = batches[0]
        self.assertEqual(first['so_thu_tu_dot'], 1)
        self.assertEqual(first['start_date'], date(2026, 1, 1))
        self.assertFalse(first['is_completed'])
