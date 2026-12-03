"""Tests for dashboard schedule-today slim payload."""
from datetime import date, datetime
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Building,
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Organization,
    PersonnelTask,
    User,
    UserBuildingAssignment,
    WorkDailyNote,
    WorkPhoto,
)
from app.services.dashboard_schedule_today import (
    _group_items,
    build_dashboard_schedule_today,
)


class DashboardScheduleTodayTests(TestCase):
    def setUp(self):
        suffix = uuid4().hex[:8]
        self.org = Organization.objects.create(name=f'Org DS {suffix}', code=f'ORG-DS-{suffix}')
        self.building = Building.objects.create(
            organization=self.org,
            name=f'Building DS {suffix}',
            code=f'BLD-DS-{suffix}',
            building_type='building',
        )
        self.admin = User.objects.create_user(
            username=f'ds_admin_{suffix}',
            email=f'ds_admin_{suffix}@test.com',
            password='test',
            full_name='DS Admin',
            role=UserRole.ADMIN,
        )
        self.worker = User.objects.create_user(
            username=f'ds_worker_{suffix}',
            email=f'ds_worker_{suffix}@test.com',
            password='test',
            full_name='DS Worker',
            role=UserRole.TECHNICIAN,
        )
        self.day = date(2026, 7, 23)
        start = timezone.make_aware(datetime(2026, 7, 23, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 7, 23, 17, 0, 0))
        self.task = PersonnelTask.objects.create(
            building=self.building,
            work_type='maintenance',
            execution_date=start,
            end_date=end,
            description='Dashboard schedule test',
            status='active',
            leader=self.admin,
        )
        UserBuildingAssignment.objects.create(
            personnel_task=self.task,
            user=self.worker,
            building=self.building,
            role='',
        )

    def test_build_includes_maintenance_for_day(self):
        payload = build_dashboard_schedule_today(user=self.admin, day=self.day)
        self.assertEqual(payload['date'], '2026-07-23')
        self.assertGreaterEqual(payload['total'], 1)
        types = {item.get('work_type') for item in payload['items']}
        self.assertIn('maintenance', types)
        maint = next(i for i in payload['items'] if i['work_type'] == 'maintenance')
        self.assertTrue(any(u.get('user_id') == self.worker.id for u in maint['user_names']))

    def test_api_endpoint(self):
        client = APIClient()
        client.force_authenticate(user=self.admin)
        res = client.get('/api/dashboard/schedule-today/', {'date': '2026-07-23', 'cache_ttl': 0})
        self.assertEqual(res.status_code, 200)
        self.assertIn('items', res.data)
        self.assertIn('total', res.data)

    def test_group_merges_systems_and_dots(self):
        day = date(2026, 7, 23)
        raw = [
            {
                'building_id': 1,
                'building_name': 'Coopmart',
                'work_type': 'maintenance',
                'status': 'active',
                'so_thu_tu_dot': 2,
                'system_type_names': ['Camera'],
                'user_names': [{'user_id': 1, 'user_name': 'A'}],
                'task_refs': [{'task_id': 10}],
            },
            {
                'building_id': 1,
                'building_name': 'Coopmart',
                'work_type': 'maintenance',
                'status': 'active',
                'so_thu_tu_dot': 3,
                'system_type_names': ['Chống Đột Nhập', 'Báo cháy'],
                'user_names': [{'user_id': 2, 'user_name': 'B'}],
                'task_refs': [{'task_id': 11}],
            },
        ]
        grouped = _group_items(raw, day)
        self.assertEqual(len(grouped), 1)
        row = grouped[0]
        self.assertEqual(row.get('so_thu_tu_dot_list'), [2, 3])
        self.assertIsNone(row.get('so_thu_tu_dot'))
        self.assertEqual(
            set(row.get('system_type_names') or []),
            {'Camera', 'Chống Đột Nhập', 'Báo cháy'},
        )

    def test_construction_includes_shift_badge(self):
        start = timezone.make_aware(datetime(2026, 7, 23, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 7, 23, 17, 0, 0))
        work = ConstructionWork.objects.create(
            name='CW shift test',
            building_name=self.building.name,
            status='in_progress',
            start_date=start,
            end_date=end,
            employee_ids=[self.worker.id],
            leader=self.admin,
        )
        ConstructionWorkDailyStaffing.objects.create(
            construction_work=work,
            user=self.worker,
            work_date=self.day,
            shift='am',
        )

        payload = build_dashboard_schedule_today(user=self.admin, day=self.day)
        construction = next(
            (i for i in payload['items'] if i.get('work_type') == 'construction'),
            None,
        )
        self.assertIsNotNone(construction)
        worker_row = next(
            (u for u in construction['user_names'] if u.get('user_id') == self.worker.id),
            None,
        )
        self.assertIsNotNone(worker_row)
        self.assertEqual(worker_row.get('shift'), 'am')

    def test_field_marks_photos_and_day_done(self):
        """Dấu hiện trường chỉ đọc: số ảnh ngày đó + giờ ảnh đầu + «Đã làm ngày này»; ảnh đã xóa / ngày khác không tính."""
        for i in range(2):
            WorkPhoto.objects.create(
                source_type='maintenance', source_id=self.task.id, work_date=self.day,
                file=f'work_photos/t{i}.jpg', uploaded_by=self.worker,
            )
        WorkPhoto.objects.create(
            source_type='maintenance', source_id=self.task.id, work_date=self.day,
            file='work_photos/gone.jpg', deleted_at=timezone.now(),
        )
        WorkPhoto.objects.create(
            source_type='maintenance', source_id=self.task.id, work_date=date(2026, 7, 22),
            file='work_photos/old.jpg',
        )
        payload = build_dashboard_schedule_today(user=self.admin, day=self.day)
        row = next(i for i in payload['items'] if i.get('work_type') == 'maintenance')
        self.assertEqual(row['field']['photos'], 2)
        self.assertIsNotNone(row['field']['first_photo_at'])
        self.assertFalse(row['field']['day_done'])

        WorkDailyNote.objects.create(
            source_type='maintenance', source_id=self.task.id, work_date=self.day, done_at=timezone.now(),
        )
        payload = build_dashboard_schedule_today(user=self.admin, day=self.day)
        row = next(i for i in payload['items'] if i.get('work_type') == 'maintenance')
        self.assertTrue(row['field']['day_done'])

    def test_task_refs_carry_label(self):
        """Mỗi phiếu trong dòng có nhãn — «Xem nhanh việc» liệt kê từng phiếu khi dòng gom nhiều phiếu."""
        start = timezone.make_aware(datetime(2026, 7, 23, 8, 0, 0))
        end = timezone.make_aware(datetime(2026, 7, 23, 17, 0, 0))
        self.task.so_thu_tu_dot = 2
        self.task.save(update_fields=['so_thu_tu_dot'])
        for name in ('HM label A', 'HM label B'):
            work = ConstructionWork.objects.create(
                name=name,
                building_name=self.building.name,
                status='in_progress',
                start_date=start,
                end_date=end,
                employee_ids=[self.worker.id],
                leader=self.admin,
            )
            ConstructionWorkDailyStaffing.objects.create(
                construction_work=work, user=self.worker, work_date=self.day, shift='full',
            )

        payload = build_dashboard_schedule_today(user=self.admin, day=self.day)
        construction = next(i for i in payload['items'] if i.get('work_type') == 'construction')
        self.assertEqual(
            sorted(ref['label'] for ref in construction['task_refs']),
            ['HM label A', 'HM label B'],
        )
        maint = next(i for i in payload['items'] if i.get('work_type') == 'maintenance')
        self.assertEqual(maint['task_refs'][0]['label'], 'Đợt 2')


