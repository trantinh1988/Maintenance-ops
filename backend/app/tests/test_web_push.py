"""Thông báo đẩy (Web Push): mã hóa RFC 8291, VAPID, đăng ký thiết bị, gửi theo luật chuông."""
import base64
import hashlib
import hmac
import json
import struct
from unittest import mock

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.test import TestCase
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import User, WebPushSubscription
from app.services import web_push
from app.services.bell_events import record_bell_event

FCM = 'https://fcm.googleapis.com/fcm/send/abc123'


def _device():
    """Khóa của một trình duyệt giả: (khóa bí mật, p256dh, auth)."""
    key = ec.generate_private_key(ec.SECP256R1())
    public = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint,
    )
    auth = b'0123456789abcdef'
    return key, web_push.b64u(public), web_push.b64u(auth)


def _hkdf(salt, ikm, info, length):
    prk = hmac.new(salt, ikm, hashlib.sha256).digest()
    return hmac.new(prk, info + b'\x01', hashlib.sha256).digest()[:length]


def _decrypt(body, ua_key, p256dh, auth):
    """Phía trình duyệt — giải mã theo RFC 8291 để đối chiếu."""
    salt = body[:16]
    (record_size,) = struct.unpack('!I', body[16:20])
    id_len = body[20]
    as_public = body[21:21 + id_len]
    ciphertext = body[21 + id_len:]
    assert record_size == 4096
    server = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_public)
    shared = ua_key.exchange(ec.ECDH(), server)
    ua_public = web_push.b64u_decode(p256dh)
    ikm = _hkdf(web_push.b64u_decode(auth), shared, b'WebPush: info\x00' + ua_public + as_public, 32)
    cek = _hkdf(salt, ikm, b'Content-Encoding: aes128gcm\x00', 16)
    nonce = _hkdf(salt, ikm, b'Content-Encoding: nonce\x00', 12)
    plain = AESGCM(cek).decrypt(nonce, ciphertext, None)
    assert plain.endswith(b'\x02')
    return plain[:-1]


class EncryptionTests(TestCase):
    def test_payload_round_trip(self):
        key, p256dh, auth = _device()
        message = json.dumps({'title': 'Sự cố mới', 'body': 'Tòa A'}, ensure_ascii=False).encode('utf-8')
        body = web_push.encrypt_payload(message, p256dh, auth)
        self.assertEqual(_decrypt(body, key, p256dh, auth), message)

    def test_rfc8291_example(self):
        """Ví dụ Phụ lục A của RFC 8291 (khóa, salt cố định) — kết quả phải đúng từng byte."""
        ua_private = web_push.b64u_decode('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94')
        ua_key = ec.derive_private_key(int.from_bytes(ua_private, 'big'), ec.SECP256R1())
        as_private = web_push.b64u_decode('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw')
        as_key = ec.derive_private_key(int.from_bytes(as_private, 'big'), ec.SECP256R1())
        p256dh = ('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcx'
                  'aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4')
        auth = 'BTBZMqHH6r4Tts7J_aSIgg'
        body = web_push.encrypt_payload(
            b'When I grow up, I want to be a watermelon', p256dh, auth,
            _server_key=as_key, _salt=web_push.b64u_decode('DGv6ra1nlYgDCS1FRnbzlw'),
        )
        expected = (
            'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml'
            'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT'
            'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
        )
        self.assertEqual(web_push.b64u(body), expected)
        self.assertEqual(_decrypt(body, ua_key, p256dh, auth), b'When I grow up, I want to be a watermelon')

    def test_vapid_jwt_signed_with_public_key(self):
        header = web_push.vapid_authorization(FCM, now=1_700_000_000)
        token = header.split('t=')[1].split(',')[0]
        key_b64 = header.split('k=')[1]
        self.assertEqual(key_b64, web_push.public_key_b64())
        head, claims, signature = token.split('.')
        payload = json.loads(web_push.b64u_decode(claims))
        self.assertEqual(payload['aud'], 'https://fcm.googleapis.com')
        self.assertEqual(payload['exp'], 1_700_000_000 + 12 * 3600)
        raw = web_push.b64u_decode(signature)
        public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), web_push.b64u_decode(key_b64))
        public.verify(
            encode_dss_signature(int.from_bytes(raw[:32], 'big'), int.from_bytes(raw[32:], 'big')),
            f'{head}.{claims}'.encode(), ec.ECDSA(hashes.SHA256()),
        )

    def test_vapid_key_follows_secret_key(self):
        first = web_push.public_key_b64()
        self.assertEqual(first, web_push.public_key_b64())
        with self.settings(SECRET_KEY='another-secret-key-for-test'):
            self.assertNotEqual(first, web_push.public_key_b64())

    def test_endpoint_allowlist(self):
        self.assertTrue(web_push.endpoint_allowed(FCM))
        self.assertTrue(web_push.endpoint_allowed('https://web.push.apple.com/QK1'))
        self.assertTrue(web_push.endpoint_allowed('https://updates.push.services.mozilla.com/wpush/v2/x'))
        self.assertFalse(web_push.endpoint_allowed('http://fcm.googleapis.com/x'))
        self.assertFalse(web_push.endpoint_allowed('https://evil.com/fcm.googleapis.com'))
        self.assertFalse(web_push.endpoint_allowed('https://fcm.googleapis.com.evil.com/x'))
        self.assertFalse(web_push.endpoint_allowed('https://user:pw@fcm.googleapis.com/x'))
        self.assertFalse(web_push.endpoint_allowed('https://127.0.0.1/x'))


