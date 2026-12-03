"""Bỏ / gộp đợt bảo trì trễ (services/round_waivers.py, lộ trình D2)."""
from datetime import date, timedelta

from dateutil.relativedelta import relativedelta
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Building, BuildingSystemType, MaintenanceRoundWaiver, MaintenanceSchedule, Organization, SystemType, User
from app.services.maintenance_overview import schedule_states
from app.services.round_waivers import apply_waivers

TODAY = date(2026, 10, 24)
LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'round-waiver-tests'}}


def _batch(dot, start, end, status='planned'):
    return {
        'id': dot * 100, 'schedule_id': 1, 'building_id': 10, 'building_name': 'CT 10',
        'building_status': 'active', 'system_type_id': 1, 'system_type_name': 'HT 1',
        'so_thu_tu_dot': dot, 'chu_ky_thang': 3, 'ngay_bat_dau': start, 'ngay_du_kien': start,
        'ngay_ket_thuc': end, 'trang_thai': status, 'ngay_thuc_hien': None,
        'start_date_hd': '2026-01-01', 'end_date_hd': '2026-12-31',
        'personnel_task_id': None, 'leader_name': None,
    }


def _contract():
    return [
        _batch(1, '2026-01-01', '2026-03-31', 'done'),
        _batch(2, '2026-04-01', '2026-06-30', 'done'),
        _batch(3, '2026-07-01', '2026-09-30'),
        _batch(4, '2026-10-01', '2026-12-31'),
    ]


class WaivedRoundStateTests(SimpleTestCase):
    def test_waived_round_no_longer_overdue(self):
        before = schedule_states(_contract(), TODAY)[0]
        self.assertEqual((before['state'], before['dot'], before['missed']), ('overdue', 3, 2))

        waived = apply_waivers(_contract(), {(1, 3): {'kind': 'skip', 'reason': 'Khách đổi lịch'}})
        after = schedule_states(waived, TODAY)[0]
        # Đợt 3 đã duyệt bỏ → đợt 4 (bắt đầu 01/10) là đợt theo dõi
        self.assertEqual((after['state'], after['dot'], after['missed']), ('overdue', 4, 1))
        self.assertEqual(after['waived_dots'], 1)
        self.assertEqual(after['done_dots'], 2)

    def test_all_pending_waived_is_complete(self):
        waived = apply_waivers(_contract(), {(1, 3): {'kind': 'merge'}, (1, 4): {'kind': 'skip'}})
        self.assertEqual(schedule_states(waived, TODAY)[0]['state'], 'complete')

    def test_apply_does_not_touch_source(self):
        src = _contract()
        apply_waivers(src, {(1, 3): {'kind': 'skip'}})
        self.assertNotIn('waived', src[2])


@override_settings(CACHES=LOCMEM)
class RoundWaiverApiTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        today = date.today()
        org = Organization.objects.create(name='Org RW', code='ORGRW')
        cat = Building.objects.create(organization=org, name='DM RW', code='RW-CAT', building_type='category')
        zone = Building.objects.create(organization=org, parent=cat, name='KV RW', code='RW-Z', building_type='zone')
        self.building = Building.objects.create(
            organization=org, parent=zone, name='CT RW', code='RW-B1', building_type='building',
        )
        system = SystemType.objects.create(code='rw-cam', name='Camera RW')
        BuildingSystemType.objects.create(building=self.building, system_type=system)
        # HĐ bắt đầu 4 tháng trước, chu kỳ 3 tháng → đợt 1 và đợt 2 đã qua ngày đến hạn mà chưa làm
        start = today - relativedelta(months=4)
        self.schedule = MaintenanceSchedule.objects.create(
            building=self.building, system_type=system, cycle_months=3,
            last_maintenance_date=start,
            next_maintenance_date=start + relativedelta(years=1) - timedelta(days=1),
        )
        self.proposer = User.objects.create_user(
            username='rw_a', email='rw_a@t.com', password='x', full_name='RW A', role=UserRole.ADMIN,
        )
        self.reviewer = User.objects.create_user(
            username='rw_b', email='rw_b@t.com', password='x', full_name='RW B', role=UserRole.ADMIN,
        )
        self.tech = User.objects.create_user(
            username='rw_t', email='rw_t@t.com', password='x', full_name='RW T', role=UserRole.TECHNICIAN,
        )
        self.client = APIClient()

    def _states(self):
        self.client.force_authenticate(self.proposer)
        res = self.client.get('/api/maintenance-overview/states/', {'cache_ttl': 0})
        self.assertEqual(res.status_code, 200)
        return res.data['rows']

    def _propose(self, user, **data):
        self.client.force_authenticate(user)
        payload = {'schedule_id': self.schedule.id, 'dot': 1, 'kind': 'merge',
                   'reason': 'Khách xin gộp đợt 1 vào đợt 2'}
        payload.update(data)
        return self.client.post('/api/maintenance-round-waivers/', payload, format='json')

    def test_flow_propose_review_and_overview_changes(self):
        before = self._states()[0]
        self.assertEqual((before['state'], before['dot']), ('overdue', 1))

        res = self._propose(self.proposer)
        self.assertEqual(res.status_code, 201, res.data)
        wid = res.data['id']
        self.assertFalse(res.data['can_review'])  # người đề xuất không tự duyệt
        # Chờ duyệt chưa có tác dụng
        self.assertEqual(self._states()[0]['dot'], 1)

        self.client.force_authenticate(self.proposer)
        res = self.client.post(f'/api/maintenance-round-waivers/{wid}/review/', {'approve': True}, format='json')
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data['code'], 'self_review')

        self.client.force_authenticate(self.reviewer)
        res = self.client.post(f'/api/maintenance-round-waivers/{wid}/review/', {'approve': True}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['status'], 'approved')

        after = self._states()[0]
        self.assertEqual(after['dot'], 2)
        self.assertEqual(after['waived_dots'], 1)

        # Bỏ duyệt → đợt 1 quay lại
        self.client.force_authenticate(self.reviewer)
        self.assertEqual(self.client.delete(f'/api/maintenance-round-waivers/{wid}/').status_code, 204)
        self.assertEqual(self._states()[0]['dot'], 1)

    def test_reason_required_and_duplicate_blocked(self):
        res = self._propose(self.proposer, reason='ngắn')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self._propose(self.proposer).status_code, 201)
        res = self._propose(self.reviewer)
        self.assertEqual(res.status_code, 409)

    def test_reject_needs_note_and_allows_new_proposal(self):
        wid = self._propose(self.proposer).data['id']
        self.client.force_authenticate(self.reviewer)
        url = f'/api/maintenance-round-waivers/{wid}/review/'
        self.assertEqual(self.client.post(url, {'approve': False}, format='json').status_code, 400)
        res = self.client.post(url, {'approve': False, 'note': 'Vẫn phải làm đợt 1'}, format='json')
        self.assertEqual(res.data['status'], 'rejected')
        self.assertEqual(self._propose(self.proposer).status_code, 201)
        self.assertEqual(MaintenanceRoundWaiver.objects.count(), 1)

    def test_technician_cannot_propose(self):
        res = self._propose(self.tech)
        self.assertIn(res.status_code, (403,))
