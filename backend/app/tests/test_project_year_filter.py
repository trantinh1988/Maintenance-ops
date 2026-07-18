"""Lọc dự án theo năm/tháng — gồm bản ghi không có start_date."""
from datetime import date

from django.test import TestCase, RequestFactory
from django.utils import timezone
from rest_framework.test import force_authenticate

from app.models import Project, User
from app.views import (
    ProjectViewSet,
    _filter_projects_by_month,
    _filter_projects_by_year,
)


class ProjectYearFilterTests(TestCase):
    def test_filter_includes_null_start_date_by_created_at(self):
        with_date = Project.objects.create(
            code='WITHDATE',
            name='With Date',
            start_date=date(2026, 5, 1),
        )
        no_date = Project.objects.create(
            code='NODATE',
            name='No Date',
            start_date=None,
        )
        Project.objects.create(
            code='OTHER',
            name='Other Year',
            start_date=date(2025, 1, 1),
        )
        year = timezone.localtime(no_date.created_at).year
        codes = set(_filter_projects_by_year(Project.objects.all(), year).values_list('code', flat=True))
        self.assertIn('NODATE', codes)
        self.assertNotIn('OTHER', codes)
        if with_date.start_date.year == year:
            self.assertIn('WITHDATE', codes)

    def test_filter_month_includes_null_start_date_by_created_at(self):
        no_date = Project.objects.create(
            code='NODATE_M',
            name='No Date Month',
            start_date=None,
        )
        created = timezone.localtime(no_date.created_at)
        Project.objects.create(
            code='OTHER_M',
            name='Other Month',
            start_date=date(created.year, 1 if created.month != 1 else 2, 1),
        )
        codes = set(
            _filter_projects_by_month(Project.objects.all(), created.month).values_list('code', flat=True)
        )
        self.assertIn('NODATE_M', codes)
        self.assertNotIn('OTHER_M', codes)

    def test_kpi_summary_year_includes_projects_without_start_date(self):
        user = User.objects.create_user(
            username='year_filter_admin',
            email='year_filter_admin@test.com',
            password='test',
            full_name='Year Filter Admin',
            role='admin',
        )
        no_date = Project.objects.create(
            code='NODATE01',
            name='No Start Date Project',
            status='planning',
            start_date=None,
        )
        year = timezone.localtime(no_date.created_at).year
        Project.objects.create(
            code='OLDYEAR01',
            name='Old Year Project',
            status='planning',
            start_date=date(year - 1, 3, 1),
        )

        request = RequestFactory().get('/api/projects/kpi-summary/', {'year': year})
        force_authenticate(request, user=user)
        response = ProjectViewSet.as_view({'get': 'kpi_summary'})(request)
        self.assertEqual(response.status_code, 200)
        self.assertGreaterEqual(response.data.get('total_projects'), 1)

        # Đảm bảo NODATE01 nằm trong tập đếm năm
        filtered = _filter_projects_by_year(Project.objects.all(), year)
        self.assertIn('NODATE01', set(filtered.values_list('code', flat=True)))
        self.assertNotIn('OLDYEAR01', set(filtered.values_list('code', flat=True)))
