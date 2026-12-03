"""Ca trên lưới phân công phải nằm trong khung giờ của việc (chốt 2026-10-30).

Ngày đầu / cuối: ca Sáng = việc bắt đầu trước giờ nghỉ trưa, ca Chiều = việc kết thúc sau hết nghỉ trưa
(mốc theo Cài đặt OT của ngày đó — 2026-11-19; mặc định 11:30 – 13:00),
chạm cả hai buổi = N; nằm gọn giờ nghỉ trưa = S hoặc C; giờ 00:00 = không ghi giờ.
"""
from datetime import date, datetime

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from app.constants import UserRole
from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Repair,
    RepairDailyStaffing,
    User,
)
from app.services.shift_day_weight import (
    allowed_shifts_for_work_date,
    fit_shift,
    infer_shift_for_work_date,
)

D = date(2026, 10, 30)


def at(h, m=0, day=D):
    return datetime(day.year, day.month, day.day, h, m)


def aware(h, m=0, day=D):
    return timezone.make_aware(at(h, m, day))


class AllowedShiftRuleTests(SimpleTestCase):
    def allowed(self, start, end, work_date=D):
        return set(allowed_shifts_for_work_date(work_date, start, end))

    def test_single_day_morning_only(self):
        # Ví dụ người dùng: 30/10 9:00 – 11:00 → chỉ ca Sáng
        self.assertEqual(self.allowed(at(9), at(11)), {'am'})

    def test_single_day_afternoon_only(self):
        self.assertEqual(self.allowed(at(14), at(17)), {'pm'})
        # Bắt đầu từ giờ nghỉ trưa (11:30 theo Cài đặt OT) trở đi không còn là buổi sáng
        self.assertEqual(self.allowed(at(12, 30), at(17)), {'pm'})
        self.assertEqual(self.allowed(at(11, 30), at(17)), {'pm'})

    def test_span_both_halves_allows_full(self):
        self.assertEqual(self.allowed(at(8), at(17)), {'full', 'am', 'pm'})
        self.assertEqual(self.allowed(at(11), at(13, 30)), {'full', 'am', 'pm'})

    def test_lunch_only_allows_either_half(self):
        self.assertEqual(self.allowed(at(12), at(12, 45)), {'am', 'pm'})

    def test_end_at_13_is_not_afternoon(self):
        self.assertEqual(self.allowed(at(9), at(13)), {'am'})

    def test_middle_days_unconstrained(self):
        nxt = date(2026, 10, 31)
        last = date(2026, 11, 2)
        self.assertEqual(self.allowed(at(14), at(10, day=last), work_date=nxt), {'full', 'am', 'pm'})
        # Ngày đầu chỉ ràng buộc giờ bắt đầu, ngày cuối chỉ giờ kết thúc
        self.assertEqual(self.allowed(at(14), at(10, day=last)), {'pm'})
        self.assertEqual(self.allowed(at(14), at(10, day=last), work_date=last), {'am'})

    def test_midnight_means_no_time(self):
        # Việc chỉ có ngày (00:00) không bị ràng buộc
        self.assertEqual(self.allowed(at(0), at(0, day=date(2026, 11, 1))), {'full', 'am', 'pm'})
        self.assertEqual(self.allowed(at(0), at(0)), {'full', 'am', 'pm'})

    def test_end_not_after_start_is_unconstrained(self):
        # Sửa chữa chưa có ngày trả: kết thúc = giờ nhận → không giới hạn buổi chiều
        self.assertEqual(self.allowed(at(9), at(9)), {'full', 'am', 'pm'})
        self.assertEqual(self.allowed(at(14), None), {'pm'})

    def test_fit_shift(self):
        self.assertEqual(fit_shift('full', frozenset({'am'})), 'am')
        self.assertEqual(fit_shift('full', frozenset({'pm'})), 'pm')
        self.assertEqual(fit_shift('pm', frozenset({'am'})), 'am')
        self.assertEqual(fit_shift('am', frozenset({'full', 'am', 'pm'})), 'am')
        self.assertEqual(fit_shift('am', frozenset({'am', 'pm'})), 'am')

    def test_default_is_widest_allowed(self):
        self.assertEqual(infer_shift_for_work_date(D, at(9), at(11)), 'am')
        self.assertEqual(infer_shift_for_work_date(D, at(12, 30), at(17)), 'pm')
        self.assertEqual(infer_shift_for_work_date(D, at(8), at(17)), 'full')


