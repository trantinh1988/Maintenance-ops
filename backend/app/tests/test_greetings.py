"""Thiệp chúc mừng (2026-12-04) — services/greetings.py, greeting_render.py, greeting_views.py.
Bot luôn giả lập (patch send_photo / zalo_api), không gọi Telegram / Zalo thật."""
from datetime import date, datetime, timedelta
from types import SimpleNamespace
from unittest import mock
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import GreetingCard, User, ZaloChat, ZaloSettings
from app.secret_box import encrypt_secret
from app.services import greeting_render as gr
from app.services import greetings as gs
from app.services import zalo_service as zs

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'greetings'}}
FAKE_ROW = SimpleNamespace(is_active=True, app_base_url='https://baotri.example.vn')
TODAY = date(2027, 3, 15)


def _at(hour, minute=0, day=TODAY):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour, minute))


def _user(username, role=UserRole.ADMIN, **extra):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=extra.pop('full_name', username.title()), role=role, **extra,
    )


def _profile(code, **extra):
    return _user(f'nv_{code.lower()}_{uuid4().hex[:4]}', role=UserRole.TECHNICIAN, employee_code=code, **extra)


class RenderTests(TestCase):
    def test_every_template_renders_jpeg(self):
        for key, meta in gr.TEMPLATES.items():
            data = {'template': key, 'kind': meta['kind'], 'eyebrow': 'Thân gửi', 'headline': 'Chúc mừng',
                    'name': 'Nguyễn Thị Phương Thảo', 'message': 'Chúc tuổi mới nhiều niềm vui. ' * 6,
                    'footer': '15/03/2027', 'company': 'Công ty Gia Bảo', 'big': '5 năm'}
            image = gr.render(data)
            self.assertTrue(image.startswith(b'\xff\xd8'), key)
            self.assertLess(len(image), 400 * 1024, key)

    def test_occasions(self):
        person = SimpleNamespace(date_of_birth=date(1990, 3, 15), contract_start_date=date(2022, 3, 15))
        self.assertEqual(gs.occasions_for(person, TODAY), [('birthday', None), ('anniversary', 5)])
        person = SimpleNamespace(date_of_birth=None, contract_start_date=TODAY)
        self.assertEqual(gs.occasions_for(person, TODAY), [('welcome', 0)])
        leap = SimpleNamespace(date_of_birth=date(1992, 2, 29), contract_start_date=None)
        self.assertEqual(gs.occasions_for(leap, date(2027, 2, 28)), [('birthday', None)])
        self.assertEqual(gs.occasions_for(leap, date(2028, 2, 29)), [('birthday', None)])


