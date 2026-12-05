"""% kế hoạch và % thực tế của cấp cha phải tổng hợp bằng CÙNG trọng số (sửa 2026-12-05).

Trước đó % thực tế theo trọng số (mặc định chia đều) còn % kế hoạch luôn theo số ngày, nên «Lệch»
(thực tế − kế hoạch) và kết luận Chậm / Vượt có thể đảo ngược.
"""
from datetime import date

from django.test import SimpleTestCase

from app.services.project_effort_weight import distribute_integer_weights
from app.services.project_planned_progress import calc_duration_days, calc_planned_progress, calc_schedule_status
from app.services.project_progress import rollup_planned_progress, rollup_progress


def _children(rows, as_of, weights=None):
    weights = weights or distribute_integer_weights([1.0] * len(rows))
    return [
        {
            'progress_percent': progress,
            'planned_progress': calc_planned_progress(start, finish, as_of),
            'duration_days': calc_duration_days(start, finish),
            'weight': w,
        }
        for (start, finish, progress), w in zip(rows, weights)
    ]


class PlannedRollupMatchesActualTests(SimpleTestCase):
    def test_equal_weights_do_not_report_ahead_when_behind(self):
        """3 việc 2 / 10 / 18 ngày (trọng số chia đều), xong việc đầu, hôm nay ngày 3 của việc thứ hai.

        Kế hoạch: việc 1 = 100%, việc 2 = 20%, việc 3 = 0% → cùng trọng số đều = 40%; thực tế 34% → Chậm.
        Lỗi cũ: kế hoạch bình quân theo ngày = 13% → báo «Vượt 21%».
        """
        rows = [
            (date(2026, 12, 1), date(2026, 12, 2), 100),
            (date(2026, 12, 3), date(2026, 12, 12), 0),
            (date(2026, 12, 13), date(2026, 12, 30), 0),
        ]
        children = _children(rows, date(2026, 12, 5))
        actual = rollup_progress(children)
        planned = rollup_planned_progress(children)
        self.assertEqual(actual, 34)
        self.assertEqual(planned, 40)
        self.assertEqual(calc_schedule_status(actual - planned), 'behind')

    def test_on_plan_everywhere_gives_zero_variance(self):
        """Mọi việc làm đúng bằng % kế hoạch của nó → cấp cha phải «Đúng tiến độ», lệch 0, với mọi trọng số."""
        as_of = date(2026, 12, 8)
        rows = [
            (date(2026, 12, 1), date(2026, 12, 2), None),
            (date(2026, 12, 3), date(2026, 12, 12), None),
            (date(2026, 12, 13), date(2026, 12, 30), None),
        ]
        rows = [(s, f, calc_planned_progress(s, f, as_of)) for s, f, _ in rows]
        for weights in ([34, 33, 33], [10, 60, 30], [0, 0, 0]):
            children = _children(rows, as_of, weights)
            self.assertEqual(rollup_progress(children), rollup_planned_progress(children), weights)

    def test_effort_strategy_used_for_planned_too(self):
        children = [
            {'progress_percent': 100, 'planned_progress': 100, 'planned_effort': 10, 'duration_days': 30},
            {'progress_percent': 0, 'planned_progress': 0, 'planned_effort': 90, 'duration_days': 1},
        ]
        self.assertEqual(rollup_progress(children), 10)
        self.assertEqual(rollup_planned_progress(children), 10)