def _user(username, role=UserRole.MANAGER, **extra):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='test123456',
        full_name=username.title(), role=role, **extra,
    )


class SubscriptionApiTests(TestCase):
    def setUp(self):
        self.user = _user('push_owner')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        _, self.p256dh, self.auth = _device()

    def _subscribe(self, endpoint=FCM, **extra):
        return self.client.post('/api/push/subscription/', {
            'endpoint': endpoint, 'keys': {'p256dh': self.p256dh, 'auth': self.auth}, **extra,
        }, format='json')

    def test_config_has_public_key(self):
        res = self.client.get('/api/push/config/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['public_key'], web_push.public_key_b64())
        self.assertEqual(res.data['defaults'], ['mine', 'new', 'done'])
        self.assertFalse(res.data['only_mine'])

    def test_subscribe_defaults_and_status(self):
        res = self._subscribe(label='Chrome · Windows')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['categories'], ['mine', 'new', 'done'])
        status = self.client.get('/api/push/subscription/', {'endpoint': FCM})
        self.assertTrue(status.data['subscribed'])
        self.assertFalse(self.client.get('/api/push/subscription/', {'endpoint': FCM + 'x'}).data['subscribed'])

    def test_update_categories_drops_unknown(self):
        self._subscribe()
        res = self._subscribe(categories=['updates', 'hack'])
        self.assertEqual(res.data['categories'], ['updates'])
        self.assertEqual(WebPushSubscription.objects.count(), 1)

    def test_rejects_foreign_endpoint_and_bad_keys(self):
        self.assertEqual(self._subscribe(endpoint='https://example.com/hook').status_code, 400)
        self.p256dh = 'abc'
        self.assertEqual(self._subscribe().status_code, 400)
        self.assertFalse(WebPushSubscription.objects.exists())

    def test_endpoint_moves_to_new_login(self):
        self._subscribe()
        other = _user('push_other')
        self.client.force_authenticate(other)
        self._subscribe()
        self.assertEqual(list(WebPushSubscription.objects.values_list('user_id', flat=True)), [other.id])

    def test_delete_only_own_device(self):
        self._subscribe()
        other = APIClient()
        other.force_authenticate(_user('push_stranger'))
        other.delete('/api/push/subscription/', {'endpoint': FCM}, format='json')
        self.assertTrue(WebPushSubscription.objects.exists())
        self.client.delete('/api/push/subscription/', {'endpoint': FCM}, format='json')
        self.assertFalse(WebPushSubscription.objects.exists())

    def test_send_test(self):
        self._subscribe()
        with mock.patch.object(web_push, '_post', return_value=web_push.PushResult(True, 201)) as post:
            res = self.client.post('/api/push/test/', {'endpoint': FCM}, format='json')
        self.assertEqual(res.status_code, 200)
        headers = post.call_args.args[2]
        self.assertTrue(headers['Authorization'].startswith('vapid t='))
        self.assertEqual(headers['Content-Encoding'], 'aes128gcm')


