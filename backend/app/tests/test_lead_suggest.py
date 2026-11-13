"""Gợi ý người phụ trách cho sự cố / sửa chữa chưa giao (services/lead_suggest, 2026-11-13)."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Incident,
    Organization,
    Repair,
    SystemType,
    Timesheet,
    User,
)
from app.services.lead_suggest import suggest


def tech(username, name, department='Kỹ thuật'):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='x', full_name=name,
        role=UserRole.TECHNICIAN, employee_code=username.upper(), department=department,
    )


class LeadSuggestTests(TestCase):
    def setUp(self):
        org = Organization.objects.create(name='LS Org', code='LS-ORG')
        self.building = Building.objects.create(organization=org, name='LS Tòa A', code='LS-A', building_type='building')
        self.system = SystemType.objects.create(name='LS Camera', code='LS-CAM')
        self.familiar = tech('ls_familiar', 'An Quen Việc')
        self.busy = tech('ls_busy', 'Bình Kín Lịch')
        self.away = tech('ls_away', 'Cường Nghỉ Phép')
        today = timezone.localdate()
        # Đã xử lý sự cố cùng công trình + hệ thống
        old = Incident.objects.create(
            building=self.building, system_type=self.system, title='LS-OLD', status='resolved',
            leader=self.familiar, priority='medium',
        )
        long_ago = timezone.now() - timedelta(days=30)
        Incident.objects.filter(pk=old.pk).update(
            reported_at=long_ago, execution_start=long_ago, execution_end=long_ago, resolved_at=long_ago,
        )
        # Kín lịch hôm nay
        work = ConstructionWork.objects.create(name='LS-HM', building_name='Nơi khác', status='in_progress',
                                               start_date=today, end_date=today)
        ConstructionWorkDailyStaffing.objects.create(construction_work=work, user=self.busy, work_date=today, shift='full')
        # Nghỉ phép cả ngày hôm nay → loại
        Timesheet.objects.create(employee=self.away, year=today.year, month=today.month, day=today.day, status='LEAVE')
        self.low = Incident.objects.create(
            building=self.building, system_type=self.system, title='LS-LOW', status='open', priority='low',
        )
        self.urgent = Incident.objects.create(
            building=self.building, system_type=self.system, title='LS-URG', status='open', priority='urgent',
        )

    def test_picks_most_urgent_unassigned_and_ranks_people(self):
        data = suggest('incident')
        self.assertEqual(data['ticket']['id'], self.urgent.id)
        self.assertEqual(data['unassigned'], 2)
        names = [c['user_id'] for c in data['candidates']]
        self.assertEqual(names[0], self.familiar.id)
        self.assertIn(self.busy.id, names)
        self.assertNotIn(self.away.id, names)
        top = data['candidates'][0]
        self.assertEqual(top['today'], 'free')
        self.assertTrue(any('cùng hệ thống' in r for r in top['reasons']))
        busy = next(c for c in data['candidates'] if c['user_id'] == self.busy.id)
        self.assertEqual(busy['today'], 'busy')

    def test_job_without_daily_grid_is_not_free(self):
        """Cùng nguồn Lịch công tác: hạng mục chưa có lưới ngày (người làm + phụ trách) vẫn là có việc hôm nay."""
        today = timezone.localdate()
        worker = tech('ls_oldstyle', 'Dũng Phiếu Cũ')
        ConstructionWork.objects.create(
            name='LS-OLD-HM', building_name='Nơi khác', status='in_progress', leader=worker,
            employee_ids=[worker.id], start_date=today, end_date=today,
        )
        data = suggest('incident')
        found = [c for c in data['candidates'] if c['user_id'] == worker.id]
        if found:  # chỉ 3 người đầu được trả: nếu có mặt thì không được là «còn trống»
            self.assertNotEqual(found[0]['today'], 'free')
        from app.services.lead_suggest import _today_schedule
        load, _leave = _today_schedule(today)
        self.assertIn(load.get(worker.id), ('busy', 'half', 'lead'))
        self.assertEqual(load.get(self.busy.id), 'busy')
        self.assertIsNone(load.get(self.familiar.id))

    def test_login_account_linked_to_profile_is_not_a_second_candidate(self):
        """Tài khoản đăng nhập trỏ tới hồ sơ (cùng người) không được gợi ý riêng như người «còn trống»."""
        account = tech('ls_busy_login', 'Bình Kín Lịch')
        account.employee_code = None
        account.staff_profile = self.busy
        account.save()
        ids = [c['user_id'] for c in suggest('incident')['candidates']]
        self.assertNotIn(account.id, ids)

    def test_specific_ticket_and_nothing_left(self):
        self.assertEqual(suggest('incident', self.low.id)['ticket']['id'], self.low.id)
        Incident.objects.filter(status='open').update(leader=self.familiar)
        self.assertIsNone(suggest('incident')['ticket'])

    def test_repair_history_by_building_name(self):
        Repair.objects.create(
            equipment_name='Bơm', building_name='LS Tòa A', status='completed',
            receive_date=timezone.now(), leader=self.busy,
        )
        fresh = Repair.objects.create(
            equipment_name='Bơm', building_name='ls tòa a', status='received', receive_date=timezone.now(),
        )
        data = suggest('repair')
        self.assertEqual(data['ticket']['id'], fresh.id)
        busy = next(c for c in data['candidates'] if c['user_id'] == self.busy.id)
        self.assertEqual(busy['familiar'], 1)

    def test_external_team_only_for_incidents_at_known_sites(self):
        """Đội ngoài: không gợi ý sửa chữa; sự cố chỉ khi đã từng làm ở công trình đó."""
        stranger = tech('ls_ext_new', 'Đội Ngoài Lạ', 'Đội ngoài')
        known = tech('ls_ext_known', 'Đội Ngoài Quen', 'Đội ngoài')
        Incident.objects.create(
            building=self.building, system_type=self.system, title='LS-EXT', status='resolved',
            leader=known, priority='medium',
        )
        ids = [c['user_id'] for c in suggest('incident')['candidates']]
        self.assertIn(known.id, ids)
        self.assertNotIn(stranger.id, ids)
        Repair.objects.create(
            equipment_name='Bơm', building_name='LS Tòa A', status='completed',
            receive_date=timezone.now(), leader=known,
        )
        Repair.objects.create(equipment_name='Bơm', building_name='LS Tòa A', status='received', receive_date=timezone.now())
        ids = [c['user_id'] for c in suggest('repair')['candidates']]
        self.assertNotIn(known.id, ids)
        self.assertNotIn(stranger.id, ids)

    def test_api_permissions(self):
        client = APIClient()
        admin = User.objects.create_user(
            username='ls_admin', email='ls_admin@test.com', password='x', full_name='LS Admin', role=UserRole.ADMIN,
        )
        client.force_authenticate(admin)
        res = client.get('/api/lead-suggestions/', {'kind': 'incident'})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['ticket']['id'], self.urgent.id)
        self.assertEqual(client.get('/api/lead-suggestions/', {'kind': 'x'}).status_code, 400)
        client.force_authenticate(self.familiar)  # kỹ thuật = vai trò giới hạn → không gợi ý
        self.assertIsNone(client.get('/api/lead-suggestions/', {'kind': 'incident'}).data['ticket'])
