"""Sự kiện & Thông báo gửi qua bot Zalo (2026-12-04): ghi đúng kênh, link ảnh có chữ ký cho Zalo sendPhoto.
Zalo giả lập (patch zalo_service.zalo_api), không gọi bot thật."""
import io
from datetime import date, datetime, timedelta
from unittest import mock
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Announcement, AnnouncementSend, InviteEvent, InviteGuest, TelegramSettings, User, ZaloChat, ZaloSettings,
)
from app.secret_box import encrypt_secret
from app.services import announce_share as sh
from app.services import announcements as an
from app.services import invite_events as ie
from app.services import invite_telegram as it
from app.services import ot_policy, signed_media
from app.services import zalo_service as zs

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'zalo-events'}}
API = 'app.services.zalo_service.zalo_api'


def _user(username, role=UserRole.ADMIN, **extra):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=extra.pop('full_name', username.title()), role=role, **extra,
    )


def _profile(code, **extra):
    return _user(f'nv_{code.lower()}_{uuid4().hex[:4]}', role=UserRole.TECHNICIAN, employee_code=code, **extra)


def _jpeg(color=(200, 30, 30)):
    from PIL import Image
    buf = io.BytesIO()
    Image.new('RGB', (108, 135), color).save(buf, format='JPEG')
    return buf.getvalue()


def _calls(api, method):
    return [call.args[2] for call in api.call_args_list if call.args[1] == method]


@override_settings(CACHES=LOCMEM, INVITE_PUBLIC_BASE_URL='https://sukien.example.vn')
class ZaloEventsBase(TestCase):
    def setUp(self):
        cache.clear()
        ot_policy.clear_cache()
        zs._tables.update(ok=False, at=0.0)
        TelegramSettings.objects.update_or_create(pk=1, defaults={'is_active': True})
        ZaloSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('1:zalo'))
        it.RUN_INLINE = True
        sh.RUN_INLINE = True
        self.addCleanup(setattr, it, 'RUN_INLINE', False)
        self.addCleanup(setattr, sh, 'RUN_INLINE', False)
        self.admin = _user(f'ze_admin_{uuid4().hex[:4]}')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        # Hồ sơ chỉ liên kết Zalo · hồ sơ chưa liên kết
        self.z = _profile('ZNV1', department='Kỹ thuật', full_name='Nguyễn Zalo')
        chat = ZaloChat.objects.create(chat_id='zc1', display_name='Z')
        ZaloChat.objects.filter(pk=chat.pk).update(user=self.z)
        self.n = _profile('ZNV2', department='Kỹ thuật')


class InviteZaloTests(ZaloEventsBase):
    def setUp(self):
        super().setUp()
        self.event = InviteEvent.objects.create(
            slug=f'tn-{uuid4().hex[:6]}', title='Tất niên', layout='led', palette='amber', is_active=True,
            start_at=timezone.now() + timedelta(days=10), venue='Riverside', content=ie.default_content('led'),
        )
        self.gz = InviteGuest.objects.create(event=self.event, code=ie.new_code(), name='Nguyễn Zalo', staff=self.z,
                                             group='internal')
        self.gn = InviteGuest.objects.create(event=self.event, code=ie.new_code(), name='Chưa liên kết', staff=self.n,
                                             group='internal')

    @mock.patch(API, return_value=({}, 5))
    def test_send_records_zalo_channel(self, api):
        url = f'/api/invite-events/{self.event.pk}/send-telegram/'
        plan = self.client.post(url, {'dry_run': True}, format='json').data
        self.assertEqual(plan['send'], 1)
        self.assertEqual(plan['by_channel'], {'telegram': 0, 'zalo': 1})
        self.assertEqual([m['id'] for m in plan['missing']], [self.gn.pk])
        res = self.client.post(url, {}, format='json')
        self.assertEqual(res.data['queued'], 1)
        texts = ' '.join(p['text'] for p in _calls(api, 'sendMessage'))
        self.assertIn(ie.guest_url(self.gz), texts)
        self.gz.refresh_from_db()
        self.assertEqual((self.gz.send_status, self.gz.sent_channel), ('sent', 'zalo'))
        # Đã gửi qua Zalo → lần sau bỏ qua (như Telegram)
        res = self.client.post(url, {}, format='json')
        self.assertEqual((res.data['queued'], res.data['already']), (0, 1))

    def test_guest_and_staff_options_show_channel(self):
        rows = self.client.get(f'/api/invite-guests/?event={self.event.pk}').data
        by_id = {r['id']: r for r in rows}
        self.assertEqual((by_id[self.gz.pk]['staff_telegram'], by_id[self.gz.pk]['bot_channel']), (True, 'zalo'))
        self.assertEqual((by_id[self.gn.pk]['staff_telegram'], by_id[self.gn.pk]['bot_channel']), (False, None))
        staff = {r['id']: r for r in self.client.get('/api/invite-events/staff-options/').data}
        self.assertEqual((staff[self.z.pk]['telegram_linked'], staff[self.z.pk]['channel']), (True, 'zalo'))
        self.assertFalse(staff[self.n.pk]['telegram_linked'])


