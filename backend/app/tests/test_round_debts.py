"""Nợ đợt của HĐ bảo trì đã hết hạn + làm bù (maintenance_overview.schedule_debts, services/round_debts.py)."""
import io
from datetime import date, datetime, time, timedelta

from dateutil.relativedelta import relativedelta
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building, BuildingSystemType, MaintenanceMakeupRound, MaintenanceSchedule, Organization, PersonnelTask,
    SystemType, User,
)
from app.services.maintenance_overview import (
    _round_status, debt_dots, load_batches, schedule_debts, schedule_states,
)
from app.services.round_waivers import apply_waivers

TODAY = date(2026, 12, 5)
LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'round-debt-tests'}}


def _batch(dot, start, status='planned', schedule_id=1, hd=('2025-12-01', '2026-11-30'), done_on=None):
    return {
        'id': schedule_id * 100 + dot, 'schedule_id': schedule_id, 'building_id': 10, 'building_name': 'Sheraton',
        'building_status': 'active', 'system_type_id': 1, 'system_type_name': 'Camera',
        'so_thu_tu_dot': dot, 'chu_ky_thang': 4, 'ngay_bat_dau': start, 'ngay_du_kien': start,
        'ngay_ket_thuc': None, 'trang_thai': status, 'ngay_thuc_hien': done_on,
        'start_date_hd': hd[0], 'end_date_hd': hd[1], 'personnel_task_id': None, 'leader_name': None,
    }


def _sheraton():
    """Ảnh chụp người dùng: HĐ 01/12/2025 – 30/11/2026, chu kỳ 4 tháng, đợt 3 (01/10/2026) chưa làm."""
    return [
        _batch(1, '2026-01-28', 'done', done_on='2026-01-28'),
        _batch(2, '2026-06-06', 'done', done_on='2026-06-06'),
        _batch(3, '2026-10-01'),
    ]


class DebtRuleTests(SimpleTestCase):
    def test_expired_contract_with_unworked_round_is_debt(self):
        rows = schedule_debts(_sheraton(), TODAY)
        self.assertEqual(len(rows), 1)
        r = rows[0]
        self.assertEqual((r['state'], r['owed_dots'], r['due_date'], r['days']), ('owed', [3], '2026-10-01', -65))
        self.assertFalse(r['renewed'])
        self.assertFalse(r['scheduled'])
        # Không lẫn vào Quá hạn / Tới hạn của HĐ còn hiệu lực
        self.assertEqual(schedule_states(_sheraton(), TODAY), [])

    def test_renewed_contract_still_owes(self):
        new = [_batch(1, '2026-12-01', schedule_id=2, hd=('2026-12-01', '2027-11-30'))]
        rows = schedule_debts(_sheraton() + new, TODAY)
        self.assertEqual([r['schedule_id'] for r in rows], [1])
        self.assertTrue(rows[0]['renewed'])

    def test_waived_round_clears_debt(self):
        for kind in ('skip', 'merge'):
            waived = apply_waivers(_sheraton(), {(1, 3): {'kind': kind, 'reason': 'Khách đồng ý'}})
            self.assertEqual(schedule_debts(waived, TODAY), [], kind)

    def test_round_before_worked_round_is_merged_not_owed(self):
        batches = _sheraton()
        batches[1]['trang_thai'] = 'planned'
        batches[1]['ngay_thuc_hien'] = None
        batches[2]['trang_thai'] = 'done'
        self.assertEqual(schedule_debts(batches, TODAY), [])
        self.assertEqual(_round_status(batches[1], TODAY, True, debt_dots(batches, date(2026, 11, 30))), 'merged')

    def test_makeup_in_progress_keeps_debt_as_scheduled(self):
        batches = _sheraton()
        batches[2].update(trang_thai='in_progress', ngay_thuc_hien='2026-12-10', personnel_task_id=77)
        r = schedule_debts(batches, TODAY)[0]
        self.assertEqual((r['owed_dots'], r['scheduled'], r['dot_task_id'], r['task_start']), ([3], True, 77, '2026-12-10'))
        self.assertFalse(r['started'])
        self.assertEqual(_round_status(batches[2], TODAY, True, {3}), 'scheduled')

    def test_round_status_on_detail_page(self):
        owed = debt_dots(_sheraton(), date(2026, 11, 30))
        self.assertEqual(_round_status(_sheraton()[2], TODAY, True, owed), 'owed')
        # Khung chuẩn đợt 4 bắt đầu 01/12/2026 > ngày hết HĐ → ngoài thời hạn, không phải nợ
        extra = _batch(4, '2026-12-01')
        self.assertEqual(debt_dots(_sheraton() + [extra], date(2026, 11, 30)), {3})
        self.assertEqual(_round_status(extra, TODAY, True, owed), 'out_of_term')
        # HĐ còn hiệu lực: luật cũ
        self.assertEqual(_round_status(_sheraton()[2], date(2026, 10, 20), False), 'overdue')

    def test_live_contract_is_not_debt(self):
        self.assertEqual(schedule_debts(_sheraton(), date(2026, 11, 20)), [])


