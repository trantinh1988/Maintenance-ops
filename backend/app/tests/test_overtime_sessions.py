"""Phiên làm ngoài giờ: dữ liệu nền (bảng phiên, thành viên, nhật ký chỉ thêm) và ảnh OT in dấu giờ."""
import io
import random
import shutil
import tempfile
from datetime import date, datetime, timedelta
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image

from app.models import (
    OvertimeSession,
    OvertimeSessionEvent,
    OvertimeSessionMember,
    User,
    WorkPhoto,
)
from app.models import OvertimeSettings
from app.services import overtime_photo
from app.services.overtime_settings import clear_cache
from app.services.staff_task_service import PHASES, StaffTaskError


def enable_ot(test, **fields):
    """Bật Cài đặt OT cho test (cache tiến trình xóa lại sau test để không lọt sang test khác)."""
    OvertimeSettings.objects.update_or_create(pk=1, defaults={'enabled': True, **fields})
    clear_cache()
    test.addCleanup(clear_cache)


def _scene(seed=1, size=(640, 480)):
    """Ảnh có chi tiết (khối màu ngẫu nhiên) để mã băm có nghĩa."""
    rnd = random.Random(seed)
    image = Image.new('RGB', size, (128, 128, 128))
    for _ in range(40):
        x, y = rnd.randrange(size[0]), rnd.randrange(size[1])
        w, h = rnd.randrange(20, 200), rnd.randrange(20, 200)
        color = tuple(rnd.randrange(256) for _ in range(3))
        image.paste(color, (x, y, min(size[0], x + w), min(size[1], y + h)))
    return image


def _upload(image, name='ot.jpg', quality=90):
    buffer = io.BytesIO()
    image.save(buffer, format='JPEG', quality=quality)
    return SimpleUploadedFile(name, buffer.getvalue(), content_type='image/jpeg')


class OvertimeSessionModelTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.lead = User.objects.create_user(
            username=f'ot_lead_{suffix}',
            email=f'ot_lead_{suffix}@test.com',
            password='test',
            full_name='Người phụ trách',
            role='technician',
        )
        self.worker = User.objects.create_user(
            username=f'ot_worker_{suffix}',
            email=f'ot_worker_{suffix}@test.com',
            password='test',
            full_name='Người thực hiện',
            role='technician',
        )
        tz = timezone.get_current_timezone()
        self.start = timezone.make_aware(datetime(2026, 10, 29, 20, 0), tz)
        self.session = OvertimeSession.objects.create(
            source_type='incident',
            source_id=1,
            lead=self.lead,
            work_date=date(2026, 10, 29),
            started_at=self.start,
        )

    def test_session_can_end_next_day(self):
        self.session.ended_at = self.start + timedelta(hours=6)
        self.session.status = OvertimeSession.STATUS_CLOSED
        self.session.save()
        self.session.refresh_from_db()
        self.assertEqual(timezone.localtime(self.session.ended_at).date(), date(2026, 10, 30))
        self.assertEqual(self.session.work_date, date(2026, 10, 29))

    def test_member_unique_per_session_and_ot_total(self):
        member = OvertimeSessionMember.objects.create(
            session=self.session,
            user=self.worker,
            started_at=self.start,
            ot_weekday_minutes=120,
            ot_holiday_minutes=30,
        )
        self.assertEqual(member.ot_minutes, 150)
        self.assertEqual(member.review_status, OvertimeSessionMember.REVIEW_PENDING)
        self.assertEqual(member.confirm_status, OvertimeSessionMember.CONFIRM_PENDING)
        with self.assertRaises(IntegrityError), transaction.atomic():
            OvertimeSessionMember.objects.create(session=self.session, user=self.worker, started_at=self.start)

    def test_event_is_append_only(self):
        event = OvertimeSessionEvent.objects.create(
            session=self.session, actor=self.lead, kind=OvertimeSessionEvent.KIND_OPEN,
        )
        event.data = {'sửa': True}
        with self.assertRaises(ValueError):
            event.save()

    def test_ot_photo_phases_not_accepted_by_normal_upload(self):
        self.assertNotIn(WorkPhoto.PHASE_OT_START, PHASES)
        self.assertNotIn(WorkPhoto.PHASE_OT_END, PHASES)
        self.assertIn(WorkPhoto.PHASE_DURING, PHASES)


