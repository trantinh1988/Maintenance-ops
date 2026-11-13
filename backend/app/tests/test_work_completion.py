"""Xác nhận hoàn thành (services/work_completion.py, chốt 2026-11-13).

Ví dụ người dùng: việc 8:00–11:30 ngày 13/11/2026, anh Công phụ trách, lưới ca S.
- Xác nhận 13:00 cùng ngày / sáng hôm sau / quản lý xác nhận thay → giờ hoàn thành = 11:30 (kế hoạch),
  lưới giữ nguyên; ghi lại ai xác nhận, lúc nào.
- Xác nhận sớm 10:00 → giờ hoàn thành 10:00 (xong sớm, như cũ).
- Nhập giờ «Hoàn thành lúc» → giữ giờ đó; muộn hơn kế hoạch thì mở khung, người làm phần kéo dài do người
  xác nhận chọn (finalize).
"""
from datetime import date, datetime
from unittest.mock import patch

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from app.constants import UserRole
from app.middleware.current_user import set_current_user
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Incident,
    Organization,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Repair,
    RepairDailyStaffing,
    SystemType,
    User,
    WorkCompletion,
)
from app.services import work_completion as wc

D = date(2026, 11, 13)
NEXT = date(2026, 11, 14)


def aware(h, m=0, day=D):
    return timezone.make_aware(datetime(day.year, day.month, day.day, h, m))


def frozen(when):
    return patch('django.utils.timezone.now', return_value=when)


class RuleTests(SimpleTestCase):
    def test_late_confirmation_uses_planned_end(self):
        self.assertEqual(wc.default_completed_at(aware(8), aware(11, 30), aware(13)), aware(11, 30))
        self.assertEqual(wc.default_completed_at(aware(8), aware(11, 30), aware(9, day=NEXT)), aware(11, 30))

    def test_early_confirmation_uses_now(self):
        self.assertEqual(wc.default_completed_at(aware(8), aware(11, 30), aware(10)), aware(10))

    def test_never_before_start_and_no_plan_means_now(self):
        self.assertEqual(wc.default_completed_at(aware(8), aware(11, 30), aware(7)), aware(8))
        self.assertEqual(wc.default_completed_at(aware(8), None, aware(13)), aware(13))

    def test_entered_time(self):
        now = aware(13)
        self.assertEqual(wc.resolve_completed_at(aware(8), aware(11, 30), aware(11), now), aware(11))
        self.assertEqual(wc.resolve_completed_at(aware(8), aware(11, 30), aware(12, 30), now), aware(12, 30))
        with self.assertRaises(wc.CompletionError):
            wc.resolve_completed_at(aware(8), aware(11, 30), aware(15), now, strict=True)
        with self.assertRaises(wc.CompletionError):
            wc.resolve_completed_at(aware(8), aware(11, 30), aware(7), now, strict=True)
        # Không strict (đường lưu cũ): kẹp về khoảng hợp lệ
        self.assertEqual(wc.resolve_completed_at(aware(8), aware(11, 30), aware(15), now), now)


