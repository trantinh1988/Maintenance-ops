"""Sự kiện & Thiệp mời — services/invite_events.py, invite_event_views.py."""
from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import InviteEvent, InviteGuest, Role, User
from app.services import invite_events as ie

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'invite-tests'}}


def _user(username, role=UserRole.ADMIN, **extra):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=extra.pop('full_name', username.title()), role=role, **extra,
    )


def _event(**kw):
    data = dict(slug='tat-nien-2026', title='Tất niên 2026', layout='led', palette='amber', is_active=True,
                content=ie.default_content('led'))
    data.update(kw)
    return InviteEvent.objects.create(**data)


def _guest(event, **kw):
    data = dict(code=ie.new_code(), name='Nguyễn Văn An', salutation='Anh', group='customer')
    data.update(kw)
    return InviteGuest.objects.create(event=event, **data)


@override_settings(CACHES=LOCMEM)
class PublicInviteTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_guest_link_shows_own_data_and_counts_view(self):
        event = _event(venue='Riverside')
        guest = _guest(event, table_no='12', company='Công ty ABC')
        _guest(event, name='Người khác')
        res = self.client.get(f'/api/public/invite/{guest.code}/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res['Cache-Control'], 'no-store')
        self.assertEqual(res.data['state'], 'open')
        self.assertEqual(res.data['guest']['name'], 'Nguyễn Văn An')
        self.assertEqual(res.data['guest']['table_no'], '12')
        self.assertTrue(res.data['rsvp_open'])
        self.assertNotIn('guests', res.data['event'])
        self.assertNotIn('Người khác', str(res.data))
        guest.refresh_from_db()
        self.assertEqual(guest.view_count, 1)
        self.assertIsNotNone(guest.first_viewed_at)

    def test_code_is_case_insensitive_lowercase(self):
        guest = _guest(_event())
        self.assertEqual(self.client.get(f'/api/public/invite/{guest.code.upper()}/').status_code, 200)

    def test_event_link_has_no_guest_and_no_rsvp(self):
        event = _event()
        res = self.client.get(f'/api/public/invite/{event.slug}/')
        self.assertEqual(res.status_code, 200)
        self.assertNotIn('guest', res.data)
        self.assertFalse(res.data['rsvp_open'])
        self.assertEqual(self.client.post(f'/api/public/invite/{event.slug}/rsvp/', {'attend': True}, format='json').status_code, 404)

    def test_inactive_or_unknown_is_404(self):
        event = _event(is_active=False)
        guest = _guest(event)
        self.assertEqual(self.client.get(f'/api/public/invite/{guest.code}/').status_code, 404)
        self.assertEqual(self.client.get('/api/public/invite/khongtontai/').status_code, 404)
        self.assertEqual(self.client.get(f'/api/public/invite/{event.slug}/?preview=sai').status_code, 404)

    def test_preview_token_opens_inactive_event_without_counting(self):
        event = _event(is_active=False)
        guest = _guest(event)
        token = ie.preview_token(event)
        res = self.client.get(f'/api/public/invite/{guest.code}/', {'preview': token, 'as': 'ended'})
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['preview'])
        self.assertEqual(res.data['state'], 'ended')
        guest.refresh_from_db()
        self.assertEqual(guest.view_count, 0)
        other = _event(slug='su-kien-khac', is_active=False)
        self.assertEqual(self.client.get(f'/api/public/invite/{other.slug}/', {'preview': token}).status_code, 404)

    def test_preview_can_try_other_layout_without_saving(self):
        event = _event(is_active=False)
        token = ie.preview_token(event)
        res = self.client.get(f'/api/public/invite/{event.slug}/', {'preview': token, 'layout': 'cake', 'palette': 'mint'})
        self.assertEqual(res.data['event']['layout'], 'cake')
        self.assertEqual(res.data['event']['palette'], 'mint')
        event.refresh_from_db()
        self.assertEqual(event.layout, 'led')
        res = self.client.get(f'/api/public/invite/{event.slug}/', {'preview': token, 'layout': 'khong-co'})
        self.assertEqual(res.data['event']['layout'], 'led')
        self.assertEqual(_event(slug='mo', is_active=True) and self.client.get('/api/public/invite/mo/', {'layout': 'cake'}).data['event']['layout'], 'led')

    def test_catalog_matches_frontend(self):
        """Danh mục mẫu frontend (invite/src/palettes.js) phải khớp LAYOUT_PALETTES — thêm mẫu ở cả hai nơi."""
        import re
        from pathlib import Path

        path = Path(__file__).resolve().parents[3] / 'frontend' / 'invite' / 'src' / 'palettes.js'
        if not path.exists():
            self.skipTest('Không có mã frontend')
        text = path.read_text(encoding='utf-8')
        body = text[text.index('export const LAYOUTS = {'):text.index('export const LAYOUT_ORDER')]
        found = {}
        for block in re.split(r'\n  (?=[a-z]+: \{\s*\n\s*name:)', body)[1:]:
            key = block.split(':', 1)[0]
            found[key] = re.findall(r'\n      ([a-z]+): P\(', block)
        self.assertEqual(found, ie.LAYOUT_PALETTES)
        for cat in ('year_end', 'team', 'birthday'):
            self.assertEqual(sum(1 for v in ie.LAYOUT_CATEGORY.values() if v == cat), 10)

    def test_every_layout_has_category_and_defaults(self):
        for layout, palettes in ie.LAYOUT_PALETTES.items():
            self.assertIn(layout, ie.LAYOUT_CATEGORY)
            self.assertTrue(palettes)
            self.assertIn('show', ie.clean_content({}, layout))

    def test_validity_window(self):
        now = timezone.now()
        event = _event(valid_from=now + timedelta(days=2))
        guest = _guest(event)
        res = self.client.get(f'/api/public/invite/{guest.code}/')
        self.assertEqual(res.data['state'], 'upcoming')
        self.assertNotIn('guest', res.data)
        self.assertNotIn('venue', res.data['event'])
        event.valid_from, event.valid_to = now - timedelta(days=5), now - timedelta(days=1)
        event.save()
        res = self.client.get(f'/api/public/invite/{guest.code}/')
        self.assertEqual(res.data['state'], 'ended')
        self.assertIn('thanks', res.data)
        self.assertNotIn('venue', res.data['event'])
        self.assertEqual(self.client.post(f'/api/public/invite/{guest.code}/rsvp/', {'attend': True}, format='json').status_code, 400)

    def test_rsvp_rules(self):
        event = _event()
        guest = _guest(event)
        url = f'/api/public/invite/{guest.code}/rsvp/'
        res = self.client.post(url, {'attend': True, 'plus': 1, 'food': 'veg', 'note': 'Đến muộn'}, format='json')
        self.assertEqual(res.status_code, 200)
        guest.refresh_from_db()
        self.assertEqual(guest.rsvp, 'yes')
        self.assertEqual(guest.rsvp_answers, {'plus': 1, 'food': 'veg'})
        self.assertEqual(guest.rsvp_note, 'Đến muộn')
        self.assertEqual(self.client.post(url, {'attend': True, 'plus': 9}, format='json').status_code, 400)
        self.assertEqual(self.client.post(url, {}, format='json').status_code, 400)
        res = self.client.post(url, {'attend': 'no', 'plus': 2}, format='json')
        self.assertEqual(res.data['rsvp'], 'no')
        self.assertEqual(res.data['rsvp_answers'], {})
        event.rsvp_deadline = timezone.now() - timedelta(hours=1)
        event.save()
        self.assertEqual(self.client.post(url, {'attend': True}, format='json').status_code, 400)

    def test_hidden_seat_not_sent(self):
        content = ie.default_content('led')
        content['show']['seat'] = False
        guest = _guest(_event(content=content), table_no='5')
        res = self.client.get(f'/api/public/invite/{guest.code}/')
        self.assertEqual(res.data['guest']['table_no'], '')