class DispatchTests(TestCase):
    """Sự kiện chuông → thiết bị: cùng luật quyền chuông + nhóm nhận của thiết bị."""

    def setUp(self):
        patcher = mock.patch.object(web_push, 'RUN_INLINE', True)
        patcher.start()
        self.addCleanup(patcher.stop)
        web_push._tables_checked.update(ok=True)
        self.actor = _user('push_actor')
        self.manager = _user('push_manager')
        self.keeper = _user('push_keeper', role='warehouse_keeper')
        self.sent = []
        post = mock.patch.object(web_push, '_post', side_effect=self._fake_post)
        post.start()
        self.addCleanup(post.stop)

    def _fake_post(self, endpoint, body, headers):
        self.sent.append(endpoint)
        return web_push.PushResult(True, 201)

    def _sub(self, user, suffix, categories=None):
        # Tạo thẳng (bỏ qua kiểm quyền khi đăng ký) để kiểm luật lúc gửi — kể cả thủ kho.
        _, p256dh, auth = _device()
        endpoint = f'{FCM}/{suffix}'
        return WebPushSubscription.objects.create(
            user=user, endpoint=endpoint, endpoint_hash=web_push.endpoint_hash(endpoint),
            p256dh=p256dh, auth=auth,
            categories=web_push.normalize_categories(categories),
        )

    def _event(self, event_type='incident_created', **metadata):
        with self.captureOnCommitCallbacks(execute=True):
            record_bell_event(
                event_type, actor=self.actor, entity_type='incident', entity_id=7,
                entity_label='SC-001 Mất điện', metadata=metadata,
            )

    def test_new_event_reaches_viewer_not_actor_nor_keeper(self):
        self._sub(self.manager, 'm')
        self._sub(self.actor, 'a')
        self._sub(self.keeper, 'k')
        self._event()
        self.assertEqual(self.sent, [f'{FCM}/m'])

    def test_category_filter(self):
        self._sub(self.manager, 'mine-only', categories=['mine'])
        self._event()
        self.assertEqual(self.sent, [])
        self._event('incident_assigned', leader_id=self.manager.id, leader_name='Manager')
        self.assertEqual(self.sent, [f'{FCM}/mine-only'])

    def test_payload_text(self):
        ev_payloads = []
        real = web_push.encrypt_payload

        def capture(plain, *args, **kwargs):
            ev_payloads.append(json.loads(plain))
            return real(plain, *args, **kwargs)

        self._sub(self.manager, 'm')
        with mock.patch.object(web_push, 'encrypt_payload', side_effect=capture):
            self._event('incident_assigned', leader_id=self.manager.id, leader_name='Manager')
        payload = ev_payloads[0]
        self.assertEqual(payload['title'], 'Bạn được giao sự cố')
        self.assertIn('SC-001 Mất điện', payload['body'])
        self.assertTrue(payload['url'].startswith('/incidents?id=7'))

    def test_gone_subscription_is_removed(self):
        self._sub(self.manager, 'm')
        with mock.patch.object(web_push, '_post', return_value=web_push.PushResult(False, 410, 'gone', gone=True)):
            self._event()
        self.assertFalse(WebPushSubscription.objects.exists())

    def test_send_error_never_breaks_caller(self):
        self._sub(self.manager, 'm')
        with mock.patch.object(web_push, '_post', side_effect=RuntimeError('network')):
            self._event()  # không raise

    def test_inactive_user_devices_dropped(self):
        self._sub(self.manager, 'm')
        User.objects.filter(pk=self.manager.pk).update(status='inactive')
        self._event()
        self.assertEqual(self.sent, [])
        self.assertFalse(WebPushSubscription.objects.filter(user=self.manager).exists())


