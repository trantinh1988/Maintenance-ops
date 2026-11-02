"""Phiên OT qua Telegram: nút ⏱ OT, chọn người, ảnh bắt đầu / kết thúc, Có người về, xác nhận, nhắc."""
import io
import random
import shutil
import tempfile
from datetime import date, datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image

from app.constants import UserRole
from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    OvertimeSession,
    OvertimeSessionMember,
    StaffTask,
    TelegramSettings,
    User,
    WorkPhoto,
)
from app.services import telegram_overtime
from app.services.telegram_actions import _render, handle_update
from app.tests.test_overtime_sessions import enable_ot

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-overtime'}}
LEAD_CHAT, WORKER_CHAT, OTHER_CHAT = 9201, 9202, 9203
DAY = date(2026, 10, 29)  # Thứ Năm


def _at(hh, mm=0, day=DAY):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hh, mm), timezone.get_current_timezone())


def _jpeg(seed):
    rnd = random.Random(seed)
    image = Image.new('RGB', (320, 240), (128, 128, 128))
    for _ in range(30):
        x, y = rnd.randrange(320), rnd.randrange(240)
        image.paste(tuple(rnd.randrange(256) for _ in range(3)), (x, y, x + rnd.randrange(20, 120), y + rnd.randrange(20, 120)))
    buffer = io.BytesIO()
    image.save(buffer, format='JPEG')
    return buffer.getvalue()


