"""Thiệp mời GĐ3 + GĐ4 — services/invite_media.py: ảnh nền, album, mẫu của công ty, check-in bằng mã."""
import io
from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import InviteAlbumPhoto, InviteEvent, InviteGuest, InviteTemplate, User
from app.services import invite_events as ie
from app.services import invite_media as im
from app.services import invite_telegram as it

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'invite-media-tests'}}


def _png(size=(2400, 1600)):
    buf = io.BytesIO()
    Image.new('RGB', size, (200, 120, 40)).save(buf, format='PNG')
    return buf.getvalue()


def _user(username, role=UserRole.ADMIN, **extra):
    return User.objects.create_user(username=username, email=f'{username}@t.vn', password='test123456',
                                    full_name=username.title(), role=role, **extra)


@override_settings(CACHES=LOCMEM)
class MediaTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = _user('md_admin')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.event = InviteEvent.objects.create(slug='gala-2026', title='Gala', layout='classic', is_active=True,
                                                content=ie.default_content('classic'))
        self.guest = InviteGuest.objects.create(event=self.event, code=ie.new_code(), name='Phạm Thịnh', salutation='Ông', group='vip', table_no='1')

    def test_background_upload_public_and_clear(self):
        res = self.client.post(f'/api/invite-events/{self.event.pk}/background/', {'image': SimpleUploadedFile('a.png', _png())}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['has_background'])
        self.event.refresh_from_db()
        img = Image.open(io.BytesIO(bytes(self.event.background)))
        self.assertEqual(img.format, 'WEBP')
        self.assertLessEqual(max(img.size), 1920)
        data = APIClient().get(f'/api/public/invite/{self.guest.code}/').data
        url = data['event']['background_url']
        self.assertTrue(url.startswith(f'/api/public/invite/{self.guest.code}/background/?v='))
        pic = APIClient().get(url)
        self.assertEqual(pic.status_code, 200)
        self.assertEqual(pic['Content-Type'], 'image/webp')
        self.assertIn('immutable', pic['Cache-Control'])
        res = self.client.patch(f'/api/invite-events/{self.event.pk}/', {'background_dim': 150}, format='json')
        self.assertEqual(res.data['background_dim'], 90)
        self.client.delete(f'/api/invite-events/{self.event.pk}/background/')
        self.assertIsNone(APIClient().get(f'/api/public/invite/{self.guest.code}/').data['event']['background_url'])

    def test_bad_image_rejected(self):
        res = self.client.post(f'/api/invite-events/{self.event.pk}/background/', {'image': SimpleUploadedFile('a.png', b'<svg/>')}, format='multipart')
        self.assertEqual(res.status_code, 400)

    def test_inactive_event_image_needs_preview_token(self):
        im.set_background(self.event, _png((200, 200)))
        self.event.is_active = False
        self.event.save()
        url = f'/api/public/invite/{self.guest.code}/background/?v={self.event.background_version}'
        self.assertEqual(APIClient().get(url).status_code, 404)
        self.assertEqual(APIClient().get(url + f'&preview={ie.preview_token(self.event)}').status_code, 200)

    def test_admin_background_image_for_print(self):
        url = f'/api/invite-events/{self.event.pk}/background-image/'
        self.assertEqual(self.client.get(url).status_code, 404)  # chưa có ảnh nền
        im.set_background(self.event, _png((200, 200)))
        res = self.client.get(url)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res['Content-Type'], 'image/webp')
        self.assertEqual(bytes(res.content), bytes(self.event.background))
        self.assertIn(APIClient().get(url).status_code, (401, 403))  # cần đăng nhập, kể cả khi sự kiện tắt link

    def test_album_on_thank_you_page(self):
        res = self.client.post(f'/api/invite-events/{self.event.pk}/album/',
                               {'images': [SimpleUploadedFile('1.png', _png()), SimpleUploadedFile('2.png', b'xx')]}, format='multipart')
        self.assertEqual((res.data['added'], len(res.data['errors'])), (1, 1))
        photo = InviteAlbumPhoto.objects.get(event=self.event)
        self.assertLessEqual(max(Image.open(io.BytesIO(bytes(photo.thumb))).size), 480)
        self.event.valid_to = timezone.now() - timedelta(hours=1)
        self.event.content = {**self.event.content, 'album_url': 'https://photos.app.goo.gl/abc'}
        self.event.save()
        self.guest.checkin_at = timezone.now() - timedelta(hours=3)
        self.guest.save()
        data = APIClient().get(f'/api/public/invite/{self.guest.code}/').data
        self.assertEqual(data['state'], 'ended')
        self.assertEqual(data['thanks']['album_url'], 'https://photos.app.goo.gl/abc')
        self.assertTrue(data['guest']['checked_in'])
        thumb = APIClient().get(data['thanks']['album'][0]['thumb_url'])
        self.assertEqual(thumb.status_code, 200)
        res = self.client.delete(f'/api/invite-events/{self.event.pk}/album/{photo.pk}/')
        self.assertEqual(res.data['photos'], [])

    def test_album_url_must_be_http(self):
        res = self.client.patch(f'/api/invite-events/{self.event.pk}/', {'content': {'album_url': 'javascript:alert(1)'}}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_checkin_by_scanned_link(self):
        it.RUN_INLINE = True
        self.addCleanup(setattr, it, 'RUN_INLINE', False)
        url = f'/api/invite-events/{self.event.pk}/checkin-code/'
        with mock.patch.object(it, 'notify_vip_checkin') as vip:
            res = self.client.post(url, {'code': f'https://thiepmoi.giabaosecurity.vn/{self.guest.code.upper()}'}, format='json')
        self.assertEqual(res.data['result'], 'ok')
        self.assertEqual(res.data['guest']['table_no'], '1')
        vip.assert_called_once()
        res = self.client.post(url, {'code': self.guest.code}, format='json')
        self.assertEqual(res.data['result'], 'already')
        other = InviteEvent.objects.create(slug='khac', title='Khác', is_active=True, content={})
        g2 = InviteGuest.objects.create(event=other, code=ie.new_code(), name='X')
        res = self.client.post(url, {'code': g2.code}, format='json')
        self.assertEqual((res.status_code, res.data['result']), (404, 'not_found'))
        self.assertEqual(im.code_from_scan('abc'), '')

    def test_template_roundtrip(self):
        im.set_background(self.event, _png((300, 300)))
        self.event.palette = 'wine'
        self.event.content = {**ie.default_content('classic'), 'headline': 'Đêm Gala'}
        self.event.save()
        res = self.client.post(f'/api/invite-events/{self.event.pk}/save-template/', {'name': 'Gala GBC'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        tpl_id = res.data['id']
        self.assertTrue(res.data['has_background'])
        res = self.client.post('/api/invite-events/', {'slug': 'gala-2027', 'title': 'Gala 2027', 'template_id': tpl_id}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual((res.data['layout'], res.data['palette'], res.data['content']['headline']), ('classic', 'wine', 'Đêm Gala'))
        self.assertTrue(res.data['has_background'])
        self.assertEqual(len(self.client.get('/api/invite-templates/').data), 1)
        self.client.patch(f'/api/invite-templates/{tpl_id}/', {'name': '  Gala   mới '}, format='json')
        self.assertEqual(InviteTemplate.objects.get(pk=tpl_id).name, 'Gala mới')
        self.assertEqual(self.client.delete(f'/api/invite-templates/{tpl_id}/').status_code, 204)

    def test_office_cannot_touch_templates(self):
        client = APIClient()
        client.force_authenticate(_user('md_office', role=UserRole.OFFICE))
        self.assertEqual(client.get('/api/invite-templates/').status_code, 403)