class RoleScopeAndKindsTests(TestCase):
    """5 loại việc (gồm Bảo trì), sự kiện Hoàn thành, và vai trò chỉ nhận việc giao cho mình."""

    def setUp(self):
        from app.models import Role

        patcher = mock.patch.object(web_push, 'RUN_INLINE', True)
        patcher.start()
        self.addCleanup(patcher.stop)
        web_push._tables_checked.update(ok=True)
        self.payloads = []
        real = web_push.encrypt_payload

        def capture(plain, *args, **kwargs):
            self.payloads.append(json.loads(plain))
            return real(plain, *args, **kwargs)

        enc = mock.patch.object(web_push, 'encrypt_payload', side_effect=capture)
        enc.start()
        self.addCleanup(enc.stop)
        post = mock.patch.object(web_push, '_post', return_value=web_push.PushResult(True, 201))
        post.start()
        self.addCleanup(post.stop)
        view = {'view': True, 'create': False, 'edit': False, 'delete': False}
        Role.objects.create(code='tech_lead', name='Kỹ thuật phụ trách', permissions={
            'incidents': view, 'repairs': view, 'assignments_maintenance': view,
            'assignments_construction': view, 'projects': view,
            'tasks': {**view, 'view_all': False},
            'web_push': {'view': True},
        })
        self.actor = _user('rs_actor')
        self.manager = _user('rs_manager')
        self.tech = _user('rs_tech', role='tech_lead')
        for user in (self.manager, self.tech):
            _, p256dh, auth = _device()
            endpoint = f'{FCM}/{user.username}'
            WebPushSubscription.objects.create(
                user=user, endpoint=endpoint, endpoint_hash=web_push.endpoint_hash(endpoint),
                p256dh=p256dh, auth=auth, categories=['mine', 'new', 'done', 'updates'],
            )

    def _event(self, event_type, entity_type, **metadata):
        self.payloads.clear()
        with self.captureOnCommitCallbacks(execute=True):
            record_bell_event(event_type, actor=self.actor, entity_type=entity_type, entity_id=3,
                              entity_label='Toà A · Điện · Đợt 2', metadata=metadata)
        return sorted(p['title'] for p in self.payloads)

    def test_allowed_categories_by_role(self):
        self.assertEqual(web_push.allowed_categories(self.tech), ['mine'])
        self.assertEqual(web_push.allowed_categories(self.manager), ['mine', 'new', 'done', 'updates'])
        client = APIClient()
        client.force_authenticate(self.tech)
        res = client.get('/api/push/config/')
        self.assertTrue(res.data['only_mine'])
        self.assertEqual([c['key'] for c in res.data['categories']], ['mine'])
        self.assertEqual(res.data['defaults'], ['mine'])

    def test_maintenance_new_and_assigned(self):
        titles = self._event('maintenance_created', 'maintenance',
                             leader_id=self.tech.id, leader_name='Rs_Tech')
        # Quản lý: phiếu mới; kỹ thuật phụ trách: được giao.
        self.assertEqual(titles, ['Bạn được giao bảo trì', 'Bảo trì mới'])

    def test_tech_only_gets_own_assignment(self):
        self.assertEqual(self._event('incident_created', 'incident'), ['Sự cố mới'])
        self.assertEqual(
            self._event('repair_assigned', 'repair', leader_id=self.manager.id, leader_name='M'),
            ['Bạn được giao sửa chữa'],
        )
        self.assertEqual(
            self._event('repair_assigned', 'repair', leader_id=self.tech.id, leader_name='T'),
            ['Bạn được giao sửa chữa', 'Giao sửa chữa cho T'],
        )

    def test_completed_events_for_five_kinds(self):
        cases = {
            'incident_completed': ('incident', 'Sự cố đã hoàn thành'),
            'repair_completed': ('repair', 'Sửa chữa đã hoàn thành'),
            'maintenance_completed': ('maintenance', 'Bảo trì đã hoàn thành'),
            'construction_work_completed': ('construction_work', 'Hạng mục nhỏ đã hoàn thành'),
            'project_completed': ('project', 'Dự án đã hoàn thành'),
        }
        for event_type, (entity_type, title) in cases.items():
            with self.subTest(event_type):
                # Việc của chính kỹ thuật: kỹ thuật không nhận tin hoàn thành (chỉ tin giao việc).
                titles = self._event(event_type, entity_type, leader_id=self.tech.id, leader_name='T')
                self.assertEqual(titles, [title])

    def test_done_category_can_be_turned_off(self):
        WebPushSubscription.objects.filter(user=self.manager).update(categories=['mine', 'new'])
        self.assertEqual(self._event('incident_completed', 'incident', leader_id=self.tech.id), [])