class CompletionFlowTests(TestCase):
    def setUp(self):
        self.cong = User.objects.create_user(
            username='wc_cong', email='wc_cong@test.com', password='x',
            full_name='Đinh Thành Công', role=UserRole.TECHNICIAN, employee_code='WC1',
        )
        self.helper = User.objects.create_user(
            username='wc_helper', email='wc_helper@test.com', password='x',
            full_name='Người B', role=UserRole.TECHNICIAN, employee_code='WC2',
        )
        self.manager = User.objects.create_user(
            username='wc_manager', email='wc_manager@test.com', password='x',
            full_name='Quản lý A', role=UserRole.ADMIN,
        )
        org = Organization.objects.create(name='Org WC', code='ORG-WC')
        self.building = Building.objects.create(name='Tòa WC', code='BLD-WC', organization=org)
        self.system = SystemType.objects.create(name='Camera WC', code='CAM-WC')
        set_current_user(self.cong)

    def tearDown(self):
        set_current_user(None)

    # ------------------------------------------------------------ Bảo trì

    def _maintenance(self):
        from app.services.personnel_task_daily_staffing import bulk_set_task_daily_staffing

        task = PersonnelTask.objects.create(
            building=self.building, system_type=self.system, work_type='maintenance',
            status='in_progress', leader=self.cong,
            execution_date=aware(8), end_date=aware(11, 30),
        )
        bulk_set_task_daily_staffing(task, days=[{
            'work_date': D.isoformat(),
            'assignments': [{'user_id': self.cong.id, 'shift': 'am'}],
        }])
        return task

    def _complete(self, obj, **fields):
        obj.status = fields.pop('status', 'completed')
        for key, value in fields.items():
            setattr(obj, key, value)
        obj.save()
        obj.refresh_from_db()
        return obj

    def test_maintenance_confirm_afternoon_keeps_planned_end(self):
        task = self._maintenance()
        with frozen(aware(13)):
            task = self._complete(task)
        self.assertEqual(task.end_date, aware(11, 30))
        row = PersonnelTaskDailyStaffing.objects.get(personnel_task=task)
        self.assertEqual((row.work_date, row.shift), (D, 'am'))
        rec = WorkCompletion.objects.get(source_type='maintenance', source_id=task.id)
        self.assertEqual(rec.completed_at, aware(11, 30))
        self.assertEqual(rec.planned_end, aware(11, 30))
        self.assertEqual(rec.confirmed_by_id, self.cong.id)
        self.assertFalse(rec.on_behalf)
        self.assertFalse(rec.time_entered)

    def test_maintenance_confirm_next_day_does_not_extend(self):
        task = self._maintenance()
        with frozen(aware(9, day=NEXT)):
            task = self._complete(task)
        self.assertEqual(task.end_date, aware(11, 30))
        self.assertFalse(PersonnelTaskDailyStaffing.objects.filter(personnel_task=task, work_date=NEXT).exists())
        rec = WorkCompletion.objects.get(source_type='maintenance', source_id=task.id)
        self.assertGreater(wc.delay_minutes(rec), wc.LATE_CONFIRM_MINUTES)
        self.assertTrue(wc.serialize_record(rec)['late'])

    def test_manager_confirms_on_behalf(self):
        task = self._maintenance()
        set_current_user(self.manager)
        with frozen(aware(9, day=NEXT)):
            task = self._complete(task)
        rec = WorkCompletion.objects.get(source_type='maintenance', source_id=task.id)
        self.assertTrue(rec.on_behalf)
        self.assertEqual(rec.confirmed_by_id, self.manager.id)
        self.assertEqual(rec.leader_id, self.cong.id)
        self.assertEqual(task.end_date, aware(11, 30))

    def test_early_confirmation_trims_like_before(self):
        task = self._maintenance()
        with frozen(aware(10)):
            task = self._complete(task)
        self.assertEqual(task.end_date, aware(10))

    def test_entered_time_is_kept(self):
        task = self._maintenance()
        with frozen(aware(13)):
            task = self._complete(task, end_date=aware(11))
        self.assertEqual(task.end_date, aware(11))
        self.assertTrue(WorkCompletion.objects.get(source_type='maintenance', source_id=task.id).time_entered)

    def test_reopen_clears_record(self):
        task = self._maintenance()
        with frozen(aware(13)):
            task = self._complete(task)
            task = self._complete(task, status='in_progress')
        self.assertFalse(WorkCompletion.objects.filter(source_type='maintenance', source_id=task.id).exists())

    # ------------------------------------------------------------ Hạng mục nhỏ (lưu chỉ cột trạng thái)

    def test_construction_status_only_save_persists_rule(self):
        work = ConstructionWork.objects.create(
            name='WC-HM', building_name='Tòa WC', status='in_progress', leader=self.cong,
            start_date=aware(8), end_date=aware(11, 30, day=NEXT),
        )
        from app.services.construction_work_daily_staffing import bulk_set_work_daily_staffing

        bulk_set_work_daily_staffing(work, days=[
            {'work_date': D.isoformat(), 'assignments': [{'user_id': self.cong.id, 'shift': 'full'}]},
            {'work_date': NEXT.isoformat(), 'assignments': [{'user_id': self.cong.id, 'shift': 'am'}]},
        ])
        # Như Bảng công việc (_reflect_plain): save(update_fields=['status', 'updated_at']), xong sớm 15:00 ngày 13
        with frozen(aware(15)):
            work.status = 'completed'
            work.save(update_fields=['status', 'updated_at'])
        work.refresh_from_db()
        self.assertEqual(work.end_date, aware(15))
        self.assertEqual(
            list(ConstructionWorkDailyStaffing.objects.filter(construction_work=work).values_list('work_date', flat=True)),
            [D],
        )

    # ------------------------------------------------------------ Sửa chữa

    def test_repair_late_confirmation_uses_expected_return(self):
        repair = Repair.objects.create(
            equipment_name='Đầu ghi', status='in_progress', leader=self.cong,
            receive_date=aware(8), expected_return_date=aware(11, 30),
        )
        with frozen(aware(9, day=NEXT)):
            repair = self._complete(repair)
        self.assertEqual(repair.actual_return_date, aware(11, 30))

    def test_override_from_task_board(self):
        repair = Repair.objects.create(
            equipment_name='Đầu ghi', status='in_progress', leader=self.cong,
            receive_date=aware(8), expected_return_date=aware(11, 30),
        )
        with frozen(aware(9, day=NEXT)), wc.completion_override('repair', repair.id, aware(11)):
            repair.status = 'completed'
            repair.save(update_fields=['status', 'updated_at'])
        repair.refresh_from_db()
        self.assertEqual(repair.actual_return_date, aware(11))
        self.assertTrue(WorkCompletion.objects.get(source_type='repair', source_id=repair.id).time_entered)

    # ------------------------------------------------------------ Sự cố

    def test_incident_quick_resolve_late_keeps_planned_end(self):
        from app.services.incident_workflow import complete_incident_work

        incident = Incident.objects.create(
            building=self.building, system_type=self.system, title='SC-WC', status='in_progress',
            leader=self.cong, execution_start=aware(8), execution_end=aware(11, 30),
        )
        task = PersonnelTask.objects.create(
            building=self.building, system_type=self.system, work_type='incident', incident=incident,
            status='in_progress', leader=self.cong, execution_date=aware(8), end_date=aware(11, 30),
        )
        with frozen(aware(13)):
            complete_incident_work(incident, solution='Đã xử lý', set_execution_end_now=True, actor=self.cong)
        incident.refresh_from_db()
        task.refresh_from_db()
        self.assertEqual(incident.execution_end, aware(11, 30))
        self.assertEqual(task.end_date, aware(11, 30))
        self.assertEqual(task.status, 'completed')
        self.assertTrue(WorkCompletion.objects.filter(source_type='incident', source_id=incident.id).exists())

    def test_incident_entered_time_after_now_rejected(self):
        from rest_framework.exceptions import ValidationError

        from app.services.incident_workflow import complete_incident_work

        incident = Incident.objects.create(
            building=self.building, system_type=self.system, title='SC-WC2', status='in_progress',
            leader=self.cong, execution_start=aware(8), execution_end=aware(11, 30),
        )
        with frozen(aware(13)), self.assertRaises(ValidationError):
            complete_incident_work(incident, execution_end=aware(16).isoformat())

    def test_incident_form_resends_future_planned_end(self):
        from app.services.incident_workflow import complete_incident_work

        incident = Incident.objects.create(
            building=self.building, system_type=self.system, title='SC-WC3', status='in_progress',
            leader=self.cong, execution_start=aware(8), execution_end=aware(17),
        )
        # Form «Kết quả» gửi lại giờ kế hoạch 17:00 (tương lai) khi xong lúc 10:00 → không lỗi, ghi 10:00
        with frozen(aware(10)):
            complete_incident_work(incident, solution='OK', execution_end=aware(17).isoformat())
        incident.refresh_from_db()
        self.assertEqual(incident.execution_end, aware(10))

    # ------------------------------------------------------------ Kéo dài sang hôm sau (hộp xác nhận)

    def test_preview_and_finalize_extension(self):
        from app.services.repair_daily_staffing import bulk_set_repair_daily_staffing

        repair = Repair.objects.create(
            equipment_name='Bơm', status='in_progress', leader=self.cong,
            receive_date=aware(8), expected_return_date=aware(11, 30),
        )
        bulk_set_repair_daily_staffing(repair, days=[{
            'work_date': D.isoformat(),
            'assignments': [{'user_id': self.cong.id, 'shift': 'am'}, {'user_id': self.helper.id, 'shift': 'am'}],
        }])
        with frozen(aware(11, day=NEXT)):
            data = wc.preview('repair', repair, self.manager, aware(10, day=NEXT))
        self.assertTrue(data['late_vs_plan'])
        self.assertTrue(data['can_confirm'])
        self.assertFalse(data['is_self'])
        extend = {(r['date'], r['user_id']): r['shift'] for r in data['extend']}
        self.assertEqual(extend, {(NEXT.isoformat(), self.cong.id): 'am', (NEXT.isoformat(), self.helper.id): 'am'})
        widen = {(r['date'], r['user_id']): (r['from'], r['shift']) for r in data['widen']}
        self.assertEqual(widen[(D.isoformat(), self.cong.id)], ('am', 'full'))

        set_current_user(self.manager)
        with frozen(aware(11, day=NEXT)):
            repair = self._complete(repair, actual_return_date=aware(10, day=NEXT))
            wc.finalize('repair', repair, self.manager, note='Gọi điện xác nhận', rows=[
                {'date': NEXT.isoformat(), 'user_id': self.cong.id, 'shift': 'am'},
                {'date': D.isoformat(), 'user_id': self.cong.id, 'shift': 'full'},
            ])
        rows = {(r.work_date, r.user_id): r.shift for r in RepairDailyStaffing.objects.filter(repair=repair)}
        self.assertEqual(rows, {
            (D, self.cong.id): 'full',
            (D, self.helper.id): 'am',
            (NEXT, self.cong.id): 'am',
        })
        rec = WorkCompletion.objects.get(source_type='repair', source_id=repair.id)
        self.assertTrue(rec.on_behalf)
        self.assertTrue(rec.time_entered)
        self.assertEqual(rec.note, 'Gọi điện xác nhận')
        self.assertEqual(rec.planned_end, aware(11, 30))

    def test_preview_early_lists_removed_days(self):
        work = ConstructionWork.objects.create(
            name='WC-HM2', building_name='Tòa WC', status='in_progress', leader=self.cong,
            start_date=aware(8), end_date=aware(17, day=NEXT),
        )
        from app.services.construction_work_daily_staffing import bulk_set_work_daily_staffing

        bulk_set_work_daily_staffing(work, days=[
            {'work_date': D.isoformat(), 'assignments': [{'user_id': self.cong.id, 'shift': 'full'}]},
            {'work_date': NEXT.isoformat(), 'assignments': [{'user_id': self.cong.id, 'shift': 'full'}]},
        ])
        with frozen(aware(10)):
            data = wc.preview('construction', work, self.cong)
        self.assertEqual(data['completed_at'], timezone.localtime(aware(10)).isoformat())
        self.assertEqual([r['date'] for r in data['removed']], [NEXT.isoformat()])
        self.assertEqual(data['narrowed'][0]['to'], 'am')

    def test_executor_cannot_confirm(self):
        task = self._maintenance()
        self.assertTrue(wc.can_confirm(self.cong, 'maintenance', task))
        self.assertFalse(wc.can_confirm(self.helper, 'maintenance', task))
        self.assertTrue(wc.can_confirm(self.manager, 'maintenance', task))

    def test_telegram_late_plan_end(self):
        from app.services.telegram_actions import late_plan_end

        task = self._maintenance()

        class Fake:
            source_type = 'maintenance'
            source_id = task.id

        self.assertIsNone(late_plan_end(Fake(), now=aware(11)))
        self.assertEqual(late_plan_end(Fake(), now=aware(13)), timezone.localtime(aware(11, 30)))
