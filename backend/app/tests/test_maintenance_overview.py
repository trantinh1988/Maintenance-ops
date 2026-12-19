"""Luật trạng thái bảo trì theo khung đợt (services/maintenance_overview.py)."""
from datetime import date, timedelta

from dateutil.relativedelta import relativedelta
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building,
    BuildingSystemType,
    Equipment,
    MaintenanceSchedule,
    Organization,
    SystemType,
    User,
)
from app.services.maintenance_overview import (
    batch_has_report,
    compliance_summary,
    schedule_states,
)

TODAY = date(2026, 10, 24)


def _batch(dot, start, end, status='planned', schedule=1, building=10, system=1, **extra):
    row = {
        'id': dot * 100 + schedule,
        'schedule_id': schedule,
        'building_id': building,
        'building_name': f'CT {building}',
        'building_status': 'active',
        'system_type_id': system,
        'system_type_name': f'HT {system}',
        'so_thu_tu_dot': dot,
        'chu_ky_thang': 3,
        'ngay_bat_dau': start,
        'ngay_ket_thuc': end,
        'trang_thai': status,
        'ngay_thuc_hien': None,
        'start_date_hd': '2026-01-01',
        'end_date_hd': '2026-12-31',
        'personnel_task_id': None,
        'leader_name': None,
    }
    row.update(extra)
    return row


def _contract(statuses, **kw):
    windows = [
        ('2026-01-01', '2026-03-31'),
        ('2026-04-01', '2026-06-30'),
        ('2026-07-01', '2026-09-30'),
        ('2026-10-01', '2026-12-31'),
    ]
    return [_batch(i + 1, s, e, st, **kw) for i, ((s, e), st) in enumerate(zip(windows, statuses))]


def _state(batches):
    rows = schedule_states(batches, TODAY)
    assert len(rows) == 1, rows
    return rows[0]