class CompletionSignalTests(TestCase):
    """Phiếu chuyển sang trạng thái xong → một sự kiện chuông `<loại>_completed`."""

    def setUp(self):
        from app.middleware.current_user import set_current_user

        self.actor = _user('cs_actor')
        self.lead = _user('cs_lead', role=UserRole.TECHNICIAN, employee_code='CS01')
        set_current_user(self.actor)
        self.addCleanup(set_current_user, None)

    def test_construction_work_completed_once(self):
        from datetime import timedelta

        from django.utils import timezone

        from app.models import BellEvent, ConstructionWork

        now = timezone.now()
        work = ConstructionWork.objects.create(
            name='Lắp đặt tủ', building_name='Toà B', leader=self.lead,
            start_date=now, end_date=now + timedelta(days=1), status='pending',
        )
        work.status = 'in_progress'
        work.save()
        self.assertFalse(BellEvent.objects.filter(event_type='construction_work_completed').exists())
        work.status = 'completed'
        work.save()
        work.save()
        ConstructionWork.objects.get(pk=work.pk).save(update_fields=['name'])
        events = BellEvent.objects.filter(event_type='construction_work_completed')
        self.assertEqual(events.count(), 1)
        ev = events.get()
        self.assertEqual(ev.actor_id, self.actor.id)
        self.assertEqual(ev.metadata['leader_id'], self.lead.id)
        self.assertEqual(ev.entity_label, 'Lắp đặt tủ')


class QueueTests(TestCase):
    """Nhiều sự kiện cùng lúc: số luồng gửi không vượt WORKERS, không bỏ sót, luồng tự thoát khi rảnh."""

    def test_burst_uses_bounded_workers(self):
        import threading
        import time

        lock = threading.Lock()
        state = {'running': 0, 'peak': 0, 'done': []}

        def fake_dispatch(event_id):
            with lock:
                state['running'] += 1
                state['peak'] = max(state['peak'], state['running'])
            time.sleep(0.01)
            with lock:
                state['running'] -= 1
                state['done'].append(event_id)

        with mock.patch.object(web_push, 'dispatch_bell_event', side_effect=fake_dispatch), \
                mock.patch.object(web_push, 'IDLE_SECONDS', 0.2):
            for event_id in range(1, 51):
                web_push._enqueue(event_id)
            web_push._queue.join()
            self.assertLessEqual(len(web_push._workers), web_push.WORKERS)
            deadline = time.monotonic() + 3
            while web_push._workers and time.monotonic() < deadline:
                time.sleep(0.05)

        self.assertEqual(sorted(state['done']), list(range(1, 51)))
        self.assertLessEqual(state['peak'], web_push.WORKERS)
        self.assertEqual(web_push._workers, [])