class ContentTests(TestCase):
    def test_clean_content_drops_unknown_and_limits(self):
        raw = {'headline': 'X' * 100, 'evil': '<script>', 'program': [{'time': '17:30', 'title': 'Đón khách', 'x': 1}, {}],
               'show': {'seat': False, 'bogus': True}, 'rsvp': {'plus': 99}}
        out = ie.clean_content(raw, 'led')
        self.assertNotIn('evil', out)
        self.assertEqual(len(out['headline']), ie.TEXT_LIMITS['headline'])
        self.assertEqual(out['program'], [{'time': '17:30', 'end': '', 'title': 'Đón khách', 'note': ''}])
        self.assertFalse(out['show']['seat'])
        self.assertNotIn('bogus', out['show'])
        self.assertEqual(out['rsvp']['plus'], ie.MAX_PLUS)

    def test_clean_content_logo_size_clamped(self):
        self.assertEqual(ie.clean_content({}, 'led')['logo_size'], ie.LOGO_SIZE_DEFAULT)
        self.assertEqual(ie.clean_content({'logo_size': 999}, 'led')['logo_size'], ie.LOGO_SIZE_MAX)
        self.assertEqual(ie.clean_content({'logo_size': 10}, 'led')['logo_size'], ie.LOGO_SIZE_MIN)
        self.assertEqual(ie.clean_content({'logo_size': 'abc'}, 'led')['logo_size'], ie.LOGO_SIZE_DEFAULT)

    def test_clean_content_rejects_bad_types(self):
        with self.assertRaises(ie.InviteError):
            ie.clean_content({'program': 'abc'}, 'led')
        with self.assertRaises(ie.InviteError):
            ie.clean_content({'program': [{}] * (ie.MAX_PROGRAM + 1)}, 'led')
        with self.assertRaises(ie.InviteError):
            ie.clean_content([], 'led')


