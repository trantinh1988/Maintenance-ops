"""Phiếu OT theo đặc tả v1.0 (GĐ2): nguồn, trạng thái duyệt, ngưỡng B2, tối thiểu gọi ra + gộp cụm,
hoàn tất / quản lý xem lại, không tự duyệt, nhắc duyệt và chuyển cấp trên."""
import tempfile
from datetime import date, datetime, timedelta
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
        self.assertEqual(ot.summary_status(before), 'cancelled')
        with self.assertRaises(ot.OvertimeError):
            ot.open_session(self.lead, source_type='construction', source_id=self.work.id, member_ids=[],
                            photo=self._photo(), ticket_id=before.id, now=at(18))

        after = self._run(self._ticket('B1'), at(19), at(21))
        ot.approve_ticket(self.manager, after.id, approve=False, note='Sai việc')
        row = after.members.get(user=self.lead)
        self.assertIn(ot.FLAG_REJECTED_STARTED, row.flags)
        self.assertEqual(row.ot_minutes, 120, 'Không tự hủy giờ đã làm')
        self.assertEqual(ot.summary_status(after, row), 'manager_review')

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

