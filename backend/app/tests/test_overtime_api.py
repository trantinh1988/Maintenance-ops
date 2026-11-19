"""API phiên OT cho web / mobile (Bảng công việc → chi tiết việc)."""
import io
import random
import shutil
import tempfile
from datetime import date, datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    OvertimeSession,
    OvertimeRecord,
    OvertimeSessionMember,
    PublicHoliday,
    StaffTask,
    User,
    WorkPhoto,
)
from app.tests.test_overtime_sessions import enable_ot

DAY = date(2026, 10, 29)


def _at(hh, mm=0):
    return timezone.make_aware(datetime(DAY.year, DAY.month, DAY.day, hh, mm), timezone.get_current_timezone())


def _photo(seed):
    rnd = random.Random(seed)
    image = Image.new('RGB', (320, 240), (128, 128, 128))
    for _ in range(30):
        x, y = rnd.randrange(320), rnd.randrange(240)
        image.paste(tuple(rnd.randrange(256) for _ in range(3)), (x, y, x + rnd.randrange(20, 120), y + rnd.randrange(20, 120)))
    buffer = io.BytesIO()
    image.save(buffer, format='JPEG')
    return SimpleUploadedFile('ot.jpg', buffer.getvalue(), content_type='image/jpeg')


class OvertimeApiBase(TestCase):
    """Dữ liệu chung: việc Hạng mục nhỏ, người phụ trách + thợ trên lưới hôm nay, 18:00 Thứ Năm."""

    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media, ignore_errors=True)
        override = override_settings(MEDIA_ROOT=self.media)
        override.enable()
        self.addCleanup(override.disable)
        enable_ot(self)
        self.now = _at(18)
        clock = patch('django.utils.timezone.now', side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)

        def person(name, **extra):
            key = uuid4().hex[:8]
            return User.objects.create_user(
                username=f'otapi_{key}', email=f'{key}@t.com', password='x', full_name=name,
                department='Kỹ thuật', **extra,
            )

        perms = {'tasks': {'view': True, 'edit': False}}
        self.lead = person('Trưởng nhóm', role=f'otapi_lead_{uuid4().hex[:6]}', permissions=perms)
        self.worker = person('Thợ A', role=f'otapi_worker_{uuid4().hex[:6]}', permissions=perms)
        self.stranger = person('Người ngoài', role=f'otapi_x_{uuid4().hex[:6]}', permissions=perms)
        self.work = ConstructionWork.objects.create(
            name='Sửa tủ', building_name='Tòa A', leader=self.lead,
            start_date=DAY, end_date=DAY + timedelta(days=2), status='in_progress',
        )
        for member in (self.lead, self.worker):
            ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=member, work_date=DAY)
        StaffTask.objects.create(
            source_type=StaffTask.SOURCE_CONSTRUCTION, source_id=self.work.id, assignee=self.lead,
            role=StaffTask.ROLE_LEAD, status=StaffTask.STATUS_IN_PROGRESS, title='Sửa tủ', site_name='Tòa A',
            start_at=_at(8), due_at=_at(17) + timedelta(days=2),
        )
        self.client = APIClient()
        self.source = {'source_type': 'construction', 'source_id': self.work.id}

    def _as(self, user):
        self.client.force_authenticate(user)
        return self.client

class OvertimeApiTests(OvertimeApiBase):
    def test_disabled_returns_flag_only(self):
        enable_ot(self, enabled=False)
        response = self._as(self.lead).get('/api/staff-tasks/overtime/', self.source)
        self.assertEqual(response.data, {'enabled': False})
        response = self._as(self.lead).post('/api/staff-tasks/overtime/start/', {**self.source, 'photo': _photo(1)})
        self.assertEqual(response.status_code, 400)

    def test_state_for_lead_lists_candidates(self):
        response = self._as(self.lead).get('/api/staff-tasks/overtime/', self.source)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['is_lead'])
        self.assertEqual(response.data['start_block'], '')
        self.assertEqual({row['id'] for row in response.data['candidates']}, {self.lead.id, self.worker.id})

    def test_stranger_cannot_see_source(self):
        response = self._as(self.stranger).get('/api/staff-tasks/overtime/', self.source)
        self.assertEqual(response.status_code, 404)

    def test_start_leave_end_confirm_over_web(self):
        client = self._as(self.lead)
        response = client.post('/api/staff-tasks/overtime/start/', {
            **self.source, 'member_ids': f'{self.lead.id},{self.worker.id}', 'photo': _photo(2),
        }, format='multipart')
        self.assertEqual(response.status_code, 201, response.data)
        session = OvertimeSession.objects.get()
        self.assertEqual(session.channel, OvertimeSession.CHANNEL_WEB)
        self.assertEqual(session.started_at, _at(18))
        self.assertEqual(session.start_photo.phase, WorkPhoto.PHASE_OT_START)

        state = client.get('/api/staff-tasks/overtime/', self.source).data
        self.assertEqual(state['open_sessions'][0]['id'], session.id)
        self.assertTrue(state['open_sessions'][0]['can_cancel'])

        self.now = _at(19)
        response = client.post(f'/api/staff-tasks/overtime/{session.id}/leave/', {'user_id': self.worker.id})
        self.assertEqual(response.status_code, 200, response.data)

        self.now = _at(20, 30)
        response = client.post(f'/api/staff-tasks/overtime/{session.id}/end/', {'photo': _photo(3)}, format='multipart')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['status'], OvertimeSession.STATUS_CLOSED)
        minutes = {row['user_id']: row['ot_minutes'] for row in response.data['members']}
        self.assertEqual(minutes, {self.lead.id: 150, self.worker.id: 60})

        worker_state = self._as(self.worker).get('/api/staff-tasks/overtime/', self.source)
        self.assertEqual(worker_state.status_code, 200)
        pending = worker_state.data['my_pending']
        self.assertEqual(len(pending), 1)
        response = self.client.post(f'/api/staff-tasks/overtime/members/{pending[0]["id"]}/confirm/', {'agreed': 'false', 'note': 'Về lúc 18:30'})
        self.assertEqual(response.status_code, 200, response.data)
        member = OvertimeSessionMember.objects.get(pk=pending[0]['id'])
        self.assertEqual(member.confirm_status, OvertimeSessionMember.CONFIRM_DISPUTED)
        self.assertEqual(member.dispute_note, 'Về lúc 18:30')

    def test_worker_cannot_start_or_end(self):
        response = self._as(self.worker).post('/api/staff-tasks/overtime/start/', {
            **self.source, 'member_ids': str(self.worker.id), 'photo': _photo(4),
        }, format='multipart')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(OvertimeSession.objects.exists())

    def test_start_requires_photo(self):
        response = self._as(self.lead).post('/api/staff-tasks/overtime/start/', {
            **self.source, 'member_ids': str(self.lead.id),
        }, format='multipart')
        self.assertEqual(response.status_code, 400)
        self.assertIn('ảnh', response.data['detail'])