class AccessControlTests(TestCase):
    """Ai được nhận: ô «Thông báo đẩy» trên ma trận Vai trò + công tắc toàn hệ thống."""

    def setUp(self):
        from app.models import Role

        patcher = mock.patch.object(web_push, 'RUN_INLINE', True)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.sent = []
        post = mock.patch.object(
            web_push, '_post', side_effect=lambda e, b, h: self.sent.append(e) or web_push.PushResult(True, 201),
        )
        post.start()
        self.addCleanup(post.stop)
        Role.objects.create(code='field_team', name='Đội ngoài', permissions={
            'incidents': {'view': True, 'create': False, 'edit': False, 'delete': False},
            'web_push': {'view': False},
        })
        self.actor = _user('ac_actor')
        self.manager = _user('ac_manager')
        self.field = _user('ac_field', role='field_team')
        _, self.p256dh, self.auth = _device()

    def _client(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def _subscribe(self, user, suffix='x'):
        return self._client(user).post('/api/push/subscription/', {
            'endpoint': f'{FCM}/{suffix}', 'keys': {'p256dh': self.p256dh, 'auth': self.auth},
        }, format='json')

    def _event(self):
        with self.captureOnCommitCallbacks(execute=True):
            record_bell_event('incident_created', actor=self.actor, entity_type='incident',
                              entity_id=1, entity_label='SC-1')

    def test_role_without_push_cannot_subscribe(self):
        res = self._subscribe(self.field)
        self.assertEqual(res.status_code, 403)
        config = self._client(self.field).get('/api/push/config/').data
        self.assertFalse(config['allowed'])
        self.assertTrue(self._client(self.manager).get('/api/push/config/').data['allowed'])

    def test_revoked_role_stops_receiving(self):
        from app.models import Role

        # Có «Xem tất cả» của Bảng công việc → nhận cả phiếu mới (không chỉ việc của mình).
        Role.objects.filter(code='field_team').update(permissions={
            'incidents': {'view': True, 'create': False, 'edit': False, 'delete': False},
            'tasks': {'view': True, 'view_all': True},
            'web_push': {'view': True},
        })
        self.assertEqual(self._subscribe(self.field, 'f').status_code, 200)
        self._event()
        self.assertEqual(self.sent, [f'{FCM}/f'])
        Role.objects.filter(code='field_team').update(permissions={
            'incidents': {'view': True, 'create': False, 'edit': False, 'delete': False},
            'web_push': {'view': False},
        })
        self.sent.clear()
        self._event()
        self.assertEqual(self.sent, [])
        self.assertTrue(WebPushSubscription.objects.filter(user=self.field).exists())

    def test_global_switch(self):
        self.assertEqual(self._subscribe(self.manager, 'm').status_code, 200)
        web_push.apply_settings({'enabled': False}, self.manager)
        self._event()
        self.assertEqual(self.sent, [])
        self.assertEqual(self._subscribe(self.manager, 'm2').status_code, 403)

    def test_default_categories_from_settings(self):
        web_push.apply_settings({'default_categories': ['mine']}, self.manager)
        res = self._subscribe(self.manager)
        self.assertEqual(res.data['categories'], ['mine'])

    def test_saved_role_without_key_gets_default(self):
        from app.services.role_permissions import apply_permission_defaults

        perms = apply_permission_defaults('custom_role', {'incidents': {'view': True}})
        self.assertTrue(perms['web_push']['view'])
        perms = apply_permission_defaults('warehouse_keeper', {'materials': {'view': True}})
        self.assertFalse(perms['web_push']['view'])

    def test_system_settings_api(self):
        self._subscribe(self.manager, 'm')
        client = self._client(self.manager)
        data = client.get('/api/system/push/').data
        self.assertTrue(data['enabled'])
        self.assertEqual(data['device_count'], 1)
        self.assertIn(
            {'code': 'field_team', 'name': 'Đội ngoài', 'allowed': False, 'only_mine': True}, data['roles'],
        )
        res = client.put('/api/system/push/', {'enabled': False, 'contact': 'it@example.vn'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data['enabled'])
        self.assertEqual(client.put('/api/system/push/', {'contact': 'abc'}, format='json').status_code, 400)
        device_id = data['devices'][0]['id']
        self.assertEqual(client.delete(f'/api/system/push/devices/{device_id}/').status_code, 200)
        self.assertFalse(WebPushSubscription.objects.exists())
        # Người không có quyền Cài đặt
        office = _user('ac_office', role=UserRole.OFFICE)
        self.assertEqual(self._client(office).get('/api/system/push/').status_code, 403)