@override_settings(CACHES=LOCMEM, INVITE_PUBLIC_BASE_URL='https://sukien.example.vn')
class SendTests(TestCase):
    def setUp(self):
        cache.clear()
        self.photos = []
        patches = [
            mock.patch('app.services.invite_telegram._settings', return_value=FAKE_ROW),
            mock.patch('app.services.telegram_service.bot_token', return_value='TOKEN'),
            mock.patch('app.services.announce_share.send_photo',
                       side_effect=lambda token, chat, image, text: self.photos.append((chat, image, text))),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.admin = _user(f'gr_admin_{uuid4().hex[:4]}')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.a = _profile('GA1', full_name='Nguyễn Văn An', telegram_chat_id=5001, date_of_birth=date(1990, 3, 15))
        self.b = _profile('GB1', full_name='Trần Thị Bình', contract_start_date=date(2022, 3, 15))
        row = gs.get_settings()
        gs.save_settings(row, {'types': {'birthday': {'enabled': True, 'send_time': '08:00'},
                                         'anniversary': {'enabled': True, 'send_time': '09:30'}}}, self.admin)

    def test_auto_send_at_configured_time(self):
        self.assertEqual(gs.run_due(_at(7, 59))['sent'], 0)
        self.assertFalse(GreetingCard.objects.exists())
        result = gs.run_due(_at(8, 1))
        self.assertEqual(result['sent'], 1)
        card = GreetingCard.objects.get(kind='birthday', person=self.a)
        self.assertEqual((card.status, card.channel), ('sent', 'telegram'))
        self.assertTrue(bytes(card.image).startswith(b'\xff\xd8'))
        chat, image, text = self.photos[0]
        self.assertEqual(chat, 5001)
        self.assertIn('Nguyễn Văn An', text)
        self.assertIn('Chúc An tuổi mới', text)
        # Kỷ niệm 5 năm: tới 09:30 mới gửi; người chưa liên kết → lỗi, không gửi lại
        gs.run_due(_at(9, 31))
        anniv = GreetingCard.objects.get(kind='anniversary', person=self.b)
        self.assertEqual((anniv.status, anniv.years), ('failed', 5))
        self.assertIn('Chưa liên kết', anniv.error)
        gs.run_due(_at(9, 40))
        self.assertEqual(len(self.photos), 1)

    def test_disabled_type_and_skip(self):
        gs.save_settings(gs.get_settings(), {'types': {'anniversary': {'enabled': False}}}, self.admin)
        res = self.client.post('/api/greetings/override/', {
            'kind': 'birthday', 'person_id': self.a.pk, 'occasion_date': TODAY.isoformat(), 'skip': True,
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        gs.run_due(_at(10))
        self.assertEqual(self.photos, [])
        self.assertEqual(GreetingCard.objects.get(person=self.a).status, 'skipped')
        self.assertFalse(GreetingCard.objects.filter(kind='anniversary').exists())

    def test_override_message_and_time(self):
        self.client.post('/api/greetings/override/', {
            'kind': 'birthday', 'person_id': self.a.pk, 'occasion_date': TODAY.isoformat(),
            'message': 'Chúc {ten_goi} sinh nhật vui!', 'send_at': _at(14).isoformat(),
        }, format='json')
        gs.run_due(_at(9))
        self.assertEqual(self.photos, [])
        gs.run_due(_at(14, 1))
        self.assertIn('Chúc An sinh nhật vui!', self.photos[0][2])

    def test_commend_created_and_sent(self):
        res = self.client.post('/api/greetings/cards/', {
            'person_id': self.a.pk, 'headline': 'Hoàn thành xuất sắc dự án BAT',
            'send_at': _at(16).isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        gs.run_due(_at(15))  # thiệp sinh nhật của An (08:00) gửi ở vòng này, thiệp tuyên dương chưa tới giờ
        self.assertEqual(GreetingCard.objects.get(kind='commend').status, 'scheduled')
        self.photos.clear()
        gs.run_due(_at(16, 2))
        card = GreetingCard.objects.get(kind='commend')
        self.assertEqual(card.status, 'sent')
        self.assertIn('Hoàn thành xuất sắc dự án BAT', self.photos[0][2])

    def test_upcoming_and_birthday_privacy(self):
        data = self.client.get(f'/api/greetings/upcoming/?start={TODAY.isoformat()}&days=3').data
        kinds = sorted((i['kind'], i['person_id']) for i in data['items'])
        self.assertEqual(kinds, [('anniversary', self.b.pk), ('birthday', self.a.pk)])
        self.assertEqual({i['status'] for i in data['items']}, {'planned'})
        with mock.patch('app.services.greetings.can_see_birthdays', return_value=False):
            data = self.client.get(f'/api/greetings/upcoming/?start={TODAY.isoformat()}&days=3').data
            self.assertEqual([i['kind'] for i in data['items']], ['anniversary'])
            self.assertEqual(data['hidden_birthdays'], 1)
            gs.run_due(_at(8, 5))
            card = GreetingCard.objects.get(kind='birthday')
            self.assertEqual(self.client.get(f'/api/greetings/cards/{card.pk}/image/').status_code, 404)
            self.assertEqual(self.client.get('/api/greetings/history/').data['items'], [])
        self.assertEqual(self.client.get(f'/api/greetings/cards/{card.pk}/image/').status_code, 200)

    def test_preview_and_settings_validation(self):
        res = self.client.post('/api/greetings/preview/', {'kind': 'anniversary', 'person_id': self.b.pk,
                                                            'template': 'anniv_gold'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res['Content-Type'], 'image/jpeg')
        bad = self.client.put('/api/greetings/settings/', {'types': {'birthday': {'send_time': '25:00'}}},
                              format='json')
        self.assertEqual(bad.status_code, 400)
        ok = self.client.put('/api/greetings/settings/', {'show_logo': False, 'types': {
            'welcome': {'enabled': True, 'send_time': '07:45', 'template': 'welcome_leaf'}}}, format='json')
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.data['types']['welcome']['send_time'], '07:45')
        self.assertFalse(ok.data['show_logo'])

    def test_manual_card_replaces_auto_and_repeats_yearly(self):
        res = self.client.post('/api/greetings/cards/', {
            'kind': 'birthday', 'person_id': self.a.pk, 'occasion_date': TODAY.isoformat(),
            'send_at': _at(10).isoformat(), 'message': 'Chúc {ten_goi} sinh nhật thật vui!', 'template': 'bday_gifts',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        card = GreetingCard.objects.get(pk=res.data['id'])
        self.assertTrue(card.repeat_yearly)  # mặc định lặp cho sinh nhật
        # Lịch sắp gửi chỉ còn thiệp lập tay, không thêm thiệp tự động của cùng dịp
        items = self.client.get(f'/api/greetings/upcoming/?start={TODAY.isoformat()}&days=1').data['items']
        self.assertEqual([(i['kind'], i['auto']) for i in items if i['person_id'] == self.a.pk], [('birthday', False)])
        gs.run_due(_at(8, 5))
        self.assertEqual(self.photos, [])
        self.assertFalse(GreetingCard.objects.filter(auto_key__isnull=False, person=self.a).exists())
        gs.run_due(_at(10, 1))
        self.assertIn('Chúc An sinh nhật thật vui!', self.photos[0][2])
        nxt = GreetingCard.objects.get(person=self.a, occasion_date=date(2028, 3, 15))
        self.assertEqual((nxt.status, nxt.kind, nxt.template, nxt.repeat_yearly), ('scheduled', 'birthday', 'bday_gifts', True))
        self.assertEqual(timezone.localtime(nxt.send_at).hour, 10)
        listed = self.client.get('/api/greetings/cards/?kind=birthday').data['items']
        self.assertEqual([i['id'] for i in listed], [nxt.pk])
        self.assertEqual(self.client.get('/api/greetings/cards/?kind=commend').data['items'], [])

    def test_anniversary_years_follow_chain(self):
        card = gs.create_card({'kind': 'anniversary', 'person_id': self.b.pk, 'occasion_date': TODAY.isoformat()},
                              self.admin)
        self.assertEqual(card.years, 5)
        nxt = gs._schedule_next(card, today=TODAY)
        self.assertEqual((nxt.occasion_date, nxt.years), (date(2028, 3, 15), 6))
        self.assertIsNone(gs._schedule_next(card, today=TODAY))  # đã có bản năm sau → không lập trùng

    def test_manual_card_of_disabled_type_still_sends_and_welcome_does_not_repeat(self):
        res = self.client.post('/api/greetings/cards/', {
            'kind': 'welcome', 'person_id': self.a.pk, 'occasion_date': TODAY.isoformat(),
            'send_at': _at(11).isoformat(), 'repeat_yearly': True,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        gs.run_due(_at(11, 1))
        card = GreetingCard.objects.get(kind='welcome')
        self.assertEqual((card.status, card.repeat_yearly), ('sent', False))
        self.assertEqual(GreetingCard.objects.filter(kind='welcome').count(), 1)
        # Thiệp đã gửi xóa được khỏi lịch sử
        self.assertEqual(self.client.delete(f'/api/greetings/cards/{card.pk}/').status_code, 204)

    def test_create_validation(self):
        base = {'kind': 'birthday', 'person_id': self.a.pk, 'occasion_date': TODAY.isoformat()}
        self.assertEqual(self.client.post('/api/greetings/cards/', base, format='json').status_code, 201)
        dup = self.client.post('/api/greetings/cards/', base, format='json')
        self.assertEqual(dup.status_code, 400)
        past = self.client.post('/api/greetings/cards/', {**base, 'occasion_date': '2020-01-01'}, format='json')
        self.assertEqual(past.status_code, 400)
        commend = self.client.post('/api/greetings/cards/', {'kind': 'commend', 'person_id': self.a.pk,
                                                             'occasion_date': TODAY.isoformat()}, format='json')
        self.assertEqual(commend.status_code, 400)  # thiếu nội dung tuyên dương
        dates = self.client.get(f'/api/greetings/person-dates/?person_id={self.b.pk}').data
        self.assertTrue(dates['allowed'])
        self.assertEqual(dates['welcome'], '2022-03-15')

    def test_wish_bank_settings(self):
        res = self.client.put('/api/greetings/settings/', {'types': {'birthday': {
            'wishes': ['Chúc {ten_goi} vui!', 'Chúc {ten_goi} vui!', '  ']}}}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['types']['birthday']['wishes'], ['Chúc {ten_goi} vui!'])
        self.assertTrue(res.data['wish_bank']['commend'])
        thumb = self.client.post('/api/greetings/preview/?size=thumb', {'kind': 'commend', 'template': 'commend_certificate'},
                                 format='json')
        self.assertEqual(thumb.status_code, 200)
        self.assertLess(len(thumb.content), 60 * 1024)

    def test_zalo_person_gets_signed_photo(self):
        zs._tables.update(ok=False, at=0.0)
        ZaloSettings.objects.create(pk=1, is_active=True, bot_token=encrypt_secret('1:zalo'))
        z = _profile('GZ1', full_name='Lê Zalo', date_of_birth=date(1995, 3, 15))
        chat = ZaloChat.objects.create(chat_id='zc9', display_name='Z')
        ZaloChat.objects.filter(pk=chat.pk).update(user=z)
        with mock.patch('app.services.zalo_service.zalo_api', return_value=({}, 5)) as api:
            gs.run_due(_at(8, 1))
        card = GreetingCard.objects.get(person=z)
        self.assertEqual((card.status, card.channel), ('sent', 'zalo'))
        photo = [c.args[2] for c in api.call_args_list if c.args[1] == 'sendPhoto'][0]
        self.assertTrue(photo['photo'].startswith('https://sukien.example.vn/api/public/invite/sm/g'))
        self.assertNotIn('<b>', photo['caption'])
        path = photo['photo'].replace('https://sukien.example.vn', '')
        public = APIClient().get(path)
        self.assertEqual(public.status_code, 200)
        self.assertEqual(bytes(public.content), bytes(GreetingCard.objects.get(pk=card.pk).image))
