"""Sửa ca + Tăng ca hôm nay từ thẻ «Đội kỹ thuật hôm nay» (services/timeline_edit.py, chủ app chốt 2026-12-10)."""
from datetime import timedelta
from uuid import uuid4

from django.test import TestCase
from rest_framework.test import APIClient

from app.models import ConstructionWorkDailyStaffing, OvertimePlanCell, OvertimeSession, User
from app.services import timeline_edit
from app.services.work_schedule_board import build_board
from app.tests import test_telegram_overtime as tgo
from app.tests.test_telegram_overtime import DAY, _at


class TimelineEditTests(TestCase):
    setUp_base = tgo.TelegramOvertimeTests.setUp

    def setUp(self):
        self.setUp_base()
        self.now = _at(9)
        suffix = uuid4().hex[:8]
        self.planner = User.objects.create_user(
            username=f'tle_{suffix}', email=f'tle_{suffix}@t.com', password='x', full_name='Điều phối',
            role=f'tle_{suffix}', permissions={
                'assignments_construction': {'view': True, 'edit': True},
                'tasks': {'view': True, 'view_all': True},
                'ot_review': {'view': True, 'edit': True},
                'hr_schedule': {'view': True},
            },
        )
        self.viewer = User.objects.create_user(
            username=f'tlv_{suffix}', email=f'tlv_{suffix}@t.com', password='x', full_name='Chỉ xem',
            role=f'tlv_{suffix}', permissions={
                'assignments_construction': {'view': True},
                'tasks': {'view': True, 'view_all': True},
                'hr_schedule': {'view': True},
            },
        )

    def _apply(self, people, user=None):
        with self.captureOnCommitCallbacks(execute=True):
            return timeline_edit.apply(user or self.planner, 'construction', self.work.id, people)

    def _shifts(self):
        return dict(ConstructionWorkDailyStaffing.objects.filter(
            construction_work=self.work, work_date=DAY,
        ).values_list('user_id', 'shift'))

    def test_state_lists_today_shifts_and_permission(self):
        data = timeline_edit.state(self.planner, 'construction', [self.work.id])
        record = data['records'][0]
        self.assertTrue(record['can_edit'])
        self.assertEqual(set(record['shifts']), {str(self.lead.id), str(self.worker.id), str(self.worker2.id)})
        self.assertTrue(data['ot_enabled'])
        self.assertFalse(timeline_edit.state(self.viewer, 'construction', [self.work.id])['records'][0]['can_edit'])

    def test_group_row_changes_shift_for_everyone_and_keeps_others(self):
        self._apply([{'user_id': self.worker.id, 'shift': 'am'}, {'user_id': self.worker2.id, 'shift': 'am'}])
        shifts = self._shifts()
        self.assertEqual(shifts[self.worker.id], 'am')
        self.assertEqual(shifts[self.worker2.id], 'am')
        self.assertEqual(shifts[self.lead.id], 'full', 'Người khác của ngày giữ nguyên')

    def test_night_only_moves_person_to_overtime_and_board_still_shows_them(self):
        result = self._apply([{'user_id': self.worker.id, 'shift': None, 'ot': {'start': '19:00', 'end': '23:00'}}])
        self.assertNotIn(self.worker.id, self._shifts())
        cell = OvertimePlanCell.objects.get(user=self.worker, work_date=DAY)
        self.assertEqual((cell.planned_start.hour, cell.planned_end.hour), (19, 23))
        self.assertEqual(OvertimeSession.objects.exclude(status=OvertimeSession.STATUS_CANCELLED).count(), 1)
        self.assertEqual(result['state']['records'][0]['ot'][str(self.worker.id)]['start'], '19:00')

        board = build_board(date_from=DAY, date_to=DAY)
        people = {p['user_id']: p for job in board['days'][0]['jobs'] for p in job['people']}
        self.assertTrue(people[self.worker.id]['ot_only'])
        self.assertEqual(people[self.worker.id]['ot_plan'], {'start': '19:00', 'end': '23:00'})
        self.assertFalse(people[self.worker2.id].get('ot_only'))

        # Bỏ Tăng ca = gỡ ô, phiếu A hủy
        self._apply([{'user_id': self.worker.id, 'ot': None}])
        self.assertFalse(OvertimePlanCell.objects.filter(user=self.worker).exists())
        self.assertFalse(OvertimeSession.objects.exclude(status=OvertimeSession.STATUS_CANCELLED).exists())

    def test_needs_edit_permission_and_today_only(self):
        with self.assertRaises(timeline_edit.EditError) as ctx:
            self._apply([{'user_id': self.worker.id, 'shift': 'pm'}], user=self.viewer)
        self.assertEqual(ctx.exception.status, 403)
        with self.assertRaises(timeline_edit.EditError):
            timeline_edit.apply(self.planner, 'construction', self.work.id,
                                [{'user_id': self.worker.id, 'shift': 'pm'}], day=DAY + timedelta(days=1))
        self.assertEqual(self._shifts()[self.worker.id], 'full')

    def test_bad_overtime_rolls_back_shift_change(self):
        with self.assertRaises(timeline_edit.EditError):
            self._apply([{'user_id': self.worker.id, 'shift': 'am', 'ot': {'start': '19:00', 'end': '19:00'}}])
        self.assertEqual(self._shifts()[self.worker.id], 'full', 'Lỗi Tăng ca → không ghi ca')

    def test_api(self):
        client = APIClient()
        client.force_authenticate(self.planner)
        res = client.get('/api/work-schedule/board/day-edit/', {'kind': 'construction', 'ids': str(self.work.id)})
        self.assertEqual(res.status_code, 200, res.data)
        with self.captureOnCommitCallbacks(execute=True):
            res = client.post('/api/work-schedule/board/day-edit/', {
                'kind': 'construction', 'record_id': self.work.id,
                'people': [{'user_id': self.worker.id, 'shift': 'pm'}],
            }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self._shifts()[self.worker.id], 'pm')
        client.force_authenticate(self.viewer)
        res = client.post('/api/work-schedule/board/day-edit/', {
            'kind': 'construction', 'record_id': self.work.id,
            'people': [{'user_id': self.worker.id, 'shift': 'am'}],
        }, format='json')
        self.assertEqual(res.status_code, 403)
