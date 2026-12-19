"""Bảo trì & Sửa chữa: luật «cần xử lý» (services/incidents_repairs_kpi.py, maintenance_dispatch.py),
`?attention=` của danh sách khớp số trên thẻ, doanh thu theo ngày ghi nhận, API Tổng quan / Điều phối."""
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building,
    Incident,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Repair,
    SystemType,
    User,
)

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'ir-overview-tests'}}


def _ids(res):
    data = res.data.get('results', res.data) if isinstance(res.data, dict) else res.data
    return sorted(row['id'] for row in data)


@override_settings(CACHES=LOCMEM)
class _Base(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.now = timezone.now()
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='ir_admin', email='ir_admin@test.com', password='x', full_name='IR Admin', role=UserRole.ADMIN,
        )
        self.leader = User.objects.create_user(
            username='ir_tech', email='ir_tech@test.com', password='x', full_name='IR Tech',
            role=UserRole.TECHNICIAN, employee_code='IRT01',
        )
        self.client.force_authenticate(user=self.admin)
        org = Organization.objects.create(name='Org IR', code='ORGIR')
        self.building = Building.objects.create(organization=org, name='CT IR', code='IR-B1', building_type='building')
        self.other_building = Building.objects.create(organization=org, name='CT IR 2', code='IR-B2', building_type='building')
        self.system = SystemType.objects.create(code='ir-cam', name='Camera IR')

    def _incident(self, hours_ago, priority='medium', status='open', leader=True, building=None, **kw):
        inc = Incident.objects.create(
            building=building or self.building, system_type=self.system, title=f'SC-{Incident.objects.count() + 1}',
            priority=priority, status=status, leader=self.leader if leader else None, **kw,
        )
        Incident.objects.filter(pk=inc.pk).update(reported_at=self.now - timedelta(hours=hours_ago))
        inc.refresh_from_db()
        return inc

    def _repair(self, status='received', due_days=None, **kw):
        defaults = dict(
            building_name='CT IR', equipment_name='Đầu ghi', status=status,
            receive_date=self.now - timedelta(days=5),
            expected_return_date=(self.now + timedelta(days=due_days)) if due_days is not None else None,
            leader=self.leader,
        )
        defaults.update(kw)
        return Repair.objects.create(**defaults)


class IncidentAttentionTests(_Base):
    def test_overdue_by_sla_and_by_scheduled_end(self):
        late_medium = self._incident(30)                           # Trung bình 24 giờ → quá
        ok_low = self._incident(30, priority='low')               # Thấp 72 giờ → chưa
        late_urgent = self._incident(5, priority='urgent')        # Khẩn cấp 4 giờ → quá
        scheduled = self._incident(30, execution_end=self.now + timedelta(hours=3))  # đã hẹn giờ kết thúc
        missed_end = self._incident(1, execution_end=self.now - timedelta(hours=1))
        self._incident(100, status='resolved')                    # đã xong không tính

        res = self.client.get('/api/incidents/', {'attention': 'overdue', 'page_size': 50})
        self.assertEqual(_ids(res), sorted([late_medium.id, late_urgent.id, missed_end.id]))
        self.assertNotIn(ok_low.id, _ids(res))
        self.assertNotIn(scheduled.id, _ids(res))

        kpi = self.client.get('/api/incidents/kpi-summary/').data['attention']
        self.assertEqual(kpi['overdue'], 3)
        self.assertEqual(kpi['open'], 5)

    def test_unassigned_urgent_and_repeat_match_list(self):
        self._incident(1, leader=False)
        self._incident(1, priority='high')
        self._incident(200, status='resolved')
        self._incident(400, status='resolved', building=self.other_building)  # chỉ 1 lần ở CT khác
        kpi = self.client.get('/api/incidents/kpi-summary/').data['attention']
        for key in ('unassigned', 'urgent', 'repeat'):
            res = self.client.get('/api/incidents/', {'attention': key, 'page_size': 50})
            self.assertEqual(len(_ids(res)), kpi[key], key)
        self.assertEqual(kpi['unassigned'], 1)
        self.assertEqual(kpi['urgent'], 1)
        self.assertEqual((kpi['repeat'], kpi['repeat_pairs']), (3, 1))

    def test_repeat_groups_match_attention_and_show_root_task(self):
        """Lộ trình E11: nhóm lặp lại theo công trình + hệ thống, đếm khớp ?attention=repeat."""
        a = self._incident(5)
        b = self._incident(50, status='resolved')
        self._incident(24 * 100, status='resolved')                 # ngoài 90 ngày
        self._incident(3, building=self.other_building)             # chỉ 1 lần ở CT khác
        data = self.client.get('/api/incidents/repeat-groups/').data
        kpi = self.client.get('/api/incidents/kpi-summary/').data['attention']
        self.assertEqual(data['total'], kpi['repeat'])
        self.assertEqual(len(data['groups']), kpi['repeat_pairs'])
        group = data['groups'][0]
        self.assertEqual((group['building_id'], group['system_type_id'], group['count']),
                         (self.building.id, self.system.id, 2))
        self.assertEqual([i['id'] for i in group['incidents']], [a.id, b.id])  # mới nhất trước
        self.assertEqual(group['last_leader_name'], 'IR Tech')
        self.assertIsNone(group['root_task'])

        root = self._incident(0, error_description=f'{data["root_prefix"]} Camera IR lặp 2 lần / 90 ngày')
        group = self.client.get('/api/incidents/repeat-groups/').data['groups'][0]
        self.assertEqual(group['root_task']['id'], root.id)

    def test_list_returns_deadline(self):
        inc = self._incident(2, priority='high')
        res = self.client.get('/api/incidents/', {'page_size': 50})
        row = next(r for r in res.data['results'] if r['id'] == inc.id)
        self.assertTrue(row['deadline'].startswith((inc.reported_at + timedelta(hours=8)).isoformat()[:16]))


