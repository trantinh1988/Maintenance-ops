"""Người phụ trách gửi ảnh qua Telegram vào Bảng công việc: phiên 10 phút, hôm nay, giai đoạn Đang làm."""
import io
import shutil
import tempfile
from datetime import datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image

from app.constants import UserRole
from app.models import ConstructionWork, ConstructionWorkDailyStaffing, Project, ProjectTask, StaffTask, TelegramSettings, User, WorkDailyNote, WorkPhoto
from app.services.staff_task_service import sync_source
from app.services.telegram_actions import NOT_YOURS, handle_update

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'tg-photos'}}
LEAD_CHAT, OTHER_CHAT = 9101, 9102


def _jpeg(color=(20, 90, 160)):
    buffer = io.BytesIO()
    Image.new('RGB', (32, 24), color).save(buffer, format='JPEG')
    return buffer.getvalue()


class TelegramPhotoTests(TestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media, ignore_errors=True)
        override = override_settings(CACHES=LOCMEM, MEDIA_ROOT=self.media)
        override.enable()
        self.addCleanup(override.disable)
        cache.clear()
        suffix = uuid4().hex[:8]
        self.leader = User.objects.create_user(
            username=f'tgp_l_{suffix}', email=f'l{suffix}@t.com', password='x', full_name='Phụ trách',
            role=UserRole.TECHNICIAN, employee_code=f'L{suffix}', telegram_chat_id=LEAD_CHAT,
        )
        self.other = User.objects.create_user(
            username=f'tgp_o_{suffix}', email=f'o{suffix}@t.com', password='x', full_name='Người khác',
            role=UserRole.TECHNICIAN, employee_code=f'O{suffix}', telegram_chat_id=OTHER_CHAT,
        )
        now = timezone.now()
        self.work = ConstructionWork.objects.create(
            name=f'HM {suffix}', building_name='Tòa A', leader=self.leader,
            start_date=now - timedelta(days=1), end_date=now + timedelta(days=1), status='in_progress',
        )
        sync_source('construction', self.work.id)
        self.task = StaffTask.objects.get(source_type='construction', source_id=self.work.id)
        self.row = TelegramSettings.objects.create(pk=1, is_active=True, bot_token='123:test', bot_username='b')
        self.update_id = 7000
        self.sent = []

        def fake_api(token, method, payload=None, timeout=20):
            self.sent.append((method, payload or {}))
            if method == 'getFile':
                return {'ok': True, 'result': {'file_path': 'photos/file_1.jpg'}}
            if method == 'sendMessage':
                return {'ok': True, 'result': {'message_id': 900 + len(self.sent)}}
            return {'ok': True, 'result': {}}

        api = patch('app.services.telegram_service.telegram_api', side_effect=fake_api)
        api.start()
        self.addCleanup(api.stop)
        self.images = iter([_jpeg((i * 30 % 255, 80, 120)) for i in range(1, 20)])
        download = patch('app.services.telegram_photos.download_file', side_effect=lambda *a: next(self.images))
        download.start()
        self.addCleanup(download.stop)

    def _update(self, body):
        self.update_id += 1
        return handle_update(self.row, {'update_id': self.update_id, **body})

    def _press(self, data, chat_id=LEAD_CHAT):
        self._update({'callback_query': {
            'id': f'cb{self.update_id}', 'from': {'id': chat_id}, 'data': data,
            'message': {'message_id': 55, 'chat': {'id': chat_id, 'type': 'private'}},
        }})
        answers = [payload for method, payload in self.sent if method == 'answerCallbackQuery']
        return answers[-1]['text'] if answers else ''

    def _photo(self, chat_id=LEAD_CHAT, caption='', document=None):
        message = {'message_id': 1, 'chat': {'id': chat_id, 'type': 'private'}, 'from': {'id': chat_id}}
        if document is not None:
            message['document'] = document
        else:
            message['photo'] = [{'file_id': 'small', 'file_size': 100}, {'file_id': 'big', 'file_size': 2000}]
        if caption:
            message['caption'] = caption
        return self._update({'message': message})

    def _texts(self, method='sendMessage'):
        return [payload.get('text', '') for name, payload in self.sent if name == method]

    def test_keyboard_has_photo_button_for_lead(self):
        from app.services.telegram_actions import keyboard_for_items
        markup = keyboard_for_items(self.leader, [{'kind': 'construction', 'source_id': self.work.id, 'role': 'lead'}])
        self.assertIn(f'st:p:{self.task.id}:1', [b['callback_data'] for row in markup['inline_keyboard'] for b in row])

    def test_lead_uploads_photos_into_board_today_during(self):
        self.assertEqual(self._press(f'st:p:{self.task.id}:1'), 'Gửi ảnh vào chat')
        self.assertIn('📷 Bạn hãy gởi ảnh vào khung chat (thời gian gởi ảnh có thời hạn trong 10 phút)', self._texts())
        self.assertTrue(self._photo(caption='Đi dây tầng 2'))
        self.assertTrue(self._photo())
        photos = WorkPhoto.objects.filter(source_type='construction', source_id=self.work.id).order_by('id')
        self.assertEqual(photos.count(), 2)
        first = photos.first()
        self.assertEqual((first.phase, first.work_date, first.uploaded_by_id), ('during', timezone.localdate(), self.leader.id))
        self.assertEqual(first.caption, 'Đi dây tầng 2')
        self.assertEqual(first.staff_task_id, self.task.id)
        # Một tin trạng thái được sửa, không trả lời từng ảnh.
        self.assertIn('Đã lưu 2 ảnh', self._texts('editMessageText')[-1])
        # Dọn khi việc xong: tin phiên + ảnh đã lưu được ghi lại (telegram_cleanup).
        from app.models import TelegramSentMessage
        tracked = TelegramSentMessage.objects.filter(source_type='construction', source_id=self.work.id)
        self.assertEqual(
            sorted(tracked.values_list('purpose', flat=True)),
            ['session', 'user_photo'],  # cả hai ảnh mang message_id 1 → một dòng
        )

    def test_unsaved_photo_is_never_tracked(self):
        self.assertFalse(self._photo())
        from app.models import TelegramSentMessage
        self.assertFalse(TelegramSentMessage.objects.filter(purpose='user_photo').exists())

    def test_after_completion_camera_stays_120_minutes_with_complete_phase(self):
        from app.services.staff_task_service import set_task_status
        from app.services.telegram_actions import keyboard_for_items, _render

        set_task_status(self.task, StaffTask.STATUS_DONE, actor=self.leader)
        self.task.refresh_from_db()
        callbacks = lambda: [b['callback_data'] for row in _render(self.leader, [('st', self.task.id, 1)])['inline_keyboard'] for b in row]  # noqa: E731
        self.assertEqual(callbacks(), [f'st:i:{self.task.id}:1', f'st:p:{self.task.id}:1'])
        self.assertEqual(self._press(f'st:p:{self.task.id}:1'), 'Gửi ảnh vào chat')
        self.assertTrue(self._photo(caption='Bàn giao'))
        photo = WorkPhoto.objects.get(source_type='construction', source_id=self.work.id)
        self.assertEqual(photo.phase, 'complete')
        self.assertEqual(photo.staff_task_id, self.task.id)
        self.assertIn('· Hoàn thành', self._texts('editMessageText')[-1])

        StaffTask.objects.filter(pk=self.task.pk).update(completed_at=timezone.now() - timedelta(minutes=121))
        self.assertEqual(callbacks(), [f'st:i:{self.task.id}:1'])
        self.assertIn('Đã quá 120 phút', self._press(f'st:p:{self.task.id}:1'))

    def test_one_bot_message_per_session_edited_in_place(self):
        self._press(f'st:p:{self.task.id}:1')
        prompts = [p for m, p in self.sent if m == 'sendMessage']
        self.assertEqual(len(prompts), 1)
        self.assertEqual(prompts[0]['reply_parameters']['message_id'], 55, 'Trả lời vào tin việc')
        for _ in range(3):
            self._photo()
        self.assertEqual(len([m for m, _ in self.sent if m == 'sendMessage']), 1, 'Không gửi thêm tin trạng thái')
        edits = [p for m, p in self.sent if m == 'editMessageText']
        prompt_id = 900 + [m for m, _ in self.sent].index('sendMessage') + 1
        self.assertTrue(all(edit['message_id'] == prompt_id for edit in edits))
        self.assertIn('Đã lưu 3 ảnh · gửi tiếp hoặc bấm Xong', edits[-1]['text'])
        # Bấm 📷 lại cùng việc: không sinh tin mới.
        self.assertEqual(self._press(f'st:p:{self.task.id}:1'), 'Đang nhận ảnh, cứ gửi tiếp vào khung chat.')
        self.assertEqual(len([m for m, _ in self.sent if m == 'sendMessage']), 1)
        # Xong: chốt tin, gỡ nút.
        self._press('ph:x:0:0')
        final = [p for m, p in self.sent if m == 'editMessageText'][-1]
        self.assertEqual(final['reply_markup'], {'inline_keyboard': []})
        self.assertTrue(final['text'].startswith('📷 Đã lưu 3 ảnh (Đang làm) vào Bảng công việc'))

    def test_new_task_closes_previous_session_message(self):
        now = timezone.now()
        other = ConstructionWork.objects.create(
            name=f'HM2 {uuid4().hex[:4]}', building_name='Tòa B', leader=self.leader,
            start_date=now - timedelta(days=1), end_date=now + timedelta(days=1), status='in_progress',
        )
        sync_source('construction', other.id)
        other_task = StaffTask.objects.get(source_type='construction', source_id=other.id)
        self._press(f'st:p:{self.task.id}:1')
        self._press(f'st:p:{other_task.id}:2')
        closed = [p for m, p in self.sent if m == 'editMessageText'][-1]
        self.assertEqual(closed['text'], '📷 Đã đóng, không có ảnh nào — Hạng mục nhỏ — Tòa A')
        self.assertEqual(closed['reply_markup'], {'inline_keyboard': []})
        self._photo()
        self.assertTrue(WorkPhoto.objects.filter(source_id=other.id).exists())

    def test_expired_session_is_closed_by_sweep(self):
        from app.services.telegram_photos import _key, close_expired

        self._press(f'st:p:{self.task.id}:1')
        self._photo()
        session = cache.get(_key(LEAD_CHAT))
        session['expires_at'] = timezone.now().timestamp() - 1
        cache.set(_key(LEAD_CHAT), session, 600)
        index = cache.get('tg:photo:open')
        index[str(LEAD_CHAT)] = session['expires_at']
        cache.set('tg:photo:open', index, 600)
        self.assertEqual(close_expired(), 1)
        final = [p for m, p in self.sent if m == 'editMessageText'][-1]
        self.assertIn('Đã lưu 1 ảnh (Đang làm)', final['text'])
        self.assertEqual(final['reply_markup'], {'inline_keyboard': []})
        self.assertFalse(self._photo(), 'Hết phiên thì không nhận ảnh')

    def test_error_shown_in_same_message(self):
        self._press(f'st:p:{self.task.id}:1')
        self._photo(document={'file_id': 'pdf', 'mime_type': 'application/pdf', 'file_size': 10})
        self.assertIn('⚠️ Chỉ nhận ảnh JPEG, PNG hoặc WEBP.', self._texts('editMessageText')[-1])
        self.assertEqual(len([m for m, _ in self.sent if m == 'sendMessage']), 1)

    def _schedule(self, *days):
        ConstructionWorkDailyStaffing.objects.filter(construction_work=self.work).delete()
        for day in days:
            ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=self.leader,
                                                         work_date=day, shift='full')

    def _buttons(self):
        from app.services.telegram_actions import _render
        self.task.refresh_from_db()
        return [[b['callback_data'] for b in row] for row in _render(self.leader, [('st', self.task.id, 1)])['inline_keyboard']]

    def test_two_tier_layout_and_mark_today(self):
        today = timezone.localdate()
        self._schedule(today, today + timedelta(days=1))
        StaffTask.objects.filter(pk=self.task.pk).update(status=StaffTask.STATUS_ASSIGNED)
        tid = self.task.id
        self.assertEqual(self._buttons(), [[f'st:s:{tid}:1'], [f'st:g:{tid}:1', f'st:p:{tid}:1']])
        self.assertIn('Bấm «Đang làm» trước', self._press(f'st:w:{tid}:1'))
        self._press(f'st:s:{tid}:1')
        self.assertEqual(self._buttons(), [[f'st:w:{tid}:1'], [f'st:d:{tid}:1', f'st:g:{tid}:1', f'st:p:{tid}:1']])
        self.assertIn('Đã xác nhận đã làm hôm nay', self._press(f'st:w:{tid}:1'))
        note = WorkDailyNote.objects.get(source_type='construction', source_id=self.work.id, work_date=today)
        self.assertIsNotNone(note.done_at, 'Đồng bộ «Đã làm ngày này» trên Bảng công việc')
        self.assertEqual(self._buttons()[0], [f'st:i:{tid}:1'])
        self.assertIn('đã xác nhận', self._press(f'st:w:{tid}:1'))
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, StaffTask.STATUS_IN_PROGRESS, 'Ngày chưa phải cuối: không đóng phiếu')

    def test_last_day_needs_complete_button(self):
        self._schedule(timezone.localdate())
        StaffTask.objects.filter(pk=self.task.pk).update(status=StaffTask.STATUS_IN_PROGRESS)
        tid = self.task.id
        self.assertEqual(self._buttons(), [[f'st:d:{tid}:1'], [f'st:g:{tid}:1', f'st:p:{tid}:1']])
        self.assertIn('ngày làm cuối', self._press(f'st:w:{tid}:1'))
        self.assertFalse(WorkDailyNote.objects.filter(source_id=self.work.id, done_at__isnull=False).exists())

    def _text(self, text, chat_id=LEAD_CHAT):
        return self._update({'message': {'message_id': 2, 'chat': {'id': chat_id, 'type': 'private'},
                                         'from': {'id': chat_id}, 'text': text}})

    def test_note_appends_lines_to_today_note(self):
        today = timezone.localdate()
        WorkDailyNote.objects.create(source_type='construction', source_id=self.work.id, work_date=today, body='Ghi trên web')
        self.assertEqual(self._press(f'st:g:{self.task.id}:1'), 'Gửi ghi chú vào chat')
        self.assertIn('📝 Hôm nay bạn còn vướng gì? Hãy gởi thông tin vào khung chat', self._texts())
        self.assertTrue(self._text('Thiếu 2 phốt'))
        self.assertTrue(self._text('Đã có phốt, làm tiếp'))
        body = WorkDailyNote.objects.get(source_type='construction', source_id=self.work.id, work_date=today).body
        lines = body.splitlines()
        self.assertEqual(lines[0], 'Ghi trên web')
        self.assertTrue(lines[1].endswith(' Thiếu 2 phốt') and lines[1][2] == ':')
        self.assertTrue(lines[2].endswith(' Đã có phốt, làm tiếp'))
        self.assertIn('Đã lưu 2 ghi chú', self._texts('editMessageText')[-1])
        self.assertEqual(len([m for m, _ in self.sent if m == 'sendMessage']), 1, 'Một tin của bot cho cả phiên')
        # Đang ghi chú thì ảnh không lưu; Xong chốt tin.
        self.assertFalse(self._photo())
        self.assertFalse(WorkPhoto.objects.exists())
        self._press('ph:x:0:0')
        self.assertTrue(self._texts('editMessageText')[-1].startswith('📝 Đã lưu 2 ghi chú ngày'))
        self.assertFalse(self._text('Sau khi đóng'))
        self.assertNotIn('Sau khi đóng', WorkDailyNote.objects.get(source_id=self.work.id, work_date=today).body)

    def test_text_without_note_session_is_ignored(self):
        self.assertFalse(self._text('Xin chào bot'))
        self.assertFalse(WorkDailyNote.objects.exists())
        self._press(f'st:p:{self.task.id}:1')
        self.assertFalse(self._text('chữ trong phiên ảnh'))
        self.assertFalse(WorkDailyNote.objects.exists())
        self.assertEqual(self._press(f'st:g:{self.task.id}:1', chat_id=OTHER_CHAT), NOT_YOURS)

    def test_photo_without_session_is_not_saved_and_notice_once(self):
        self.assertFalse(self._photo())
        self.assertFalse(self._photo())
        self.assertFalse(WorkPhoto.objects.exists())
        self.assertEqual(sum('Bấm 📷 Ảnh' in text for text in self._texts()), 1)

    def test_other_staff_cannot_open_session_for_task(self):
        self.assertEqual(self._press(f'st:p:{self.task.id}:1', chat_id=OTHER_CHAT), NOT_YOURS)
        self.assertFalse(self._photo(chat_id=OTHER_CHAT))
        # Phiên của người phụ trách không cho người khác dùng.
        self._press(f'st:p:{self.task.id}:1')
        self.assertFalse(self._photo(chat_id=OTHER_CHAT))
        self.assertFalse(WorkPhoto.objects.exists())

    def test_task_not_covering_today_is_rejected(self):
        past = timezone.make_aware(datetime(2026, 1, 5, 8, 0))
        ConstructionWork.objects.filter(pk=self.work.pk).update(start_date=past, end_date=past)
        self.assertIn('Hôm nay không nằm trong khoảng ngày', self._press(f'st:p:{self.task.id}:1'))
        self.assertFalse(self._photo())

    def test_non_image_document_and_done_button(self):
        self._press(f'st:p:{self.task.id}:1')
        self.assertFalse(self._photo(document={'file_id': 'pdf', 'mime_type': 'application/pdf', 'file_size': 10}))
        self.assertTrue(self._photo(document={'file_id': 'png', 'mime_type': 'image/png', 'file_size': 10}))
        self.assertIn('Đã lưu 1 ảnh', self._press('ph:x:0:0'))
        self.assertFalse(self._photo())
        self.assertEqual(WorkPhoto.objects.count(), 1)

    def test_project_manager_uploads_to_project_with_task_name(self):
        pm = User.objects.create_user(
            username=f'tgp_pm_{uuid4().hex[:6]}', email=f'pm{uuid4().hex[:6]}@t.com', password='x',
            full_name='QL dự án', role=UserRole.PROJECT_MANAGER, telegram_chat_id=9103,
        )
        today = timezone.localdate()
        project = Project.objects.create(code=f'P{uuid4().hex[:5]}', name='Lắp camera', status='in_progress',
                                         project_manager=pm, start_date=today - timedelta(days=2),
                                         planned_end_date=today + timedelta(days=5))
        ptask = ProjectTask.objects.create(project=project, name='Kéo dây')
        self.assertEqual(self._press(f'pt:p:{ptask.id}:1', chat_id=9103), 'Gửi ảnh vào chat')
        self.assertTrue(self._photo(chat_id=9103, caption='tầng 1'))
        photo = WorkPhoto.objects.get(source_type='project', source_id=project.id)
        self.assertEqual(photo.caption, 'Kéo dây: tầng 1')
        self.assertEqual(self._press(f'pt:p:{ptask.id}:1', chat_id=OTHER_CHAT),
                         'Chỉ người phụ trách việc đang mở mới gửi ảnh được.')
        # Công việc vừa chốt 100%: vẫn gửi ảnh, giai đoạn Hoàn thành; quá 120 phút thì thôi.
        ptask.progress_percent = 100
        ptask.status = 'completed'
        ptask.save()
        self.assertEqual(self._press(f'pt:p:{ptask.id}:1', chat_id=9103), 'Gửi ảnh vào chat')
        self.assertTrue(self._photo(chat_id=9103))
        self.assertEqual(WorkPhoto.objects.filter(source_type='project', phase='complete').count(), 1)
        ProjectTask.objects.filter(pk=ptask.pk).update(updated_at=timezone.now() - timedelta(minutes=130))
        self.assertIn('Đã quá 120 phút', self._press(f'pt:p:{ptask.id}:1', chat_id=9103))
