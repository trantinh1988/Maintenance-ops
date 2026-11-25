"""Thiệp mời GĐ2 — services/invite_telegram.py, invite_import.py, action gửi / nhắc / nhập Excel.
Telegram luôn giả lập (patch _settings + _send), không gọi bot thật."""
import io
from datetime import timedelta
from types import SimpleNamespace
from unittest import mock

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import InviteEvent, InviteGuest, User
from app.services import invite_events as ie
from app.services import invite_telegram as it

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'invite-tg-tests'}}
FAKE_ROW = SimpleNamespace(is_active=True, app_base_url='https://baotri.example.vn')


def _user(username, role=UserRole.ADMIN, **extra):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=extra.pop('full_name', username.title()), role=role, **extra,
    )


def _profile(code, **extra):
    return _user(f'nv_{code.lower()}', role=UserRole.TECHNICIAN, employee_code=code, **extra)


@override_settings(CACHES=LOCMEM)
class InviteTelegramTests(TestCase):
    def setUp(self):
        cache.clear()
        it.RUN_INLINE = True
        self.addCleanup(setattr, it, 'RUN_INLINE', False)
        self.sent = []
        p1 = mock.patch.object(it, '_settings', return_value=FAKE_ROW)
        p2 = mock.patch.object(it, '_send', side_effect=lambda row, user, text: self.sent.append((user.pk, text)))
        p1.start(); p2.start()
        self.addCleanup(p1.stop); self.addCleanup(p2.stop)
        self.admin = _user('ev_admin', telegram_chat_id=9001)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.event = InviteEvent.objects.create(
            slug='tat-nien', title='Tất niên', layout='led', palette='amber', is_active=True,
            start_at=timezone.now() + timedelta(days=10), venue='Riverside', content=ie.default_content('led'),
            notify_user_ids=[self.admin.pk],
        )
        # Hồ sơ có Telegram · hồ sơ dùng Telegram của tài khoản đăng nhập · hồ sơ chưa liên kết · khách ngoài
        self.a = _profile('NV1', telegram_chat_id=1001, department='Kỹ thuật')
        self.b = _profile('NV2', department='Kế toán')
        _user('acc_b', role=UserRole.OFFICE, staff_profile=self.b, telegram_chat_id=1002)
        self.c = _profile('NV3', department='Kỹ thuật')
        self.ga = self._guest(self.a)
        self.gb = self._guest(self.b)
        self.gc = self._guest(self.c)
        self.gx = InviteGuest.objects.create(event=self.event, code=ie.new_code(), name='Phạm Thịnh', salutation='Ông', company='Minh Phát')

    def _guest(self, staff):
        return InviteGuest.objects.create(event=self.event, code=ie.new_code(), name=staff.full_name, staff=staff, group='internal')

    def test_dry_run_classifies_recipients(self):
        res = self.client.post(f'/api/invite-events/{self.event.pk}/send-telegram/', {'dry_run': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['send'], 2)
        self.assertEqual([m['id'] for m in res.data['missing']], [self.gc.pk])
        res = self.client.post(f'/api/invite-events/{self.event.pk}/send-telegram/',
                               {'dry_run': True, 'guest_ids': [self.gx.pk, self.ga.pk]}, format='json')
        self.assertEqual(res.data['send'], 1)
        self.assertFalse(res.data['missing'][0]['internal'])
        res = self.client.post(f'/api/invite-events/{self.event.pk}/send-telegram/',
                               {'dry_run': True, 'departments': ['kỹ thuật']}, format='json')
        self.assertEqual(res.data['send'], 1)
        self.assertEqual(len(res.data['missing']), 1)
        self.assertEqual(self.sent, [])

    def test_send_marks_guests_and_skips_already_sent(self):
        res = self.client.post(f'/api/invite-events/{self.event.pk}/send-telegram/', {}, format='json')
        self.assertEqual(res.data['queued'], 2)
        self.assertEqual({uid for uid, _ in self.sent}, {self.a.pk, User.objects.get(username='acc_b').pk})
        texts = ' | '.join(t for _, t in self.sent)
        self.assertIn(ie.guest_url(self.ga), texts)
        self.assertIn(ie.guest_url(self.gb), texts)
        self.ga.refresh_from_db()
        self.assertEqual((self.ga.send_status, self.ga.sent_channel, self.ga.send_count), ('sent', 'telegram', 1))
        self.assertIsNotNone(self.ga.sent_at)
        self.sent.clear()
        res = self.client.post(f'/api/invite-events/{self.event.pk}/send-telegram/', {}, format='json')
        self.assertEqual((res.data['queued'], res.data['already']), (0, 2))
        res = self.client.post(f'/api/invite-events/{self.event.pk}/send-telegram/', {'resend': True}, format='json')
        self.assertEqual(res.data['queued'], 2)

    def test_failed_send_is_recorded(self):
        with mock.patch.object(it, '_send', side_effect=RuntimeError('Forbidden: bot was blocked by the user')):
            self.client.post(f'/api/invite-events/{self.event.pk}/send-telegram/', {'guest_ids': [self.ga.pk]}, format='json')
        self.ga.refresh_from_db()
        self.assertEqual(self.ga.send_status, 'failed')
        self.assertIn('blocked', self.ga.send_error)

    def test_bot_off_refuses_send(self):
        with mock.patch.object(it, '_settings', return_value=None):
            res = self.client.post(f'/api/invite-events/{self.event.pk}/send-telegram/', {}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertFalse(res.data['bot_ready'])

    def test_message_has_no_buttons_and_escapes_html(self):
        g = InviteGuest.objects.create(event=self.event, code=ie.new_code(), name='A <b>B</b>', staff=_profile('NV9', telegram_chat_id=7))
        text = it.invite_message(self.event, g)
        self.assertIn('A &lt;b&gt;B&lt;/b&gt;', text)
        self.assertIn(ie.guest_url(g), text)
        self.assertNotIn('callback_data', text)

    def test_manual_text_and_mark_sent(self):
        res = self.client.get(f'/api/invite-guests/{self.gx.pk}/invite-text/')
        self.assertIn('Kính gửi Ông Phạm Thịnh', res.data['text'])
        self.assertIn(ie.guest_url(self.gx), res.data['text'])
        self.assertNotIn('<b>', res.data['text'])
        res = self.client.post(f'/api/invite-guests/{self.gx.pk}/mark-sent/')
        self.assertEqual((res.data['sent_channel'], res.data['send_status']), ('manual', 'sent'))
        res = self.client.post(f'/api/invite-guests/{self.gx.pk}/mark-sent/', {'undo': True}, format='json')
        self.assertEqual(res.data['sent_channel'], '')

    def test_manual_remind_pending_only(self):
        self.ga.rsvp = 'yes'
        self.ga.save()
        res = self.client.post(f'/api/invite-events/{self.event.pk}/remind/', {'dry_run': True}, format='json')
        self.assertEqual(res.data['count'], 1)
        res = self.client.post(f'/api/invite-events/{self.event.pk}/remind/', {}, format='json')
        self.assertEqual(res.data['sent'], 1)
        self.gb.refresh_from_db()
        self.assertIsNotNone(self.gb.reminded_rsvp_at)

    def _at(self, hour, minute=0, days=0):
        local = timezone.localtime() + timedelta(days=days)
        return local.replace(hour=hour, minute=minute, second=0, microsecond=0)

    def test_run_due_groups_rsvp_reports_and_daily_summary(self):
        now = max(timezone.localtime() + timedelta(minutes=1), self._at(10))  # sau lúc tạo sự kiện, sau 07:30
        InviteGuest.objects.filter(pk=self.gx.pk).update(rsvp='yes', rsvp_at=now - timedelta(minutes=1), rsvp_answers={'plus': 1})
        out = it.run_due(now)
        self.assertEqual(out['report'], 0)  # chờ gom 2 phút
        self.assertEqual(out['summary'], 1)  # tóm tắt sáng: một lần / ngày
        out = it.run_due(now + timedelta(minutes=2))
        self.assertEqual(out['report'], 1)
        self.assertIn('Phạm Thịnh', self.sent[-1][1])
        self.assertIn('/events?id=', self.sent[-1][1])
        self.assertEqual(out['summary'], 0)
        self.assertEqual(it.run_due(now + timedelta(minutes=3))['report'], 0)
        self.assertEqual(it.run_due(now + timedelta(minutes=4))['summary'], 0)
        self.event.refresh_from_db()
        self.event.summary_sent_on = None
        self.event.save()
        self.assertEqual(it.run_due(self._at(7, 0, days=1))['summary'], 0)  # trước 07:30 không gửi

    def test_run_due_reminders_window_and_quiet_hours(self):
        now = self._at(10)
        self.event.rsvp_deadline = now + timedelta(days=1)
        self.event.remind_rsvp_days = 2
        self.event.start_at = now + timedelta(hours=20)
        self.event.remind_event_days = 1
        self.event.daily_summary = False
        self.event.save()
        InviteGuest.objects.filter(pk=self.ga.pk).update(rsvp='yes', rsvp_at=now - timedelta(days=3))
        self.event.rsvp_notified_until = now
        self.event.save()
        self.assertEqual(it.run_due(self._at(21))['rsvp_remind'], 0)  # 21h: không nhắc
        out = it.run_due(now)
        self.assertEqual(out['rsvp_remind'], 1)  # gb (gc chưa liên kết Telegram)
        self.assertEqual(out['event_remind'], 1)  # ga đã tham dự
        again = it.run_due(now + timedelta(minutes=5))
        self.assertEqual((again['rsvp_remind'], again['event_remind']), (0, 0))

    def test_inactive_or_ended_event_is_quiet(self):
        self.event.is_active = False
        self.event.save()
        InviteGuest.objects.filter(pk=self.gx.pk).update(rsvp='yes', rsvp_at=timezone.now() - timedelta(hours=1))
        self.assertEqual(it.run_due(self._at(10))['report'], 0)

    def test_default_notify_recipients_on_create(self):
        hr = _user('ev_hr', role='hr')
        res = self.client.post('/api/invite-events/', {'slug': 'su-kien-moi', 'title': 'Mới'}, format='json')
        self.assertEqual(res.data['notify_user_ids'], [self.admin.pk, hr.pk])
        res = self.client.patch(f'/api/invite-events/{res.data["id"]}/', {'notify_user_ids': [hr.pk, 999999]}, format='json')
        self.assertEqual(res.data['notify_user_ids'], [hr.pk])
        opts = self.client.get('/api/invite-events/notify-options/').data
        ids = {o['id'] for o in opts}
        self.assertIn(hr.pk, ids)
        self.assertNotIn(self.a.pk, ids)  # hồ sơ nhân viên không phải tài khoản


def _xlsx(rows):
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return SimpleUploadedFile('khach.xlsx', buf.getvalue())


@override_settings(CACHES=LOCMEM)
class ImportTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.client.force_authenticate(_user('imp_admin'))
        self.event = InviteEvent.objects.create(slug='gala', title='Gala', is_active=True, content=ie.default_content('classic'))
        InviteGuest.objects.create(event=self.event, code=ie.new_code(), name='Lê Hà', phone='0909 111 222')

    def test_dry_run_then_commit(self):
        rows = [
            ['DANH SÁCH KHÁCH'],
            ['Danh xưng', 'Họ tên *', 'Chức vụ', 'Công ty', 'Số điện thoại', 'Nhóm', 'Số bàn', 'Ghi chú'],
            ['Ông', 'Phạm Thịnh', 'TGĐ', 'Minh Phát', '0909000000', 'VIP', 1, 'Đón tại cửa'],
            ['chị', 'Lê Hà', '', '', '0909111222', 'khach hang', '', ''],
            ['Ngài', 'X', '', '', '', '', '', ''],
            ['', '', 'thiếu tên', '', '', '', '', ''],
            ['Anh', 'Phạm Thịnh', '', 'Minh Phát', '0909-000-000', 'Đối tác', '', ''],
        ]
        url = f'/api/invite-events/{self.event.pk}/import-guests/'
        res = self.client.post(url, {'file': _xlsx(rows), 'dry_run': '1'}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        statuses = [r['status'] for r in res.data['rows']]
        self.assertEqual(statuses, ['ok', 'duplicate', 'error', 'error', 'duplicate'])
        self.assertEqual(res.data['rows'][0]['group'], 'vip')
        self.assertEqual(res.data['rows'][0]['table_no'], '1')
        self.assertEqual(res.data['rows'][2]['line'], 5)
        self.assertEqual(InviteGuest.objects.filter(event=self.event).count(), 1)
        res = self.client.post(url, {'file': _xlsx(rows)}, format='multipart')
        self.assertEqual(res.data['created'], 1)
        g = InviteGuest.objects.get(event=self.event, name='Phạm Thịnh')
        self.assertEqual((g.salutation, g.title, g.group, g.internal_note), ('Ông', 'TGĐ', 'vip', 'Đón tại cửa'))

    def test_bad_file(self):
        url = f'/api/invite-events/{self.event.pk}/import-guests/'
        res = self.client.post(url, {'file': SimpleUploadedFile('a.xlsx', b'not excel')}, format='multipart')
        self.assertEqual(res.status_code, 400)
        res = self.client.post(url, {'file': _xlsx([['Tên khác'], ['x']])}, format='multipart')
        self.assertEqual(res.status_code, 400)