class RepairAttentionTests(_Base):
    def test_attention_filters_match_kpi(self):
        overdue = self._repair(due_days=-2)
        self._repair(status='in_progress', due_days=3)
        no_due = self._repair()
        unassigned = self._repair(leader=None, assigned_to_ids=[])
        not_returned = self._repair(status='completed', repair_location='at_company')
        self._repair(status='completed', repair_location='at_site')
        no_cost = self._repair(status='returned', is_chargeable=True, actual_cost=None)
        self._repair(status='returned', is_chargeable=True, actual_cost=Decimal('500000'))

        kpi = self.client.get('/api/repairs/kpi-summary/').data['attention']
        expected = {
            'overdue': [overdue.id],
            'no_due': sorted([no_due.id, unassigned.id]),
            'unassigned': [unassigned.id],
            'not_returned': [not_returned.id],
            'no_cost': [no_cost.id],
        }
        for key, ids in expected.items():
            res = self.client.get('/api/repairs/', {'attention': key, 'page_size': 50})
            self.assertEqual(_ids(res), ids, key)
            self.assertEqual(kpi[key], len(ids), key)
        self.assertEqual((kpi['open'], kpi['received'], kpi['in_progress']), (4, 3, 1))

    def test_return_overdue_after_three_days(self):
        """Lộ trình E3: chờ trả khách > 3 ngày tính từ «Hoàn thành lúc» → return_overdue."""
        old = self._repair(status='completed', repair_location='at_company')
        fresh = self._repair(status='completed', repair_location='at_company')
        Repair.objects.filter(pk=old.pk).update(actual_return_date=self.now - timedelta(days=4))
        Repair.objects.filter(pk=fresh.pk).update(actual_return_date=self.now - timedelta(days=1))

        kpi = self.client.get('/api/repairs/kpi-summary/').data['attention']
        self.assertEqual(kpi['not_returned'], 2)
        self.assertEqual(kpi['not_returned_overdue'], 1)
        rows = {r['id']: r for r in self.client.get(
            '/api/repairs/', {'attention': 'not_returned', 'page_size': 50}).data['results']}
        self.assertTrue(rows[old.id]['return_overdue'])
        self.assertEqual(rows[old.id]['return_wait_days'], 4)
        self.assertFalse(rows[fresh.id]['return_overdue'])
        detail = self.client.get(f'/api/repairs/{old.id}/').data
        self.assertTrue(detail['return_overdue'])

    def test_status_in(self):
        a = self._repair(status='completed')
        b = self._repair(status='returned')
        self._repair(status='received')
        res = self.client.get('/api/repairs/', {'status_in': 'completed,returned', 'page_size': 50})
        self.assertEqual(_ids(res), sorted([a.id, b.id]))


class RevenueByRecognitionDateTests(_Base):
    def test_year_follows_revenue_date_not_receive_date(self):
        year = self.now.year
        tz = timezone.get_current_timezone()
        received_last_year = timezone.datetime(year - 1, 12, 20, 9, tzinfo=tz)
        returned_this_year = timezone.datetime(year, 1, 5, 9, tzinfo=tz)
        r = self._repair(
            status='returned', is_chargeable=True, actual_cost=Decimal('1000000'),
            receive_date=received_last_year, actual_return_date=returned_this_year,
        )
        self._repair(
            status='returned', is_chargeable=True, actual_cost=Decimal('400000'),
            receive_date=timezone.datetime(year - 1, 1, 3, 9, tzinfo=tz),
            actual_return_date=timezone.datetime(year - 1, 1, 10, 9, tzinfo=tz),
        )
        self._repair(status='in_progress', is_chargeable=True, estimated_cost=Decimal('700000'))

        res = self.client.get('/api/repairs/', {'revenue_only': 1, 'operating_year': year, 'page_size': 50})
        self.assertEqual(_ids(res), [r.id])

        summary = self.client.get('/api/repairs/revenue-summary/', {'operating_year': year, 'month': 1}).data
        self.assertEqual(summary['count'], 1)
        self.assertEqual(Decimal(str(summary['total_cost'])), Decimal('1000000'))
        self.assertEqual(Decimal(str(summary['previous']['total_cost'])), Decimal('400000'))
        self.assertEqual(len(summary['by_month']), 12)
        self.assertEqual(summary['by_month'][0]['count'], 1)
        self.assertEqual(summary['pipeline']['count'], 1)
        self.assertEqual(Decimal(str(summary['pipeline']['estimated'])), Decimal('700000'))