class ScheduleStateTests(SimpleTestCase):
    """Ngày bắt đầu đợt trên kế hoạch = ngày đến hạn."""

    def test_round_past_start_date_is_overdue(self):
        row = _state(_contract(['done', 'done', 'planned', 'planned']))
        self.assertEqual(row['state'], 'overdue')
        self.assertEqual((row['dot'], row['due_date'], row['days']), (3, '2026-07-01', -115))
        self.assertEqual(row['missed'], 2)

    def test_example_round_started_37_days_ago(self):
        # Ví dụ người dùng: đợt 2 xong 17/06, đợt 3 bắt đầu 17/09 chưa làm → hôm nay 24/10 quá hạn 37 ngày
        batches = [
            _batch(1, '2026-03-23', '2026-06-22', 'done'),
            _batch(2, '2026-06-17', '2026-09-16', 'done'),
            _batch(3, '2026-09-17', '2026-12-16'),
            _batch(4, '2026-12-17', '2027-03-16'),
        ]
        row = _state(batches)
        self.assertEqual((row['state'], row['dot'], row['days']), ('overdue', 3, -37))

    def test_attention_list_keeps_dispatch_state_per_building(self):
        # «Công trình cần xử lý» gom theo công trình: phải giữ trạng thái điều phối
        # (trước đây mất khóa scheduled → luôn «Chưa điều phối»)
        from app.services.maintenance_overview import _merge_by_building
        cam = _contract(['done', 'done', 'in_progress', 'planned'], schedule=1, system=1)
        cam[2]['ngay_bat_dau'] = '2026-10-20'
        pccc = _contract(['done', 'done', 'planned', 'planned'], schedule=2, system=2)
        rows = [r for r in schedule_states(cam + pccc, TODAY) if r['state'] == 'overdue']
        self.assertEqual(len(rows), 2)
        merged = _merge_by_building(rows, {}, pick=lambda a, b: a, sort_key=lambda r: 0)
        self.assertEqual(len(merged), 1)
        m = merged[0]
        self.assertTrue(m['scheduled'])
        self.assertTrue(m['started'])
        self.assertEqual(m['task_start'], '2026-10-20')
        self.assertEqual(m['unplanned_systems'], ['HT 2'])

    def test_scheduled_after_due_date_stays_overdue(self):
        # Đợt 2 xong (bắt đầu 01/04) → đợt 3 đến hạn 01/07; việc lên lịch 08/11 → vẫn quá hạn, nhóm "đã lên lịch"
        batches = _contract(['done', 'done', 'in_progress', 'planned'])
        batches[2]['ngay_bat_dau'] = '2026-11-08'
        row = _state(batches)
        self.assertEqual((row['state'], row['due_date'], row['days']), ('overdue', '2026-07-01', -115))
        self.assertTrue(row['scheduled'])
        self.assertFalse(row['started'])
        self.assertEqual(row['task_start'], '2026-11-08')
        summary = compliance_summary([row])
        self.assertEqual(summary['overdue_scheduled_buildings'], 1)
        self.assertEqual(summary['overdue_unplanned_buildings'], 0)
        # Đang làm = bước Đang làm (có người + đã tới ngày làm); chưa tới ngày làm → «đã lên lịch»
        self.assertEqual(summary['in_progress_buildings'], 0)
        self.assertEqual(summary['in_progress_started_buildings'], 0)
        self.assertEqual(summary['scheduled_buildings'], 1)
        self.assertEqual(row['step'], 'staffed')

    def test_expired_contract_is_not_overdue(self):
        batches = _contract(['done', 'planned', 'planned', 'planned'], end_date_hd='2026-10-05')
        self.assertEqual(schedule_states(batches, TODAY), [])

    def test_started_on_time_is_in_progress(self):
        row = _state(_contract(['done', 'done', 'done', 'in_progress']))
        self.assertEqual(row['state'], 'in_progress')
        self.assertTrue(row['started'])

    def test_scheduled_on_time_in_future_is_not_in_progress(self):
        batches = _contract(['done', 'done', 'done', 'in_progress'])
        batches[3]['ngay_bat_dau'] = '2026-09-25'  # đến hạn 01/10, lịch 25/09 → đúng hạn
        batches[2]['ngay_bat_dau'] = '2026-07-01'
        row = _state(batches)
        self.assertEqual(row['state'], 'in_progress')
        batches[3]['ngay_bat_dau'] = '2026-12-20'
        batches[2]['ngay_bat_dau'] = '2026-10-01'  # đến hạn 01/01/2027, lịch 20/12 chưa tới ngày làm
        row = _state(batches)
        self.assertEqual(row['state'], 'ok')
        self.assertFalse(row['started'])

    def test_later_round_worked_merges_missed_round(self):
        # Đợt 3 bỏ lỡ nhưng đợt 4 đang làm → đang làm, không quá hạn
        row = _state(_contract(['done', 'done', 'planned', 'in_progress']))
        self.assertEqual(row['state'], 'in_progress')

    def test_next_round_within_20_days_is_due(self):
        batches = _contract(['done', 'done', 'done', 'planned'])
        batches[3]['ngay_bat_dau'] = '2026-11-05'
        row = _state(batches)
        self.assertEqual((row['state'], row['days']), ('due', 12))

    def test_next_round_far_away_is_ok(self):
        batches = _contract(['done', 'done', 'done', 'planned'])
        batches[3]['ngay_bat_dau'] = '2026-12-01'
        self.assertEqual(_state(batches)['state'], 'ok')

    def test_all_done_is_complete(self):
        self.assertEqual(_state(_contract(['done', 'done', 'done', 'done']))['state'], 'complete')

    def test_stopped_building_is_ignored(self):
        batches = _contract(['planned'] * 4, building_status='inactive')
        self.assertEqual(schedule_states(batches, TODAY), [])

    def test_renewal_keeps_worst_contract(self):
        old = _contract(['done', 'done', 'planned', 'planned'], schedule=1)
        new = [_batch(1, '2026-10-01', '2026-12-31', schedule=2)]
        rows = schedule_states(old + new, TODAY)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['schedule_id'], 1)
        self.assertEqual(rows[0]['state'], 'overdue')


class ComplianceSummaryTests(SimpleTestCase):
    def test_counts_buildings_once_per_state(self):
        batches = (
            _contract(['done', 'done', 'planned', 'planned'], building=1, system=1)
            + _contract(['done', 'done', 'done', 'planned'], building=1, system=2, schedule=2)
            + _contract(['done', 'done', 'done', 'in_progress'], building=2, system=1, schedule=3)
        )
        summary = compliance_summary(schedule_states(batches, TODAY))
        self.assertEqual(summary['overdue_buildings'], 1)
        self.assertEqual(summary['overdue_systems'], 2)
        self.assertEqual(summary['in_progress_buildings'], 1)
        self.assertEqual(summary['tracked_buildings'], 2)
        self.assertEqual(summary['by_state']['overdue'], 1)
        self.assertEqual(summary['by_state']['in_progress'], 1)
        self.assertEqual(summary['overdue_buckets']['over30'], 1)
        self.assertEqual(summary['unplanned_buildings'], 1)


class ReportCoverageTests(SimpleTestCase):
    def test_report_must_be_uploaded_after_round_started(self):
        batch = _batch(2, '2026-04-01', '2026-06-30', 'done')
        keys = {(10, 1, 2): date(2026, 5, 2)}
        self.assertTrue(batch_has_report(batch, keys))
        # Biên bản cùng số đợt của HĐ cũ (tải từ năm trước) không tính
        self.assertFalse(batch_has_report(batch, {(10, 1, 2): date(2025, 5, 2)}))
        self.assertFalse(batch_has_report(batch, {}))