@override_settings(CACHES=LOCMEM)
class MakeupApiTests(TestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.today = date.today()
        org = Organization.objects.create(name='Org RD', code='ORGRD')
        cat = Building.objects.create(organization=org, name='DM RD', code='RD-CAT', building_type='category')
        zone = Building.objects.create(organization=org, parent=cat, name='KV RD', code='RD-Z', building_type='zone')
        self.building = Building.objects.create(
            organization=org, parent=zone, name='CT RD', code='RD-B1', building_type='building',
        )
        self.system = SystemType.objects.create(code='rd-cam', name='Camera RD')
        BuildingSystemType.objects.create(building=self.building, system_type=self.system)
        # HĐ cũ: hết hạn 1 tháng trước, chu kỳ 4 tháng → 3 đợt, đều chưa làm
        old_end = self.today - relativedelta(months=1)
        old_start = old_end - relativedelta(years=1) + timedelta(days=1)
        self.old = MaintenanceSchedule.objects.create(
            building=self.building, system_type=self.system, cycle_months=4,
            last_maintenance_date=old_start, next_maintenance_date=old_end,
        )
        # HĐ gia hạn còn hiệu lực
        self.new = MaintenanceSchedule.objects.create(
            building=self.building, system_type=self.system, cycle_months=4,
            last_maintenance_date=old_end + timedelta(days=1),
            next_maintenance_date=old_end + relativedelta(years=1),
        )
        self.admin = User.objects.create_user(
            username='rd_admin', email='rd_a@t.com', password='x', full_name='RD Admin', role=UserRole.ADMIN,
        )
        self.lead = User.objects.create_user(
            username='rd_lead', email='rd_l@t.com', password='x', full_name='RD Lead',
            role=UserRole.TECHNICIAN, employee_code='RD01',
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def _bump(self):
        from app.services.list_cache import bump_from_schedules_cache_version

        bump_from_schedules_cache_version()

    def _debt(self):
        self._bump()
        rows = [r for r in schedule_debts(load_batches(), self.today) if r['schedule_id'] == self.old.id]
        return rows[0] if rows else None

    def _batch_of(self, schedule, dot):
        return next(
            x for x in load_batches() if x['schedule_id'] == schedule.id and int(x['so_thu_tu_dot']) == dot
        )

    def _create(self, dot, makeup=True, status='in_progress'):
        start = timezone.make_aware(datetime.combine(self.today, time(8, 0)))
        payload = {
            'work_type': 'maintenance', 'building': self.building.id, 'system_type': self.system.id,
            'so_thu_tu_dot': dot, 'execution_date': start.isoformat(),
            'end_date': (start + timedelta(hours=8)).isoformat(), 'leader': self.lead.id,
            'status': status, 'user_ids': [],
        }
        if makeup:
            payload['makeup_schedule_id'] = self.old.id
        return self.client.post('/api/personnel/tasks/', payload, format='json')

    def test_debt_listed_and_makeup_attaches_to_old_contract(self):
        debt = self._debt()
        self.assertIsNotNone(debt)
        owed = set(debt['owed_dots'])
        self.assertTrue(owed, debt)
        dot = min(owed)
        res = self._create(dot)
        self.assertIn(res.status_code, (200, 201), res.data)
        task = PersonnelTask.objects.get(pk=res.data['id'])
        self.assertTrue(MaintenanceMakeupRound.objects.filter(task=task, schedule=self.old, dot=dot).exists())
        detail = self.client.get(f'/api/personnel/tasks/{task.id}/')
        self.assertEqual(detail.data['makeup_schedule_id'], self.old.id)

        self._bump()
        old_batch = self._batch_of(self.old, dot)
        self.assertEqual(old_batch['trang_thai'], 'in_progress')
        self.assertEqual(old_batch['personnel_task_id'], task.id)
        # Ngày đợt của HĐ cũ vẫn trong kỳ HĐ (không bị kéo sang sau ngày hết hạn)
        self.assertLessEqual(str(old_batch['ngay_bat_dau'])[:10], self.old.next_maintenance_date.isoformat())
        # HĐ gia hạn cùng số đợt không bị tính là đã có việc
        new_batch = self._batch_of(self.new, dot)
        self.assertNotEqual(new_batch.get('personnel_task_id'), task.id)

        debt = self._debt()
        self.assertTrue(debt['scheduled'])
        self.assertIn(dot, debt['owed_dots'])

        # Hoàn thành việc làm bù → đợt hết nợ
        res = self.client.patch(f'/api/personnel/tasks/{task.id}/', {'status': 'completed'}, format='json')
        self.assertIn(res.status_code, (200, 202), res.data)
        self._bump()
        self.assertEqual(self._batch_of(self.old, dot)['trang_thai'], 'done')
        debt = self._debt()
        self.assertNotIn(dot, (debt or {}).get('owed_dots', []))

    def test_states_api_has_owed_rows(self):
        res = self.client.get('/api/maintenance-overview/states/', {'cache_ttl': 0})
        self.assertEqual(res.status_code, 200)
        owed = [r for r in res.data['rows'] if r['state'] == 'owed']
        self.assertEqual([r['schedule_id'] for r in owed], [self.old.id])
        self.assertTrue(owed[0]['renewed'])
        self.assertEqual(res.data['summary']['owed_buildings'], 1)

    def test_makeup_rejects_round_not_owed(self):
        res = self._create(9)
        self.assertEqual(res.status_code, 400)
        self.assertIn('makeup_schedule_id', res.data)
        # HĐ còn hiệu lực không làm bù
        res = self.client.post('/api/personnel/tasks/', {
            'work_type': 'maintenance', 'building': self.building.id, 'system_type': self.system.id,
            'so_thu_tu_dot': 1, 'makeup_schedule_id': self.new.id, 'leader': self.lead.id,
            'execution_date': timezone.now().isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 400)

    def test_delete_makeup_task_restores_debt(self):
        dot = min(self._debt()['owed_dots'])
        res = self._create(dot)
        self.assertIn(res.status_code, (200, 201), res.data)
        task_id = res.data['id']
        res = self.client.delete(f'/api/personnel/tasks/{task_id}/')
        self.assertIn(res.status_code, (200, 204))
        self.assertFalse(MaintenanceMakeupRound.objects.filter(task_id=task_id).exists())
        debt = self._debt()
        self.assertFalse(debt['scheduled'])
        self.assertIn(dot, debt['owed_dots'])

    def test_building_detail_marks_owed_round(self):
        from app.services.maintenance_overview import build_building_detail

        self._bump()
        detail = build_building_detail(
            self.building.id, None, system_type_id=self.system.id, schedule_id=self.old.id,
        )
        sys = detail['systems'][0]
        statuses = {r['dot']: r['status'] for r in sys['rounds']}
        self.assertIn('owed', statuses.values(), statuses)
        self.assertGreater(sys['owed_rounds'], 0)
        self.assertEqual([d['schedule_id'] for d in sys['debts']], [self.old.id])

    def test_waiver_merge_needs_renewed_contract(self):
        from app.services.round_waivers import WaiverError, propose

        dot = min(self._debt()['owed_dots'])
        # Có HĐ gia hạn → gộp vào đợt 1 HĐ mới được
        w = propose(self.admin, self.old.id, dot, 'merge', 'Khách đồng ý gộp vào đợt 1 HĐ mới')
        self.assertEqual(w.status, 'pending')
        w.delete()
        # Không còn HĐ gia hạn → chỉ Bỏ đợt
        self.new.delete()
        with self.assertRaises(WaiverError):
            propose(self.admin, self.old.id, dot, 'merge', 'Khách đồng ý gộp vào đợt sau')
        self.assertEqual(propose(self.admin, self.old.id, dot, 'skip', 'Khách đồng ý bỏ, trừ khi quyết toán').kind, 'skip')

    def test_work_report_lists_debt(self):
        from app.services.work_report import _maintenance_block

        self._bump()
        block = _maintenance_block(self.today - timedelta(days=30), self.today, self.today)
        self.assertEqual(block['current']['owed_buildings'], 1)
        reasons = [x['reason'] for x in block['_late'] if x['site'] == self.building.name]
        self.assertTrue(any(r.startswith('Nợ đợt — HĐ hết hạn') for r in reasons), reasons)

    def test_task_without_makeup_flag_is_recognised(self):
        """Việc đợt nợ tạo như việc thường (trước khi có nút «Làm bù») vẫn gắn về HĐ cũ."""
        dot = max(self._debt()['owed_dots'])
        res = self._create(dot, makeup=False)
        self.assertIn(res.status_code, (200, 201), res.data)
        self.assertTrue(
            MaintenanceMakeupRound.objects.filter(task_id=res.data['id'], schedule=self.old, dot=dot).exists()
        )
        self._bump()
        self.assertEqual(self._batch_of(self.old, dot)['personnel_task_id'], res.data['id'])
        self.assertNotEqual(self._batch_of(self.new, dot).get('personnel_task_id'), res.data['id'])

    def test_command_relinks_legacy_task_and_frees_new_round(self):
        from django.core.management import call_command

        from app.models import MaintenancePlan, MaintenancePlanItem

        dot = max(self._debt()['owed_dots'])
        start = timezone.make_aware(datetime.combine(self.today, time(8, 0)))
        task = PersonnelTask.objects.create(
            work_type='maintenance', building=self.building, system_type=self.system, so_thu_tu_dot=dot,
            execution_date=start, end_date=start + timedelta(hours=8), leader=self.lead, status='completed',
        )
        # Đồng bộ cũ đã ghi việc vào đợt cùng số của HĐ gia hạn
        plan, _ = MaintenancePlan.objects.get_or_create(
            schedule=self.new,
            defaults={'start_date': self.new.last_maintenance_date, 'end_date': self.new.next_maintenance_date},
        )
        MaintenancePlanItem.objects.update_or_create(
            plan=plan, so_thu_tu_dot=dot,
            defaults={'chu_ky_thang': 4, 'ngay_du_kien': self.today, 'trang_thai': 'done', 'ngay_thuc_hien': self.today},
        )
        call_command('link_makeup_rounds', stdout=io.StringIO())
        self.assertFalse(MaintenanceMakeupRound.objects.filter(task=task).exists())  # chạy thử không ghi
        call_command('link_makeup_rounds', '--apply', stdout=io.StringIO())
        self.assertTrue(MaintenanceMakeupRound.objects.filter(task=task, schedule=self.old, dot=dot).exists())
        item = MaintenancePlanItem.objects.get(plan=plan, so_thu_tu_dot=dot)
        self.assertEqual(item.trang_thai, 'planned')
        self._bump()
        self.assertEqual(self._batch_of(self.old, dot)['trang_thai'], 'done')
        self.assertNotEqual(self._batch_of(self.new, dot).get('trang_thai'), 'done')
        self.assertNotIn(dot, (self._debt() or {}).get('owed_dots', []))

    def test_normal_round_of_new_contract_not_taken(self):
        """Đợt 1 của HĐ gia hạn làm đúng kỳ không bị hiểu là làm bù."""
        res = self._create(1, makeup=False)
        self.assertIn(res.status_code, (200, 201), res.data)
        self.assertFalse(MaintenanceMakeupRound.objects.filter(task_id=res.data['id']).exists())

    def test_history_puts_makeup_in_old_contract(self):
        """Lịch sử bảo trì: việc làm bù thuộc kỳ HĐ cũ, tính Trễ theo khung đợt của HĐ cũ."""
        dot = max(self._debt()['owed_dots'])
        res = self._create(dot)
        self.assertIn(res.status_code, (200, 201), res.data)
        hist = self.client.get('/api/maintenance/history/', {'building_id': self.building.id, 'page_size': 50})
        self.assertEqual(hist.status_code, 200, hist.data)
        rows = hist.data.get('results', hist.data)
        row = next(r for r in rows if r['id'] == res.data['id'])
        self.assertTrue(row['makeup'])
        self.assertEqual(str(row['contract_start'])[:10], self.old.last_maintenance_date.isoformat())
        self.assertEqual(row['trang_thai'], 'late')
