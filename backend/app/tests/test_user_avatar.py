"""Ảnh đại diện tài khoản — services/user_avatar.py, avatar_views.py."""
import io

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import User, UserAvatar


def _user(username, role=UserRole.MANAGER):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=username.title(), role=role,
    )


def _image(fmt='JPEG', size=(1200, 600)):
    buffer = io.BytesIO()
    Image.new('RGB', size, (20, 100, 200)).save(buffer, format=fmt)
    return buffer.getvalue()


def _upload(client, raw, name='a.jpg'):
    return client.post('/api/users/me/avatar/', {'file': SimpleUploadedFile(name, raw)}, format='multipart')


class UserAvatarTests(TestCase):
    def setUp(self):
        self.user = _user('av_user')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_upload_square_webp_and_serve(self):
        res = _upload(self.client, _image())
        self.assertEqual(res.status_code, 200, res.data)
        url = res.data['avatar_url']
        self.assertTrue(url.startswith(f'/api/public/avatar/{self.user.pk}/'))
        # /users/me/ trả cùng URL
        self.assertEqual(self.client.get('/api/users/me/').data['avatar_url'], url)
        # Ảnh tải được không cần JWT, là WEBP vuông ≤ 256
        img_res = APIClient().get(url)
        self.assertEqual(img_res.status_code, 200)
        self.assertEqual(img_res['Content-Type'], 'image/webp')
        image = Image.open(io.BytesIO(img_res.content))
        self.assertEqual(image.format, 'WEBP')
        self.assertEqual(image.size[0], image.size[1])
        self.assertLessEqual(image.size[0], 256)

    def test_wrong_version_is_404(self):
        _upload(self.client, _image())
        self.assertEqual(APIClient().get(f'/api/public/avatar/{self.user.pk}/0000000000000000/').status_code, 404)
        other = _user('av_other')
        version = UserAvatar.objects.get(user=self.user).version
        self.assertEqual(APIClient().get(f'/api/public/avatar/{other.pk}/{version}/').status_code, 404)

    def test_replace_changes_url_and_delete(self):
        first = _upload(self.client, _image()).data['avatar_url']
        second = _upload(self.client, _image(fmt='PNG', size=(300, 900)), 'b.png').data['avatar_url']
        self.assertNotEqual(first, second)
        self.assertEqual(APIClient().get(first).status_code, 404)
        self.assertEqual(UserAvatar.objects.filter(user=self.user).count(), 1)
        res = self.client.delete('/api/users/me/avatar/')
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(self.client.get('/api/users/me/').data['avatar_url'])
        self.assertEqual(APIClient().get(second).status_code, 404)

    def test_rejects_non_image_and_svg(self):
        self.assertEqual(_upload(self.client, b'not an image', 'x.jpg').status_code, 400)
        svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        self.assertEqual(_upload(self.client, svg, 'x.svg').status_code, 400)
        gif = io.BytesIO()
        Image.new('RGB', (10, 10)).save(gif, format='GIF')
        self.assertEqual(_upload(self.client, gif.getvalue(), 'x.gif').status_code, 400)
        self.assertFalse(UserAvatar.objects.exists())

    def test_requires_login(self):
        self.assertIn(_upload(APIClient(), _image()).status_code, (401, 403))

    def test_only_changes_own_avatar(self):
        other = _user('av_other2')
        _upload(self.client, _image())
        self.assertFalse(UserAvatar.objects.filter(user=other).exists())
        self.assertTrue(UserAvatar.objects.filter(user=self.user).exists())


class EmployeeProfileAvatarTests(TestCase):
    """Trang Nhân viên liệt kê hồ sơ (không đăng nhập) → hiện ảnh của tài khoản trỏ tới hồ sơ."""

    def test_profile_uses_linked_account_avatar(self):
        admin = _user('av_admin', role=UserRole.ADMIN)
        profile = User.objects.create_user(
            username='av_profile', email='av_profile@test.com', password=None,
            full_name='Ho So', role=UserRole.TECHNICIAN, employee_code='NV-999',
        )
        account = _user('av_account')
        account.staff_profile = profile
        account.save(update_fields=['staff_profile'])
        lonely = User.objects.create_user(
            username='av_lonely', email='av_lonely@test.com', password=None,
            full_name='Khong TK', role=UserRole.TECHNICIAN, employee_code='NV-998',
        )

        client = APIClient()
        client.force_authenticate(account)
        url = _upload(client, _image()).data['avatar_url']

        admin_client = APIClient()
        admin_client.force_authenticate(admin)
        rows = admin_client.get('/api/users/', {'page_size': 500}).data
        rows = rows.get('results', rows) if isinstance(rows, dict) else rows
        by_id = {row['id']: row for row in rows}
        self.assertEqual(by_id[profile.id]['avatar_url'], url)
        self.assertEqual(by_id[account.id]['avatar_url'], url)
        self.assertIsNone(by_id[lonely.id]['avatar_url'])


class AvatarLookupTests(TestCase):
    """GET /api/avatars/?ids= — cột Phụ trách · nhân viên của các danh sách việc."""

    def test_lookup_by_ids_with_profile_fallback(self):
        profile = User.objects.create_user(
            username='lk_profile', email='lk_profile@test.com', password=None,
            full_name='Ho So', role=UserRole.TECHNICIAN, employee_code='NV-777',
        )
        account = _user('lk_account')
        account.staff_profile = profile
        account.save(update_fields=['staff_profile'])
        plain = _user('lk_plain')

        client = APIClient()
        client.force_authenticate(account)
        url = _upload(client, _image()).data['avatar_url']

        viewer = APIClient()
        viewer.force_authenticate(plain)
        res = viewer.get(f'/api/avatars/?ids={profile.pk},{account.pk},{plain.pk},abc')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['avatars'], {str(profile.pk): url, str(account.pk): url})

    def test_requires_login(self):
        self.assertIn(APIClient().get('/api/avatars/?ids=1').status_code, (401, 403))
