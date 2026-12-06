"""Nhật ký công trình (services/project_daily_log.py): Công việc × ngày — người + ca từ lưới,
ghi chú Telegram cũ về đúng Công việc, ảnh theo liên kết / chú thích, «Chưa có nhật ký»."""
from datetime import date, timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import (
    Project,
    ProjectPhase,
    ProjectTask,
    ProjectTaskDailyStaffing,
    ProjectTaskLog,
    ProjectTaskLogLink,
    User,
    WorkDailyNote,
    WorkPhoto,
)
from app.services.project_daily_log import DailyLogError, build_daily_log, log_calendar, parse_range


def _profile(code, name):
    return User.objects.create_user(
        username=f'nk_{code}', email=f'{code}@t.vn', password=None, full_name=name,
        role=UserRole.TECHNICIAN, employee_code=code, department='Kỹ thuật',
    )


class DailyLogTests(TestCase):
    def setUp(self):
        self.today = date(2026, 12, 5)
        self.d1 = self.today - timedelta(days=2)
        self.d2 = self.today - timedelta(days=1)
        self.admin = User.objects.create_user(
            username='nk_admin', email='nk_admin@t.vn', password='x', full_name='Admin', role=UserRole.ADMIN,
        )
        self.a = _profile('NK1', 'An')
        self.b = _profile('NK2', 'Bình')
        self.project = Project.objects.create(code='NK-1', name='Dự án NK', status='in_progress')
        phase = ProjectPhase.objects.create(project=self.project, name='Thi công', order=1)
        self.cam = ProjectTask.objects.create(project=self.project, phase=phase, name='Lắp camera')
        self.cam2 = ProjectTask.objects.create(project=self.project, phase=phase, name='Lắp camera tầng 2')
        self.wire = ProjectTask.objects.create(project=self.project, phase=phase, name='Đi dây')
        for task, user, day, shift in (
            (self.cam, self.a, self.d1, 'full'), (self.cam, self.b, self.d1, 'am'),
            (self.wire, self.b, self.d1, 'pm'), (self.cam2, self.a, self.d2, 'full'),
        ):
            ProjectTaskDailyStaffing.objects.create(task=task, user=user, work_date=day, shift=shift)

    def _photo(self, day, caption):
        return WorkPhoto.objects.create(
            source_type='project', source_id=self.project.id, work_date=day, caption=caption,
            file='work_photos/x.jpg', uploaded_by=self.a,
        )

    def _entry(self, data, day, task):
        for d in data['days']:
            if d['date'] == day.isoformat():
                for e in d['entries']:
                    if e['task_id'] == task.id:
                        return e
        return None

    def _day(self, data, day):
        return next(d for d in data['days'] if d['date'] == day.isoformat())

    def test_people_and_shift_from_grid(self):
        data = build_daily_log(self.project, start=self.d1, end=self.today, today=self.today)
        e = self._entry(data, self.d1, self.cam)
        self.assertEqual([(p['name'], p['shift']) for p in e['people']], [('An', 'N'), ('Bình', 'S')])
        self.assertEqual(self._day(data, self.d1)['people_count'], 2)

    def test_legacy_note_lines_go_to_task_longest_name_first(self):
        WorkDailyNote.objects.create(
            source_type='project', source_id=self.project.id, work_date=self.d2,
            body='08:15 Lắp camera tầng 2: xong 4 mắt\n09:00 Mưa, nghỉ 1 tiếng',
        )
        data = build_daily_log(self.project, start=self.d1, end=self.today, today=self.today)
        e = self._entry(data, self.d2, self.cam2)
        self.assertEqual(e['lines'], [{'at': '08:15', 'text': 'xong 4 mắt', 'by': ''}])
        self.assertIsNone(self._entry(data, self.d2, self.cam))
        general = self._day(data, self.d2)['general']
        self.assertEqual(general['lines'][0]['text'], 'Mưa, nghỉ 1 tiếng')

    def test_photos_by_link_then_caption_then_general(self):
        linked = self._photo(self.d1, 'ảnh không ghi tên')
        ProjectTaskLogLink.objects.create(photo=linked, task=self.wire)
        self._photo(self.d1, 'Lắp camera: cột 1')
        self._photo(self.d1, 'toàn cảnh')
        data = build_daily_log(self.project, start=self.d1, end=self.today, today=self.today)
        self.assertEqual(len(self._entry(data, self.d1, self.wire)['photos']), 1)
        self.assertEqual(len(self._entry(data, self.d1, self.cam)['photos']), 1)
        self.assertEqual(len(self._day(data, self.d1)['general']['photos']), 1)

    def test_missing_only_past_days_with_people_and_no_log(self):
        ProjectTaskLog.objects.create(project=self.project, task=self.cam, work_date=self.d1, body='Xong 6 mắt')
        ProjectTaskDailyStaffing.objects.create(task=self.wire, user=self.a, work_date=self.today, shift='full')
        data = build_daily_log(self.project, start=self.d1, end=self.today, today=self.today)
        self.assertFalse(self._entry(data, self.d1, self.cam)['missing'])
        self.assertTrue(self._entry(data, self.d1, self.wire)['missing'])
        self.assertTrue(self._entry(data, self.d2, self.cam2)['missing'])
        self.assertFalse(self._entry(data, self.today, self.wire)['missing'])  # hôm nay chưa tính thiếu
        self.assertEqual(data['summary']['missing'], 2)

    def test_filters_by_task_and_user(self):
        data = build_daily_log(self.project, start=self.d1, end=self.today, user_id=self.b.id, today=self.today)
        self.assertEqual({e['task_id'] for d in data['days'] for e in d['entries']}, {self.cam.id, self.wire.id})
        data = build_daily_log(self.project, start=self.d1, end=self.today, task_id=self.cam2.id, today=self.today)
        self.assertEqual([d['date'] for d in data['days']], [self.d2.isoformat()])

    def test_range_limits(self):
        self.assertEqual(parse_range(None, '2026-12-05', today=self.today)[0], date(2026, 11, 22))
        with self.assertRaises(DailyLogError):
            parse_range('2026-01-01', '2026-12-05', today=self.today)
        # ~6 tháng một lần xem (2026-12-06, trước 62 ngày).
        self.assertEqual(parse_range('2026-06-03', '2026-12-05', today=self.today)[0], date(2026, 6, 3))
        with self.assertRaises(DailyLogError):
            parse_range('2026-12-06', '2026-12-05', today=self.today)

    def test_calendar_marks_log_days_and_span(self):
        cal = log_calendar(self.project, today=self.today)
        self.assertEqual(cal['log_days'], [])
        self.assertIsNone(cal['first'])
        self.assertEqual(cal['work_days'], [self.d1.isoformat(), self.d2.isoformat()])
        early = self.today - timedelta(days=40)
        self._photo(early, 'Khảo sát')
        WorkDailyNote.objects.create(source_type='project', source_id=self.project.id, work_date=self.d2, body='Mưa')
        WorkDailyNote.objects.create(source_type='project', source_id=self.project.id, work_date=self.today, body='  ')
        ProjectTaskLog.objects.create(project=self.project, task=self.cam, work_date=self.d1, body='Xong 2 mắt')
        cal = log_calendar(self.project, today=self.today)
        self.assertEqual(cal['log_days'], [early.isoformat(), self.d1.isoformat(), self.d2.isoformat()])
        self.assertEqual(cal['work_days'], [])
        self.assertEqual((cal['first'], cal['last']), (early.isoformat(), self.d2.isoformat()))

    def test_api_and_overview_count(self):
        client = APIClient()
        client.force_authenticate(user=self.admin)
        res = client.get(f'/api/projects/{self.project.id}/daily-log/',
                         {'from': self.d1.isoformat(), 'to': self.today.isoformat()})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data['summary']['entries'], 3)
        res = client.get(f'/api/projects/{self.project.id}/daily-log/', {'from': 'x'})
        self.assertEqual(res.status_code, 400)

    def test_link_command(self):
        self._photo(self.d1, 'Lắp camera tầng 2: cột 3')
        self._photo(self.d1, 'toàn cảnh')
        out = StringIO()
        call_command('link_project_task_photos', stdout=out)
        self.assertEqual(ProjectTaskLogLink.objects.count(), 0)
        call_command('link_project_task_photos', '--apply', stdout=out)
        self.assertEqual(list(ProjectTaskLogLink.objects.values_list('task_id', flat=True)), [self.cam2.id])