class ShiftWindowFlowTests(TestCase):
    def setUp(self):
        self.worker = User.objects.create_user(
            username='sw_worker', email='sw_worker@test.com', password='x',
            full_name='SW Worker', role=UserRole.TECHNICIAN, employee_code='SW1',
        )

    def test_construction_save_fits_invalid_shift(self):
        from app.services.construction_work_daily_staffing import bulk_set_work_daily_staffing

        work = ConstructionWork.objects.create(
            name='SW-1', building_name='B', status='in_progress',
            start_date=aware(9), end_date=aware(11),
        )
        bulk_set_work_daily_staffing(work, days=[{
            'work_date': D.isoformat(),
            'assignments': [{'user_id': self.worker.id, 'shift': 'pm'}],
        }])
        row = ConstructionWorkDailyStaffing.objects.get(construction_work=work, user=self.worker)
        self.assertEqual(row.shift, 'am')

    def test_construction_time_change_fits_existing_rows(self):
        from app.services.construction_work_daily_staffing import bulk_set_work_daily_staffing

        work = ConstructionWork.objects.create(
            name='SW-2', building_name='B', status='in_progress',
            start_date=aware(8), end_date=aware(17),
        )
        bulk_set_work_daily_staffing(work, days=[{
            'work_date': D.isoformat(),
            'assignments': [{'user_id': self.worker.id, 'shift': 'full'}],
        }])
        work.end_date = aware(11)
        work.save()
        row = ConstructionWorkDailyStaffing.objects.get(construction_work=work, user=self.worker)
        self.assertEqual(row.shift, 'am')

    def test_repair_completion_time_fits_last_day(self):
        from app.services.repair_daily_staffing import bulk_set_repair_daily_staffing

        repair = Repair.objects.create(
            equipment_name='Bơm', status='in_progress', receive_date=aware(8),
        )
        bulk_set_repair_daily_staffing(repair, days=[{
            'work_date': D.isoformat(),
            'assignments': [{'user_id': self.worker.id, 'shift': 'full'}],
        }])
        self.assertEqual(RepairDailyStaffing.objects.get(repair=repair).shift, 'full')
        # Hoàn thành lúc 10:00 cùng ngày → buổi chiều không còn trong khung
        repair.actual_return_date = aware(10)
        repair.save(update_fields=['actual_return_date'])
        self.assertEqual(RepairDailyStaffing.objects.get(repair=repair).shift, 'am')

    def _three_day_repair(self):
        from app.services.repair_daily_staffing import bulk_set_repair_daily_staffing

        day2, day3 = date(2026, 10, 31), date(2026, 11, 2)
        repair = Repair.objects.create(
            equipment_name='Camera', status='in_progress', receive_date=aware(8),
            expected_return_date=aware(17, day=day3),
        )
        bulk_set_repair_daily_staffing(repair, days=[
            {'work_date': d.isoformat(), 'assignments': [{'user_id': self.worker.id, 'shift': 'full'}]}
            for d in (D, day2, day3)
        ])
        self.assertEqual(RepairDailyStaffing.objects.filter(repair=repair).count(), 3)
        return repair, day3

    def _days(self, repair):
        return {
            (r.work_date, r.shift)
            for r in RepairDailyStaffing.objects.filter(repair=repair)
        }

    def test_repair_finished_early_drops_later_days(self):
        # Lộ trình C1: dự kiến 3 ngày, xong 10:00 ngày đầu → chỉ còn ngày đầu, ca Sáng
        repair, _ = self._three_day_repair()
        repair.status = 'completed'
        repair.actual_return_date = aware(10)
        repair.save()
        self.assertEqual(self._days(repair), {(D, 'am')})
        # Mở lại phiếu không tự thêm lại ô
        repair.status = 'in_progress'
        repair.save()
        self.assertEqual(self._days(repair), {(D, 'am')})

    def test_repair_finished_on_last_day_keeps_all_days(self):
        repair, day3 = self._three_day_repair()
        repair.status = 'returned'
        repair.actual_return_date = aware(16, day=day3)
        repair.save()
        self.assertEqual(len(self._days(repair)), 3)

    def test_repair_in_progress_with_return_date_keeps_days(self):
        # Đang làm mà có ngày trả cũ: không xóa ô (chỉ phiếu đã xong mới tỉa)
        repair, _ = self._three_day_repair()
        repair.actual_return_date = aware(10)
        repair.save()
        self.assertEqual(RepairDailyStaffing.objects.filter(repair=repair).count(), 3)