@override_settings(CACHES=LOCMEM)
class AdminApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = _user('ev_admin')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_create_event_cleans_slug_layout_and_content(self):
        res = self.client.post('/api/invite-events/', {
            'slug': 'Tat Nien', 'title': 'Tất niên', 'layout': 'led',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.client.post('/api/invite-events/', {
            'slug': 'tat-nien-2026', 'title': 'Tất niên', 'layout': 'pass', 'palette': 'khong-co',
            'content': {'headline': 'Vượt sóng'},
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['palette'], 'teal')
        self.assertEqual(res.data['content']['headline'], 'Vượt sóng')
        self.assertTrue(res.data['content']['rsvp']['size'])
        self.assertEqual(res.data['state'], 'off')
        self.assertTrue(res.data['public_url'].endswith('/tat-nien-2026'))
        dup = self.client.post('/api/invite-events/', {'slug': 'tat-nien-2026', 'title': 'B'}, format='json')
        self.assertEqual(dup.status_code, 400)

    def test_validity_order(self):
        now = timezone.now()
        res = self.client.post('/api/invite-events/', {
            'slug': 'abc', 'title': 'A', 'valid_from': now.isoformat(), 'valid_to': (now - timedelta(days=1)).isoformat(),
        }, format='json')
        self.assertEqual(res.status_code, 400)

    def test_add_staff_and_stats(self):
        event = _event()
        a = _user('nv_a', role=UserRole.TECHNICIAN, employee_code='NV900', department='Kỹ thuật', full_name='Nhân Viên A')
        b = _user('nv_b', role=UserRole.TECHNICIAN, employee_code='NV901', department='Kế toán')
        _user('nv_off', role=UserRole.TECHNICIAN, employee_code='NV902', status='inactive')
        _user('login_only', role=UserRole.TECHNICIAN)  # tài khoản đăng nhập, không phải hồ sơ
        res = self.client.post(f'/api/invite-events/{event.pk}/add-staff/', {'all': True}, format='json')
        self.assertEqual(res.data['created'], 2)
        res = self.client.post(f'/api/invite-events/{event.pk}/add-staff/', {'staff_ids': [a.pk, b.pk]}, format='json')
        self.assertEqual(res.data['created'], 0)
        guest = InviteGuest.objects.get(event=event, staff=a)
        self.assertEqual(guest.group, 'internal')
        self.assertEqual(guest.title, 'Kỹ thuật')
        guest.rsvp, guest.rsvp_answers = 'yes', {'plus': 2}
        guest.save()
        row = next(r for r in self.client.get('/api/invite-events/').data if r['id'] == event.pk)
        self.assertEqual(row['stats']['total'], 2)
        self.assertEqual(row['stats']['people'], 3)
        opts = self.client.get('/api/invite-events/staff-options/').data
        self.assertEqual({o['id'] for o in opts}, {a.pk, b.pk})

    def test_guest_crud_and_checkin(self):
        event = _event()
        res = self.client.post('/api/invite-guests/', {
            'event': event.pk, 'salutation': 'Ông', 'name': ' Phạm Thịnh ', 'company': 'Minh Phát', 'group': 'vip',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(len(res.data['code']), ie.CODE_LENGTH)
        self.assertTrue(res.data['url'].endswith(res.data['code']))
        gid = res.data['id']
        self.assertEqual(self.client.post('/api/invite-guests/', {'event': event.pk, 'name': 'X', 'salutation': 'Ngài'}, format='json').status_code, 400)
        res = self.client.patch(f'/api/invite-guests/{gid}/', {'rsvp': 'yes', 'code': 'hack'}, format='json')
        self.assertEqual(res.data['rsvp'], 'yes')
        self.assertNotEqual(res.data['code'], 'hack')
        self.assertIsNotNone(res.data['rsvp_at'])
        res = self.client.post(f'/api/invite-guests/{gid}/checkin/')
        self.assertIsNotNone(res.data['checkin_at'])
        res = self.client.post(f'/api/invite-guests/{gid}/checkin/', {'undo': True}, format='json')
        self.assertIsNone(res.data['checkin_at'])
        self.assertEqual(len(self.client.get('/api/invite-guests/', {'event': event.pk}).data), 1)
        self.assertEqual(self.client.get('/api/invite-guests/').data, [])

    def test_preview_link(self):
        event = _event(is_active=False)
        res = self.client.get(f'/api/invite-events/{event.pk}/preview-link/')
        self.assertIn('?preview=', res.data['url'])
        self.assertEqual(ie.preview_event_id(res.data['token']), event.pk)


@override_settings(CACHES=LOCMEM)
class PermissionTests(TestCase):
    def setUp(self):
        cache.clear()
        Role.objects.filter(code__in=['office', 'hr']).delete()

    def test_defaults(self):
        from app.services.role_permissions import ROLE_DEFAULT_PERMISSIONS, apply_permission_defaults

        self.assertTrue(ROLE_DEFAULT_PERMISSIONS['hr']()['events']['create'])
        self.assertTrue(ROLE_DEFAULT_PERMISSIONS['manager']()['events']['delete'])
        self.assertFalse(ROLE_DEFAULT_PERMISSIONS['office']()['events']['view'])
        self.assertFalse(ROLE_DEFAULT_PERMISSIONS['sale']()['events']['view'])
        saved = {'dashboard': {'view': True}}
        self.assertTrue(apply_permission_defaults('hr', dict(saved))['events']['edit'])
        self.assertFalse(apply_permission_defaults('office', dict(saved))['events']['view'])

    def test_office_cannot_use_admin_api(self):
        client = APIClient()
        client.force_authenticate(_user('ev_office', role=UserRole.OFFICE))
        self.assertEqual(client.get('/api/invite-events/').status_code, 403)
        hr = APIClient()
        hr.force_authenticate(_user('ev_hr', role='hr'))
        self.assertEqual(hr.get('/api/invite-events/').status_code, 200)


@override_settings(CACHES=LOCMEM)
class StatsAndProgramTests(TestCase):
    """«Nhìn lại một năm» lấy số từ hệ thống + giờ kết thúc của dòng chương trình."""

    def setUp(self):
        cache.clear()
        self.admin = _user('ev_stats_admin')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_program_keeps_end_time_and_stats_source(self):
        content = ie.clean_content({
            'program': [{'time': '18:00', 'end': '18:30', 'title': 'Khai mạc'}],
            'stats': [
                {'value': '', 'label': 'sự cố', 'source': 'incidents_total'},
                {'value': '12', 'label': 'tự nhập', 'source': 'khong-co'},
            ],
            'stats_year': 2026,
        }, 'led')
        self.assertEqual(content['program'][0]['end'], '18:30')
        self.assertEqual(content['stats'][0]['source'], 'incidents_total')
        self.assertEqual(content['stats'][1]['source'], '')
        self.assertEqual(content['stats_year'], 2026)
        with self.assertRaises(ie.InviteError):
            ie.clean_content({'stats_year': 1990}, 'led')

    def test_public_invite_shows_live_system_number(self):
        from app.models import Building, Incident, Organization, SystemType

        year = timezone.localdate().year
        org = Organization.objects.create(name='Org thiệp', code='ORG-INV')
        building = Building.objects.create(organization=org, name='CT thiệp', code='INV-1', building_type='building')
        system = SystemType.objects.create(code='INV-CAM', name='Camera')
        for i in range(3):
            Incident.objects.create(building=building, system_type=system, title=f'SC-{i}', status='resolved',
                                    resolved_at=timezone.now())
        Incident.objects.create(building=building, system_type=system, title='SC-mo', status='open')
        event = _event(content={
            'stats': [{'value': '999', 'label': 'sự cố xử lý', 'source': 'incidents_resolved'},
                      {'value': '7', 'label': 'nhập tay', 'source': ''}],
            'stats_year': year,
        }, start_at=timezone.now() + timedelta(days=5))
        guest = _guest(event)
        res = APIClient().get(f'/api/public/invite/{guest.code}/')
        self.assertEqual(res.status_code, 200, res.data)
        stats = res.data['event']['content']['stats']
        self.assertEqual(stats[0]['value'], '3')
        self.assertEqual(stats[1]['value'], '7')

    def test_stats_options_api(self):
        event = _event(start_at=timezone.make_aware(timezone.datetime(2027, 1, 20, 18, 0)))
        res = self.client.get(f'/api/invite-events/{event.id}/stats-options/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['default_year'], 2026)  # sự kiện tháng 1 nhìn lại năm trước
        keys = {o['key'] for o in res.data['options']}
        self.assertIn('maintenance_rounds', keys)
        self.assertTrue(all('value' in o for o in res.data['options']))
        res = self.client.get(f'/api/invite-events/{event.id}/stats-options/?year=2025')
        self.assertEqual(res.data['year'], 2025)

    def test_maintenance_rounds_counts_done_plan_rounds(self):
        """Lượt bảo trì = đợt xong của Kế hoạch (ngày bắt đầu đợt trong năm), không phải MaintenanceHistory."""
        from unittest import mock

        from app.services import invite_stats

        batches = [
            {'so_thu_tu_dot': 1, 'trang_thai': 'done', 'ngay_bat_dau': '2026-03-01'},
            {'so_thu_tu_dot': 2, 'trang_thai': 'completed', 'ngay_bat_dau': '2026-09-01'},
            {'so_thu_tu_dot': 3, 'trang_thai': 'planned', 'ngay_bat_dau': '2026-12-01'},
            {'so_thu_tu_dot': 1, 'trang_thai': 'done', 'ngay_bat_dau': '2025-05-01'},
            {'so_thu_tu_dot': 0, 'trang_thai': 'done', 'ngay_bat_dau': '2026-01-01'},
        ]
        with mock.patch('app.services.maintenance_overview.load_batches', return_value=batches):
            self.assertEqual(invite_stats._count('maintenance_rounds', 2026), 2)
            self.assertEqual(invite_stats._count('maintenance_rounds', 2025), 1)
