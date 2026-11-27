"""Thông báo GĐ3 — services/announce_share.py: ảnh poster, link công khai, gửi Telegram, nhắc HR.
Telegram luôn giả lập (patch _settings / send_photo / send_text), không gọi bot thật."""
import io
from datetime import date, datetime
from types import SimpleNamespace
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import Announcement, AnnouncementSend, TelegramMessageLog, User
from app.services import announce_share as sh
from app.services import announcements as an
from app.services import ot_policy

FAKE_ROW = SimpleNamespace(is_active=True, app_base_url='https://baotri.example.vn')


def _user(username, role=UserRole.ADMIN, **extra):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=extra.pop('full_name', username.title()), role=role, **extra,
    )


def _profile(code, **extra):
    return _user(f'nv_{code.lower()}', role=UserRole.TECHNICIAN, employee_code=code, **extra)


def _jpeg(color=(200, 30, 30), size=(108, 135)):
    from PIL import Image
    buf = io.BytesIO()
    Image.new('RGB', size, color).save(buf, format='JPEG')
    return buf.getvalue()


def _row(**kw):
    data = dict(theme='reunify', year=2027, title='Nghỉ lễ 30/4 – 1/5 <2027>', layout='le-co',
                start_date=date(2027, 4, 30), end_date=date(2027, 5, 2), return_date=date(2027, 5, 3),
                content=an.clean_content({'hotline': '028 6264 8569', 'duty': [{'name': 'Trần Nam', 'phone': '0909'}],
                                          'wish_staff': ['Chúc vui', 'vẻ'], 'wish_cust': ['Kính chúc', 'an lành']}))
    data.update(kw)
    return Announcement.objects.create(**data)


@override_settings(INVITE_PUBLIC_BASE_URL='https://thiepmoi.example.vn')
class PublishAndPublicTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = _user('sh_admin')
        self.client.force_authenticate(self.admin)
        self.row = _row()

    def _publish(self):
        return self.client.post(f'/api/announcements/{self.row.id}/publish/', {
            'image_staff': SimpleUploadedFile('s.jpg', _jpeg(), content_type='image/jpeg'),
            'image_cust': SimpleUploadedFile('c.jpg', _jpeg((10, 90, 200)), content_type='image/jpeg'),
        }, format='multipart')

    def test_publish_rejects_non_jpeg(self):
        res = self.client.post(f'/api/announcements/{self.row.id}/publish/', {
            'image_staff': SimpleUploadedFile('s.jpg', b'not an image'),
            'image_cust': SimpleUploadedFile('c.jpg', _jpeg()),
        }, format='multipart')
        self.assertEqual(res.status_code, 400)
        # Bật link khi chưa có ảnh → từ chối
        self.assertEqual(self.client.post(f'/api/announcements/{self.row.id}/share/', {'is_public': True}, format='json').status_code, 400)

    def test_public_link_lifecycle(self):
        self.assertEqual(self._publish().status_code, 200)
        res = self.client.post(f'/api/announcements/{self.row.id}/share/', {'is_public': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.row.refresh_from_db()
        code = self.row.public_code
        self.assertEqual(len(code), sh.CODE_LENGTH)
        self.assertEqual(res.data['public_url'], f'https://thiepmoi.example.vn/tb/{code}')

        anon = APIClient()
        page = anon.get(f'/api/public/invite/tb/{code}/')
        self.assertEqual(page.status_code, 200)
        html = page.content.decode()
        self.assertIn('og:image', html)
        self.assertIn(f'/tb/{code}/poster.jpg?v={self.row.image_version}', html)
        self.assertIn('Nghỉ lễ 30/4 – 1/5 &lt;2027&gt;', html)  # tiêu đề được escape
        self.assertNotIn('<2027>', html)
        self.assertIn('Hotline trực sự cố 24/7', html)
        self.assertIn('Nghỉ từ Thứ Sáu, 30/04/2027 đến hết Chủ Nhật, 02/05/2027', html)
        self.assertNotIn('<script', html)
        poster = anon.get(f'/api/public/invite/tb/{code}/poster.jpg')
        self.assertEqual(poster.status_code, 200)
        self.assertEqual(poster['Content-Type'], 'image/jpeg')

        # Tắt link: trang + ảnh 404; bật lại giữ mã cũ
        self.client.post(f'/api/announcements/{self.row.id}/share/', {'is_public': False}, format='json')
        self.assertEqual(anon.get(f'/api/public/invite/tb/{code}/').status_code, 404)
        self.assertEqual(anon.get(f'/api/public/invite/tb/{code}/poster.jpg').status_code, 404)
        self.client.post(f'/api/announcements/{self.row.id}/share/', {'is_public': True}, format='json')
        self.row.refresh_from_db()
        self.assertEqual(self.row.public_code, code)
        self.assertEqual(anon.get('/api/public/invite/tb/khongcoma/').status_code, 404)

    def test_share_text(self):
        self._publish()
        self.client.post(f'/api/announcements/{self.row.id}/share/', {'is_public': True}, format='json')
        text = self.client.get(f'/api/announcements/{self.row.id}/share-text/').data['text']
        self.assertIn('Kính gửi: Quý khách hàng', text)
        self.assertIn('Hotline trực sự cố 24/7: 028 6264 8569', text)
        self.assertIn('/tb/', text)


class TelegramSendTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()
        sh.RUN_INLINE = True
        self.addCleanup(setattr, sh, 'RUN_INLINE', False)
        self.photos = []
        self.texts = []
        patches = [
            mock.patch.object(sh, '_settings', return_value=FAKE_ROW),
            mock.patch('app.services.telegram_service.bot_token', return_value='TOKEN'),
            mock.patch.object(sh, 'send_photo', side_effect=lambda token, chat, image, text: self.photos.append((chat, text))),
            mock.patch('app.services.telegram_service.send_text', side_effect=lambda row, chat, text, **kw: self.texts.append((chat, text))),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.client = APIClient()
        self.admin = _user('sh_admin2')
        self.client.force_authenticate(self.admin)
        self.a = _profile('NV1', telegram_chat_id=1001, department='Kỹ thuật')
        self.b = _profile('NV2', department='Kế toán')
        _user('acc_b', role=UserRole.OFFICE, staff_profile=self.b, telegram_chat_id=1002)
        self.c = _profile('NV3', department='Kỹ thuật')  # chưa liên kết
        self.row = _row()
        sh.set_images(self.row, _jpeg(), _jpeg())

    def test_plan_and_send_all_then_skip_already(self):
        plan = self.client.post(f'/api/announcements/{self.row.id}/send-plan/', {}, format='json').data
        self.assertEqual(sorted(p['id'] for p in plan['send']), sorted([self.a.id, self.b.id]))
        self.assertEqual([p['id'] for p in plan['missing']], [self.c.id])
        res = self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {}, format='json')
        self.assertEqual(res.data, {'queued': 2, 'already': 0, 'missing': 1})
        self.assertEqual(sorted(chat for chat, _ in self.photos), [1001, 1002])
        cap = self.photos[0][1]
        self.assertIn('Nghỉ từ Thứ Sáu, 30/04/2027 đến hết Chủ Nhật, 02/05/2027', cap)
        self.assertIn('Đi làm lại: <b>Thứ Hai, 03/05/2027</b>', cap)
        self.assertIn('Trực sự cố: Trần Nam · 0909', cap)
        self.assertIn('&lt;2027&gt;', cap)
        self.assertEqual(AnnouncementSend.objects.filter(status='sent').count(), 2)
        # Gửi lại không chọn «gửi lại» → bỏ qua người đã nhận
        res = self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {}, format='json')
        self.assertEqual(res.data['queued'], 0)
        self.assertEqual(res.data['already'], 2)
        res = self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {'resend': True}, format='json')
        self.assertEqual(res.data['queued'], 2)
        self.assertEqual(AnnouncementSend.objects.get(person=self.a).send_count, 2)
        sends = self.client.get(f'/api/announcements/{self.row.id}/sends/').data
        self.assertEqual(sends['stats']['sent'], 2)

    def test_send_by_department_and_failure(self):
        self.photos.clear()
        with mock.patch.object(sh, 'send_photo', side_effect=RuntimeError('chat not found')):
            res = self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {'departments': ['kỹ thuật']}, format='json')
        self.assertEqual(res.data['queued'], 1)
        item = AnnouncementSend.objects.get(person=self.a)
        self.assertEqual((item.status, item.error), ('failed', 'chat not found'))
        self.assertTrue(TelegramMessageLog.objects.filter(source_type='announcement', status='failed').exists())

    def test_without_image_sends_text(self):
        Announcement.objects.filter(pk=self.row.pk).update(image_staff=None, image_cust=None, image_version='')
        self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {'person_ids': [self.a.id]}, format='json')
        self.assertEqual([chat for chat, _ in self.texts], [1001])
        self.assertEqual(self.photos, [])

    def test_bot_off(self):
        with mock.patch.object(sh, '_settings', return_value=None):
            res = self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_office_cannot_send(self):
        office = _user('sh_office', role=UserRole.OFFICE)
        self.client.force_authenticate(office)
        self.assertEqual(self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {}, format='json').status_code, 403)