class IncidentDetailDeadlineTests(TestCase):
    def test_detail_returns_deadline(self):
        from datetime import timedelta
        from app.models import Incident, SystemType

        suffix = uuid4().hex[:8]
        org = Organization.objects.create(name=f'Org DL {suffix}', code=f'ORG-DL-{suffix}')
        building = Building.objects.create(
            organization=org, name=f'B DL {suffix}', code=f'BDL-{suffix}', building_type='building',
        )
        admin = User.objects.create_user(
            username=f'dl_admin_{suffix}', email=f'dl_{suffix}@test.com', password='test',
            full_name='DL Admin', role=UserRole.ADMIN,
        )
        reported = timezone.now() - timedelta(hours=1)
        system = SystemType.objects.create(code=f'dl-{suffix}', name=f'Camera DL {suffix}')
        incident = Incident.objects.create(
            building=building, system_type=system, title=f'DL-{suffix}', error_description='x',
            priority='urgent', status='open', reported_at=reported,
        )
        client = APIClient()
        client.force_authenticate(admin)
        res = client.get(f'/api/incidents/{incident.id}/')
        self.assertEqual(res.status_code, 200)
        self.assertIsNotNone(res.data.get('deadline'))


class ScheduleOverrunTests(TestCase):
    """Lộ trình A4: việc quá giờ kết thúc ≥ 30 phút mà chưa xong → cờ «Quá giờ chưa đóng»."""

    def setUp(self):
        from app.services.dashboard_schedule_today import attach_overrun
        self.attach = attach_overrun
        self.day = date(2026, 12, 3)
        self.end = timezone.make_aware(datetime(2026, 12, 3, 17, 0))

    def _item(self, **extra):
        item = {
            'work_type': 'construction',
            'status': 'in_progress',
            'end_date': self.end.isoformat(),
            'incident_end_datetime': self.end.isoformat(),
        }
        item.update(extra)
        return item

    def _at(self, hour, minute):
        return timezone.make_aware(datetime(2026, 12, 3, hour, minute))

    def test_flag_after_grace(self):
        item = self._item()
        self.attach([item], self.day, now=self._at(17, 40))
        self.assertTrue(item['overrun'])
        self.assertEqual(item['overrun_minutes'], 40)

    def test_no_flag_within_grace(self):
        item = self._item()
        self.attach([item], self.day, now=self._at(17, 10))
        self.assertFalse(item['overrun'])

    def test_done_work_not_flagged(self):
        for status in ('completed', 'resolved', 'returned', 'cancelled'):
            item = self._item(status=status)
            self.attach([item], self.day, now=self._at(18, 0))
            self.assertFalse(item['overrun'], status)

    def test_not_last_day_not_flagged(self):
        later = timezone.make_aware(datetime(2026, 12, 5, 17, 0)).isoformat()
        item = self._item(end_date=later)
        self.attach([item], self.day, now=self._at(18, 0))
        self.assertFalse(item['overrun'])

    def test_project_and_other_days_skipped(self):
        project = self._item(work_type='project')
        self.attach([project], self.day, now=self._at(18, 0))
        self.assertFalse(project['overrun'])
        other = self._item()
        self.attach([other], date(2026, 12, 2), now=self._at(18, 0))
        self.assertFalse(other['overrun'])
