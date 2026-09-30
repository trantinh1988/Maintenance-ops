"""Doanh thu sửa chữa tính cả phiếu đã trả/hoàn thành chưa nhập ngày trả."""
from datetime import datetime, timedelta
from decimal import Decimal
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from app.models import Repair, User
from app.views import RepairViewSet, _annotate_repair_revenue


def _aware(y, m, d, hh=8, mm=0):
    return timezone.make_aware(datetime(y, m, d, hh, mm, 0))


class RepairRevenueRecognitionTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'rev_{suffix}',
            email=f'rev_{suffix}@example.com',
            password='test123456',
            full_name='Revenue Tester',
            role='admin',
        )
        self.factory = APIRequestFactory()

        self.with_return = Repair.objects.create(
            description=f'Đã trả có ngày {suffix}',
            building_name='Công trình A',
            status='returned',
            is_chargeable=True,
            actual_cost=Decimal('1000000'),
            receive_date=_aware(2026, 7, 20),
            actual_return_date=_aware(2026, 7, 27, 10, 0),
        )
        self.done_without_return = Repair.objects.create(
            description=f'Đã trả chưa ngày {suffix}',
            building_name='Công trình B',
            status='returned',
            is_chargeable=True,
            actual_cost=Decimal('2500000'),
            receive_date=_aware(2026, 9, 11),
            expected_return_date=_aware(2026, 9, 15, 10, 0),
        )
        self.open_with_cost = Repair.objects.create(
            description=f'Đang sửa {suffix}',
            building_name='Công trình C',
            status='in_progress',
            is_chargeable=True,
            actual_cost=Decimal('900000'),
            receive_date=_aware(2026, 9, 20),
        )
        self.returned_free = Repair.objects.create(
            description=f'Không tính phí {suffix}',
            building_name='Công trình D',
            status='returned',
            is_chargeable=False,
            receive_date=_aware(2026, 9, 18),
            expected_return_date=_aware(2026, 9, 19),
        )

    def _get(self, path, params, action):
        request = self.factory.get(path, params)
        force_authenticate(request, user=self.user)
        view = RepairViewSet.as_view({'get': action})
        return view(request)

    def test_list_includes_finished_tickets_without_return_date(self):
        res = self._get('/api/repairs/', {
            'revenue_only': 1,
            'operating_year': 2026,
            'page_size': 50,
        }, 'list')
        self.assertEqual(res.status_code, 200, getattr(res, 'data', None))
        ids = {row['id'] for row in res.data['results']}
        self.assertIn(self.with_return.id, ids)
        self.assertIn(self.done_without_return.id, ids)
        self.assertNotIn(self.open_with_cost.id, ids)
        self.assertNotIn(self.returned_free.id, ids)

        missing = next(row for row in res.data['results'] if row['id'] == self.done_without_return.id)
        self.assertIn('2026-09-15', missing['revenue_date'])

    def test_summary_adds_cost_through_current_period(self):
        res = self._get('/api/repairs/revenue-summary/', {'operating_year': 2026}, 'revenue_summary')
        self.assertEqual(res.status_code, 200, getattr(res, 'data', None))
        self.assertEqual(res.data['count'], 2)
        self.assertEqual(Decimal(str(res.data['total_cost'])), Decimal('3500000'))

    def test_return_range_uses_fallback_date(self):
        res = self._get('/api/repairs/', {
            'revenue_only': 1,
            'operating_year': 2026,
            'return_start_date': '2026-09-01',
            'return_end_date': '2026-09-30',
            'page_size': 50,
        }, 'list')
        self.assertEqual(res.status_code, 200, getattr(res, 'data', None))
        ids = {row['id'] for row in res.data['results']}
        self.assertIn(self.done_without_return.id, ids)
        self.assertNotIn(self.with_return.id, ids)

    def test_queryset_matches_recognized_cost(self):
        qs = _annotate_repair_revenue(Repair.objects.all()).filter(receive_date__year=2026)
        self.assertEqual(set(qs.values_list('id', flat=True)), {
            self.with_return.id,
            self.done_without_return.id,
        })

    def test_completing_without_return_date_stamps_now(self):
        repair = Repair.objects.create(
            description='Chờ hoàn thành',
            status='in_progress',
            is_chargeable=True,
            actual_cost=Decimal('500000'),
            receive_date=_aware(2026, 9, 29),
        )
        before = timezone.now()
        request = self.factory.patch(
            f'/api/repairs/{repair.id}/',
            {'status': 'completed'},
            format='json',
        )
        force_authenticate(request, user=self.user)
        response = RepairViewSet.as_view({'patch': 'partial_update'})(request, pk=str(repair.id))
        self.assertEqual(response.status_code, 200, getattr(response, 'data', None))
        repair.refresh_from_db()
        self.assertEqual(repair.status, 'completed')
        self.assertIsNotNone(repair.actual_return_date)
        self.assertGreaterEqual(repair.actual_return_date, before - timedelta(seconds=5))
