"""Người nhận giám sát: ghi sự kiện, gom theo phiếu, lọc loại việc / sự kiện, kiểm quyền, không báo người tự sửa."""
from datetime import datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.middleware.current_user import set_current_user
from app.models import (
    ConstructionWork,
    PersonnelTask,
    TelegramMessageLog,
    TelegramSettings,
    TelegramWatcher,
    TelegramWatchEvent,
    User,
)
from app.services import telegram_watch
from app.services.telegram_watch import allowed_kinds, record_staffing, save_watchers

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-watch'}}
SEND = 'app.services.telegram_service.send_text'


def _user(name, role, **extra):
    suffix = uuid4().hex[:8]
    return User.objects.create_user(
        username=f'tw_{suffix}', email=f'tw_{suffix}@test.com', password='x', full_name=name, role=role, **extra,
    )


@override_settings(CACHES=LOCMEM)
class TelegramWatchTests(TestCase):
    def setUp(self):
        telegram_watch._tables_checked.update(ok=True)
        self.watcher = _user('Giám sát', UserRole.ADMIN, telegram_chat_id=6001)
        self.editor = _user('Người sửa', UserRole.ADMIN, telegram_chat_id=6002)
        self.leader = _user('Phụ trách', UserRole.TECHNICIAN, employee_code=f'L{uuid4().hex[:6]}')
        self.settings = TelegramSettings.objects.create(
            pk=1, is_active=True, bot_token='123:test', bot_username='b', app_base_url='https://baotri.example',
        )
        TelegramWatcher.objects.create(user=self.watcher, kinds=['construction', 'maintenance'],
                                       events=['created', 'updated', 'completed'])
        set_current_user(self.editor)
        self.addCleanup(set_current_user, None)

    def _work(self, **extra):
        start = timezone.make_aware(datetime(2026, 10, 21, 8, 0))
        return ConstructionWork.objects.create(
            name=f'HM {uuid4().hex[:4]}', building_name='Tòa A', leader=self.leader,
            start_date=start, end_date=start, status='pending', **extra,
        )

    def _dispatch(self, minutes=2):
        with patch(SEND) as send:
            telegram_watch._dispatch(timezone.now() + timedelta(minutes=minutes))
        return send

    def test_created_event_reaches_watcher_with_actor(self):
        work = self._work()
        self.assertEqual(TelegramWatchEvent.objects.filter(source_type='construction', source_id=work.id).count(), 1)
        send = self._dispatch()
        send.assert_called_once()
        self.assertEqual(send.call_args.args[1], 6001)
        text = send.call_args.args[2]
        self.assertIn('👤 Người sửa ·', text)
        self.assertIn('• 🆕 Tạo mới', text)
        self.assertIn('Tòa A', text)
        self.assertIn('https://baotri.example/assignments/construction?id=', text)
        self.assertEqual(TelegramMessageLog.objects.filter(kind=TelegramMessageLog.KIND_WATCH, status='sent').count(), 1)
        # Đã gửi thì không gửi lại.
        self._dispatch().assert_not_called()

    def test_updates_within_window_are_grouped_into_one_message(self):
        work = self._work()
        self._dispatch()
        other = _user('Phụ trách mới', UserRole.TECHNICIAN, employee_code=f'N{uuid4().hex[:6]}')
        work.status = 'in_progress'
        work.save()
        work.leader = other
        work.save(update_fields=['leader', 'updated_at'])
        work.description = 'Chỉ sửa mô tả'
        work.save(update_fields=['description', 'updated_at'])
        self.assertEqual(TelegramWatchEvent.objects.filter(dispatched_at__isnull=True).count(), 2)
        # Chưa đủ thời gian gom.
        with patch(SEND) as early:
            telegram_watch._dispatch(timezone.now())
        early.assert_not_called()
        send = self._dispatch()
        send.assert_called_once()
        text = send.call_args.args[2]
        self.assertIn('✏️ Trạng thái:', text)
        self.assertIn('Người phụ trách: Phụ trách → Phụ trách mới', text)
        self.assertEqual(text.count('✏️ Trạng thái:'), 1)
        self.assertNotIn('mô tả', text)

    def test_completed_event(self):
        work = self._work()
        self._dispatch()
        work.status = 'completed'
        work.save()
        self.assertEqual(TelegramWatchEvent.objects.filter(event='completed').count(), 1)
        text = self._dispatch().call_args.args[2]
        self.assertIn('👤 Người sửa ·', text)
        self.assertIn('• ✅ Hoàn thành', text)

    def test_event_filter_and_self_changes(self):
        TelegramWatcher.objects.filter(user=self.watcher).update(events=['completed'])
        self._work()
        self._dispatch().assert_not_called()
        # Người giám sát tự tạo thì không báo lại cho chính họ.
        TelegramWatcher.objects.filter(user=self.watcher).update(events=['created'])
        set_current_user(self.watcher)
        self._work()
        self._dispatch().assert_not_called()

    def test_watcher_needs_view_permission(self):
        limited = _user('Chỉ xem sự cố', f'tw_role_{uuid4().hex[:6]}', telegram_chat_id=6003,
                        permissions={'incidents': {'view': True}})
        self.assertEqual(allowed_kinds(limited), ['incident'])
        with self.assertRaises(ValueError):
            save_watchers([{'user_id': limited.id, 'kinds': ['construction'], 'events': ['created']}])
        tech = _user('Kỹ thuật', UserRole.TECHNICIAN, telegram_chat_id=6004, employee_code=f'T{uuid4().hex[:6]}')
        self.assertEqual(allowed_kinds(tech), [], 'Vai trò giới hạn không giám sát toàn bộ')
        # Bị thu quyền sau khi đã lưu: không gửi nữa.
        TelegramWatcher.objects.create(user=limited, kinds=['construction'], events=['created'])
        self._work()
        chats = [call.args[1] for call in self._dispatch().call_args_list]
        self.assertEqual(chats, [6001])

    def test_staff_profile_watcher_uses_linked_login_permissions(self):
        profile = _user('Hồ sơ QL', UserRole.TECHNICIAN, telegram_chat_id=6005, employee_code=f'P{uuid4().hex[:6]}')
        _user('Tài khoản QL', UserRole.ADMIN, staff_profile=profile)
        self.assertIn('construction', allowed_kinds(profile))

    def test_maintenance_execution_plan_is_ignored_and_staffing_recorded(self):
        from app.models import Building, Organization

        org = Organization.objects.create(name=f'Org {uuid4().hex[:6]}', code=f'O-{uuid4().hex[:6]}')
        building = Building.objects.create(organization=org, name='Tòa KH', code=f'KH-{uuid4().hex[:6]}',
                                           building_type='building')
        PersonnelTask.objects.create(work_type='maintenance', from_execution_plan=True, building=building,
                                     execution_date=timezone.now(), status='pending')
        self.assertFalse(TelegramWatchEvent.objects.filter(source_type='maintenance').exists())
        work = self._work()
        self._dispatch()
        record_staffing('construction', work.id, {}, {self.leader.id: {'2026-10-21': 'full'}}, self.editor.id)
        self.assertIn('Thêm vào lưới: Phụ trách', self._dispatch().call_args.args[2])

    def test_inactive_bot_drops_events_without_sending(self):
        TelegramSettings.objects.filter(pk=1).update(is_active=False)
        self._work()
        self._dispatch().assert_not_called()
        self.assertFalse(TelegramWatchEvent.objects.filter(dispatched_at__isnull=True).exists())

    def test_api_round_trip(self):
        client = APIClient()
        client.force_authenticate(self.editor)
        res = client.get('/api/system/telegram/watchers/')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['ready'])
        self.assertIn(self.watcher.id, [row['user_id'] for row in res.data['watchers']])
        res = client.put('/api/system/telegram/watchers/', {'watchers': [
            {'user_id': self.editor.id, 'kinds': ['incident', 'project'], 'events': ['completed'], 'is_active': True},
        ]}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(list(TelegramWatcher.objects.values_list('user_id', flat=True)), [self.editor.id])
        res = client.put('/api/system/telegram/watchers/', {'watchers': [
            {'user_id': self.leader.id, 'kinds': ['incident'], 'events': ['created']},
        ]}, format='json')
        self.assertEqual(res.status_code, 400)


class WatchFormatTests(TestCase):
    def test_status_chain_and_single_actor_shown_once(self):
        from types import SimpleNamespace

        row = TelegramSettings(pk=1, app_base_url='https://baotri.example')
        at = timezone.make_aware(datetime(2026, 11, 5, 8, 43))

        def event(kind, changes, minutes=0, actor='Lý Kim Huyền'):
            return SimpleNamespace(
                event=kind, changes=changes, actor_name=actor, label='Bạch Nguyễn — Motor 770N',
                created_at=at + timedelta(minutes=minutes),
            )

        events = [
            event('created', []),
            event('updated', [['Trạng thái', 'Chờ thực hiện', 'Đang làm']]),
            event('completed', [['Trạng thái', 'Đang làm', 'Hoàn thành']]),
            event('updated', [['Thêm vào lưới', '', 'Đỗ Kim Duẩn']], minutes=1),
        ]
        text = telegram_watch._format('repair', 1, events, row)
        self.assertIn('👤 Lý Kim Huyền · 08:43–08:44 05/11', text)
        self.assertIn('• ✏️ Trạng thái: Chờ thực hiện → Đang làm → Hoàn thành', text)
        self.assertIn('• ✅ Hoàn thành', text)
        self.assertIn('• ✏️ Thêm vào lưới: Đỗ Kim Duẩn', text)
        self.assertEqual(text.count('Lý Kim Huyền'), 1)

        mixed = telegram_watch._format('repair', 1, events + [event('updated', [['Trạng thái', 'Hoàn thành', 'Đã trả']], 2, 'An')], row)
        self.assertIn('• ✏️ Trạng thái: Hoàn thành → Đã trả · An', mixed)

    def test_status_values_are_vietnamese(self):
        """Ảnh 2026-11-12: «Trạng thái: completed → in_progress» (Bảo trì không có choices, Sự cố nhãn tiếng Anh)."""
        from types import SimpleNamespace

        from app.models import Building, Incident, Organization

        org = Organization.objects.create(name=f'Org {uuid4().hex[:6]}', code=f'O-{uuid4().hex[:6]}')
        building = Building.objects.create(organization=org, name='Coopmart', code=f'CM-{uuid4().hex[:6]}',
                                           building_type='building')
        task = PersonnelTask.objects.create(work_type='maintenance', building=building,
                                            execution_date=timezone.now(), status='completed')
        TelegramWatchEvent.objects.all().delete()
        task.status = 'in_progress'
        task.save()
        changes = TelegramWatchEvent.objects.get(source_type='maintenance').changes
        self.assertEqual(changes, [['Trạng thái', 'Hoàn thành', 'Đang làm']])

        from app.signals_telegram_watch import _fmt
        self.assertEqual([_fmt(Incident(), 'status', code) for code in ('open', 'pending', 'in_progress', 'resolved')],
                         ['Ghi nhận', 'Chờ thực hiện', 'Đang làm', 'Hoàn thành'])

        # Sự kiện đã ghi bằng mã thô trước khi sửa → dịch lúc gửi tin
        row = TelegramSettings(pk=1, app_base_url='https://baotri.example')
        old = SimpleNamespace(event='updated', changes=[['Trạng thái', 'completed', 'pending'],
                                                         ['Trạng thái', 'pending', 'in_progress']],
                              actor_name='Hiếu', label='Coopmart — Camera — Đợt 2', created_at=timezone.now())
        text = telegram_watch._format('maintenance', task.id, [old], row)
        self.assertIn('Trạng thái: Hoàn thành → Chờ thực hiện → Đang làm', text)
        self.assertNotRegex(text, r'completed|pending|in_progress')
