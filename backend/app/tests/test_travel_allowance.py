"""Công tác phí (services/travel_allowance.py, travel_allowance_views.py)."""
from datetime import date, datetime, time, timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Building, ConstructionWork, Organization, TravelAllowanceRate, User
from app.services import travel_allowance as ta
from app.services.construction_work_daily_staffing import bulk_set_work_daily_staffing

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'travel-tests'}}
MON = date(2026, 12, 7)  # Thứ Hai
SUN = MON + timedelta(days=6)


def aware(d, h):
    return timezone.make_aware(datetime.combine(d, time(h, 0)))


@override_settings(CACHES=LOCMEM)
class TravelAllowanceTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(username='ta_admin', email='ta_admin@test.com', password='x',
                                              full_name='TA Admin', role=UserRole.ADMIN)
        self.client.force_authenticate(self.admin)
        self.tech = User.objects.create_user(
            username='ta_tech', email='ta_tech@test.com', password='x', full_name='Trần Văn Hùng',
            role=UserRole.TECHNICIAN, employee_code='TA1', department='Kỹ thuật',
        )
        self.org = Organization.objects.create(name='Org', code='TAORG')
        self.coop = self.site('Co.opmart Bình Chánh', 'city', 12)
        self.mobi = self.site('Mobifone Quận 9', 'city', 15)
        self.bat = self.site('Nhà máy BAT', 'city', 45)
        self.cantho = self.site('Vincom Cần Thơ', 'province', None)
        self.lotte = self.site('Lotte Mart Quận 7', 'city', 10)
        TravelAllowanceRate.objects.create(effective_from=date(2026, 1, 1), fuel_price=20000)

    def site(self, name, mode, km):
        b = Building.objects.create(organization=self.org, name=name, code=f'TA-{name[:6]}-{Building.objects.count()}', building_type='site')
        ta.save_profile(b, mode=mode, km_from_company=km)
        return b

    def work(self, site, days):
        """days = [(date, shift)]"""
        start, end = min(d for d, _ in days), max(d for d, _ in days)
        w = ConstructionWork.objects.create(
            name=f'TA-{site.name}-{start}', building_name=site.name, status='in_progress',
            leader=self.tech, start_date=aware(start, 8), end_date=aware(end, 17),
        )
        bulk_set_work_daily_staffing(w, days=[
            {'work_date': d.isoformat(), 'assignments': [{'user_id': self.tech.id, 'shift': shift}]}
            for d, shift in days
        ])
        return w

    def sheet(self):
        res = self.client.get('/api/travel-allowance/sheet/', {'from': MON.isoformat(), 'to': SUN.isoformat()})
        self.assertEqual(res.status_code, 200, res.data)
        person = next(p for p in res.data['people'] if p['user_id'] == self.tech.id)
        return res.data, {r['date']: r for r in person['days']}, person

    def test_route_km_allowances_and_fuel(self):
        self.work(self.coop, [(MON, 'am')])
        self.work(self.mobi, [(MON, 'pm')])
        self.work(self.bat, [(MON + timedelta(days=1), 'full')])
        self.work(self.coop, [(MON + timedelta(days=2), 'am')])
        data, days, person = self.sheet()

        mon = days[MON.isoformat()]
        self.assertEqual(mon['km'], 54.0)  # sáng 12 × 2 + chiều 15 × 2, không tính chặng A → B
        self.assertEqual([leg['km_round'] for leg in mon['legs']], [24.0, 30.0])
        self.assertEqual(mon['site_pc'], 40000)
        self.assertEqual(mon['lunch'], 0)  # công trình gần, dưới 25 km

        tue = days[(MON + timedelta(days=1)).isoformat()]
        self.assertEqual(tue['km'], 90.0)
        self.assertEqual(tue['site_pc'], 40000)
        self.assertEqual(tue['lunch'], 30000)  # cả ngày, ≥ 25 km
        self.assertEqual(tue['fuel'], 40000)  # 90 ÷ 45 × 20.000

        wed = days[(MON + timedelta(days=2)).isoformat()]
        self.assertEqual(wed['km'], 24.0)
        self.assertEqual(wed['site_pc'], 20000)
        self.assertEqual(person['totals']['km'], 168.0)  # 54 + 90 + 24
        self.assertEqual(person['totals']['site_pc'], 100000)

    def test_ot_raw_hours_and_travel_converted(self):
        from decimal import Decimal
        from app.models import OvertimeRecord, OvertimeSession, OvertimeSessionMember
        from app.services.overtime_board import travel_equivalent
        w = self.work(self.coop, [(MON, 'full')])
        OvertimeRecord.objects.create(employee=self.tech, source_type='construction', source_id=w.id,
                                      work_date=MON, ot_hours=Decimal('2.5'))
        session = OvertimeSession.objects.create(
            source_type='construction', source_id=w.id, lead=self.tech, work_date=MON,
            ot_source=OvertimeSession.SOURCE_TRAVEL_BACK, status=OvertimeSession.STATUS_CLOSED,
            started_at=aware(MON, 18), ended_at=aware(MON, 23),
        )
        OvertimeSessionMember.objects.create(session=session, user=self.tech, started_at=aware(MON, 18),
                                             ot_weekday_minutes=360, review_status=OvertimeSessionMember.REVIEW_APPROVED)
        _, days, person = self.sheet()
        mon = days[MON.isoformat()]
        self.assertEqual(mon['ot_weekday'], 2.5)  # chưa ghi nghỉ bù → giữ nguyên
        self.assertEqual(mon['ot_comp'], 0)
        equiv = travel_equivalent(360, MON)[0] / 60
        self.assertEqual(mon['travel_hours'], 6.0)
        self.assertAlmostEqual(mon['travel_equiv'], round(equiv, 2))
        self.assertAlmostEqual(person['totals']['travel_equiv'], round(equiv, 2))

    def test_weekday_ot_minus_comp_off(self):
        """Người dùng đổi 2026-12-16: OT T2 3,5h, nghỉ bù BS T3 (3,5h ÷ 1,5 = 2,33h OT) → NT T2 còn 1,17h như Bảng OT."""
        from decimal import Decimal
        from app.models import OvertimePayRate, OvertimeRecord, Timesheet
        from app.services import ot_policy

        OvertimePayRate.objects.create(effective_from=date(2026, 1, 1), weekday_rate=1.5, rest_day_rate=2,
                                       convert_enabled=True, convert_threshold_minutes=450)
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        w = self.work(self.coop, [(MON, 'full')])
        OvertimeRecord.objects.create(employee=self.tech, source_type='construction', source_id=w.id, work_date=MON,
                                      ot_start_time=time(17), ot_end_time=time(20, 30), ot_hours=Decimal('3.5'),
                                      note='Lịch')
        Timesheet.objects.create(employee=self.tech, year=2026, month=12, day=MON.day + 1, status='COMP_MORNING')
        _, days, person = self.sheet()
        mon = days[MON.isoformat()]
        self.assertEqual(mon['ot_weekday_raw'], 3.5)
        self.assertEqual(mon['ot_comp'], 2.33)
        self.assertEqual(mon['ot_weekday'], 1.17)
        self.assertEqual(person['totals']['ot_weekday'], 1.17)
        self.assertEqual(person['totals']['ot_comp'], 2.33)

    def ot(self, work, day, start, end, hours):
        from decimal import Decimal
        from app.models import OvertimeRecord
        OvertimeRecord.objects.create(employee=self.tech, source_type='construction', source_id=work.id, work_date=day,
                                      ot_start_time=start, ot_end_time=end, ot_hours=Decimal(str(hours)), note='Lịch')

    def test_night_ot_allowance_and_dinner(self):
        """Người dùng chốt 2026-12-17: PC đêm < 4h 20k, ≥ 4h 40k; cơm tối 30k khi công trình ≥ 25 km và hôm sau nghỉ bù;
        ghi vào ngày tăng ca kết thúc."""
        from app.models import Timesheet
        tue, wed, thu = (MON + timedelta(days=i) for i in (1, 2, 3))
        w_bat = self.work(self.bat, [(MON, 'full'), (wed, 'full')])  # 45 km
        w_coop = self.work(self.coop, [(tue, 'full')])  # 12 km
        self.ot(w_bat, MON, time(22), time(3), 5)  # qua đêm → ghi T3, hôm sau nghỉ bù → có cơm
        Timesheet.objects.create(employee=self.tech, year=2026, month=12, day=tue.day, status='COMP_MORNING')
        self.ot(w_coop, tue, time(17), time(20), 3)  # gần, không nghỉ bù → 20k, không cơm
        self.ot(w_bat, wed, time(17), time(21), 4)  # đúng 4h → 40k; hôm sau không nghỉ bù → không cơm
        _, days, person = self.sheet()
        self.assertEqual((days[MON.isoformat()]['night_pc'], days[MON.isoformat()]['night_meal']), (0, 0))
        t = days[tue.isoformat()]
        self.assertEqual(sorted(n['amount'] for n in t['nights']), [20000, 40000])
        self.assertEqual((t['night_pc'], t['night_meal']), (60000, 30000))
        self.assertEqual((days[wed.isoformat()]['night_pc'], days[wed.isoformat()]['night_meal']), (40000, 0))
        self.assertEqual(person['totals']['night_pc'], 100000)
        self.assertEqual(person['totals']['night_meal'], 30000)
        self.assertEqual(person['totals']['amount'], person['totals']['fuel'] + person['totals']['site_pc']
                         + person['totals']['lunch'] + 130000)

        # Gần (< 25 km) chỉ có cơm khi bật công tắc; vẫn cần nghỉ bù hôm sau
        Timesheet.objects.create(employee=self.tech, year=2026, month=12, day=wed.day, status='COMP')
        _, days, _ = self.sheet()
        self.assertEqual(days[tue.isoformat()]['night_meal'], 30000)  # chỉ đêm T2 (BAT)
        TravelAllowanceRate.objects.filter(effective_from=date(2026, 1, 1)).update(night_meal_near_enabled=True)
        _, days, _ = self.sheet()
        self.assertEqual(days[tue.isoformat()]['night_meal'], 60000)  # thêm đêm T3 ở Co.op (12 km), T4 nghỉ bù
        self.assertEqual(days[thu.isoformat()]['night_meal'], 0)  # đêm T4: T5 không nghỉ bù

    def test_night_ot_skips_rest_days_province_and_switch(self):
        sat, sun = MON + timedelta(days=5), MON + timedelta(days=6)
        w = self.work(self.coop, [(sun, 'full')])
        self.ot(w, sun, time(17), time(22), 5)  # Chủ nhật → không tính
        w2 = self.work(self.cantho, [(MON, 'full')])
        self.ot(w2, MON, time(17), time(22), 5)  # công tác tỉnh → không tính
        _, days, person = self.sheet()
        self.assertEqual(person['totals']['night_pc'], 0)
        w3 = self.work(self.lotte, [(sat, 'am')])
        self.ot(w3, sat, time(18), time(19), 1)
        _, days, _ = self.sheet()
        self.assertEqual(days[sat.isoformat()]['night_pc'], 20000)
        TravelAllowanceRate.objects.filter(effective_from=date(2026, 1, 1)).update(night_enabled=False)
        _, days, _ = self.sheet()
        self.assertEqual(days[sat.isoformat()]['night_pc'], 0)

    def test_near_site_gets_site_allowance(self):
        """Người dùng đổi 2026-12-17: «Xe máy · ngoài TP.HCM» cũng có PC công trình."""
        cuchi = self.site('Coopmart Củ Chi', 'near', 35)
        self.work(cuchi, [(MON, 'full')])
        self.work(self.coop, [(MON + timedelta(days=1), 'am')])
        self.work(cuchi, [(MON + timedelta(days=1), 'pm')])
        _, days, _ = self.sheet()
        self.assertEqual(days[MON.isoformat()]['site_pc'], 40000)
        self.assertEqual(days[MON.isoformat()]['lunch'], 30000)
        self.assertEqual(days[(MON + timedelta(days=1)).isoformat()]['site_pc'], 40000)

    def test_early_morning_ot_is_not_night(self):
        """Người dùng chốt 2026-12-17: tăng ca đêm = bắt đầu từ giờ hết ca chiều; 6h–8h sáng không tính."""
        w = self.work(self.coop, [(MON, 'full'), (MON + timedelta(days=1), 'full')])
        self.ot(w, MON, time(6), time(8), 2)
        self.ot(w, MON + timedelta(days=1), time(16, 30), time(19), 2.5)  # bắt đầu trước 17:00 → không tính
        _, days, person = self.sheet()
        self.assertEqual(person['totals']['night_pc'], 0)

    def test_day_labels(self):
        """Người dùng chốt 2026-12-17: buổi không có việc = Ở công ty / Ngày nghỉ / nghỉ phép."""
        from app.models import Timesheet
        self.work(self.coop, [(MON, 'am')])
        Timesheet.objects.create(employee=self.tech, year=2026, month=12, day=(MON + timedelta(days=1)).day, status='MORNING')
        with self._today(SUN + timedelta(days=1)):
            _, days, _ = self.sheet()
        mon, tue, sun = days[MON.isoformat()], days[(MON + timedelta(days=1)).isoformat()], days[SUN.isoformat()]
        self.assertEqual((mon['am_label'], mon['pm_label']), ('', 'Ở công ty'))
        self.assertEqual((tue['am_label'], tue['pm_label']), ('Phép sáng', 'Ở công ty'))
        self.assertEqual((sun['am_label'], sun['pm_label']), ('Ngày nghỉ', 'Ngày nghỉ'))

    def _today(self, day):
        from unittest import mock
        return mock.patch('app.services.travel_allowance.timezone.localdate', return_value=day)

    def test_send_sheet_via_bot(self):
        from unittest import mock
        from app.models import TelegramMessageLog
        from app.services import travel_allowance_bot as bot

        self.work(self.coop, [(MON, 'full')])
        self.tech.telegram_chat_id = '12345'
        self.tech.save(update_fields=['telegram_chat_id'])
        bot.RUN_INLINE = True
        try:
            with mock.patch('app.services.messaging.channel_of', return_value='telegram'), \
                    mock.patch('app.services.announce_share.send_photo') as photo:
                res = self.client.post('/api/travel-allowance/send/', {
                    'from': MON.isoformat(), 'to': SUN.isoformat(), 'team': 'tech'}, format='json')
        finally:
            bot.RUN_INLINE = False
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['queued'], 1)
        self.assertEqual(photo.call_count, 1)
        self.assertEqual(photo.call_args.args[2][:2], bytes([0xFF, 0xD8]))  # JPEG
        self.assertTrue(TelegramMessageLog.objects.filter(source_type='travel_allowance', source_id=self.tech.id,
                                                          status='sent').exists())

    def test_weekly_auto_send(self):
        from unittest import mock
        from app.services import travel_allowance_bot as bot

        self.work(self.coop, [(MON, 'full')])
        res = self.client.put('/api/travel-allowance/bot/', {'weekly_enabled': True, 'weekday': 0, 'send_time': '08:00'},
                              format='json')
        self.assertEqual(res.status_code, 200, res.data)
        next_mon = MON + timedelta(days=7)
        now = timezone.make_aware(datetime.combine(next_mon, time(9, 0)))
        with mock.patch('app.services.invite_telegram.can_deliver', return_value=True), \
                mock.patch.object(bot, 'send_person', return_value=(True, '')) as sp, \
                mock.patch('app.services.travel_allowance_bot._already', return_value=False):
            result = bot.run_due(now=now)
        self.assertEqual(result['sent'], 1)
        self.assertEqual(sp.call_args.args[1:3], (MON, SUN))
        early = timezone.make_aware(datetime.combine(next_mon, time(7, 0)))
        with mock.patch('app.services.invite_telegram.can_deliver', return_value=True):
            self.assertEqual(bot.run_due(now=early), {})

    def test_half_day_far_site_has_no_lunch(self):
        self.work(self.bat, [(MON, 'am')])
        _, days, _ = self.sheet()
        self.assertEqual(days[MON.isoformat()]['lunch'], 0)
        self.assertEqual(days[MON.isoformat()]['site_pc'], 20000)

    def _bare_work(self, site, day):
        """Hạng mục không có ai trên lưới (chỉ người phụ trách)."""
        return ConstructionWork.objects.create(
            name=f'TA-OT-{site.name}', building_name=site.name, status='in_progress',
            leader=self.admin, start_date=aware(day, 8), end_date=aware(day + timedelta(days=2), 17),
        )

    def test_planned_ot_cell_without_approved_ot_has_no_km(self):
        """Phương án A (người dùng chốt 2026-12-17): ô Tăng ca kế hoạch không làm thật → không tính km."""
        from app.models import OvertimePlanCell
        w = self._bare_work(self.bat, MON)
        OvertimePlanCell.objects.create(source_type='construction', source_id=w.id, user=self.tech, work_date=MON,
                                        planned_start=time(18), planned_end=time(21))
        self.work(self.coop, [(MON + timedelta(days=1), 'full')])  # để người có trên phiếu
        _, days, _ = self.sheet()
        mon = days[MON.isoformat()]
        self.assertIsNone(mon['km'])
        self.assertEqual(mon['ot_only'], [])

    def test_approved_ot_without_grid_counts_km(self):
        """OT làm thật (đã duyệt) ở phiếu không có tên trên lưới / không có ô → điểm dừng «chỉ Tăng ca»."""
        w = self._bare_work(self.bat, MON)
        self.ot(w, MON, time(18), time(21), 3)
        _, days, _ = self.sheet()
        mon = days[MON.isoformat()]
        self.assertEqual(mon['ot_only'], ['Nhà máy BAT'])
        self.assertEqual(mon['km'], 90.0)
        self.assertEqual(mon['site_pc'], 0)  # chỉ Tăng ca không tính buổi

    def test_approved_ot_same_site_as_shift_counts_once(self):
        w = self.work(self.coop, [(MON, 'full')])
        self.ot(w, MON, time(17), time(20), 3)
        _, days, _ = self.sheet()
        self.assertEqual(days[MON.isoformat()]['km'], 24.0)

    def test_pending_ot_session_flagged_not_counted(self):
        from app.models import OvertimeSession, OvertimeSessionMember
        w = self._bare_work(self.bat, MON)
        session = OvertimeSession.objects.create(
            source_type='construction', source_id=w.id, lead=self.tech, work_date=MON,
            ot_source=OvertimeSession.SOURCE_URGENT, status=OvertimeSession.STATUS_CLOSED,
            approval=OvertimeSession.APPROVAL_POST, started_at=aware(MON, 18), ended_at=aware(MON, 21),
        )
        OvertimeSessionMember.objects.create(session=session, user=self.tech, started_at=aware(MON, 18),
                                             ot_weekday_minutes=180)
        data, days, person = self.sheet()
        mon = days[MON.isoformat()]
        self.assertIsNone(mon['km'])
        self.assertEqual(mon['ot_pending'], ['Nhà máy BAT'])
        self.assertEqual(person['totals']['ot_pending_days'], 1)
        self.assertEqual(data['summary']['ot_pending_days'], 1)
        # Duyệt xong (giờ vào Bảng OT) → tính km
        OvertimeSessionMember.objects.filter(session=session).update(review_status=OvertimeSessionMember.REVIEW_APPROVED)
        self.ot(w, MON, time(18), time(21), 3)
        _, days, _ = self.sheet()
        self.assertEqual(days[MON.isoformat()]['km'], 90.0)
        self.assertEqual(days[MON.isoformat()]['ot_pending'], [])

    def test_missing_site_and_override(self):
        self.work(self.mobi, [(MON, 'am')])
        self.work(self.coop, [(MON, 'pm'), (MON + timedelta(days=1), 'am')])  # cùng công trình 2 buổi = 1 lượt
        name = 'Coopsmile UEF mới'
        w = ConstructionWork.objects.create(
            name='TA-new', building_name=name, status='in_progress', leader=self.tech,
            start_date=aware(MON + timedelta(days=1), 8), end_date=aware(MON + timedelta(days=1), 17),
        )
        bulk_set_work_daily_staffing(w, days=[{'work_date': (MON + timedelta(days=1)).isoformat(),
                                               'assignments': [{'user_id': self.tech.id, 'shift': 'pm'}]}])
        data, days, person = self.sheet()
        self.assertEqual(days[MON.isoformat()]['km'], 54.0)
        tue = days[(MON + timedelta(days=1)).isoformat()]
        self.assertIsNone(tue['km'])
        self.assertEqual(tue['missing'][0]['name'], name)
        self.assertEqual(person['totals']['missing_days'], 1)
        self.assertNotIn('missing_pairs', data)
        self.assertEqual(tue['site_pc'], 40000)  # phụ cấp vẫn tính khi thiếu km

        # Công trình chưa có trong danh mục → thêm vào bảng km theo tên trên lịch
        res = self.client.post('/api/travel-allowance/sites/', {'name': name, 'mode': 'city', 'km_from_company': 8})
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['created'])
        sites = self.client.get('/api/travel-allowance/sites/').data['sites']
        self.assertTrue(any(s['name'] == name and s['km_from_company'] == 8.0 for s in sites))
        _, days, person = self.sheet()
        self.assertEqual(days[(MON + timedelta(days=1)).isoformat()]['km'], 40.0)  # 12 × 2 + 8 × 2
        self.assertEqual(person['totals']['missing_days'], 0)
        # tên trùng (khác hoa thường) → dùng lại công trình đã có
        res = self.client.post('/api/travel-allowance/sites/', {'name': name.upper(), 'mode': 'city', 'km_from_company': 9})
        self.assertFalse(res.data['created'])

        res = self.client.post('/api/travel-allowance/overrides/',
                               {'user_id': self.tech.id, 'date': MON.isoformat(), 'km': 50, 'note': ''})
        self.assertEqual(res.status_code, 400)  # bắt buộc lý do
        res = self.client.post('/api/travel-allowance/overrides/', {
            'user_id': self.tech.id, 'date': MON.isoformat(), 'km': 70, 'note': 'Trưa về công ty',
        })
        self.assertEqual(res.status_code, 200, res.data)
        _, days, _ = self.sheet()
        self.assertEqual(days[MON.isoformat()]['km'], 70.0)

    def test_override_marks_province(self):
        self.work(self.mobi, [(MON, 'full')])
        _, days, _ = self.sheet()
        self.assertEqual(days[MON.isoformat()]['site_pc'], 40000)
        res = self.client.post('/api/travel-allowance/overrides/', {
            'user_id': self.tech.id, 'date': MON.isoformat(), 'mode': 'province', 'note': 'Đi Bình Thuận',
        })
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIsNone(res.data['km'])
        _, days, person = self.sheet()
        mon = days[MON.isoformat()]
        self.assertTrue(mon['province'])
        self.assertEqual(mon['override']['mode'], 'province')
        self.assertIsNone(mon['km'])
        self.assertEqual((mon['site_pc'], mon['lunch'], mon['fuel']), (0, 0, 0))
        self.assertEqual(mon['province_amount'], 120000)
        self.assertEqual(person['totals']['missing_days'], 0)
        res = self.client.post('/api/travel-allowance/overrides/', {
            'user_id': self.tech.id, 'date': MON.isoformat(), 'mode': 'km', 'note': 'x',
        })
        self.assertEqual(res.status_code, 400)  # chế độ km phải nhập km

    def test_province_days_and_sunday_rest(self):
        sat = MON + timedelta(days=5)
        self.work(self.cantho, [(sat, 'full')])
        self.work(self.cantho, [(SUN + timedelta(days=1), 'full')])
        _, days, person = self.sheet()
        self.assertTrue(days[sat.isoformat()]['province'])
        self.assertEqual(days[sat.isoformat()]['province_amount'], 120000)
        self.assertIsNone(days[sat.isoformat()]['km'])
        self.assertEqual(days[sat.isoformat()]['site_pc'], 0)
        self.assertTrue(days[SUN.isoformat()]['province_rest'])  # CN nghỉ lại ở tỉnh
        self.assertEqual(person['totals']['province'], 240000)

    def test_sunday_after_return_trip_is_not_province(self):
        """Người dùng chốt 2026-12-17: T7 có chặng di chuyển về công ty đã duyệt → CN không tính nghỉ lại ở tỉnh."""
        from app.models import OvertimeSession, OvertimeSessionMember
        sat = MON + timedelta(days=5)
        w = self.work(self.cantho, [(sat, 'full')])
        self.work(self.cantho, [(SUN + timedelta(days=1), 'full')])
        session = OvertimeSession.objects.create(
            source_type='construction', source_id=w.id, lead=self.tech, work_date=sat,
            ot_source=OvertimeSession.SOURCE_TRAVEL_BACK, status=OvertimeSession.STATUS_CLOSED,
            started_at=aware(sat, 16), ended_at=aware(sat, 21),
        )
        OvertimeSessionMember.objects.create(session=session, user=self.tech, started_at=aware(sat, 16),
                                             ot_weekday_minutes=240, review_status=OvertimeSessionMember.REVIEW_APPROVED)
        _, days, person = self.sheet()
        self.assertTrue(days[sat.isoformat()]['province'])
        self.assertFalse(days[SUN.isoformat()]['province'])
        self.assertEqual(person['totals']['province'], 120000)

    def test_amount_edit_and_labels(self):
        """Người dùng chốt 2026-12-17: sửa tay số tiền PC từng ngày (lý do bắt buộc) + đổi tên mục phụ cấp."""
        self.work(self.coop, [(MON, 'full')])
        res = self.client.post('/api/travel-allowance/amounts/', {
            'user_id': self.tech.id, 'date': MON.isoformat(), 'item': 'site_pc', 'amount': 30000, 'note': ''},
            format='json')
        self.assertEqual(res.status_code, 400)
        res = self.client.post('/api/travel-allowance/amounts/', {
            'user_id': self.tech.id, 'date': MON.isoformat(), 'item': 'site_pc', 'amount': 30000, 'note': 'Về sớm'},
            format='json')
        self.assertEqual(res.status_code, 200, res.data)
        data, days, person = self.sheet()
        mon = days[MON.isoformat()]
        self.assertEqual(mon['site_pc'], 30000)
        self.assertEqual(mon['amount_edits']['site_pc'], {'amount': 30000, 'auto': 40000, 'note': 'Về sớm'})
        self.assertEqual(person['totals']['site_pc'], 30000)
        res = self.client.delete('/api/travel-allowance/amounts/', {'user_id': self.tech.id, 'date': MON.isoformat(),
                                                                    'item': 'site_pc'}, QUERY_STRING=(
            f'user_id={self.tech.id}&date={MON.isoformat()}&item=site_pc'))
        self.assertEqual(res.status_code, 204)
        _, days, _ = self.sheet()
        self.assertEqual(days[MON.isoformat()]['site_pc'], 40000)

        self.assertEqual(data['labels']['site_pc'], 'PC công trình')
        res = self.client.put('/api/travel-allowance/labels/', {'labels': {'site_pc': 'Phụ cấp hiện trường', 'lunch': ''}},
                              format='json')
        self.assertEqual(res.status_code, 200, res.data)
        data, _, _ = self.sheet()
        self.assertEqual(data['labels']['site_pc'], 'Phụ cấp hiện trường')
        self.assertEqual(data['labels']['lunch'], 'PC cơm trưa')

    def test_sunday_city_follows_setting(self):
        self.work(self.bat, [(SUN, 'full')])
        _, days, _ = self.sheet()
        self.assertEqual(days[SUN.isoformat()]['site_pc'], 40000)
        self.assertEqual(days[SUN.isoformat()]['lunch'], 30000)
        TravelAllowanceRate.objects.update(sunday_city_normal=False)
        _, days, _ = self.sheet()
        self.assertEqual(days[SUN.isoformat()]['site_pc'], 0)
        self.assertEqual(days[SUN.isoformat()]['km'], 90.0)

    def test_rate_versions(self):
        today = timezone.localdate()
        res = self.client.post('/api/travel-allowance/rates/', {
            'effective_from': (today + timedelta(days=5)).isoformat(), 'fuel_price': 21000,
            'site_half_amount': 20000, 'site_full_amount': 40000, 'lunch_min_km': 25, 'lunch_amount': 30000,
            'km_per_liter': 45, 'province_per_day': 120000, 'province_sunday_rest': True,
            'sunday_city_normal': True,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(ta.rate_for(today).fuel_price, 20000)
        self.assertEqual(ta.rate_for(today + timedelta(days=5)).fuel_price, 21000)
        res = self.client.get('/api/travel-allowance/rates/')
        self.assertEqual(len(res.data['versions']), 2)
        # Áp dụng lùi (người dùng chốt 2026-12-12): giá nhập trễ áp cho các ngày đã qua
        res = self.client.post('/api/travel-allowance/rates/', {
            'effective_from': (today - timedelta(days=3)).isoformat(), 'fuel_price': 18731,
            'site_half_amount': 20000, 'site_full_amount': 40000, 'lunch_min_km': 25, 'lunch_amount': 30000,
            'km_per_liter': 45, 'province_per_day': 120000, 'province_sunday_rest': True,
            'sunday_city_normal': True,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(ta.rate_for(today - timedelta(days=2)).fuel_price, 18731)
        res = self.client.delete(f'/api/travel-allowance/rates/?effective_from={(today - timedelta(days=3)).isoformat()}')
        self.assertEqual(res.status_code, 204)
        TravelAllowanceRate.objects.exclude(effective_from=today + timedelta(days=5)).delete()
        res = self.client.delete(f'/api/travel-allowance/rates/?effective_from={(today + timedelta(days=5)).isoformat()}')
        self.assertEqual(res.status_code, 400)  # phải giữ ít nhất một bản

    def test_first_version_covers_earlier_days_and_flags_missing_price(self):
        rows = ta.load_rates()
        self.assertEqual(ta.rate_for(date(2025, 6, 1), rows).fuel_price, 20000)  # trước bản đầu tiên
        TravelAllowanceRate.objects.update(fuel_price=0)
        self.work(self.bat, [(MON + timedelta(days=1), 'full')])
        data, days, _ = self.sheet()
        tue = days[(MON + timedelta(days=1)).isoformat()]
        self.assertEqual(tue['fuel'], 0)
        self.assertTrue(tue['no_fuel_price'])
        self.assertEqual(tue['fuel_price'], 0)
        self.assertGreater(data['summary']['no_fuel_days'], 0)

    def test_permission(self):
        office = User.objects.create_user(username='ta_office', email='ta_office@test.com', password='x',
                                          full_name='Office', role=UserRole.OFFICE)
        self.client.force_authenticate(office)
        res = self.client.get('/api/travel-allowance/sheet/', {'from': MON.isoformat(), 'to': SUN.isoformat()})
        self.assertEqual(res.status_code, 403)