class OvertimePhotoTests(TestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media_root, ignore_errors=True)
        suffix = uuid4().hex[:8]
        self.lead = User.objects.create_user(
            username=f'ot_photo_{suffix}',
            email=f'ot_photo_{suffix}@test.com',
            password='test',
            full_name='Nguyễn Văn Phụ Trách',
            role='technician',
        )

    def test_hash_survives_recompress_and_resize(self):
        original = _scene(1)
        again = Image.open(_upload(original.resize((320, 240)), quality=40))
        self.assertLessEqual(
            overtime_photo.hash_distance(overtime_photo.dhash(original), overtime_photo.dhash(again)),
            overtime_photo.MAX_DISTANCE,
        )
        other = _scene(2)
        self.assertGreater(
            overtime_photo.hash_distance(overtime_photo.dhash(original), overtime_photo.dhash(other)),
            overtime_photo.MAX_DISTANCE,
        )

    def test_flat_image_hash_is_not_compared(self):
        flat = overtime_photo.dhash(Image.new('RGB', (100, 100), (5, 5, 5)))
        self.assertFalse(overtime_photo._usable(flat))
        self.assertIsNone(overtime_photo.find_similar_session(flat))

    def test_stamp_draws_band_at_bottom_only(self):
        image = Image.new('RGB', (400, 300), (250, 250, 250))
        stamped = overtime_photo.stamp_image(image, ['BẮT ĐẦU OT · 29/10/2026 18:12:05', 'Nguyễn Văn A', 'Sự cố — Tòa A'])
        self.assertEqual(stamped.size, image.size)
        self.assertEqual(stamped.getpixel((5, 5)), (250, 250, 250))
        self.assertLess(sum(stamped.getpixel((395, 298))), 300)

    def test_save_ot_photo_uses_server_time_and_ot_phase(self):
        at = timezone.make_aware(datetime(2026, 10, 29, 21, 5, 9), timezone.get_current_timezone())
        with override_settings(MEDIA_ROOT=self.media_root):
            photo, phash = overtime_photo.save_ot_photo(
                self.lead,
                source_type='incident', source_id=7, staff_task=None,
                work_date=date(2026, 10, 29), phase=WorkPhoto.PHASE_OT_START,
                uploaded=_upload(_scene(3)), label='Sự cố — Tòa A', at=at,
            )
        self.assertEqual(photo.phase, WorkPhoto.PHASE_OT_START)
        self.assertEqual(photo.taken_at, at)
        self.assertEqual(photo.uploaded_by, self.lead)
        self.assertEqual(photo.caption, 'BẮT ĐẦU OT 21:05')
        self.assertTrue(overtime_photo._usable(phash))

    def test_save_ot_photo_rejects_normal_phase(self):
        with self.assertRaises(StaffTaskError):
            overtime_photo.save_ot_photo(
                self.lead,
                source_type='incident', source_id=7, staff_task=None,
                work_date=date(2026, 10, 29), phase=WorkPhoto.PHASE_DURING,
                uploaded=_upload(_scene(3)), label='',
            )

    def test_reused_photo_is_found_in_recent_session(self):
        phash = overtime_photo.dhash(_scene(4))
        old = OvertimeSession.objects.create(
            source_type='incident', source_id=1, lead=self.lead,
            work_date=timezone.localdate(), started_at=timezone.now() - timedelta(days=2),
            start_photo_hash=phash,
        )
        resent = overtime_photo.dhash(Image.open(_upload(_scene(4), quality=50)))
        self.assertEqual(overtime_photo.find_similar_session(resent), old)
        self.assertIsNone(overtime_photo.find_similar_session(resent, exclude_session_id=old.id))
        self.assertIsNone(overtime_photo.find_similar_session(overtime_photo.dhash(_scene(5))))


from app.models import ConstructionWork, ConstructionWorkDailyStaffing, OvertimeRecord, StaffTask  # noqa: E402
from app.services import overtime_sessions as ot  # noqa: E402
from app.services.hr_services import OTSyncService  # noqa: E402


def _at(y, m, d, hh, mm=0):
    return timezone.make_aware(datetime(y, m, d, hh, mm), timezone.get_current_timezone())


