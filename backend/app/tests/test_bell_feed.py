"""Tests for bell feed API and create signals."""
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
