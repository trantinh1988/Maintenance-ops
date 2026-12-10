"""Báo cáo tổng hợp tự gửi qua bot (services/work_report_bot.py, /api/work-report/bot/)."""
from datetime import date, datetime, time
from unittest import mock

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Building, Incident, Organization, Role, SystemType, TelegramMessageLog, User
from app.services import work_report_bot as bot

JPEG_BYTES = bytes([0xFF, 0xD8]) + b'jpeg'
LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'wr-bot-tests'}}


def _at(day, hour, minute=0):
    return timezone.make_aware(datetime.combine(day, time(hour, minute)))


@override_settings(CACHES=LOCMEM)
class WorkReportBotTests(TestCase):
    def setUp(self):
        cache.clear()
        self.sent = []
        patches = [
            mock.patch('app.services.invite_telegram.can_deliver', return_value=True),
            mock.patch('app.services.messaging.send_to',
                       side_effect=lambda user, text, **kw: self.sent.append((user.pk, text))),
            # Telegram nhận bảng dạng ảnh (sendPhoto) — không gọi mạng thật
            mock.patch('app.services.announce_share.send_photo',
                       side_effect=lambda token, chat_id, image, text, **kw: self.sent.append(
                           (User.objects.get(telegram_chat_id=chat_id).pk, text))),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.admin = User.objects.create_user(username='wrb_admin', email='wrb_a@t.vn', password='x',
                                              full_name='Giám đốc', role=UserRole.ADMIN, telegram_chat_id=7001)
        self.manager = User.objects.create_user(username='wrb_mgr', email='wrb_m@t.vn', password='x',
                                                full_name='Quản lý', role=UserRole.MANAGER)
        org = Organization.objects.create(name='Org WRB', code='ORGWRB')
        self.building = Building.objects.create(organization=org, name='CT Bot', code='WRB-1', building_type='building')
        self.system = SystemType.objects.create(code='wrb-cam', name='Camera WRB')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_telegram_receives_table_image(self):
        photos = []
        fake_photo = mock.patch('app.services.announce_share.send_photo',
                                side_effect=lambda token, chat_id, image, text, **kw: photos.append(
                                    (chat_id, image, text, kw.get('reply_markup'))))
        fake_url = mock.patch.object(bot, '_base_url', return_value='https://baotri.example.vn')
        with mock.patch('app.services.messaging.channel_of', return_value='telegram'), fake_photo, fake_url:
            ok, err = bot.send_report(self.admin, 'week', date(2026, 11, 30), date(2026, 12, 6), [])
        self.assertTrue(ok, err)
        self.assertEqual(len(photos), 1)
        chat_id, image, text, markup = photos[0]
        self.assertEqual(int(chat_id), 7001)
        self.assertEqual(image[:2], JPEG_BYTES[:2])
        self.assertIn('Báo cáo tuần 30/11', text)
        # Link = NÚT bấm dưới ảnh (không nằm trong chú thích)
        self.assertNotIn('href', text)
        button = markup['inline_keyboard'][0][0]
        self.assertEqual(button['text'], '📄 Xem báo cáo đầy đủ')
        self.assertTrue(button['url'].startswith('https://baotri.example.vn/work-report?from=2026-11-30&to=2026-12-06'))
        self.assertEqual(self.sent, [])  # không gửi thêm tin chữ

    def test_zalo_receives_table_image_link(self):
        from types import SimpleNamespace

        from app.services import signed_media

        sent = []
        patches = [
            mock.patch('app.services.messaging.channel_of', return_value='zalo'),
            mock.patch('app.services.messaging.zalo_chat_of', return_value=SimpleNamespace(chat_id='zl-77')),
            mock.patch('app.services.zalo_service.get_settings', return_value=SimpleNamespace()),
            mock.patch.object(bot, '_base_url', return_value='https://baotri.example.vn'),
            mock.patch.object(signed_media, 'public_https_base', return_value='https://sukien.example.vn'),
            mock.patch('app.services.zalo_service.send_photo',
                       side_effect=lambda row, chat_id, url, caption='': sent.append((chat_id, url, caption))
                       or {'ok': True}),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        if True:
            ok, err = bot.send_report(self.admin, 'week', date(2026, 11, 30), date(2026, 12, 6), [])
        self.assertTrue(ok, err)
        self.assertEqual(len(sent), 1)
        chat_id, url, caption = sent[0]
        self.assertEqual(chat_id, 'zl-77')
        self.assertTrue(url.startswith('https://sukien.example.vn/api/public/invite/sm/w'))
        image = signed_media.image_for(url.rsplit('/', 1)[1][:-4])[0]  # link mở ra đúng ảnh JPEG
        self.assertEqual(image[:2], JPEG_BYTES[:2])
        self.assertIn('Báo cáo tuần 30/11', caption)
        # Zalo không có nút → đường link đầy đủ trong chú thích (bấm được)
        self.assertIn('Xem báo cáo đầy đủ: https://baotri.example.vn/work-report?from=2026-11-30&to=2026-12-06', caption)
        self.assertEqual(self.sent, [])  # không gửi thêm tin chữ

    def test_periods(self):
        # Thứ Hai 07/12/2026 → tuần 30/11 – 06/12; ngày 01/12 → tháng 11
        self.assertEqual(bot.period_for('week', date(2026, 12, 7)), (date(2026, 11, 30), date(2026, 12, 6)))
        self.assertEqual(bot.period_for('week', date(2026, 12, 9)), (date(2026, 11, 30), date(2026, 12, 6)))
        self.assertEqual(bot.period_for('month', date(2026, 12, 1)), (date(2026, 11, 1), date(2026, 11, 30)))
        self.assertEqual(bot.period_for('month', date(2027, 1, 3)), (date(2026, 12, 1), date(2026, 12, 31)))

    def test_api_settings_and_validation(self):
        res = self.client.get('/api/work-report/bot/')
        self.assertEqual(res.status_code, 200)
        ids = [r['id'] for r in res.data['recipients']]
        self.assertIn(self.admin.id, ids)
        self.assertEqual(res.data['settings']['send_time'], '07:30')
        # bật mà chưa có người nhận → lỗi
        self.assertEqual(self.client.put('/api/work-report/bot/', {'weekly_enabled': True}, format='json').status_code, 400)
        res = self.client.put('/api/work-report/bot/', {
            'weekly_enabled': True, 'weekly_weekday': 0, 'send_time': '08:15',
            'kinds': ['incident', 'repair'], 'recipient_ids': [self.admin.id],
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['settings']['kinds'], ['incident', 'repair'])
        self.assertIsNotNone(res.data['settings']['next_week'])
        # người không có quyền Xem Báo cáo tổng hợp
        Role.objects.create(code='wrb_office', name='VP', permissions={'dashboard': {'view': True}})
        office = User.objects.create_user(username='wrb_off', email='wrb_o@t.vn', password='x', role='wrb_office')
        res = self.client.put('/api/work-report/bot/', {'recipient_ids': [office.id]}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_requires_edit_permission(self):
        Role.objects.create(code='wrb_viewer', name='Xem BC', permissions={
            'work_report': {'view': True, 'edit': False}})
        viewer = User.objects.create_user(username='wrb_v', email='wrb_v@t.vn', password='x', role='wrb_viewer')
        client = APIClient()
        client.force_authenticate(viewer)
        self.assertEqual(client.get('/api/work-report/bot/').status_code, 403)
        self.assertEqual(client.post('/api/work-report/bot/test/', {'frequency': 'week'}).status_code, 403)

    def test_default_edit_permission(self):
        from app.services.role_permissions import apply_permission_defaults

        self.assertTrue(apply_permission_defaults('manager', {'dashboard': {'view': True}})['work_report']['edit'])
        saved = apply_permission_defaults('manager', {'work_report': {'view': True}})
        self.assertTrue(saved['work_report']['edit'])
        self.assertFalse(apply_permission_defaults('hr', {'work_report': {'view': True}})['work_report']['edit'])

    def test_run_due_daily_today_once(self):
        row = bot.get_settings()
        bot.apply(row, {'daily_enabled': True, 'daily_time': '17:30', 'recipient_ids': [self.admin.id]}, self.admin)
        self.assertEqual(bot.period_for('day', date(2026, 12, 9)), (date(2026, 12, 9), date(2026, 12, 9)))
        wed, sunday = date(2026, 12, 9), date(2026, 12, 13)
        self.assertFalse(bot.send_day(row, 'day', sunday))  # mặc định bỏ Chủ nhật
        self.assertEqual(bot.run_due(now=_at(wed, 17, 0)), {})  # chưa tới giờ
        res = bot.run_due(now=_at(wed, 17, 31))
        self.assertEqual(res, {'sent': 1, 'failed': 0})
        self.assertIn('ngày 09/12/2026', self.sent[0][1])
        self.assertTrue(TelegramMessageLog.objects.filter(
            user=self.admin, source_type='work_report_day', work_date=wed, status='sent').exists())
        bot.run_due(now=_at(wed, 20, 0))  # cùng ngày → không gửi lại
        self.assertEqual(len(self.sent), 1)
        # Không gửi bù báo cáo ngày hôm qua vào sáng hôm sau
        self.assertEqual(bot.run_due(now=_at(date(2026, 12, 10), 8, 0)), {})
        # API: Gửi thử «Hôm nay»
        res = self.client.post('/api/work-report/bot/test/', {'frequency': 'day'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.client.get('/api/work-report/bot/').data['settings']['daily_time'], '17:30')

    def test_run_due_weekly_once_per_period(self):
        row = bot.get_settings()
        bot.apply(row, {'weekly_enabled': True, 'weekly_weekday': 0, 'send_time': '07:30',
                        'recipient_ids': [self.admin.id, self.manager.id]}, self.admin)
        monday = date(2026, 12, 7)
        inc = Incident.objects.create(title='SC-BOT-1', building=self.building, system_type=self.system,
                                      priority='high', status='open')
        Incident.objects.filter(pk=inc.pk).update(reported_at=_at(date(2026, 12, 2), 9))
        self.assertEqual(bot.run_due(now=_at(monday, 7, 0)), {})  # chưa tới giờ
        self.assertEqual(self.sent, [])
        res = bot.run_due(now=_at(monday, 7, 31))
        # Quản lý chưa liên kết → bỏ qua, ghi nhật ký
        self.assertEqual(res, {'sent': 1, 'failed': 1})
        self.assertEqual(len(self.sent), 1)
        uid, text = self.sent[0]
        self.assertEqual(uid, self.admin.id)
        self.assertIn('tuần 30/11 – 06/12/2026', text)
        self.assertIn('<b>Sự cố</b>: 1 · xong 0 · ⚠️ quá hạn 1', text)  # quá hạn tách riêng khỏi lên lịch / đang làm
        self.assertNotIn('Nhận xét', text)
        self.assertTrue(TelegramMessageLog.objects.filter(
            user=self.admin, source_type='work_report_week', work_date=date(2026, 11, 30), status='sent').exists())
        bot.run_due(now=_at(monday, 9, 0))  # cùng kỳ → không gửi lại
        self.assertEqual(len(self.sent), 1)
        # gửi bù hôm sau nếu lỡ, nhưng kỳ đã gửi thì thôi; Thứ Ba tuần sau không phải ngày gửi
        bot.run_due(now=_at(date(2026, 12, 8), 8, 0))
        self.assertEqual(len(self.sent), 1)

    def test_run_due_monthly_and_catch_up(self):
        row = bot.get_settings()
        bot.apply(row, {'monthly_enabled': True, 'monthly_day': 1, 'send_time': '07:30',
                        'recipient_ids': [self.admin.id]}, self.admin)
        res = bot.run_due(now=_at(date(2026, 12, 2), 10, 0))  # máy chủ tắt ngày 1 → gửi bù ngày 2
        self.assertEqual(res['sent'], 1)
        self.assertIn('tháng 11/2026', self.sent[0][1])
        bot.run_due(now=_at(date(2026, 12, 4), 10, 0))
        self.assertEqual(len(self.sent), 1)

    def test_recipient_loses_permission(self):
        row = bot.get_settings()
        bot.apply(row, {'weekly_enabled': True, 'weekly_weekday': 0, 'recipient_ids': [self.admin.id]}, self.admin)
        self.admin.status = 'inactive'
        self.admin.save(update_fields=['status'])
        bot.run_due(now=_at(date(2026, 12, 7), 8, 0))
        self.assertEqual(self.sent, [])

    def test_send_test_to_self(self):
        res = self.client.post('/api/work-report/bot/test/', {'frequency': 'month'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.sent[0][0], self.admin.id)
        self.assertIn('Báo cáo tháng', self.sent[0][1])
        self.assertFalse(TelegramMessageLog.objects.filter(source_type='work_report_month').exists())
        client = APIClient()
        client.force_authenticate(self.manager)  # chưa liên kết bot
        self.assertEqual(client.post('/api/work-report/bot/test/', {'frequency': 'week'}).status_code, 400)

    def test_compose_respects_permissions(self):
        Role.objects.create(code='wrb_inc', name='Chỉ sự cố', permissions={
            'work_report': {'view': True}, 'incidents': {'view': True}})
        user = User.objects.create_user(username='wrb_i', email='wrb_i@t.vn', password='x', role='wrb_inc')
        report = bot.build_for(user, 'week', date(2026, 11, 30), date(2026, 12, 6), [])
        text = bot.compose(report, 'week', 'https://app.example.vn')
        self.assertIn('<b>Sự cố</b>', text)
        self.assertNotIn('Sửa chữa', text.split('Cần chú ý')[0])
        self.assertIn('https://app.example.vn/work-report?from=2026-11-30&amp;to=2026-12-06', text)


class WorkReportBotComposeTests(SimpleTestCase):
    def _report(self):
        late = [
            {'kind': 'maintenance', 'kind_label': 'Bảo trì', 'title': 'Đợt 3 · PCCC', 'site': 'CT A',
             'reason': 'Bảo trì quá hạn 98 ngày'},
            {'kind': 'maintenance', 'kind_label': 'Bảo trì', 'title': 'Đợt 2 · Camera', 'site': 'CT B',
             'reason': 'Bảo trì quá hạn 96 ngày'},
            {'kind': 'maintenance', 'kind_label': 'Bảo trì', 'title': 'Đợt 3 · PCCC', 'site': 'CT B',
             'reason': 'Bảo trì quá hạn 96 ngày'},
            {'kind': 'repair', 'kind_label': 'Sửa chữa', 'title': 'SC-1', 'site': 'CT C', 'reason': 'Quá hẹn trả 2 ngày'},
            {'kind': 'repair', 'kind_label': 'Sửa chữa', 'title': 'SC-2', 'site': 'CT D', 'reason': 'Quá hẹn trả 1 ngày'},
        ]
        status = {'total': 5, 'done': 4, 'doing': 0, 'pending': 0, 'overdue': 1, 'carried': 0}
        return {
            'from': '2026-11-30', 'to': '2026-12-06', 'kinds': ['repair'],
            'blocks': {'repair': {'summary': {'status': status, 'on_time_rate': 75, 'unit': 'việc'},
                                  'revenue': {'total': 1400000}}},
            'previous': {'summary': {'repair': {'total': 11, 'on_time_rate': 100}}},
            'attention': late, 'insights': [{'text': 'Sửa chữa: 1 việc quá hạn.'}],
        }

    def test_compact_lines_only_numbers(self):
        text = bot.compose(self._report(), 'week', 'https://app.example.vn')
        self.assertIn('<b>Sửa chữa</b>: 5 · xong 4 · ⚠️ quá hạn 1 · đúng hạn 75% (↓25) · DT 1,4 tr', text)
        self.assertNotIn('đang làm', text)
        self.assertNotIn('Nhận xét', text)
        self.assertNotIn('Cần chú ý', text)  # chủ app chỉ cần số liệu
        self.assertIn('Xem báo cáo đầy đủ', text)

    def test_telegram_table(self):
        report = self._report()
        report['kinds'] = ['repair', 'maintenance']
        report['blocks']['maintenance'] = {'summary': {
            'status': {'total': 148, 'done': 95, 'doing': 10, 'pending': 1, 'overdue': 42, 'carried': 30},
            'on_time_rate': None, 'unit': 'công trình'}}
        text = bot.compose(report, 'week', 'https://app.example.vn', table=True)
        pre = text.split('<pre>')[1].split('</pre>')[0].splitlines()
        self.assertEqual(pre[0].rstrip(), '         Tổng Lịch  Làm Xong  Trễ   ĐH')
        self.assertEqual(set(pre[1]), {'─'})
        self.assertEqual(pre[2], 'Sửa chữa    5    0    0    4    1  75%')
        self.assertEqual(pre[3], 'Bảo trì   148    1   10   95   42    —')
        self.assertEqual(len({len(r) for r in pre[1:]}), 1)  # thẳng cột
        rest = text.split('</pre>')[1]
        self.assertNotIn('Đúng hạn', rest)
        self.assertNotIn('Doanh thu', rest)
        self.assertNotIn('Cần chú ý', rest)
        self.assertIn('Xem báo cáo đầy đủ', rest)

    def test_image_rows_use_end_of_period_status(self):
        from app.services import work_report_image

        report = self._report()
        report['kinds'] = ['maintenance']
        report['blocks'] = {'maintenance': {'summary': {
            'status': {'total': 42, 'done': 30, 'doing': 0, 'pending': 0, 'overdue': 12, 'carried': 5}, 'on_time_rate': 27}}}
        row = work_report_image.table_rows(report)[0]
        self.assertEqual((row['total'], row['pending'], row['doing'], row['done'], row['overdue'], row['carried']),
                         (42, 0, 0, 30, 12, 5))
        data = work_report_image.render(report, 'Báo cáo tháng 11/2026', '01/11/2026 – 30/11/2026')
        self.assertTrue(data.startswith(JPEG_BYTES[:2]))  # JPEG

    def test_project_progress_line(self):
        from app.services import work_report_image

        report = {'kinds': ['project'], 'blocks': {'project': {
            'summary': {'status': {'total': 1, 'doing': 1}, 'on_time_rate': None},
            'avg_percent': 1, 'avg_planned': 9, 'rows': [{'planned': 9}]}}}
        row = work_report_image.table_rows(report)[0]
        self.assertEqual(row['progress'], ('Tiến độ 1% · KH 9%', True))
        self.assertTrue(work_report_image.render(report, 'Báo cáo', '').startswith(JPEG_BYTES[:2]))

    def test_signed_work_report_image(self):
        from app.services import signed_media

        with mock.patch.object(signed_media, 'public_https_base', return_value='https://sukien.example.vn'):
            url = signed_media.work_report_url(JPEG_BYTES)
        self.assertTrue(url.startswith('https://sukien.example.vn/api/public/invite/sm/w'))
        token = url.rsplit('/', 1)[1][:-4]
        self.assertEqual(signed_media.image_for(token)[0], JPEG_BYTES)
        self.assertIsNone(signed_media.image_for(token[:-1] + ('A' if token[-1] != 'A' else 'B')))

    def test_zalo_link_has_plain_ampersand(self):
        from app.services.messaging import to_zalo_html

        text = to_zalo_html(bot.compose(self._report(), 'week', 'https://app.example.vn'))
        self.assertIn('https://app.example.vn/work-report?from=2026-11-30&to=2026-12-06&kinds=repair', text)
        self.assertNotIn('&amp;', text)

    def test_money(self):
        self.assertEqual(bot._money(1400000), '1,4 tr')
        self.assertEqual(bot._money(2350000000), '2,35 tỷ')
        self.assertEqual(bot._money(850000), '850 nghìn')
