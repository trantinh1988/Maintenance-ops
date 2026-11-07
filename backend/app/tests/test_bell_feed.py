"""Tests for bell feed API and create signals."""
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from app.bell_views import BellFeedView
from app.constants import UserRole
from app.middleware.current_user import set_current_user
from app.models import (
    BellEvent,
    Building,
    ConstructionWork,
    Incident,
    Organization,
    Project,
    Repair,
    SystemType,
    User,
)
from app.services.bell_events import record_bell_event


class BellFeedApiTests(TestCase):
    def setUp(self):
        self.actor = User.objects.create_user(
            username='bell_actor',
            email='actor@test.com',
            password='test123456',
            full_name='Actor User',
            role=UserRole.TECHNICIAN,
        )
        self.viewer = User.objects.create_user(
            username='bell_viewer',
            email='viewer@test.com',
            password='test123456',
            full_name='Viewer User',
            role=UserRole.MANAGER,
        )
        self.factory = APIRequestFactory()
        self.view = BellFeedView.as_view()

    def _get(self, user, **params):
        request = self.factory.get('/api/bell-feed/', params)
        force_authenticate(request, user=user)
        return self.view(request)

    def test_bootstrap_returns_latest_id(self):
        ev = BellEvent.objects.create(
            event_type='incident_created',
            actor=self.actor,
            actor_name='Actor User',
            entity_type='incident',
            entity_id=1,
            entity_label='Test',
        )
        res = self._get(self.viewer, bootstrap=1)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['latest_id'], ev.id)
        self.assertEqual(res.data['results'], [])

    def test_poll_excludes_own_events(self):
        own = BellEvent.objects.create(
            event_type='repair_created',
            actor=self.viewer,
            actor_name='Viewer User',
            entity_type='repair',
            entity_id=1,
            entity_label='Own',
        )
        other = BellEvent.objects.create(
            event_type='project_created',
            actor=self.actor,
            actor_name='Actor User',
            entity_type='project',
            entity_id=2,
            entity_label='Other',
        )
        res = self._get(self.viewer, after_id=0, limit=20)
        self.assertEqual(res.status_code, 200)
        ids = [row['id'] for row in res.data['results']]
        self.assertNotIn(own.id, ids)
        self.assertIn(other.id, ids)

    def test_poll_after_id(self):
        first = BellEvent.objects.create(
            event_type='incident_created',
            actor=self.actor,
            actor_name='Actor User',
            entity_type='incident',
            entity_id=1,
            entity_label='First',
        )
        second = BellEvent.objects.create(
            event_type='incident_created',
            actor=self.actor,
            actor_name='Actor User',
            entity_type='incident',
            entity_id=2,
            entity_label='Second',
        )
        res = self._get(self.viewer, after_id=first.id)
        self.assertEqual(res.status_code, 200)
        ids = [row['id'] for row in res.data['results']]
        self.assertEqual(ids, [second.id])