class ReminderTests(TestCase):
    def setUp(self):
        ot_policy.clear_cache()
        self.texts = []
        for p in (
            mock.patch.object(sh, '_settings', return_value=FAKE_ROW),
            mock.patch('app.services.telegram_service.send_text', side_effect=lambda row, chat, text, **kw: self.texts.append((chat, text))),
        ):
            p.start()
            self.addCleanup(p.stop)
        self.hr = _user('sh_hr', role='hr', telegram_chat_id=2001)
        _user('sh_sale', role=UserRole.SALE, telegram_chat_id=2002)  # không có quyền Thông báo

    def _at(self, y, m, d, hh=9):
        return timezone.make_aware(datetime(y, m, d, hh, 0))

    def test_reminds_once_per_stage_and_stops_when_ready(self):
        # 30/4/2027 còn 10 ngày → mốc 14; chỉ HR nhận, một lần
        sh.run_due(self._at(2027, 4, 20))
        sh.run_due(self._at(2027, 4, 20, 15))
        reunify = [t for c, t in self.texts if '30/4' in t]
        self.assertEqual(len(reunify), 1)
        self.assertEqual({c for c, _ in self.texts}, {2001})
        self.assertIn('/announcements?year=2027', reunify[0])
        self.assertIn('Điều 112', reunify[0])
        # Còn 3 ngày → mốc 5 nhắc lại
        sh.run_due(self._at(2027, 4, 27))
        self.assertEqual(len([t for _, t in self.texts if '30/4' in t]), 2)
        # Có thông báo «Đã chốt» → không nhắc nữa
        _row(status='ready')
        self.texts.clear()
        sh.run_due(self._at(2027, 4, 28))
        self.assertFalse([t for _, t in self.texts if '30/4' in t])

    def test_quiet_hours_and_no_holiday_themes(self):
        sh.run_due(self._at(2027, 4, 20, 21))
        self.assertEqual(self.texts, [])
        # 27/7 không có ngày nghỉ → không nhắc
        sh.run_due(self._at(2027, 7, 20))
        self.assertFalse([t for _, t in self.texts if 'Thương binh' in t])