class TelegramOvertimeTests(TestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media, ignore_errors=True)
        override = override_settings(CACHES=LOCMEM, MEDIA_ROOT=self.media)
        override.enable()
        self.addCleanup(override.disable)
        enable_ot(self)
        cache.clear()

        self.now = _at(18)
        clock = patch('django.utils.timezone.now', side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)

        suffix = uuid4().hex[:8]

        def person(name, chat=None):
            key = uuid4().hex[:6]
            return User.objects.create_user(
                username=f'tgot_{key}_{suffix}', email=f'{key}{suffix}@t.com', password='x', full_name=name,
                role=UserRole.TECHNICIAN, employee_code=f'E{key}', department='Kỹ thuật', telegram_chat_id=chat,
            )

        self.lead = person('Trưởng nhóm', LEAD_CHAT)
        self.worker = person('Thợ A', WORKER_CHAT)
        self.worker2 = person('Thợ B')
        self.other = person('Người ngoài', OTHER_CHAT)
        self.work = ConstructionWork.objects.create(
            name=f'HM {suffix}', building_name='Tòa A', leader=self.lead,
            start_date=DAY, end_date=DAY + timedelta(days=3), status='in_progress',
        )
        for member in (self.lead, self.worker, self.worker2):
            ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=member, work_date=DAY)
        self.task = StaffTask.objects.create(
            source_type=StaffTask.SOURCE_CONSTRUCTION, source_id=self.work.id, assignee=self.lead,
            role=StaffTask.ROLE_LEAD, status=StaffTask.STATUS_IN_PROGRESS, title='HM', site_name='Tòa A',
            start_at=_at(8), due_at=_at(17, day=DAY + timedelta(days=3)),
        )
        self.row = TelegramSettings.objects.create(pk=1, is_active=True, bot_token='123:test', bot_username='b')
        self.update_id = 8000
        self.sent = []

        def fake_api(token, method, payload=None, timeout=20):
            self.sent.append((method, payload or {}))
            if method == 'getFile':
                return {'ok': True, 'result': {'file_path': 'photos/file.jpg'}}
            if method == 'sendMessage':
                return {'ok': True, 'result': {'message_id': 700 + len(self.sent)}}
            return {'ok': True, 'result': {}}

        api = patch('app.services.telegram_service.telegram_api', side_effect=fake_api)
        api.start()
        self.addCleanup(api.stop)
        self.images = iter([_jpeg(seed) for seed in range(1, 30)])
        download = patch('app.services.telegram_photos.download_file', side_effect=lambda *a: next(self.images))
        download.start()
        self.addCleanup(download.stop)

    # ------------------------------------------------------------ helpers

    def _update(self, body):
        self.update_id += 1
        return handle_update(self.row, {'update_id': self.update_id, **body})

    def _press(self, data, chat_id=LEAD_CHAT, message_id=55):
        self._update({'callback_query': {
            'id': f'cb{self.update_id}', 'from': {'id': chat_id}, 'data': data,
            'message': {'message_id': message_id, 'chat': {'id': chat_id, 'type': 'private'}},
        }})

    def _photo(self, chat_id=LEAD_CHAT):
        return self._update({'message': {
            'message_id': 60 + self.update_id, 'chat': {'id': chat_id, 'type': 'private'}, 'from': {'id': chat_id},
            'photo': [{'file_id': 'f1', 'file_size': 2000}],
        }})

    def _answers(self):
        return [payload.get('text', '') for method, payload in self.sent if method == 'answerCallbackQuery']

    def _sent_to(self, chat_id):
        return [payload for method, payload in self.sent if method == 'sendMessage' and payload.get('chat_id') == chat_id]

    def _buttons(self, payload):
        return [b['callback_data'] for row in (payload.get('reply_markup') or {}).get('inline_keyboard', []) for b in row]

    def _picker_id(self):
        """message_id của tin chọn người gần nhất (fake_api trả 700 + số thứ tự lời gọi)."""
        return 700 + max(
            index for index, (method, payload) in enumerate(self.sent, 1)
            if method == 'sendMessage' and 'Chọn người' in payload.get('text', '')
        )

    # ------------------------------------------------------------ tests

    def test_button_hidden_when_feature_off(self):
        enable_ot(self, enabled=False)
        rows = _render(self.lead, [('st', self.task.id, 1)])['inline_keyboard']
        self.assertFalse(any(b['callback_data'].startswith('ot:') for row in rows for b in row))
        self._press(f'ot:o:{self.task.id}:1')
        self.assertIn(telegram_overtime.DISABLED, self._answers())

    def test_ot_button_only_with_a_ticket(self):
        """Đặc tả 8.1: không có phiếu và ngoài khung B2 → thẻ việc không có nút OT; có phiếu → «Bắt đầu – gửi ảnh»."""
        rows = _render(self.lead, [('st', self.task.id, 1)])['inline_keyboard']
        self.assertFalse(any(b['callback_data'].startswith('ot:') for row in rows for b in row))
        from app.services import overtime_sessions as ot
        ot.create_ticket(self.lead, source_type='construction', source_id=self.work.id, lead=self.lead,
                         member_ids=[self.lead.id], ot_source='B3', work_date=DAY, planned_start=_at(18, 30))
        rows = _render(self.lead, [('st', self.task.id, 1)])['inline_keyboard']
        buttons = {b['callback_data']: b['text'] for row in rows for b in row}
        self.assertEqual(buttons.get(f'ot:o:{self.task.id}:1'), '📍 Bắt đầu – gửi ảnh')

    def test_cannot_start_during_business_hours(self):
        self.now = _at(15)
        self._press(f'ot:o:{self.task.id}:1')
        self.assertTrue(any('giờ hành chính' in text for text in self._answers()))
        self.assertFalse(OvertimeSession.objects.exists())

    def test_other_person_cannot_open_picker(self):
        self._press(f'ot:o:{self.task.id}:1', chat_id=OTHER_CHAT)
        self.assertIn('Bạn không được giao việc này.', self._answers())

    def test_full_flow_pick_start_leave_end_confirm(self):
        self._press(f'ot:o:{self.task.id}:1')
        picker = self._sent_to(LEAD_CHAT)[-1]
        self.assertIn('Chọn người', picker['text'])
        self.assertIn(f'ot:t:{self.worker2.id}:0', self._buttons(picker))
        picker_id = self._picker_id()

        self._press(f'ot:t:{self.worker2.id}:0', message_id=picker_id)  # bỏ chọn Thợ B
        self._press('ot:a:0:0', message_id=picker_id)
        self.now = _at(18, 5)
        self.assertTrue(self._photo())

        session = OvertimeSession.objects.get()
        self.assertEqual(session.started_at, _at(18, 5))
        self.assertEqual(session.start_photo.phase, WorkPhoto.PHASE_OT_START)
        self.assertEqual(set(session.members.values_list('user_id', flat=True)), {self.lead.id, self.worker.id})
        edits = [p for m, p in self.sent if m == 'editMessageText' and p.get('message_id') == picker_id]
        self.assertIn('OT đang chạy', edits[-1]['text'])

        # Bàn phím tin việc đổi sang «Xong việc – gửi ảnh» khi có phiên mở.
        rows = _render(self.lead, [('st', self.task.id, 1)])['inline_keyboard']
        self.assertIn(f'ot:E:{session.id}:1', [b['callback_data'] for row in rows for b in row])

        worker_row = session.members.get(user=self.worker)
        self.now = _at(19, 30)
        self._press(f'ot:l:{session.id}:0', message_id=picker_id)
        self._press(f'ot:m:{worker_row.id}:0', message_id=picker_id)
        worker_row.refresh_from_db()
        self.assertEqual(worker_row.left_at, _at(19, 30))

        self.now = _at(21)
        self._press(f'ot:e:{session.id}:0', message_id=picker_id)
        self.assertTrue(self._photo())
        session.refresh_from_db()
        self.assertEqual(session.status, OvertimeSession.STATUS_CLOSED)
        self.assertEqual(session.ended_at, _at(21))
        self.assertEqual(session.end_photo.phase, WorkPhoto.PHASE_OT_END)

        lead_row = session.members.get(user=self.lead)
        self.assertEqual(lead_row.ot_weekday_minutes, 165)  # 175 phút làm tròn xuống 15 phút (Cài đặt OT)
        confirm = self._sent_to(WORKER_CHAT)[-1]
        self.assertIn('Ghi nhận:', confirm['text'])
        self.assertIn(f'ot:y:{worker_row.id}:0', self._buttons(confirm))
        self.assertTrue(any(f'ot:y:{lead_row.id}:0' in self._buttons(p) for p in self._sent_to(LEAD_CHAT)))

        self._press(f'ot:y:{worker_row.id}:0', chat_id=WORKER_CHAT)
        worker_row.refresh_from_db()
        self.assertEqual(worker_row.confirm_status, OvertimeSessionMember.CONFIRM_AGREED)
        self._press(f'ot:n:{lead_row.id}:0', chat_id=WORKER_CHAT)  # không phải của mình
        lead_row.refresh_from_db()
        self.assertEqual(lead_row.confirm_status, OvertimeSessionMember.CONFIRM_PENDING)

    def test_end_photo_wait_expires_after_10_minutes(self):
        self._press(f'ot:o:{self.task.id}:1')
        self._press('ot:a:0:0', message_id=self._picker_id())
        self._photo()
        session = OvertimeSession.objects.get()
        self.now = _at(20)
        self._press(f'ot:e:{session.id}:0', message_id=77)
        self.now = _at(20, 11)
        self._photo()
        session.refresh_from_db()
        self.assertEqual(session.status, OvertimeSession.STATUS_OPEN)

    def test_stale_picker_buttons_do_nothing(self):
        self._press(f'ot:o:{self.task.id}:1')
        self._press('ot:a:0:0', message_id=12345)
        self.assertIn(telegram_overtime.STALE, self._answers())

    def test_photo_without_ot_wait_goes_to_normal_photo_flow(self):
        self._photo()
        self.assertFalse(OvertimeSession.objects.exists())
        self.assertFalse(WorkPhoto.objects.exists())

    def test_no_mass_prompt_after_business_hours(self):
        """Tiêu chí 1: 17:00 ngày thường không có việc thỏa B2, không có ô OT → không có tin nhắc OT nào."""
        for moment in (_at(17, 0), _at(17, 10), _at(17, 45)):
            result = telegram_overtime.run_due_and_notify(moment)
            self.assertNotIn('prompted', result)
        self.assertEqual(self._sent_to(LEAD_CHAT), [])
        self.assertEqual(self._sent_to(WORKER_CHAT), [])

    def test_idle_session_reminder_then_auto_close_notice(self):
        self._press(f'ot:o:{self.task.id}:1')
        self._press('ot:a:0:0', message_id=self._picker_id())
        self._photo()
        session = OvertimeSession.objects.get()
        self.now = _at(21, 1)
        self.assertEqual(telegram_overtime.run_due_and_notify(self.now)['reminded'], 1)
        self.assertTrue(any(p['text'].startswith('⏰') for p in self._sent_to(LEAD_CHAT)))
        self.assertEqual(telegram_overtime.run_due_and_notify(_at(21, 30))['reminded'], 0)

        self.now = _at(6, 0, day=DAY + timedelta(days=1))
        result = telegram_overtime.run_due_and_notify(self.now)
        self.assertEqual(result['auto_closed'], 1)
        session.refresh_from_db()
        self.assertEqual(session.status, OvertimeSession.STATUS_AUTO_CLOSED)
        self.assertTrue(any('chưa có ảnh Xong việc' in p['text'] for p in self._sent_to(LEAD_CHAT)))
        # Thiếu ảnh Xong việc: không tính giờ nên không hỏi xác nhận.
        self.assertFalse(any('Ghi nhận:' in p['text'] for p in self._sent_to(WORKER_CHAT)))
