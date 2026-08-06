"""Repair active_from/active_to overlap — khớp Lịch công tác / Dashboard."""
from datetime import date, datetime, time
from uuid import uuid4

from django.db.models.functions import Coalesce
from django.test import TestCase
from django.utils import timezone

from app.models import Repair


def _aware(y, m, d, hh=8, mm=0):
    return timezone.make_aware(datetime(y, m, d, hh, mm, 0))


def _bound(raw, end_of_day=False):
    d = date.fromisoformat(str(raw)[:10])
    t = time(23, 59, 59, 999999) if end_of_day else time.min
    dt = datetime.combine(d, t)
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def _active_ids(active_from, active_to):
    qs = Repair.objects.filter(repair_location='at_site').annotate(
        _schedule_effective_end=Coalesce(
            'actual_return_date',
            'expected_return_date',
            'receive_date',
        )
    )
    if active_to:
        qs = qs.filter(receive_date__lte=_bound(active_to, end_of_day=True))
    if active_from:
        qs = qs.filter(_schedule_effective_end__gte=_bound(active_from, end_of_day=False))
    return set(qs.values_list('id', flat=True))


class RepairScheduleActiveFilterTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.ongoing = Repair.objects.create(
            description=f'Sửa cổng {suffix}',
            building_name='Nhà Anh Tâm',
            system_type_name='Cổng - cửa',
            repair_location='at_site',
            status='in_progress',
            receive_date=_aware(2026, 8, 1, 8, 0),
            expected_return_date=_aware(2026, 8, 10, 11, 30),
        )
        self.same_day = Repair.objects.create(
            description=f'Sửa trong ngày {suffix}',
            building_name='Site B',
            repair_location='at_site',
            status='in_progress',
            receive_date=_aware(2026, 8, 6, 8, 0),
            expected_return_date=_aware(2026, 8, 6, 17, 0),
        )
        self.finished = Repair.objects.create(
            description=f'Đã xong {suffix}',
            building_name='Site C',
            repair_location='at_site',
            status='returned',
            receive_date=_aware(2026, 7, 1, 8, 0),
            actual_return_date=_aware(2026, 7, 5, 17, 0),
        )

    def test_receive_date_filter_misses_ongoing(self):
        ids = set(
            Repair.objects.filter(
                repair_location='at_site',
                receive_date__date__gte='2026-08-06',
                receive_date__date__lte='2026-08-06',
            ).values_list('id', flat=True)
        )
        self.assertIn(self.same_day.id, ids)
        self.assertNotIn(self.ongoing.id, ids)

    def test_active_range_includes_ongoing(self):
        ids = _active_ids('2026-08-06', '2026-08-06')
        self.assertIn(self.ongoing.id, ids)
        self.assertIn(self.same_day.id, ids)
        self.assertNotIn(self.finished.id, ids)