# Tính giờ theo đặc tả OT v1.0: xem test_ot_calc.py (bộ tính giờ ot_calc thay split_minutes cũ).


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class OvertimeSessionFlowTests(TestCase):
    DAY = date(2026, 10, 29)  # Thứ Năm

    def _person(self, name, department='Kỹ thuật'):
        suffix = uuid4().hex[:8]
        return User.objects.create_user(
            username=f'ot_{suffix}', email=f'ot_{suffix}@test.com', password='test',
            full_name=name, role='technician', employee_code=f'NV{suffix}', department=department,
        )

    def setUp(self):
        enable_ot(self)
        self.lead = self._person('Trưởng nhóm')
        self.worker = self._person('Thợ A')
        self.worker2 = self._person('Thợ B')
        self.external = self._person('Đội ngoài C', department='Đội ngoài')
        self.stranger = self._person('Không phân công')
        suffix = uuid4().hex[:8]
        self.manager = User.objects.create_user(
            username=f'ot_mgr_{suffix}', email=f'ot_mgr_{suffix}@test.com', password='test',
            full_name='Quản lý', role=f'ot_mgr_{suffix}',
            permissions={'hr_attendance': {'view': True, 'edit': True}},
        )
        self.work = ConstructionWork.objects.create(
            name='Sửa tủ điện', building_name='Tòa A', leader=self.lead,
            start_date=self.DAY, end_date=self.DAY + timedelta(days=5), status='in_progress',
        )
        for person in (self.lead, self.worker, self.worker2, self.external):
            ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=person, work_date=self.DAY)
        self.task = StaffTask.objects.create(
            source_type=StaffTask.SOURCE_CONSTRUCTION, source_id=self.work.id, assignee=self.lead,
            role=StaffTask.ROLE_LEAD, status=StaffTask.STATUS_IN_PROGRESS, title='Sửa tủ điện', site_name='Tòa A',
        )

    def _open(self, members=None, at=None, seed=11):
        return ot.open_session(
            self.lead, source_type='construction', source_id=self.work.id,
            member_ids=members or [self.lead.id, self.worker.id, self.worker2.id],
            photo=_upload(_scene(seed)), now=at or _at(2026, 10, 29, 17, 30),
        )

    def _close(self, session, at, seed=12):
        return ot.close_session(self.lead, session.id, photo=_upload(_scene(seed)), now=at)

    def test_candidates_are_grid_people_in_ot_department(self):
        people = ot.candidates(self.lead, 'construction', self.work.id, now=_at(2026, 10, 29, 18))
        self.assertEqual({p.id for p in people}, {self.lead.id, self.worker.id, self.worker2.id})

    def test_cannot_open_during_business_hours_or_by_non_lead(self):
        with self.assertRaises(ot.OvertimeError):
            self._open(at=_at(2026, 10, 29, 16, 59))
        with self.assertRaises(ot.OvertimeError):
            ot.open_session(self.worker, source_type='construction', source_id=self.work.id,
                            member_ids=[self.worker.id], photo=_upload(_scene(1)), now=_at(2026, 10, 29, 18))

    def test_cannot_add_people_outside_grid(self):
        with self.assertRaises(ot.OvertimeError):
            self._open(members=[self.lead.id, self.stranger.id])
        with self.assertRaises(ot.OvertimeError):
            self._open(members=[self.lead.id, self.external.id])

    def test_full_flow_writes_overtime_tab_record(self):
        session = self._open()
        self.assertEqual(session.started_at, _at(2026, 10, 29, 17, 30))
        self.assertEqual(session.start_photo.phase, WorkPhoto.PHASE_OT_START)
        ot.member_leave(self.lead, session.id, self.worker2.id, now=_at(2026, 10, 29, 19))
        self._close(session, _at(2026, 10, 29, 23))

        lead_row = session.members.get(user=self.lead)
        early = session.members.get(user=self.worker2)
        self.assertEqual((lead_row.ot_weekday_minutes, lead_row.night_minutes), (330, 60))
        self.assertEqual((early.ot_weekday_minutes, early.night_minutes), (90, 0))
        self.assertEqual(lead_row.flags, [])
        self.assertFalse(OvertimeRecord.objects.exists())  # chưa duyệt

        ot.confirm(self.worker, session.members.get(user=self.worker).id, agreed=True)
        member = ot.review(self.manager, lead_row.id, approve=True)
        record = OvertimeRecord.objects.get(employee=self.lead)
        self.assertEqual(record.source_type, OvertimeRecord.SourceType.CONSTRUCTION)
        self.assertEqual(record.source_id, self.work.id)
        self.assertEqual(record.work_date, self.DAY)
        self.assertEqual(str(record.ot_hours), '5.50')
        self.assertEqual(record.ot_start_time.strftime('%H:%M'), '17:30')
        self.assertEqual(record.ot_end_time.strftime('%H:%M'), '23:00')
        self.assertEqual(record.building_name, 'Tòa A')
        self.assertTrue(record.manual_override)
        self.assertTrue(record.note.startswith(ot.RECORD_MARK))

        # Đồng bộ Lịch công tác không xóa dòng từ phiên.
        OTSyncService._purge_stale(2026, 10, set())
        self.assertTrue(OvertimeRecord.objects.filter(pk=record.pk).exists())

        with self.assertRaises(ot.OvertimeError):
            ot.review(self.manager, member.id, approve=False, note='')
        ot.review(self.manager, member.id, approve=False, note='Sai công trình')
        self.assertFalse(OvertimeRecord.objects.filter(pk=record.pk).exists())

    def test_only_manager_reviews(self):
        session = self._open()
        self._close(session, _at(2026, 10, 29, 20))
        with self.assertRaises(ot.OvertimeError):
            ot.review(self.lead, session.members.get(user=self.worker).id, approve=True)

    def _link_telegram(self, session):
        """Tự đồng ý sau N giờ chỉ áp cho người đã liên kết Telegram (người chưa liên kết → Quản lý xem lại)."""
        for index, member in enumerate(session.members.all()):
            User.objects.filter(pk=member.user_id).update(telegram_chat_id=880000 + member.user_id * 10 + index)

    def test_dispute_flags_and_blocks_auto_approve(self):
        session = self._open()
        self._close(session, _at(2026, 10, 29, 21))
        self._link_telegram(session)
        row = session.members.get(user=self.worker)
        ot.confirm(self.worker, row.id, agreed=False, note='Tôi về lúc 19:00')
        row.refresh_from_db()
        self.assertIn(ot.FLAG_DISPUTED, row.flags)
        with self.assertRaises(ot.OvertimeError):
            ot.confirm(self.worker, row.id, agreed=True)
        ot.run_due(now=_at(2026, 11, 5, 9))
        row.refresh_from_db()
        self.assertEqual(row.review_status, OvertimeSessionMember.REVIEW_PENDING)
        # Không còn tự duyệt sau N ngày (đặc tả OT 13.1): chưa ai được ghi nhận khi phiếu chưa được duyệt.
        self.assertFalse(OvertimeRecord.objects.exists())
        ot.approve_ticket(self.manager, session.id, approve=True)
        self.assertFalse(OvertimeRecord.objects.filter(employee=self.worker).exists())
        self.assertTrue(OvertimeRecord.objects.filter(employee=self.lead).exists())

    def test_silence_auto_agrees_after_24h_but_never_auto_approves(self):
        session = self._open()
        self._close(session, _at(2026, 10, 29, 20))
        self._link_telegram(session)
        ot.run_due(now=_at(2026, 10, 30, 19))
        self.assertEqual(session.members.filter(confirm_status='pending').count(), 3)
        ot.run_due(now=_at(2026, 10, 30, 21))
        self.assertEqual(session.members.filter(confirm_status=OvertimeSessionMember.CONFIRM_AUTO).count(), 3)
        ot.run_due(now=_at(2026, 11, 10, 9))
        self.assertFalse(OvertimeRecord.objects.exists(), 'Không tự duyệt sau N ngày')
        ot.approve_ticket(self.manager, session.id, approve=True)
        self.assertEqual(OvertimeRecord.objects.count(), 3)
        self.assertEqual(session.members.filter(review_status='auto_approved').count(), 3)

    def test_missing_end_photo_goes_to_manager_without_computing(self):
        """Tiêu chí 12: không gửi ảnh Xong việc đến 6:00 sáng → Quản lý xem lại, không tự tính giờ."""
        session = self._open()
        ot.touch(session.id, now=_at(2026, 10, 29, 20, 15))
        ot.run_due(now=_at(2026, 10, 30, 5, 59))
        session.refresh_from_db()
        self.assertEqual(session.status, OvertimeSession.STATUS_OPEN)
        ot.run_due(now=_at(2026, 10, 30, 6))
        session.refresh_from_db()
        self.assertEqual(session.status, OvertimeSession.STATUS_AUTO_CLOSED)
        self.assertIsNone(session.ended_at)
        self.assertEqual(ot.summary_status(session), 'manager_review')
        row = session.members.get(user=self.lead)
        self.assertIn(ot.FLAG_MISSING_END, row.flags)
        self.assertEqual(row.ot_minutes, 0)
        with self.assertRaises(ot.OvertimeError):
            ot.review(self.manager, row.id, approve=True)
        row = ot.adjust(self.manager, row.id, started_at=_at(2026, 10, 29, 17, 30), ended_at=_at(2026, 10, 29, 20, 15),
                        reason='Ảnh cuối lúc 20:15')
        self.assertEqual(row.ot_weekday_minutes, 165)
        ot.review(self.manager, row.id, approve=True)
        self.assertTrue(OvertimeRecord.objects.filter(employee=self.lead).exists())

    def test_person_cannot_be_in_two_open_sessions(self):
        self._open(members=[self.lead.id, self.worker.id])
        other = ConstructionWork.objects.create(
            name='Việc khác', building_name='Tòa B', leader=self.lead,
            start_date=self.DAY, end_date=self.DAY, status='in_progress',
        )
        ConstructionWorkDailyStaffing.objects.create(construction_work=other, user=self.worker, work_date=self.DAY)
        StaffTask.objects.create(
            source_type=StaffTask.SOURCE_CONSTRUCTION, source_id=other.id, assignee=self.lead,
            role=StaffTask.ROLE_LEAD, status=StaffTask.STATUS_IN_PROGRESS, title='Việc khác',
        )
        with self.assertRaises(ot.OvertimeError):
            ot.open_session(self.lead, source_type='construction', source_id=other.id,
                            member_ids=[self.worker.id], photo=_upload(_scene(21)), now=_at(2026, 10, 29, 18))

    def test_reused_and_same_photo_are_flagged(self):
        first = self._open(seed=31)
        self._close(first, _at(2026, 10, 29, 19), seed=32)
        second = self._open(seed=31, at=_at(2026, 10, 29, 20))
        self._close(second, _at(2026, 10, 29, 21), seed=31)
        flags = second.members.get(user=self.lead).flags
        self.assertIn(ot.FLAG_REUSED_PHOTO, flags)
        self.assertIn(ot.FLAG_SAME_PHOTO, flags)

    def test_manager_adjust_requires_reason_and_keeps_original(self):
        session = self._open()
        self._close(session, _at(2026, 10, 29, 22))
        row = session.members.get(user=self.worker)
        start, end = _at(2026, 10, 29, 17, 30), _at(2026, 10, 29, 20)
        with self.assertRaises(ot.OvertimeError):
            ot.adjust(self.manager, row.id, started_at=start, ended_at=end, reason='')
        with self.assertRaises(ot.OvertimeError):
            ot.adjust(self.worker, row.id, started_at=start, ended_at=end, reason='x')
        row = ot.adjust(self.manager, row.id, started_at=start, ended_at=end, reason='Camera cho thấy về lúc 20:00')
        self.assertEqual(row.ot_weekday_minutes, 150)
        self.assertIn(ot.FLAG_ADJUSTED, row.flags)
        self.assertEqual(row.review_status, OvertimeSessionMember.REVIEW_PENDING)
        event = session.events.get(kind=OvertimeSessionEvent.KIND_ADJUST)
        self.assertEqual(event.data['before']['ended_at'], _at(2026, 10, 29, 22).isoformat())

    def test_sunday_long_session_deducts_lunch(self):
        ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=self.lead, work_date=date(2026, 11, 1))
        session = ot.open_session(self.lead, source_type='construction', source_id=self.work.id,
                                  member_ids=[self.lead.id], photo=_upload(_scene(41)), now=_at(2026, 11, 1, 8))
        self._close(session, _at(2026, 11, 1, 17), seed=42)
        row = session.members.get(user=self.lead)
        self.assertEqual((row.ot_rest_day_minutes, row.break_minutes), (450, 90))