class DispatchTaskAttentionTests(_Base):
    def _task(self, start_offset, end_offset, status='in_progress', staffed=False):
        today = timezone.localdate()
        task = PersonnelTask.objects.create(
            building=self.building, work_type='maintenance', system_type=self.system, so_thu_tu_dot=1,
            execution_date=timezone.make_aware(timezone.datetime.combine(today + timedelta(days=start_offset), timezone.datetime.min.time())),
            end_date=timezone.make_aware(timezone.datetime.combine(today + timedelta(days=end_offset), timezone.datetime.min.time())),
            leader=self.leader, status=status,
        )
        if staffed:
            PersonnelTaskDailyStaffing.objects.create(
                personnel_task=task, user=self.leader, work_date=today + timedelta(days=start_offset),
            )
        return task

    def test_task_attention_filters(self):
        today_task = self._task(-1, 1, staffed=True)
        upcoming = self._task(3, 4, staffed=True)
        late = self._task(-5, -2, staffed=True)
        no_staff = self._task(0, 0)
        self._task(-10, -8, status='completed')

        def ids(attention):
            res = self.client.get('/api/personnel/tasks/', {
                'work_type': 'maintenance', 'attention': attention, 'exclude_from_execution_plan': 1, 'page_size': 50,
            })
            data = res.data.get('results', res.data) if isinstance(res.data, dict) else res.data
            return sorted(r['id'] for r in data)

        self.assertEqual(ids('today'), sorted([today_task.id, no_staff.id]))
        self.assertEqual(ids('upcoming'), [upcoming.id])
        self.assertEqual(ids('late'), [late.id])
        self.assertEqual(ids('no_staff'), [no_staff.id])
        self.assertEqual(len(ids('active')), 4)

        with mock.patch('app.services.maintenance_overview.load_batches', return_value=[]):
            res = self.client.get('/api/maintenance-overview/dispatch/', {'cache_ttl': 0})
        self.assertEqual(res.status_code, 200)
        tasks = res.data['tasks']
        self.assertEqual(
            {k: tasks[k] for k in ('active', 'today', 'upcoming', 'late', 'no_staff')},
            {'active': 4, 'today': 2, 'upcoming': 1, 'late': 1, 'no_staff': 1},
        )
        # 4 bước: chưa có người = Lên lịch · có người chưa tới ngày = Có người làm · có người đã tới ngày = Đang làm
        self.assertEqual(
            (tasks['step_scheduled'], tasks['step_staffed'], tasks['step_working']), (1, 1, 2),
        )
        self.assertEqual(res.data['rounds']['need_total'], 0)


class OverviewApiTests(_Base):
    def test_overview_blocks_and_insights(self):
        self._incident(30)
        self._repair(due_days=-1)
        res = self.client.get('/api/incidents-repairs-overview/', {'year': self.now.year})
        self.assertEqual(res.status_code, 200)
        for block in ('incidents', 'repairs', 'revenue'):
            self.assertIsNotNone(res.data[block], block)
        # Bảo trì đã có Tổng quan riêng, không lặp ở trang này
        self.assertNotIn('maintenance', res.data)
        self.assertFalse(any(i['target'] == 'maintenance' for i in res.data['insights']))
        self.assertEqual(len(res.data['incidents']['by_month']), 12)
        keys = {i['key'] for i in res.data['insights']}
        self.assertIn('i_overdue', keys)
        self.assertIn('r_overdue', keys)
        self.assertEqual(res.data['insights'][0]['severity'], 'danger')

    def test_blocks_follow_permissions(self):
        keeper = User.objects.create_user(
            username='ir_keeper', email='ir_keeper@test.com', password='x', role='warehouse_keeper',
        )
        self.client.force_authenticate(user=keeper)
        res = self.client.get('/api/incidents-repairs-overview/')
        if res.status_code == 200:
            # Vai trò có quyền xem một phần: khối không có quyền phải là None
            for block, allowed in res.data['can_view'].items():
                self.assertEqual(res.data[block] is not None, allowed, block)
        else:
            self.assertEqual(res.status_code, 403)
