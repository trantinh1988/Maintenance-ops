"""Phiếu OT theo đặc tả v1.0 (GĐ2): nguồn, trạng thái duyệt, ngưỡng B2, tối thiểu gọi ra + gộp cụm,
hoàn tất / quản lý xem lại, không tự duyệt, nhắc duyệt và chuyển cấp trên."""
import tempfile
from datetime import date, datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone

from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    OvertimeRecord,
    OvertimeSession,
    OvertimeSessionMember,
    StaffTask,
    User,
)
from app.services import ot_policy
from app.services import overtime_sessions as ot
from app.tests.test_overtime_sessions import _scene, _upload, enable_ot

DAY = date(2026, 10, 29)  # Thứ Năm


def at(hh, mm=0, day=DAY):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hh, mm), timezone.get_current_timezone())


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class OvertimeTicketTests(TestCase):
    def _person(self, name):
        suffix = uuid4().hex[:8]
        return User.objects.create_user(
            username=f'tk_{suffix}', email=f'tk_{suffix}@t.com', password='x', full_name=name,
            role='technician', employee_code=f'TK{suffix}', department='Kỹ thuật',
        )

    def setUp(self):
        enable_ot(self)
        ot_policy.clear_cache()
        self.addCleanup(ot_policy.clear_cache)
        self.lead = self._person('Trưởng nhóm')
        self.worker = self._person('Thợ A')
        suffix = uuid4().hex[:8]
        self.manager = User.objects.create_user(
            username=f'tk_mgr_{suffix}', email=f'tk_mgr_{suffix}@t.com', password='x', full_name='Quản lý',
            role=f'tk_mgr_{suffix}', permissions={'hr_attendance': {'view': True, 'edit': True}},
        )
        self.work = ConstructionWork.objects.create(
            name='Tủ điện', building_name='Tòa A', leader=self.lead,
            start_date=DAY, end_date=DAY + timedelta(days=3), status='in_progress',
        )
        for person in (self.lead, self.worker):
            ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=person, work_date=DAY)
        StaffTask.objects.create(
            source_type='construction', source_id=self.work.id, assignee=self.lead, role=StaffTask.ROLE_LEAD,
            status=StaffTask.STATUS_IN_PROGRESS, title='Tủ điện', site_name='Tòa A',
        )
        self.seed = 100

    def _photo(self):
        self.seed += 1
        return _upload(_scene(self.seed))

    def _ticket(self, source, **extra):
        return ot.create_ticket(
            self.manager, source_type='construction', source_id=self.work.id, lead=self.lead,
            member_ids=[self.lead.id, self.worker.id], ot_source=source, work_date=DAY, now=at(16), **extra,
        )

    def _run(self, ticket, start, end):
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._photo(), ticket_id=ticket.id, now=start)
        return ot.close_session(self.lead, ticket.id, photo=self._photo(), now=end)

    # ---------------------------------------------------------------- nguồn + ngưỡng + tối thiểu

    def test_default_approval_by_source(self):
        self.assertEqual(self._ticket('A').approval, OvertimeSession.APPROVAL_PRE)
        self.assertEqual(ot.default_approval('construction', 'B1'), OvertimeSession.APPROVAL_POST)
        self.assertEqual(ot.default_approval('incident', 'B2'), OvertimeSession.APPROVAL_POST)
        self.assertEqual(ot.default_approval('repair', 'B2'), OvertimeSession.APPROVAL_PENDING)
        self.assertEqual(ot.default_approval('construction', 'B3'), OvertimeSession.APPROVAL_PRE)

    def test_b2_below_threshold_cancels_without_confirmation(self):
        """Tiêu chí 5: B2 làm 16:30 → 17:20 → phiếu hủy, không yêu cầu xác nhận."""
        session = ot.open_session(self.lead, source_type='construction', source_id=self.work.id,
                                  member_ids=[self.lead.id], photo=self._photo(), now=at(17, 0))
        session = ot.close_session(self.lead, session.id, photo=self._photo(), now=at(17, 20))
        self.assertEqual(session.status, OvertimeSession.STATUS_CANCELLED)
        self.assertIn('ngưỡng', session.cancel_reason)
        self.assertEqual(ot.summary_status(session), 'cancelled')
        from app.services.telegram_overtime import send_confirmations
        self.assertEqual(send_confirmations('token', session), 0)

    def test_urgent_callout_minimum_and_cluster(self):
        """Tiêu chí 6 + 7: gọi ra 21:00 → 21:20 = 2 giờ; hai lần gọi cách 40 phút áp tối thiểu một lần."""
        first = self._run(self._ticket('B1', approval=OvertimeSession.APPROVAL_POST), at(21), at(21, 20))
        lead_row = first.members.get(user=self.lead)
        self.assertEqual((lead_row.actual_minutes, lead_row.bonus_minutes, lead_row.ot_minutes), (20, 100, 120))
        self.assertEqual(first.approval, OvertimeSession.APPROVAL_POST)

        second = self._run(self._ticket('B1'), at(22, 0), at(22, 45))
        lead_row.refresh_from_db()
        last = second.members.get(user=self.lead)
        self.assertEqual(lead_row.bonus_minutes, 0, 'Phần bù chuyển sang phiếu cuối cụm')
        self.assertEqual(lead_row.actual_minutes + last.actual_minutes + last.bonus_minutes, 120)

    def test_rejected_or_cancelled_call_gives_bonus_back(self):
        """Lần gọi cuối cụm bị từ chối / bị hủy → phần bù tối thiểu quay về lần gọi còn lại, không mất."""
        first = self._run(self._ticket('B1'), at(21), at(21, 20))
        second = self._run(self._ticket('B1'), at(22, 0), at(22, 45))
        lead_first = first.members.get(user=self.lead)
        lead_second = second.members.get(user=self.lead)
        self.assertEqual(lead_first.bonus_minutes, 0)

        ot.review(self.manager, lead_second.id, approve=False, note='Không có việc')
        lead_first.refresh_from_db()
        lead_second.refresh_from_db()
        self.assertEqual(lead_second.bonus_minutes, 0)
        self.assertEqual((lead_first.actual_minutes, lead_first.bonus_minutes), (20, 100))

        # Duyệt lại → cụm gộp như cũ
        ot.review(self.manager, lead_second.id, approve=True)
        lead_first.refresh_from_db()
        self.assertEqual(lead_first.bonus_minutes, 0)

        # Hủy cả phiếu thứ hai → bù về phiếu đầu
        ot.cancel_session(self.manager, second.id, reason='Trùng')
        lead_first.refresh_from_db()
        self.assertEqual(lead_first.ot_minutes, 120)

    def test_requested_with_travel_gets_minimum_without_travel_not(self):
        travel = self._run(self._ticket('B3', must_travel=True), at(20), at(20, 30))
        self.assertEqual(travel.members.get(user=self.lead).ot_minutes, 120)
        stay = self._run(self._ticket('B3'), at(23), at(23, 30))
        self.assertEqual(stay.members.get(user=self.lead).ot_minutes, 30)

    # ---------------------------------------------------------------- hoàn tất / quản lý xem lại

    def test_pre_approved_completes_on_confirmation(self):
        session = self._run(self._ticket('A', planned_start=at(19)), at(19), at(21))
        self.assertEqual(ot.summary_status(session), 'awaiting_confirm')
        row = session.members.get(user=self.lead)
        ot.confirm(self.lead, row.id, agreed=True)
        row.refresh_from_db()
        self.assertEqual(row.review_status, OvertimeSessionMember.REVIEW_AUTO_APPROVED)
        self.assertTrue(OvertimeRecord.objects.filter(employee=self.lead).exists())
        self.assertEqual(ot.summary_status(session, row), 'complete')

    def test_off_plan_flag_sends_to_manager_review(self):
        session = self._run(self._ticket('A', planned_start=at(19)), at(20, 30), at(22))
        row = session.members.get(user=self.lead)
        self.assertIn(ot.FLAG_OFF_PLAN, row.flags)
        ot.confirm(self.lead, row.id, agreed=True)
        row.refresh_from_db()
        self.assertEqual(row.review_status, OvertimeSessionMember.REVIEW_PENDING)
        self.assertEqual(ot.summary_status(session, row), 'manager_review')

    def test_post_approval_needs_ticket_approval_once(self):
        session = self._run(self._ticket('B1'), at(19), at(22))
        for row in session.members.all():
            ot.confirm(row.user, row.id, agreed=True)
        self.assertFalse(OvertimeRecord.objects.exists())
        with self.assertRaises(ot.OvertimeError):
            ot.approve_ticket(self.lead, session.id, approve=True)
        ot.approve_ticket(self.manager, session.id, approve=True)
        self.assertEqual(OvertimeRecord.objects.count(), 2)
        with self.assertRaises(ot.OvertimeError):
            ot.approve_ticket(self.manager, session.id, approve=True)

    def test_pending_ticket_waits_then_can_start(self):
        """Tiêu chí 4: chờ duyệt quá 30 phút thì nhân viên vẫn bắt đầu được."""
        ticket = self._ticket('B2', approval=OvertimeSession.APPROVAL_PENDING)
        OvertimeSession.objects.filter(pk=ticket.pk).update(created_at=at(16, 30))
        with self.assertRaises(ot.OvertimeError):
            ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                            photo=self._photo(), ticket_id=ticket.id, now=at(16, 50))
        started = ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                                  photo=self._photo(), ticket_id=ticket.id, now=at(17, 5))
        self.assertEqual(started.status, OvertimeSession.STATUS_OPEN)
        self.assertEqual(ot.summary_status(started), 'active')

    def test_reject_before_and_after_start(self):
        before = self._ticket('B2', approval=OvertimeSession.APPROVAL_PENDING)
        self.assertEqual(ot.summary_status(before), 'pending_approval')
        with self.assertRaises(ot.OvertimeError):
            ot.approve_ticket(self.manager, before.id, approve=False)
        ot.approve_ticket(self.manager, before.id, approve=False, note='Không cần ở lại')
        before.refresh_from_db()
        self.assertEqual(before.status, OvertimeSession.STATUS_CANCELLED, 'Từ chối khi chưa làm = hủy phiếu')
        self.assertIn('Không cần ở lại', before.cancel_reason)
        self.assertEqual(ot.summary_status(before), 'cancelled')
        with self.assertRaises(ot.OvertimeError):
            ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                            photo=self._photo(), ticket_id=before.id, now=at(18))

        # Đã làm xong: từ chối phiếu = từ chối giờ của mọi người còn chờ; người đã duyệt giữ nguyên
        after = self._run(self._ticket('B1'), at(19), at(21))
        worker_row = after.members.get(user=self.worker)
        ot.approve_ticket(self.manager, after.id, approve=True)
        ot.review(self.manager, worker_row.id, approve=True)
        self.assertTrue(OvertimeRecord.objects.filter(employee=self.worker).exists())
        ot.approve_ticket(self.manager, after.id, approve=False, note='Sai việc')
        row = after.members.get(user=self.lead)
        self.assertEqual(row.review_status, OvertimeSessionMember.REVIEW_REJECTED)
        self.assertEqual(row.review_note, 'Sai việc')
        self.assertFalse(OvertimeRecord.objects.filter(employee=self.lead).exists())
        worker_row.refresh_from_db()
        self.assertEqual(worker_row.review_status, OvertimeSessionMember.REVIEW_APPROVED)

    def test_forgot_to_start_goes_to_manager_review(self):
        """Phiếu đã duyệt nhưng không ai bấm Bắt đầu: sáng hôm sau tự đóng + cờ, 0 giờ; quản lý ghi giờ cả phiếu
        (theo xác minh) rồi duyệt. Phiếu còn Chờ duyệt mà không bắt đầu → hủy."""
        approved = self._ticket('B2', approval=OvertimeSession.APPROVAL_APPROVED, planned_start=at(17, 30),
                                planned_end=at(19))
        waiting = ot.create_ticket(
            self.manager, source_type='construction', source_id=self.work.id, lead=self.lead,
            member_ids=[self.lead.id], ot_source='B2', work_date=DAY, now=at(16),
            planned_start=at(20), planned_end=at(21), approval=OvertimeSession.APPROVAL_PENDING,
        )
        self.assertEqual(ot.run_due(at(5, day=DAY + timedelta(days=1)))['missing_start'], [], 'Chưa tới hạn chót')
        due = ot.run_due(at(7, day=DAY + timedelta(days=1)))
        self.assertEqual(due['missing_start'], [approved.id])
        approved.refresh_from_db()
        waiting.refresh_from_db()
        self.assertEqual(approved.status, OvertimeSession.STATUS_AUTO_CLOSED)
        self.assertEqual(ot.summary_status(approved), 'manager_review')
        self.assertEqual(waiting.status, OvertimeSession.STATUS_CANCELLED)

        row = approved.members.get(user=self.worker)
        self.assertIn(ot.FLAG_MISSING_START, row.flags)
        with self.assertRaises(ot.OvertimeError):
            ot.review(self.manager, row.id, approve=True)  # 0 giờ → phải ghi giờ trước

        with self.assertRaises(ot.OvertimeError):
            ot.adjust_ticket(self.lead, approved.id, started_at=at(17), ended_at=at(19), reason='x')  # không phải người duyệt
        ot.adjust_ticket(self.manager, approved.id, started_at=at(17), ended_at=at(19), reason='Camera công trình')
        approved.refresh_from_db()
        self.assertEqual(approved.started_at, at(17))
        for member in approved.members.all():
            self.assertEqual(member.ot_minutes, 120)
            self.assertIn(ot.FLAG_ADJUSTED, member.flags)
            ot.review(self.manager, member.id, approve=True)
        self.assertEqual(OvertimeRecord.objects.filter(work_date=DAY).count(), 2)

    def _reviewer_list(self, *people):
        from app.models import OvertimeReviewer
        from app.services import ot_reviewers

        OvertimeReviewer.objects.all().delete()
        for person in people:
            OvertimeReviewer.objects.create(user=person)
        ot_reviewers.clear_cache()
        self.addCleanup(ot_reviewers.clear_cache)

    def test_reviewer_list_limits_who_can_review(self):
        """Có danh sách Người duyệt OT → chỉ người trong danh sách (còn quyền) duyệt được; trống = như cũ."""
        other = User.objects.create_user(
            username=f'tk_m2_{uuid4().hex[:6]}', email=f'm2{uuid4().hex[:6]}@t.com', password='x', full_name='QL 2',
            role=f'tk_m2_{uuid4().hex[:6]}', permissions={'hr_attendance': {'view': True, 'edit': True}},
        )
        self.assertTrue(ot.can_review(self.manager) and ot.can_review(other))
        self._reviewer_list(other)
        self.assertFalse(ot.can_review(self.manager))
        self.assertTrue(ot.can_review(other))
        session = self._run(self._ticket('B1'), at(19), at(21))
        with self.assertRaises(ot.OvertimeError):
            ot.approve_ticket(self.manager, session.id, approve=True)
        ot.approve_ticket(other, session.id, approve=True)

    def test_no_self_approval_even_for_admin(self):
        """Người duyệt nằm trong phiếu: duyệt phiếu được nhưng dòng của chính mình không tự hoàn tất / không tự duyệt,
        không tự chỉnh giờ — người duyệt khác xử lý."""
        boss = User.objects.create_user(
            username=f'tk_ad_{uuid4().hex[:6]}', email=f'ad{uuid4().hex[:6]}@t.com', password='x', full_name='Admin',
            role='admin', department='Kỹ thuật',
        )
        ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=boss, work_date=DAY)
        ticket = ot.create_ticket(
            boss, source_type='construction', source_id=self.work.id, lead=self.lead,
            member_ids=[self.lead.id, boss.id], ot_source='B3', work_date=DAY, now=at(16), planned_start=at(19),
        )
        session = self._run(ticket, at(19), at(21))
        own = session.members.get(user=boss)
        lead_row = session.members.get(user=self.lead)
        ot.confirm(boss, own.id, agreed=True)
        ot.confirm(self.lead, lead_row.id, agreed=True)
        own.refresh_from_db()
        lead_row.refresh_from_db()
        self.assertEqual(lead_row.review_status, OvertimeSessionMember.REVIEW_AUTO_APPROVED)
        self.assertEqual(own.review_status, OvertimeSessionMember.REVIEW_PENDING, 'Tự lập phiếu duyệt trước cho mình')
        self.assertIn(ot.FLAG_SELF_REVIEW, own.flags)
        with self.assertRaises(ot.OvertimeError):
            ot.review(boss, own.id, approve=True)
        with self.assertRaises(ot.OvertimeError):
            ot.adjust(boss, own.id, started_at=at(18), ended_at=at(22), reason='x')
        ot.review(self.manager, own.id, approve=True)  # người duyệt khác
        own.refresh_from_db()
        self.assertEqual(own.review_status, OvertimeSessionMember.REVIEW_APPROVED)

    def test_ticket_approved_by_member_does_not_settle_own_row(self):
        manager_profile_row = self._ticket('B1')
        ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=self.manager, work_date=DAY)
        OvertimeSessionMember.objects.create(session=manager_profile_row, user=self.manager)
        session = self._run(manager_profile_row, at(19), at(21))
        for row in session.members.all():
            ot.confirm(row.user, row.id, agreed=True)
        ot.approve_ticket(self.manager, session.id, approve=True)
        own = session.members.get(user=self.manager)
        self.assertEqual(own.review_status, OvertimeSessionMember.REVIEW_PENDING)
        self.assertEqual(session.members.get(user=self.lead).review_status, OvertimeSessionMember.REVIEW_AUTO_APPROVED)

    def _policy(self, **values):
        from app.models import OvertimePolicy

        OvertimePolicy.objects.update_or_create(effective_from=date(2026, 1, 1), defaults=values)
        ot_policy.clear_cache()

    def test_shift_break_weekday_night_and_off_day(self):
        """Nghỉ giữa ca theo Cài đặt OT: ngày thường làm từ 4h trừ 30 phút; ngày nghỉ làm từ 6h trừ 60 phút."""
        self._policy(weekday_break_minutes=30, weekday_break_after_minutes=240,
                     offday_break_minutes=60, offday_break_after_minutes=360)
        night = self._run(self._ticket('A', planned_start=at(21), planned_end=at(3, day=DAY + timedelta(days=1))),
                          at(21), at(3, day=DAY + timedelta(days=1)))
        row = night.members.get(user=self.lead)
        self.assertEqual(row.ot_weekday_minutes, 330)  # 6h − 30 phút
        self.assertLess(row.night_minutes, 300)
        sunday = date(2026, 11, 1)
        for person in (self.lead, self.worker):
            ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=person, work_date=sunday)
        ticket = ot.create_ticket(self.manager, source_type='construction', source_id=self.work.id, lead=self.lead,
                                  member_ids=[self.lead.id], ot_source='A', work_date=sunday, now=at(16),
                                  planned_start=at(13, day=sunday), planned_end=at(20, day=sunday))
        session = self._run(ticket, at(13, day=sunday), at(20, day=sunday))
        self.assertEqual(session.members.get(user=self.lead).ot_rest_day_minutes, 360)  # 7h − 60 phút

    def test_pre_approved_without_planned_end_flags_long_run(self):
        self._policy(open_end_flag_minutes=120)
        session = self._run(self._ticket('B3', planned_start=at(19)), at(19), at(22))
        row = session.members.get(user=self.lead)
        self.assertIn(ot.FLAG_OPEN_END, row.flags)
        ot.confirm(self.lead, row.id, agreed=True)
        row.refresh_from_db()
        self.assertEqual(row.review_status, OvertimeSessionMember.REVIEW_PENDING)

    def test_plan_cell_by_non_reviewer_needs_approval(self):
        """Ô Tăng ca do người chỉ có quyền Sửa lưới lập → phiếu A Chờ duyệt; người duyệt lập → Duyệt trước."""
        from app.services import ot_plan

        editor = User.objects.create_user(
            username=f'tk_ed_{uuid4().hex[:6]}', email=f'ed{uuid4().hex[:6]}@t.com', password='x', full_name='Sửa lưới',
            role=f'tk_ed_{uuid4().hex[:6]}', permissions={'assignments_construction': {'view': True, 'edit': True}},
        )
        self.assertFalse(ot.can_review(editor))
        change = {'user_id': self.worker.id, 'work_date': DAY.isoformat(), 'planned_start': '19:00', 'planned_end': '21:00'}
        with patch('app.services.staff_task_service.user_can_see_source', return_value=True):
            ot_plan.save_cells(editor, source_type='construction', source_id=self.work.id, changes=[change], now=at(9))
        ticket = OvertimeSession.objects.get(ot_source='A', status=OvertimeSession.STATUS_PLANNED)
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_PENDING)

    def test_no_auto_agree_without_telegram(self):
        session = self._run(self._ticket('A', planned_start=at(19), planned_end=at(21)), at(19), at(21))
        ot.run_due(at(23) + timedelta(days=2))
        row = session.members.get(user=self.worker)
        self.assertEqual(row.confirm_status, OvertimeSessionMember.CONFIRM_PENDING)
        self.assertIn(ot.FLAG_NO_CONFIRM, row.flags)
        self.assertEqual(ot.summary_status(session, row), 'manager_review')
        User.objects.filter(pk=self.lead.pk).update(telegram_chat_id='12345')
        ot.run_due(at(23) + timedelta(days=2))
        lead_row = session.members.get(user=self.lead)
        self.assertEqual(lead_row.confirm_status, OvertimeSessionMember.CONFIRM_AUTO)

    def test_member_join_counts_from_join_time(self):
        """«Có người đến»: người vào lúc 20:00 tính 20:00 → 21:00, không tính từ đầu phiếu 19:00."""
        late = self._person('Thợ đến muộn')
        ConstructionWorkDailyStaffing.objects.create(construction_work=self.work, user=late, work_date=DAY)
        ticket = self._ticket('A', planned_start=at(19), planned_end=at(21))
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._photo(), ticket_id=ticket.id, now=at(19))
        self.assertIn(late.id, [p.id for p in ot.join_candidates(ticket)])
        with self.assertRaises(ot.OvertimeError):
            ot.member_join(self.worker, ticket.id, late.id, now=at(20))  # không phải người phụ trách
        ot.member_join(self.lead, ticket.id, late.id, now=at(20))
        with self.assertRaises(ot.OvertimeError):
            ot.member_join(self.lead, ticket.id, late.id, now=at(20, 5))  # đã có trong phiên
        session = ot.close_session(self.lead, ticket.id, photo=self._photo(), now=at(21))
        self.assertEqual(session.members.get(user=late).ot_minutes, 60)
        self.assertEqual(session.members.get(user=self.lead).ot_minutes, 120)

    def test_on_leave_flag_from_timesheet(self):
        from app.models import Timesheet

        Timesheet.objects.create(employee=self.worker, year=DAY.year, month=DAY.month, day=DAY.day, status='LEAVE')
        session = self._run(self._ticket('A', planned_start=at(19), planned_end=at(21)), at(19), at(21))
        self.assertIn(ot.FLAG_ON_LEAVE, session.members.get(user=self.worker).flags)
        self.assertNotIn(ot.FLAG_ON_LEAVE, session.members.get(user=self.lead).flags)

    def test_comp_off_day_is_not_on_leave(self):
        """Nghỉ bù (B) giờ hành chính hôm nay bằng OT hôm trước → tối nay làm OT vẫn tính, không gắn cờ nghỉ."""
        from app.models import Timesheet

        Timesheet.objects.create(employee=self.worker, year=DAY.year, month=DAY.month, day=DAY.day, status='COMP')
        session = self._run(self._ticket('A', planned_start=at(19), planned_end=at(21)), at(19), at(21))
        member = session.members.get(user=self.worker)
        self.assertNotIn(ot.FLAG_ON_LEAVE, member.flags)
        self.assertGreater(member.ot_minutes, 0)

    def test_comp_off_marked_after_start_clears_leave_flag(self):
        """Ảnh 2026-11-11: phiếu bắt đầu khi ô còn X → cờ «Trùng ngày nghỉ»; đổi ô sang B → cờ tự gỡ."""
        from app.models import Timesheet

        cell = Timesheet.objects.create(employee=self.worker, year=DAY.year, month=DAY.month, day=DAY.day,
                                        status='LEAVE')
        ticket = self._ticket('A', planned_start=at(19), planned_end=at(21))
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._photo(), ticket_id=ticket.id, now=at(19))
        member = ticket.members.get(user=self.worker)
        self.assertIn(ot.FLAG_ON_LEAVE, member.flags)
        with self.captureOnCommitCallbacks(execute=True):
            cell.status = 'COMP'
            cell.save()
        member.refresh_from_db()
        self.assertNotIn(ot.FLAG_ON_LEAVE, member.flags)

    def test_reject_while_open_only_flags(self):
        ticket = self._ticket('B1')
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._photo(), ticket_id=ticket.id, now=at(19))
        ot.approve_ticket(self.manager, ticket.id, approve=False, note='Không cần')
        row = ticket.members.get(user=self.lead)
        self.assertIn(ot.FLAG_REJECTED_STARTED, row.flags)
        self.assertEqual(row.review_status, OvertimeSessionMember.REVIEW_PENDING)

    def test_bulk_approve_rolls_back_ticket_when_member_fails(self):
        """Dòng lỗi ở bước duyệt người → phiếu cũng không được duyệt (một dòng = một giao dịch)."""
        ticket = self._ticket('B1')
        ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                        photo=self._photo(), ticket_id=ticket.id, now=at(19))
        OvertimeSession.objects.filter(pk=ticket.pk).update(status=OvertimeSession.STATUS_AUTO_CLOSED)
        OvertimeSessionMember.objects.filter(session=ticket).update(
            ot_weekday_minutes=0, ot_rest_day_minutes=0, ot_holiday_minutes=0, bonus_minutes=0)
        row = ticket.members.get(user=self.lead)
        result = ot.bulk_approve(self.manager, [row.id])
        self.assertEqual(result['approved'], [])
        self.assertIn('Chỉnh giờ', result['skipped'][0]['reason'])
        ticket.refresh_from_db()
        self.assertEqual(ticket.approval, OvertimeSession.APPROVAL_POST)

    def test_overlap_planned_tickets_rejected(self):
        self._ticket('A', planned_start=at(19), planned_end=at(21))
        with self.assertRaises(ot.OvertimeError):
            self._ticket('A', planned_start=at(20), planned_end=at(22))
        self._ticket('A', planned_start=at(21, 30), planned_end=at(22, 30))

    # ---------------------------------------------------------------- nhắc duyệt / chuyển cấp trên

    def test_review_reminders_and_escalation_without_auto_approve(self):
        """Tiêu chí 13: Duyệt sau không ai duyệt sau 3 ngày → không tự duyệt; nhắc 24 giờ, chuyển cấp trên 48 giờ."""
        ot_policy.save_policy(self.manager, date(2026, 1, 1), {'escalate_user_ids': [self.manager.id]})
        session = self._run(self._ticket('B1'), at(19), at(22))
        self.assertEqual(ot.due_review_reminders(at(21, day=DAY + timedelta(days=1))), [])
        reminders = ot.due_review_reminders(at(22, 5, day=DAY + timedelta(days=1)))
        self.assertEqual([s.id for s in reminders], [session.id])
        ot.mark_review_reminded(session, at(22, 5, day=DAY + timedelta(days=1)))
        self.assertEqual(ot.due_review_reminders(at(23, day=DAY + timedelta(days=1))), [])
        self.assertEqual(ot.due_escalations(at(21, day=DAY + timedelta(days=2))), [])
        escalations = ot.due_escalations(at(22, 5, day=DAY + timedelta(days=2)))
        self.assertEqual([s.id for s in escalations], [session.id])
        self.assertEqual(ot.escalate_user_ids(session), [self.manager.id])
        ot.mark_review_reminded(session, escalated=True)
        self.assertEqual(ot.due_escalations(at(9, day=DAY + timedelta(days=5))), [])
        ot.run_due(now=at(9, day=DAY + timedelta(days=5)))
        self.assertFalse(session.members.filter(review_status__in=ot.APPROVED).exists())

    def test_policy_version_is_stored_on_ticket(self):
        policy = ot_policy.save_policy(self.manager, date(2026, 1, 1), {'rounding_minutes': 0})
        session = self._run(self._ticket('A'), at(19), at(20, 7))
        self.assertEqual(session.policy_id, policy.id)
        self.assertEqual(session.members.get(user=self.lead).ot_minutes, 67)