class TechnicianBellScopeTests(TestCase):
    def setUp(self):
        self.tech = User.objects.create_user(
            username='bell_tech',
            email='bell_tech@test.com',
            password='test123456',
            full_name='Kỹ thuật chuông',
            role=UserRole.TECHNICIAN,
        )
        self.other = User.objects.create_user(
            username='bell_other',
            email='bell_other@test.com',
            password='test123456',
            full_name='Người giao việc',
            role=UserRole.MANAGER,
        )
        self.org = Organization.objects.create(name='Org Bell Tech', code='ORG-BELL-T')
        self.building = Building.objects.create(
            name='Building Bell Tech',
            code='BLD-BELL-T',
            organization=self.org,
        )
        self.system = SystemType.objects.create(name='Camera Bell', code='CAM-BELL-T')
        self.factory = APIRequestFactory()
        self.view = BellFeedView.as_view()
        set_current_user(self.other)

    def tearDown(self):
        set_current_user(None)

    def _ids(self, user):
        request = self.factory.get('/api/bell-feed/', {'after_id': 0, 'limit': 20})
        force_authenticate(request, user=user)
        res = self.view(request)
        self.assertEqual(res.status_code, 200)
        return [row['event_type'] for row in res.data['results']]

    def test_technician_hears_only_led_work(self):
        own = Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Sự cố của tôi',
            leader=self.tech,
        )
        Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Sự cố người khác',
            leader=self.other,
        )
        own.leader = self.tech
        own.save(update_fields=['leader', 'updated_at'])

        heard = self._ids(self.tech)
        self.assertIn('incident_created', heard)
        self.assertEqual(heard.count('incident_created'), 1)
        self.assertNotIn('incident_assigned', heard)

    def test_assignment_rings_only_the_new_leader(self):
        incident = Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Sự cố chờ giao',
            leader=self.other,
        )
        incident.leader = self.tech
        incident.save(update_fields=['leader', 'updated_at'])

        self.assertIn('incident_assigned', self._ids(self.tech))
        self.assertNotIn('incident_assigned', self._ids(self.other))


class BellEventRecordTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='bell_rec',
            email='rec@test.com',
            password='test123456',
            full_name='Recorder',
            role=UserRole.TECHNICIAN,
        )
        set_current_user(self.user)

    def tearDown(self):
        set_current_user(None)

    def test_record_bell_event_inserts_row(self):
        record_bell_event(
            'incident_created',
            entity_type='incident',
            entity_id=99,
            entity_label='Sự cố test',
        )
        self.assertEqual(BellEvent.objects.count(), 1)
        ev = BellEvent.objects.get()
        self.assertEqual(ev.actor_id, self.user.id)
        self.assertEqual(ev.entity_label, 'Sự cố test')


class BellCreateSignalTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='bell_sig',
            email='sig@test.com',
            password='test123456',
            full_name='Signal User',
            role=UserRole.TECHNICIAN,
        )
        set_current_user(self.user)
        self.org = Organization.objects.create(name='Org Bell', code='ORG-BELL')
        self.building = Building.objects.create(
            name='Building Bell',
            code='BLD-BELL',
            organization=self.org,
        )
        self.system = SystemType.objects.create(name='HVAC', code='HVAC-BELL')

    def tearDown(self):
        set_current_user(None)

    def test_incident_create_writes_bell(self):
        Incident.objects.create(
            building=self.building,
            system_type=self.system,
            title='Sự cố chuông',
            status='open',
            priority='medium',
        )
        self.assertTrue(
            BellEvent.objects.filter(event_type='incident_created', entity_label='Sự cố chuông').exists()
        )

    def test_repair_create_writes_bell(self):
        Repair.objects.create(
            equipment_name='Máy lạnh',
            created_by=self.user,
            status='received',
            receive_date=timezone.now(),
        )
        self.assertTrue(
            BellEvent.objects.filter(event_type='repair_created', entity_label='Máy lạnh').exists()
        )

    def test_project_create_writes_bell(self):
        Project.objects.create(
            code='PRJ-BELL',
            name='Dự án chuông',
            created_by=self.user,
            status='planning',
        )
        self.assertTrue(
            BellEvent.objects.filter(event_type='project_created').exists()
        )

    def test_construction_work_create_writes_bell(self):
        ConstructionWork.objects.create(
            name='Hạng mục chuông',
            building_name='CT A',
            status='pending',
        )
        self.assertTrue(
            BellEvent.objects.filter(
                event_type='construction_work_created',
                entity_label='Hạng mục chuông',
            ).exists()
        )