class RoundWindowTests(SimpleTestCase):
    """Khung đợt chuẩn theo hợp đồng (trang Lịch sử)."""

    def setUp(self):
        from app.services.maintenance_overview import round_timing, round_window

        self.round_window = round_window
        self.round_timing = round_timing
        # HĐ 01/01/2026 – 31/12/2026, chu kỳ 3 tháng
        self.index = {(10, 1): [(date(2026, 1, 1), date(2026, 12, 31), 3)]}

    def test_window_from_contract_start(self):
        self.assertEqual(
            self.round_window(self.index, 10, 1, 2, date(2026, 5, 1)), (date(2026, 4, 1), date(2026, 6, 30))
        )
        self.assertEqual(
            self.round_window(self.index, 10, 1, 4, date(2026, 12, 1)), (date(2026, 10, 1), date(2026, 12, 31))
        )

    def test_timing(self):
        window = self.round_window(self.index, 10, 1, 2, date(2026, 7, 10))
        self.assertEqual(self.round_timing(window, date(2026, 7, 10)), ('late', 10))
        self.assertEqual(self.round_timing(window, date(2026, 3, 30)), ('early', -2))
        self.assertEqual(self.round_timing(window, date(2026, 6, 30)), ('on_time', 0))

    def test_late_round_shifts_following_windows_once(self):
        """Ví dụ BAT - kho PMD: HĐ 30/04/2024, chu kỳ 4 tháng — trễ không dồn sang các đợt sau."""
        from app.services.maintenance_overview import ContractIndex

        done = {1: [date(2024, 8, 22)], 2: [date(2025, 4, 15)], 3: [date(2025, 11, 24)],
                4: [date(2026, 4, 9)], 5: [date(2026, 8, 18)]}
        index = ContractIndex(
            {(170, 1): [(date(2024, 4, 30), date(2027, 12, 31), 4)]}, rounds={(170, 1): done},
        )

        def timing(dot):
            d = done[dot][0]
            return self.round_timing(self.round_window(index, 170, 1, dot, d), d)

        self.assertEqual(timing(1), ('on_time', 0))
        self.assertEqual(timing(2), ('late', 107))  # khung 30/08 – 29/12/2024
        self.assertEqual(timing(3), ('late', 102))  # khung tính lại từ 15/04/2025 → 14/08/2025
        self.assertEqual(timing(4), ('late', 17))   # từ 24/11/2025 → 23/03/2026
        self.assertEqual(timing(5), ('late', 10))   # từ 09/04/2026 → 08/08/2026
        # Đợt trước đúng hạn → giữ khung chuẩn theo HĐ
        self.assertEqual(
            self.round_window(index, 170, 1, 2, date(2024, 12, 1)), (date(2024, 8, 30), date(2024, 12, 29))
        )

    def test_no_contract_or_old_round(self):
        self.assertIsNone(self.round_window(self.index, 99, 1, 1, date(2026, 5, 1)))
        self.assertIsNone(self.round_window(self.index, 10, 1, -1, date(2026, 5, 1)))
        self.assertEqual(self.round_timing(None, date(2026, 5, 1)), (None, 0))


class DashboardSummaryFieldsTests(SimpleTestCase):
    def test_counts_match_compliance(self):
        from app.services.maintenance_overview import dashboard_summary_fields

        batches = (
            _contract(['done', 'done', 'planned', 'planned'], building=1, system=1)
            + _contract(['done', 'done', 'planned', 'planned'], building=1, system=2, schedule=2)
        )
        fields = dashboard_summary_fields(batches, TODAY)
        self.assertEqual(fields['overdue_count'], 1)
        self.assertEqual(len(fields['overdue_items']), 1)
        self.assertEqual(sorted(fields['overdue_items'][0]['system_type_names']), ['HT 1', 'HT 2'])
        self.assertEqual(fields['overdue_items'][0]['daysOverdue'], 115)
        self.assertEqual(
            fields['overdue_by_month'], [{'year': 2026, 'month': 7, 'planned': 1, 'in_progress': 0, 'total': 1}]
        )


LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'mo-overview-tests'}}