class AnnouncementZaloTests(ZaloEventsBase):
    def setUp(self):
        super().setUp()
        self.row = Announcement.objects.create(
            theme='reunify', year=2027, title='Nghỉ lễ 30/4 – 1/5', layout='le-co',
            start_date=date(2027, 4, 30), end_date=date(2027, 5, 2), return_date=date(2027, 5, 3),
            content=an.clean_content({'wish_staff': ['Chúc vui', 'vẻ'], 'duty': [{'name': 'Trần Nam', 'phone': '0909'}]}),
        )
        sh.set_images(self.row, _jpeg(), _jpeg((10, 90, 200)))
        self.row.refresh_from_db()

    @mock.patch(API, return_value=({}, 5))
    def test_zalo_gets_signed_photo_with_plain_caption(self, api):
        plan = self.client.post(f'/api/announcements/{self.row.id}/send-plan/', {}, format='json').data
        self.assertEqual(plan['by_channel'], {'telegram': 0, 'zalo': 1})
        self.assertTrue(plan['zalo_photo'])
        self.assertEqual([p['channel'] for p in plan['send']], ['zalo'])
        res = self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {}, format='json')
        self.assertEqual(res.data['queued'], 1)
        photos = _calls(api, 'sendPhoto')
        self.assertEqual(len(photos), 1)
        self.assertEqual(photos[0]['chat_id'], 'zc1')
        self.assertTrue(photos[0]['photo'].startswith('https://sukien.example.vn/api/public/invite/sm/a'))
        self.assertIn('Đi làm lại: Thứ Hai, 03/05/2027', photos[0]['caption'])
        self.assertNotIn('<b>', photos[0]['caption'])
        self.assertEqual(_calls(api, 'sendMessage'), [])
        item = AnnouncementSend.objects.get(person=self.z)
        self.assertEqual((item.status, item.channel), ('sent', 'zalo'))
        sends = self.client.get(f'/api/announcements/{self.row.id}/sends/').data
        self.assertEqual(sends['items'][0]['channel'], 'zalo')

        # Link ảnh mở được không cần đăng nhập, ra đúng ảnh bản nhân viên
        path = photos[0]['photo'].replace('https://sukien.example.vn', '')
        public = APIClient().get(path)
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public['Content-Type'], 'image/jpeg')
        self.assertEqual(bytes(public.content), bytes(Announcement.objects.get(pk=self.row.pk).image_staff))

        # Sửa chữ ký → 404; đổi ảnh (phiên bản mới) → link cũ 404
        self.assertEqual(APIClient().get(path[:-6] + ('AA' if path[-6:-4] != 'AA' else 'BB') + '.jpg').status_code, 404)
        sh.set_images(self.row, _jpeg((1, 2, 3)), _jpeg((4, 5, 6)))
        self.assertEqual(APIClient().get(path).status_code, 404)

    def test_token_expiry(self):
        now = timezone.now()
        token = signed_media.make_token('a', self.row.pk, self.row.image_version, now + timedelta(days=1))
        version = lambda kind, obj_id: self.row.image_version  # noqa: E731
        self.assertEqual(signed_media.parse_token(token, version, now=now), ('a', self.row.pk))
        self.assertIsNone(signed_media.parse_token(token, version, now=now + timedelta(days=2)))
        self.assertIsNone(signed_media.parse_token('a1-zz-xxx', version, now=now))
        # Hạn theo thông báo: hết ngày đi làm lại + 30 ngày, ít nhất 3 ngày, nhiều nhất 180 ngày
        exp = signed_media.announcement_expiry(self.row, now=timezone.make_aware(datetime(2027, 4, 1)))
        self.assertEqual(timezone.localtime(exp).date(), date(2027, 6, 2))
        late = timezone.make_aware(datetime(2027, 12, 1))
        self.assertEqual(signed_media.announcement_expiry(self.row, now=late), late + timedelta(days=3))

    @override_settings(INVITE_PUBLIC_BASE_URL='http://sukien.local')
    @mock.patch(API, return_value=({}, 5))
    def test_http_domain_sends_text(self, api):
        self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {}, format='json')
        self.assertEqual(_calls(api, 'sendPhoto'), [])
        texts = ' '.join(p['text'] for p in _calls(api, 'sendMessage'))
        self.assertIn('Đi làm lại', texts)
        self.assertEqual(AnnouncementSend.objects.get(person=self.z).channel, 'zalo')

    def test_photo_error_falls_back_to_text(self):
        def api(token, method, payload=None, timeout=20):
            if method == 'sendPhoto':
                raise zs.ZaloError('Không tải được ảnh')
            return {}, 5

        with mock.patch(API, side_effect=api) as patched:
            self.client.post(f'/api/announcements/{self.row.id}/send-telegram/', {}, format='json')
        self.assertTrue(_calls(patched, 'sendMessage'))
        self.assertEqual(AnnouncementSend.objects.get(person=self.z).status, 'sent')