class OvertimeReviewApiTests(OvertimeApiBase):
    """Tab Ngoài giờ → Duyệt giờ OT: danh sách theo cờ, duyệt / từ chối / chỉnh giờ, ảnh OT."""

    def setUp(self):
        super().setUp()
        key = uuid4().hex[:6]
        self.manager = User.objects.create_user(
            username=f'otrev_m_{key}', email=f'm{key}@t.com', password='x', full_name='Quản lý',
            role=f'otrev_m_{key}', permissions={'hr_attendance': {'view': True, 'edit': True}},
        )
        self.viewer = User.objects.create_user(
            username=f'otrev_v_{key}', email=f'v{key}@t.com', password='x', full_name='HR xem',
            role=f'otrev_v_{key}', permissions={'hr_attendance': {'view': True}},
        )
        client = self._as(self.lead)
        client.post('/api/staff-tasks/overtime/start/', {
            **self.source, 'member_ids': f'{self.lead.id},{self.worker.id}', 'photo': _photo(11),
        }, format='multipart')
        self.session = OvertimeSession.objects.get()
        self.now = _at(20)
        client.post(f'/api/staff-tasks/overtime/{self.session.id}/end/', {'photo': _photo(12)}, format='multipart')
        self.worker_row = self.session.members.get(user=self.worker)
        self.lead_row = self.session.members.get(user=self.lead)
        self._as(self.worker).post(
            f'/api/staff-tasks/overtime/members/{self.worker_row.id}/confirm/', {'agreed': 'false', 'note': 'Về 19:00'},
        )

    def _list(self, user, mode):
        return self._as(user).get('/api/hr/overtime-review/', {'year': 2026, 'month': 10, 'filter': mode})

    def test_list_flagged_and_pending(self):
        response = self._list(self.viewer, 'flagged')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['counts']['flagged'], 1)
        self.assertEqual(response.data['counts']['pending'], 2)
        self.assertFalse(response.data['can_review'])
        row = response.data['results'][0]
        self.assertEqual(row['id'], self.worker_row.id)
        self.assertEqual(row['dispute_note'], 'Về 19:00')
        self.assertTrue(row['start_photo_id'])
        self.assertTrue(any(event['kind'] == 'dispute' for event in row['events']))
        self.assertEqual(len(self._list(self.viewer, 'pending').data['results']), 2)

    def _queue(self, user, **params):
        return self._as(user).get('/api/hr/overtime-review/queue/', {'year': 2026, 'month': 10, **params})

    def test_queue_one_row_per_ticket_with_bucket(self):
        """Trang Duyệt OT: mỗi phiếu một dòng, đúng một nhóm; NV báo sai → Cần xem lại."""
        response = self._queue(self.viewer)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data['tickets']), 1)
        ticket = response.data['tickets'][0]
        self.assertEqual(ticket['id'], self.session.id)
        self.assertEqual(ticket['bucket'], 'review')
        self.assertTrue(ticket['disputed'])
        self.assertEqual(ticket['pending_count'], 2)
        self.assertEqual({m['id'] for m in ticket['members']}, {self.worker_row.id, self.lead_row.id})
        self.assertTrue(ticket['waiting_since'])
        self.assertTrue(ticket['escalate_at'])
        self.assertEqual(response.data['counts']['review'], 1)
        self.assertEqual(sum(response.data['counts'].values()), 1)
        self.assertEqual(self._queue(self.stranger).status_code, 403)

    def test_queue_ready_confirm_done(self):
        OvertimeSessionMember = type(self.worker_row)
        self.session.members.update(confirm_status=OvertimeSessionMember.CONFIRM_AGREED, flags=[])
        self.assertEqual(self._queue(self.viewer).data['tickets'][0]['bucket'], 'ready')
        self.session.members.filter(pk=self.worker_row.pk).update(confirm_status=OvertimeSessionMember.CONFIRM_PENDING)
        self.assertEqual(self._queue(self.viewer).data['tickets'][0]['bucket'], 'confirm')
        self.session.members.update(review_status=OvertimeSessionMember.REVIEW_APPROVED)
        self.assertEqual(self._queue(self.viewer).data['tickets'][0]['bucket'], 'done')

    def test_queue_decide_and_carry_over(self):
        from datetime import date

        from app.services import overtime_sessions as ot

        ticket = ot.create_ticket(
            self.lead, source_type='construction', source_id=self.work.id, lead=self.lead,
            member_ids=[self.worker.id], ot_source=OvertimeSession.SOURCE_OVERRUN, work_date=DAY,
            planned_start=_at(21), planned_end=_at(22), reason='Xin ở lại',
            approval=OvertimeSession.APPROVAL_PENDING,
        )
        rows = {row['id']: row for row in self._queue(self.viewer).data['tickets']}
        self.assertEqual(rows[ticket.id]['bucket'], 'decide')

        # Sang tháng 11: phiếu tháng 10 còn chờ hiện kèm (carry_over), tắt thì ẩn; tháng đã chốt thì ẩn
        november = self._queue(self.viewer, month=11).data
        self.assertEqual({row['id'] for row in november['tickets']}, {self.session.id, ticket.id})
        self.assertTrue(all(row['carry_over'] for row in november['tickets']))
        self.assertEqual(self._queue(self.viewer, month=11, carry_over='0').data['tickets'], [])
        OvertimeSession.objects.filter(pk=ticket.pk).update(work_date=date(2026, 7, 1))
        self.assertNotIn(ticket.id, {row['id'] for row in self._queue(self.viewer, month=11).data['tickets']})

    def test_needs_hr_attendance_view(self):
        self.assertEqual(self._list(self.stranger, 'all').status_code, 403)

    def test_viewer_cannot_approve(self):
        response = self._as(self.viewer).post(f'/api/hr/overtime-review/{self.lead_row.id}/approve/', {})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(OvertimeRecord.objects.exists())

    def test_approve_reject_and_record_lock(self):
        client = self._as(self.manager)
        response = client.post(f'/api/hr/overtime-review/{self.lead_row.id}/approve/', {})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['review_status'], 'approved')
        record = OvertimeRecord.objects.get(employee=self.lead)
        self.assertEqual(str(record.ot_hours), '2.00')

        # Dòng từ phiên không sửa / bỏ khóa được ở bảng OT.
        self.assertEqual(client.patch(f'/api/hr/overtime/{record.id}/', {'note': 'x'}, format='json').status_code, 400)
        self.assertEqual(client.post(f'/api/hr/overtime/{record.id}/unlock/').status_code, 400)

        self.assertEqual(client.post(f'/api/hr/overtime-review/{self.lead_row.id}/reject/', {}).status_code, 400)
        response = client.post(f'/api/hr/overtime-review/{self.lead_row.id}/reject/', {'note': 'Sai'})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(OvertimeRecord.objects.filter(employee=self.lead).exists())

    def test_adjust_then_approve(self):
        client = self._as(self.manager)
        response = client.post(f'/api/hr/overtime-review/{self.worker_row.id}/adjust/', {
            'started_at': '2026-10-29T18:00:00', 'ended_at': '2026-10-29T19:00:00', 'reason': 'Theo lời nhân viên',
        })
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['ot_minutes'], 60)
        self.assertIn('adjusted', response.data['flags'])
        client.post(f'/api/hr/overtime-review/{self.worker_row.id}/approve/', {})
        self.assertEqual(str(OvertimeRecord.objects.get(employee=self.worker).ot_hours), '1.00')

    def test_photo_endpoint_serves_only_ot_photos(self):
        client = self._as(self.viewer)
        response = client.get(f'/api/hr/overtime-review/photos/{self.session.start_photo_id}/', {'variant': 'thumb'})
        self.assertEqual(response.status_code, 200)
        other = WorkPhoto.objects.create(
            source_type='construction', source_id=self.work.id, work_date=DAY, phase=WorkPhoto.PHASE_DURING,
            file=self.session.start_photo.file.name,
        )
        self.assertEqual(client.get(f'/api/hr/overtime-review/photos/{other.id}/').status_code, 404)
        self.assertEqual(self._as(self.stranger).get(
            f'/api/hr/overtime-review/photos/{self.session.start_photo_id}/').status_code, 404)


    def test_board_groups_by_employee_with_pending(self):
        self._as(self.manager).post(f'/api/hr/overtime-review/{self.lead_row.id}/approve/', {})
        response = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10})
        self.assertEqual(response.status_code, 200)
        people = {row['employee_id']: row for row in response.data['employees']}
        lead = people[self.lead.id]
        self.assertEqual(lead['totals']['ot'], 120)
        self.assertEqual(lead['totals']['weekday'], 120)
        self.assertEqual(lead['rows'][0]['origin'], 'session')
        self.assertEqual(lead['rows'][0]['start'], '18:00')
        worker = people[self.worker.id]
        self.assertEqual(worker['totals']['ot'], 0)
        self.assertEqual(worker['pending']['ot'], 120)
        self.assertTrue(worker['rows'][0]['flagged'])
        self.assertEqual(response.data['pending']['count'], 1)

    def test_board_with_schedule_rows_uses_ot_settings(self):
        """Dòng OT từ Lịch công tác (có khoản giờ) — từng gây lỗi 500 vì gọi hàm tính giờ đã gỡ."""
        from datetime import date, time
        from app.models import OvertimeRecord

        OvertimeRecord.objects.create(
            employee=self.worker, work_date=date(2026, 10, 25), ot_start_time=time(21, 0), ot_end_time=time(23, 0),
            ot_hours=2, source_type=OvertimeRecord.SourceType.CONSTRUCTION, source_id=1, note='Lịch công tác',
        )
        response = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10})
        self.assertEqual(response.status_code, 200)
        worker = {row['employee_id']: row for row in response.data['employees']}[self.worker.id]
        row = next(item for item in worker['rows'] if item['origin'] != 'pending')
        self.assertEqual(row['day_kind'], 'rest_day')  # 25/10/2026 là Chủ nhật
        self.assertEqual(row['night_minutes'], 60)  # 22:00–23:00
        self.assertIn('bonus', response.data['totals'])

    def test_board_columns_add_up(self):
        """Tổng = Thường + Nghỉ + Lễ + Bù; Đêm không vượt phần thực tế; Lượt = số phiếu."""
        self._as(self.manager).post(f'/api/hr/overtime-review/{self.lead_row.id}/approve/', {})
        data = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).data
        for item in [*data['employees'], {'totals': data['totals']}]:
            totals = item['totals']
            self.assertEqual(totals['ot'], totals['weekday'] + totals['rest_day'] + totals['holiday'] + totals['bonus'])
            self.assertLessEqual(totals['night'], totals['weekday'] + totals['rest_day'] + totals['holiday'])
        self.assertEqual(data['totals']['count'], 1)

    def test_board_keeps_approved_ot_after_department_change(self):
        """Đổi phòng ban sau khi OT đã duyệt không làm mất giờ khỏi Bảng OT (cả phần chờ duyệt)."""
        self._as(self.manager).post(f'/api/hr/overtime-review/{self.lead_row.id}/approve/', {})
        User.objects.filter(pk__in=[self.lead.id, self.worker.id]).update(department='Dự Án')
        data = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).data
        people = {row['employee_id']: row for row in data['employees']}
        self.assertEqual(people[self.lead.id]['totals']['ot'], 120)
        self.assertEqual(people[self.worker.id]['pending']['ot'], 120)

    def test_reviewer_cancels_ticket(self):
        """Người duyệt hủy cả phiếu (xin nhầm / không làm): giờ đã duyệt bị gỡ khỏi Bảng OT, phiếu rời danh sách."""
        url = f'/api/hr/overtime-review/tickets/{self.session.id}/cancel/'
        self._as(self.manager).post(f'/api/hr/overtime-review/{self.lead_row.id}/approve/', {})
        self.assertTrue(OvertimeRecord.objects.filter(employee=self.lead).exists())

        self.assertEqual(self._as(self.viewer).post(url, {'reason': 'x'}).status_code, 403)
        self.assertEqual(self._as(self.manager).post(url, {}).status_code, 400)  # bắt buộc lý do

        response = self._as(self.manager).post(url, {'reason': 'Trùng phiếu'})
        self.assertEqual(response.status_code, 200, response.data)
        self.session.refresh_from_db()
        self.assertEqual(self.session.status, OvertimeSession.STATUS_CANCELLED)
        self.assertEqual(self.session.cancel_reason, 'Trùng phiếu')
        self.assertFalse(OvertimeRecord.objects.filter(employee=self.lead).exists())
        self.assertEqual(self._list(self.viewer, 'all').data['counts']['all'], 0)

    def test_reviewer_cancels_planned_request(self):
        """Phiếu xin OT chưa bắt đầu (Chờ duyệt) — người duyệt hủy được, không cần là người tạo."""
        from app.services import overtime_sessions as ot

        ticket = ot.create_ticket(
            self.lead, source_type='construction', source_id=self.work.id, lead=self.lead,
            member_ids=[self.worker.id], ot_source=OvertimeSession.SOURCE_OVERRUN, work_date=DAY,
            planned_start=_at(21), planned_end=_at(22), reason='Xin ở lại',
            approval=OvertimeSession.APPROVAL_PENDING,
        )
        self.assertEqual(self._list(self.viewer, 'awaiting').data['counts']['awaiting'], 1)
        response = self._as(self.manager).post(
            f'/api/hr/overtime-review/tickets/{ticket.id}/cancel/', {'reason': 'Không cần ở lại'},
        )
        self.assertEqual(response.status_code, 200, response.data)
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, OvertimeSession.STATUS_CANCELLED)
        self.assertEqual(self._list(self.viewer, 'awaiting').data['counts']['awaiting'], 0)

    def test_manual_edit_counts_only_after_business_hours(self):
        """Sửa tay dòng OT ngày thường 16:00–19:00 → chỉ tính 17:00–19:00 (cùng bộ tính phiếu OT)."""
        from datetime import time

        record = OvertimeRecord.objects.create(
            employee=self.worker, work_date=DAY, ot_start_time=time(17), ot_end_time=time(18), ot_hours=1,
            source_type=OvertimeRecord.SourceType.CONSTRUCTION, source_id=self.work.id, note='Lịch công tác',
        )
        response = self._as(self.manager).patch(f'/api/hr/overtime/{record.id}/', {
            'ot_start_time': '16:00:00', 'ot_end_time': '19:00:00', 'break_minutes': 0,
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        record.refresh_from_db()
        self.assertEqual(str(record.ot_hours), '2.00')
        self.assertTrue(record.manual_override)

    def test_board_splits_overnight_schedule_row_by_day_kind(self):
        """Dòng tự tính Thứ Bảy 22:00 → Chủ nhật 02:00: 2 giờ ngày thường + 2 giờ ngày nghỉ, cả 4 giờ là đêm."""
        from datetime import time

        OvertimeRecord.objects.create(
            employee=self.worker, work_date=date(2026, 10, 31), ot_start_time=time(22), ot_end_time=time(2),
            ot_hours=4, source_type=OvertimeRecord.SourceType.CONSTRUCTION, source_id=self.work.id, note='Lịch',
        )
        data = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).data
        totals = {row['employee_id']: row for row in data['employees']}[self.worker.id]['totals']
        self.assertEqual((totals['weekday'], totals['rest_day'], totals['night'], totals['ot']), (120, 120, 240, 240))

    def test_board_pending_separates_staff_confirmation(self):
        """Chờ duyệt: người chưa xác nhận (Chờ NV xác nhận) tách khỏi người cần quản lý duyệt."""
        data = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).data
        people = {row['employee_id']: row for row in data['employees']}
        self.assertEqual(people[self.lead.id]['pending']['confirm'], 1)  # trưởng nhóm chưa bấm xác nhận
        self.assertEqual(people[self.worker.id]['pending']['confirm'], 0)  # thợ đã báo sai → quản lý xem
        self.assertEqual(people[self.lead.id]['rows'][0]['review_status'], 'awaiting_confirm')

    def test_board_page_permission_ot_board(self):
        """Trang Bảng OT (module ot_board): Xem = xem + đồng bộ, không sửa; Sửa = chỉnh tay dòng OT."""
        from datetime import time

        key = uuid4().hex[:6]
        reader = User.objects.create_user(
            username=f'otb_r_{key}', email=f'otbr{key}@t.com', password='x', full_name='Kế toán',
            role=f'otb_r_{key}', permissions={'ot_board': {'view': True, 'edit': False}},
        )
        editor = User.objects.create_user(
            username=f'otb_e_{key}', email=f'otbe{key}@t.com', password='x', full_name='Nhân sự OT',
            role=f'otb_e_{key}', permissions={'ot_board': {'view': True, 'edit': True}},
        )
        # Đồng bộ chỉ cần Xem (trang tự đồng bộ khi mở)
        self.assertEqual(self._as(reader).post('/api/hr/overtime/sync/', {'year': 2026, 'month': 10}).status_code, 200)
        record = OvertimeRecord.objects.create(
            employee=self.worker, work_date=DAY, ot_start_time=time(17), ot_end_time=time(18), ot_hours=1,
            source_type=OvertimeRecord.SourceType.CONSTRUCTION, source_id=self.work.id, note='Lịch công tác',
        )
        self.assertEqual(self._as(reader).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).status_code, 200)
        body = {'ot_start_time': '17:00:00', 'ot_end_time': '19:00:00', 'break_minutes': 0}
        self.assertEqual(self._as(reader).patch(f'/api/hr/overtime/{record.id}/', body, format='json').status_code, 403)
        self.assertEqual(self._as(editor).patch(f'/api/hr/overtime/{record.id}/', body, format='json').status_code, 200)

    def test_ot_board_default_follows_attendance(self):
        from app.services.role_permissions import apply_permission_defaults

        perms = apply_permission_defaults('custom', {'hr_attendance': {'view': True, 'edit': False, 'create': True}})
        self.assertEqual(perms['ot_board'], {'view': True, 'edit': True})
        perms = apply_permission_defaults('custom', {'hr_attendance': {'view': False}})
        self.assertEqual(perms['ot_board'], {'view': False, 'edit': False})

    def test_month_lock_blocks_changes(self):
        """Chốt tháng: người duyệt chốt; đã chốt thì không duyệt / sửa tay / đồng bộ; chỉ admin mở chốt (lý do)."""
        from datetime import time
        from app.services import ot_lock

        self.addCleanup(ot_lock.clear_cache)
        lock_url = '/api/hr/overtime/month-lock/'
        self.assertIn(self._as(self.viewer).post(lock_url, {'year': 2026, 'month': 10}).status_code, (400, 403))
        self.assertEqual(self._as(self.manager).post(lock_url, {'year': 2026, 'month': 10}).status_code, 400,
                         'Chỉ chốt tháng đã kết thúc')
        self.now = _at(9) + timedelta(days=5)  # sang tháng 11
        response = self._as(self.manager).post(lock_url, {'year': 2026, 'month': 10, 'note': 'Gửi kế toán'})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data['locked'])
        self.assertTrue(self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).data['lock']['locked'])

        self.assertEqual(self._as(self.manager).post(f'/api/hr/overtime-review/{self.lead_row.id}/approve/', {}).status_code, 400)
        self.assertEqual(self._as(self.manager).post('/api/hr/overtime/sync/', {'year': 2026, 'month': 10}).data.get('locked'), True)
        record = OvertimeRecord.objects.create(
            employee=self.worker, work_date=date(2026, 10, 20), ot_start_time=time(17), ot_end_time=time(18), ot_hours=1,
            source_type=OvertimeRecord.SourceType.REPAIR, source_id=9, note='Lịch',
        )
        body = {'ot_start_time': '17:00:00', 'ot_end_time': '19:00:00', 'break_minutes': 0}
        self.assertEqual(self._as(self.manager).patch(f'/api/hr/overtime/{record.id}/', body, format='json').status_code, 400)

        self.assertEqual(self._as(self.manager).post(lock_url, {'year': 2026, 'month': 10, 'action': 'unlock', 'note': 'x'}).status_code, 400)
        admin = User.objects.create_user(username=f'otl_a_{uuid4().hex[:6]}', email=f'l{uuid4().hex[:6]}@t.com',
                                         password='x', full_name='QTV', role='admin')
        self.assertEqual(self._as(admin).post(lock_url, {'year': 2026, 'month': 10, 'action': 'unlock'}).status_code, 400)
        response = self._as(admin).post(lock_url, {'year': 2026, 'month': 10, 'action': 'unlock', 'note': 'Sửa sai'})
        self.assertFalse(response.data['locked'])
        self.assertEqual(self._as(self.manager).post(f'/api/hr/overtime-review/{self.lead_row.id}/approve/', {}).status_code, 200)

    def test_adjust_rejects_overlap_and_too_long(self):
        client = self._as(self.manager)
        too_long = client.post(f'/api/hr/overtime-review/{self.worker_row.id}/adjust/', {
            'started_at': '2026-10-29T18:00:00', 'ended_at': '2026-10-30T19:00:00', 'reason': 'x'})
        self.assertEqual(too_long.status_code, 400)
        self.assertIn('24 giờ', too_long.data['detail'])
        other = OvertimeSession.objects.create(
            source_type='construction', source_id=self.work.id, lead=self.lead, work_date=DAY,
            status=OvertimeSession.STATUS_CLOSED, started_at=_at(21), ended_at=_at(23),
        )
        OvertimeSessionMember.objects.create(session=other, user=self.worker, started_at=_at(21))
        overlap = client.post(f'/api/hr/overtime-review/{self.worker_row.id}/adjust/', {
            'started_at': '2026-10-29T18:00:00', 'ended_at': '2026-10-29T22:00:00', 'reason': 'x'})
        self.assertEqual(overlap.status_code, 400)
        self.assertIn('Trùng giờ', overlap.data['detail'])

    def _comp_setup(self):
        """Bật nghỉ bù từ OT; thợ có 2 lượt OT ngày thường trong tháng: 17–21h (4h) + 21–02h (5h) = 9h."""
        from datetime import time
        from app.models import OvertimePayRate, Timesheet
        from app.services import ot_policy

        OvertimePayRate.objects.create(effective_from=date(2026, 1, 1), weekday_rate=1.5, rest_day_rate=2,
                                       convert_enabled=True, convert_threshold_minutes=450)
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        day = date(2026, 10, 27)
        for source_id, start, end, hours in ((1, time(17), time(21), 4), (2, time(21), time(2), 5)):
            OvertimeRecord.objects.create(
                employee=self.worker, work_date=day, ot_start_time=start, ot_end_time=end, ot_hours=hours,
                source_type=OvertimeRecord.SourceType.REPAIR, source_id=source_id, note='Lịch',
            )
        return [Timesheet.objects.create(employee=self.worker, year=2026, month=10, day=d, status='FULL')
                for d in (28, 29, 30)]

    def _worker_totals(self):
        data = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).data
        return {row['employee_id']: row for row in data['employees']}[self.worker.id]

    def test_no_comp_off_keeps_all_ot(self):
        """Không ghi nghỉ bù → không đổi ra công: 9h vẫn là OT hệ số 1,5."""
        self._comp_setup()
        worker = self._worker_totals()
        self.assertEqual((worker['totals']['comp_days'], worker['totals']['left_weekday']), (0, 540))
        self.assertEqual(worker['comp']['pool'], 540)

    def test_comp_off_cells_drive_conversion(self):
        """B / BS / BC trên bảng chấm công → giờ ca (7,5h / 3,5h / 4h) ÷ 1,5 = 5h / 2,33h / 2,67h, CHỈ lấy OT ngày
        làm việc liền trước (2026-11-11): OT 27/10 nuôi nghỉ bù 28/10; 29, 30/10 không có OT hôm trước → bị chặn."""
        cells = self._comp_setup()
        data = self._as(self.manager).get('/api/hr/timesheets/comp-days/', {'year': 2026, 'month': 10}).data
        self.assertEqual(data['available'], {str(self.worker.id): {'28': 540}})
        self.assertEqual(data['needs']['28'], {'COMP': 300, 'COMP_MORNING': 140, 'COMP_AFTERNOON': 160})
        self.assertNotIn('25', data['needs'], 'Chủ nhật không nghỉ bù')
        url = '/api/hr/timesheets/bulk_update/'
        response = self._as(self.manager).post(url, {'updates': [
            {'id': cells[0].id, 'status': 'COMP'}, {'id': cells[1].id, 'status': 'COMP_MORNING'},
            {'id': cells[2].id, 'status': 'COMP_AFTERNOON'},
        ]}, format='json')
        self.assertEqual(len(response.data['updated']), 1)
        self.assertEqual(len(response.data['errors']), 2)  # 29, 30/10: ngày hôm trước không có OT
        worker = self._worker_totals()
        totals = worker['totals']
        self.assertEqual((totals['comp_days'], totals['comp_used']), (1, 300))
        self.assertEqual(totals['left_weekday'], 240, 'OT thừa của 27/10 giữ là OT, không dồn sang ngày sau')
        self.assertEqual(totals['ot'], totals['comp_used'] + totals['left_weekday'] + totals['left_rest_day']
                         + totals['left_holiday'])
        first = next(row for row in worker['rows'] if row['start'] == '17:00')
        self.assertEqual(first['conversion']['comp_used'], 240, 'OT trước dùng trước')

        # Người không có OT không ghi được B
        from app.models import Timesheet
        other = Timesheet.objects.create(employee=self.lead, year=2026, month=10, day=28, status='FULL')
        response = self._as(self.manager).post(url, {'updates': [{'id': other.id, 'status': 'COMP'}]}, format='json')
        self.assertEqual(len(response.data['errors']), 1)

    def test_comp_off_takes_only_previous_working_day(self):
        """Ảnh người dùng 2026-11-11: OT 9/11 8,25h, OT 10/11 7,75h, nghỉ bù B 10/11 + B 11/11 (cần 5h mỗi ô) →
        B 10/11 lấy OT 9/11 (còn 3,25h), B 11/11 lấy OT 10/11 (còn 2,75h) — không khấu trừ OT 9/11 cho 11/11.
        OT tối Thứ Bảy 7/11 không quy đổi được (Chủ nhật 8/11 không có giờ hành chính; Thứ Hai 9/11 lấy OT Chủ nhật
        — không có) → tính OT."""
        from datetime import time
        from app.models import OvertimePayRate, Timesheet
        from app.services import ot_policy

        OvertimePayRate.objects.create(effective_from=date(2026, 1, 1), weekday_rate=1.5, rest_day_rate=2,
                                       convert_enabled=True, convert_threshold_minutes=450)
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        for source_id, day, start, end, hours in ((11, 7, time(16), time(19), 3), (12, 9, time(19, 45), time(4), 8.25),
                                                  (13, 10, time(20), time(3, 45), 7.75)):
            OvertimeRecord.objects.create(
                employee=self.worker, work_date=date(2026, 11, day), ot_start_time=start, ot_end_time=end,
                ot_hours=hours, source_type=OvertimeRecord.SourceType.REPAIR, source_id=source_id, note='Lịch',
            )
        data = self._as(self.manager).get('/api/hr/timesheets/comp-days/', {'year': 2026, 'month': 11}).data
        self.assertEqual(data['available'][str(self.worker.id)], {'10': 495, '11': 465})
        for day in (10, 11):
            Timesheet.objects.create(employee=self.worker, year=2026, month=11, day=day, status='COMP')
        board = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 11}).data
        worker = {row['employee_id']: row for row in board['employees']}[self.worker.id]
        by_day = {row['work_date']: row for row in worker['rows']}
        self.assertEqual(by_day['2026-11-09']['conversion']['comp_used'], 300)
        self.assertEqual(by_day['2026-11-09']['conversion']['left']['weekday'], 195)
        self.assertEqual([item['day'] for item in by_day['2026-11-09']['comp_off']], ['2026-11-10'])
        self.assertEqual(by_day['2026-11-10']['conversion']['comp_used'], 300)
        self.assertEqual(by_day['2026-11-10']['conversion']['left']['weekday'], 165)
        self.assertEqual([item['day'] for item in by_day['2026-11-10']['comp_off']], ['2026-11-11'])
        self.assertEqual(by_day['2026-11-07']['conversion']['comp_used'], 0)
        self.assertEqual(by_day['2026-11-07']['conversion']['left']['weekday'], 180, 'OT Thứ Bảy giữ nguyên là OT')
        self.assertEqual(worker['totals']['comp_days'], 2)

        # B ngày 12/11 không có OT 11/11 → chặn (không lấy phần thừa của 9/11, 10/11)
        cell = Timesheet.objects.create(employee=self.worker, year=2026, month=11, day=12, status='FULL')
        response = self._as(self.manager).post('/api/hr/timesheets/bulk_update/', {'updates': [
            {'id': cell.id, 'status': 'COMP_MORNING'}]}, format='json')
        self.assertEqual(len(response.data['errors']), 1)

    def test_comp_switch_turned_on_mid_month_covers_whole_month(self):
        """Bật «Cho nghỉ bù từ giờ OT» áp dụng từ giữa tháng (15/10) → OT ngày 2/10 vẫn vào quỹ tháng 10."""
        from datetime import time
        from app.models import OvertimePayRate
        from app.services import ot_policy

        OvertimePayRate.objects.create(effective_from=date(2026, 10, 15), weekday_rate=1.5, rest_day_rate=2,
                                       convert_enabled=True, convert_threshold_minutes=450)
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        OvertimeRecord.objects.create(
            employee=self.worker, work_date=date(2026, 10, 2), ot_start_time=time(17), ot_end_time=time(20, 30),
            ot_hours=3.5, source_type=OvertimeRecord.SourceType.REPAIR, source_id=5, note='Lịch',
        )
        data = self._as(self.manager).get('/api/hr/timesheets/comp-days/', {'year': 2026, 'month': 10}).data
        self.assertEqual(data['available'][str(self.worker.id)], {'3': 210})

        # Ghi BS ngày 3/10 → dòng OT 2/10 bị trừ 3,5h ÷ 1,5 = 2,33h (còn 1,17h) và ghi rõ nghỉ bù cho ngày nào
        from app.models import Timesheet
        Timesheet.objects.create(employee=self.worker, year=2026, month=10, day=3, status='COMP_MORNING')
        board = self._as(self.viewer).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).data
        worker = {row['employee_id']: row for row in board['employees']}[self.worker.id]
        row = next(item for item in worker['rows'] if item['work_date'] == '2026-10-02')
        self.assertEqual(row['conversion']['left']['weekday'], 70)
        self.assertEqual(row['comp_off'], [{'day': '2026-10-03', 'code': 'BS', 'cell_days': 0.5, 'need': 140, 'minutes': 140,
                                            'days': 0.5, 'shift_label': 'ca sáng 08:00–11:30', 'shift_minutes': 210}])
        self.assertIn('Nghỉ bù BS 03/10 (ca sáng 08:00–11:30 = 3,5h): 3,5h ÷ 1,5 = 2,33h OT. '
                      'Còn lại: 3,5h − 2,33h = 1,17h × hệ số 1,5', row['conversion']['note'])
        self.assertEqual(worker['comp']['cells'][0]['sources'], ['2026-10-02'])
        self.assertEqual(worker['totals']['comp_days'], 0.5)
        self.assertEqual(worker['totals']['left_weekday'], 70)

    def test_board_needs_hr_attendance(self):
        self.assertEqual(self._as(self.stranger).get('/api/hr/overtime/board/', {'year': 2026, 'month': 10}).status_code, 403)

    def test_schedule_lists_sessions_for_work_schedule(self):
        response = self._as(self.viewer).get('/api/hr/overtime-review/schedule/', {'from': '2026-10-01', 'to': '2026-10-31'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        item = response.data[0]
        self.assertEqual((item['kind'], item['id'], item['work_date']), ('construction', self.work.id, '2026-10-29'))
        self.assertEqual({m['user_id'] for m in item['members']}, {self.lead.id, self.worker.id})
        self.assertEqual(self._as(self.stranger).get(
            '/api/hr/overtime-review/schedule/', {'from': '2026-10-01', 'to': '2026-10-31'}).status_code, 403)

class OvertimeSettingsTests(OvertimeApiBase):
    """Cài đặt OT trên UI: bật / tắt, loại ngày được bắt đầu, người thử, thông số."""

    def setUp(self):
        super().setUp()
        key = uuid4().hex[:6]
        self.manager = User.objects.create_user(
            username=f'otset_m_{key}', email=f'sm{key}@t.com', password='x', full_name='Quản lý',
            role=f'otset_m_{key}', permissions={'hr_attendance': {'view': True, 'edit': True}},
        )
        self.viewer = User.objects.create_user(
            username=f'otset_v_{key}', email=f'sv{key}@t.com', password='x', full_name='HR xem',
            role=f'otset_v_{key}', permissions={'hr_attendance': {'view': True}},
        )

    def _start(self, seed=21):
        return self._as(self.lead).post('/api/staff-tasks/overtime/start/', {
            **self.source, 'member_ids': str(self.lead.id), 'photo': _photo(seed),
        }, format='multipart')

    def test_escalation_recipients_must_be_reviewers(self):
        """Người nhận chuyển cấp trên sửa ở Bật & phạm vi (chỉ admin), phải nằm trong danh sách Người duyệt OT;
        lưu thành bản Quy định tính OT từ hôm nay."""
        from app.services import ot_policy, ot_reviewers

        self.addCleanup(ot_reviewers.clear_cache)
        self.addCleanup(ot_policy.clear_cache)
        admin = User.objects.create_user(username=f'otset_e_{uuid4().hex[:6]}', email=f'e{uuid4().hex[:6]}@t.com',
                                         password='x', full_name='QTV', role='admin')
        url = '/api/hr/overtime-review/settings/'
        self.assertEqual(self._as(self.manager).put(url, {'escalate_user_ids': [self.manager.id]}, format='json').status_code, 403)
        response = self._as(admin).put(url, {'reviewer_ids': [self.manager.id], 'escalate_user_ids': [admin.id]}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('Người duyệt OT', response.data['detail'])
        response = self._as(admin).put(url, {'reviewer_ids': [self.manager.id], 'escalate_user_ids': [self.manager.id]},
                                       format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['escalate_user_ids'], [self.manager.id])
        ot_policy.clear_cache()
        self.assertEqual(ot_policy.policy_for().escalate_user_ids, [self.manager.id])
        # Bỏ người đó khỏi danh sách duyệt mà vẫn để ở chuyển cấp trên → bị chặn
        self.assertEqual(self._as(admin).put(url, {'reviewer_ids': [admin.id]}, format='json').status_code, 400)

    def test_lead_options_not_duplicated_for_linked_account(self):
        """Người phụ trách có cả tài khoản đăng nhập lẫn hồ sơ nhân viên → chỉ hiện một dòng (hồ sơ);
        danh sách đã lưu bằng id tài khoản được quy về hồ sơ."""
        account = User.objects.create_user(
            username=f'otset_acc_{uuid4().hex[:6]}', email=f'acc{uuid4().hex[:6]}@t.com', password='x',
            full_name=self.lead.full_name, role=f'otset_acc_{uuid4().hex[:6]}', staff_profile=self.lead,
        )
        StaffTask.objects.create(
            source_type=StaffTask.SOURCE_CONSTRUCTION, source_id=self.work.id, assignee=account,
            role=StaffTask.ROLE_LEAD, status=StaffTask.STATUS_IN_PROGRESS, title='Sửa tủ 2', site_name='Tòa A',
        )
        enable_ot(self, pilot_lead_ids=[account.id])
        data = self._as(self.viewer).get('/api/hr/overtime-review/settings/').data
        ids = [row['id'] for row in data['lead_options']]
        self.assertIn(self.lead.id, ids)
        self.assertNotIn(account.id, ids)
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(data['settings']['pilot_lead_ids'], [self.lead.id])

    def test_get_and_put_settings_permissions(self):
        response = self._as(self.viewer).get('/api/hr/overtime-review/settings/')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['settings']['enabled'])
        self.assertFalse(response.data['can_edit'])
        self.assertEqual(response.data['work_hours']['end'], '17:00')
        self.assertIn(self.lead.id, [row['id'] for row in response.data['lead_options']])
        self.assertEqual(self._as(self.viewer).put('/api/hr/overtime-review/settings/', {'enabled': False}, format='json').status_code, 403)
        self.assertEqual(self._as(self.stranger).get('/api/hr/overtime-review/settings/').status_code, 403)

        response = self._as(self.manager).put('/api/hr/overtime-review/settings/', {
            'enabled': False, 'auto_approve_days': 5, 'auto_close_time': '07:30',
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(response.data['settings']['enabled'])
        self.assertEqual(response.data['settings']['auto_approve_days'], 5)
        self.assertEqual(response.data['settings']['auto_close_time'], '07:30')
        self.assertEqual(self._start().status_code, 400)

    def test_reviewer_list_admin_only(self):
        """Danh sách Người duyệt OT: chỉ admin sửa; chỉ người có quyền Duyệt OT; Telegram chỉ gửi người trong danh sách."""
        from app.services import ot_reviewers
        from app.services.telegram_overtime import _reviewer_chats

        self.addCleanup(ot_reviewers.clear_cache)
        admin = User.objects.create_user(
            username=f'otset_a_{uuid4().hex[:6]}', email=f'a{uuid4().hex[:6]}@t.com', password='x',
            full_name='Quản trị', role='admin', telegram_chat_id=f'9{uuid4().int % 10**8}',
        )
        User.objects.filter(pk=self.manager.pk).update(telegram_chat_id=f'8{uuid4().int % 10**8}')
        data = self._as(admin).get('/api/hr/overtime-review/settings/').data
        self.assertTrue(data['can_edit_reviewers'])
        self.assertIn(self.manager.id, [row['id'] for row in data['reviewer_options']])
        self.assertNotIn(self.viewer.id, [row['id'] for row in data['reviewer_options']])

        self.assertEqual(self._as(self.manager).put('/api/hr/overtime-review/settings/',
                                                    {'reviewer_ids': [self.manager.id]}, format='json').status_code, 403)
        self.assertEqual(self._as(admin).put('/api/hr/overtime-review/settings/',
                                             {'reviewer_ids': [self.viewer.id]}, format='json').status_code, 400)
        response = self._as(admin).put('/api/hr/overtime-review/settings/', {'reviewer_ids': [self.manager.id]}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['reviewer_ids'], [self.manager.id])
        chats = {person.id for person in _reviewer_chats()}
        self.assertIn(self.manager.id, chats)
        self.assertNotIn(admin.id, chats, 'Admin không trong danh sách → không nhận tin duyệt')

        self._as(admin).put('/api/hr/overtime-review/settings/', {'reviewer_ids': []}, format='json')
        self.assertIn(admin.id, {person.id for person in _reviewer_chats()}, 'Danh sách trống = như cũ')

    def test_put_validates_numbers(self):
        client = self._as(self.manager)
        self.assertEqual(client.put('/api/hr/overtime-review/settings/', {'confirm_hours': 0}, format='json').status_code, 400)
        self.assertEqual(client.put('/api/hr/overtime-review/settings/', {'auto_close_time': '25:99'}, format='json').status_code, 400)
        self.assertEqual(client.put('/api/hr/overtime-review/settings/', {'pilot_lead_ids': [999999999]}, format='json').status_code, 400)

    def test_weekday_after_hours_can_be_turned_off(self):
        enable_ot(self, allow_weekday=False)
        response = self._start()
        self.assertEqual(response.status_code, 400)
        self.assertIn('ngày làm việc', response.data['detail'])
        state = self._as(self.lead).get('/api/staff-tasks/overtime/', self.source).data
        self.assertIn('ngày làm việc', state['start_block'])

    def test_rest_day_and_holiday_switches(self):
        sunday = date(2026, 11, 1)
        ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=self.lead, work_date=sunday)
        self.now = timezone.make_aware(datetime(2026, 11, 1, 9, 0), timezone.get_current_timezone())
        enable_ot(self, allow_rest_day=False)
        self.assertEqual(self._start(22).status_code, 400)
        enable_ot(self, allow_rest_day=True)
        self.assertEqual(self._start(23).status_code, 201)

        holiday = date(2026, 11, 2)
        PublicHoliday.objects.get_or_create(date=holiday, defaults={'name': 'Nghỉ bù'})
        ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=self.worker, work_date=holiday)
        OvertimeSession.objects.update(status=OvertimeSession.STATUS_CANCELLED)
        self.now = timezone.make_aware(datetime(2026, 11, 2, 10, 0), timezone.get_current_timezone())
        enable_ot(self, allow_holiday=False)
        self.assertIn('ngày lễ', self._start(24).data['detail'])

    def test_pilot_list_limits_leads(self):
        enable_ot(self, pilot_lead_ids=[self.stranger.id])
        state = self._as(self.lead).get('/api/staff-tasks/overtime/', self.source).data
        self.assertFalse(state['is_lead'])
        self.assertEqual(self._start().status_code, 400)
        enable_ot(self, pilot_lead_ids=[self.lead.id])
        self.assertEqual(self._start(25).status_code, 201)

    def test_long_session_threshold_from_settings(self):
        enable_ot(self, long_session_hours=4)
        self._start()
        session = OvertimeSession.objects.get()
        self.now = _at(22, 30)
        self._as(self.lead).post(f'/api/staff-tasks/overtime/{session.id}/end/', {'photo': _photo(26)}, format='multipart')
        self.assertIn('over_12h', session.members.get(user=self.lead).flags)