@override_settings(CACHES=LOCMEM)
class MaintenanceOverviewApiTests(TestCase):
    """API menu Quản lý bảo trì trên DB test (đợt sinh bởi from_schedules). Cache riêng để không đọc Redis thật."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        today = date.today()
        org = Organization.objects.create(name='Org MO', code='ORGMO')
        category = Building.objects.create(organization=org, name='DM', code='MO-CAT', building_type='category')
        zone = Building.objects.create(
            organization=org, parent=category, name='KV', code='MO-ZONE', building_type='zone'
        )
        self.building = Building.objects.create(
            organization=org, parent=zone, name='CT MO', code='MO-B1', building_type='building'
        )
        self.system = SystemType.objects.create(code='mo-cam', name='Camera MO')
        other = SystemType.objects.create(code='mo-pccc', name='PCCC MO')
        BuildingSystemType.objects.create(building=self.building, system_type=self.system)
        BuildingSystemType.objects.create(building=self.building, system_type=other)
        # HĐ bắt đầu 4 tháng trước, chu kỳ 3 tháng → đợt 1 đã hết khung mà chưa làm
        start = today - relativedelta(months=4)
        MaintenanceSchedule.objects.create(
            building=self.building, system_type=self.system, cycle_months=3,
            last_maintenance_date=start,
            next_maintenance_date=start + relativedelta(years=1) - timedelta(days=1),
        )
        Equipment.objects.create(building=self.building, system_type=other, name='Đầu báo', quantity=5)
        self.admin = User.objects.create_user(
            username='mo_admin', email='mo_admin@test.com', password='x', full_name='MO Admin', role=UserRole.ADMIN,
        )
        self.tech = User.objects.create_user(
            username='mo_tech', email='mo_tech@test.com', password='x', full_name='MO Tech',
            role=UserRole.TECHNICIAN,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_overview_counts_missed_round(self):
        res = self.client.get('/api/maintenance-overview/', {'cache_ttl': 0})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['compliance']['overdue_buildings'], 1)
        self.assertEqual(res.data['lists']['overdue'][0]['building_id'], self.building.id)
        # PCCC khai báo ở công trình nhưng không có HĐ
        self.assertEqual(res.data['uncovered_buildings'], 1)

    def test_states_and_buildings_health_agree(self):
        states = self.client.get('/api/maintenance-overview/states/', {'cache_ttl': 0}).data
        health = self.client.get('/api/maintenance-overview/buildings/', {'cache_ttl': 0}).data
        self.assertEqual([r['state'] for r in states['rows']], ['overdue'])
        row = health['buildings'][self.building.id]
        self.assertEqual(row['state'], 'overdue')
        self.assertEqual(row['uncovered_systems'], ['PCCC MO'])
        self.assertEqual(health['summary']['overdue'], 1)

    def test_equipment_coverage_flags_missing(self):
        res = self.client.get('/api/maintenance-overview/equipment-coverage/')
        self.assertEqual(res.status_code, 200)
        row = next(r for r in res.data['rows'] if r['building_id'] == self.building.id)
        self.assertEqual(row['missing'], ['Camera MO'])
        self.assertEqual(res.data['summary']['qty'], 5)

    def test_reports_coverage_without_done_rounds(self):
        res = self.client.get('/api/maintenance-overview/reports-coverage/', {'year': date.today().year})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['summary']['missing'], 0)

    def test_dashboard_summary_uses_same_rule(self):
        res = self.client.get(
            '/api/maintenance/plans/from_schedules/dashboard-summary/', {'cache_ttl': 0}
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['overdue_count'], 1)

    def test_building_detail_systems_and_rounds(self):
        res = self.client.get(f'/api/maintenance-overview/buildings/{self.building.id}/', {'cache_ttl': 0})
        self.assertEqual(res.status_code, 200)
        by_name = {s['system_type_name']: s for s in res.data['systems']}
        cam = by_name['Camera MO']
        self.assertEqual(cam['state'], 'overdue')
        self.assertEqual(cam['rounds'][0]['status'], 'overdue')
        self.assertEqual(cam['total_rounds'], 4)
        # PCCC khai báo, chưa có HĐ, có 5 thiết bị
        self.assertIsNone(by_name['PCCC MO']['contract'])
        self.assertEqual(by_name['PCCC MO']['equipment_qty'], 5)
        one = self.client.get(
            f'/api/maintenance-overview/buildings/{self.building.id}/', {'system_type_id': self.system.id}
        )
        self.assertEqual([s['system_type_name'] for s in one.data['systems']], ['Camera MO'])
        self.assertEqual(self.client.get('/api/maintenance-overview/buildings/999999/').status_code, 404)

    def test_technician_blocked(self):
        self.client.force_authenticate(self.tech)
        for url in (
            '/api/maintenance-overview/',
            '/api/maintenance-overview/states/',
            '/api/maintenance-overview/buildings/',
            '/api/maintenance-overview/equipment-coverage/',
            '/api/maintenance-overview/reports-coverage/',
        ):
            self.assertEqual(self.client.get(url).status_code, 403, url)