class BellFeedPermissionTests(TestCase):
    """Chuông theo ma trận quyền, lịch sử gần nhất và cờ «giao cho tôi»."""

    def setUp(self):
        self.actor = User.objects.create_user(
            username='bell_perm_actor', email='bpa@test.com', password='test123456',
            full_name='Người tạo', role=UserRole.MANAGER,
        )
        self.manager = User.objects.create_user(
            username='bell_perm_mgr', email='bpm@test.com', password='test123456',
            full_name='Quản lý', role=UserRole.MANAGER,
        )
        self.hr = User.objects.create_user(
            username='bell_perm_hr', email='bph@test.com', password='test123456',
            full_name='Nhân sự', role='hr',
        )
        self.keeper = User.objects.create_user(
            username='bell_perm_wh', email='bpw@test.com', password='test123456',
            full_name='Thủ kho', role='warehouse_keeper',
        )
        self.factory = APIRequestFactory()
        self.view = BellFeedView.as_view()

    def _event(self, event_type, entity_type, **metadata):
        return BellEvent.objects.create(
            event_type=event_type, actor=self.actor, actor_name='Người tạo',
            entity_type=entity_type, entity_id=1, entity_label='Phiếu', metadata=metadata,
        )

    def _get(self, user, **params):
        request = self.factory.get('/api/bell-feed/', params)
        force_authenticate(request, user=user)
        res = self.view(request)
        self.assertEqual(res.status_code, 200)
        return res.data

    def _types(self, user):
        return [row['event_type'] for row in self._get(user, after_id=0)['results']]

    def test_module_view_permission_gates_events(self):
        self._event('incident_created', 'incident')
        self._event('repair_created', 'repair')
        self.assertEqual(sorted(self._types(self.manager)), ['incident_created', 'repair_created'])
        # HR không có quyền Xem Sự cố / Sửa chữa → không nghe chuông của chúng.
        self.assertEqual(self._types(self.hr), [])

    def test_lead_updates_need_tasks_view_all(self):
        self._event('work_completed', 'incident', source_type='incident')
        self.assertEqual(self._types(self.hr), ['work_completed'])
        self.assertEqual(self._types(self.manager), ['work_completed'])
        self.assertEqual(self._types(self.keeper), [])

    def test_recent_returns_latest_visible_and_cursor(self):
        older = self._event('incident_created', 'incident')
        newer = self._event('repair_created', 'repair')
        hidden = BellEvent.objects.create(
            event_type='incident_created', actor=self.manager, actor_name='Quản lý',
            entity_type='incident', entity_id=2, entity_label='Của tôi',
        )
        data = self._get(self.manager, recent=1, limit=1)
        self.assertEqual([row['id'] for row in data['results']], [newer.id])
        self.assertEqual(data['cursor_id'], hidden.id)

        data = self._get(self.manager, recent=1)
        self.assertEqual([row['id'] for row in data['results']], [older.id, newer.id])

    def test_assigned_event_flags_mine(self):
        self._event('incident_assigned', 'incident', leader_id=self.manager.id, leader_name='Quản lý')
        other = User.objects.create_user(
            username='bell_perm_mgr2', email='bpm2@test.com', password='test123456',
            full_name='Quản lý 2', role=UserRole.MANAGER,
        )
        mine = self._get(self.manager, after_id=0)['results']
        theirs = self._get(other, after_id=0)['results']
        self.assertTrue(mine[0]['mine'])
        self.assertFalse(theirs[0]['mine'])

    def test_warehouse_keeper_hears_no_work_events_even_with_module_rights(self):
        self._event('incident_created', 'incident')
        self._event('work_completed', 'incident', source_type='incident')
        # Ma trận vai trò Thủ kho có tích Xem module công việc / Xem tất cả — chuông vẫn chỉ Vật tư.
        with mock.patch('app.permissions.user_has_module_action', return_value=True),                 mock.patch('app.services.staff_task_service.user_oversees_tasks', return_value=True):
            self.assertEqual(self._types(self.keeper), [])
            self.assertEqual(self._get(self.keeper, recent=1)['results'], [])
            self.assertEqual(sorted(self._types(self.manager)), ['incident_created', 'work_completed'])
