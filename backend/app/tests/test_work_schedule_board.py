"""Lịch công tác: GET /api/work-schedule/board/ — ngày → việc → người (services/work_schedule_board.py)."""
from datetime import date, datetime, time, timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.constants import UserRole
from app.models import ConstructionWork, OvertimeRecord, Timesheet, User, WorkDailyNote, WorkPhoto
from app.services.construction_work_daily_staffing import bulk_set_work_daily_staffing

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'ws-board-tests'}}
D1 = date(2026, 10, 27)
D2 = D1 + timedelta(days=1)
D3 = D1 + timedelta(days=2)


def aware(d, h, m=0):
    return timezone.make_aware(datetime.combine(d, time(h, m)))


def staff(username, name, dept, code):
    return User.objects.create_user(
        username=username, email=f'{username}@test.com', password='x', full_name=name,
        role=UserRole.TECHNICIAN, employee_code=code, department=dept,
    )


@override_settings(CACHES=LOCMEM)
class WorkScheduleBoardTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='wsb_admin', email='wsb_admin@test.com', password='x',
            full_name='WSB Admin', role=UserRole.ADMIN,
        )
        self.client.force_authenticate(user=self.admin)
        self.tech = staff('wsb_tech', 'Kỹ Thuật A', 'Kỹ thuật', 'WSB1')
        self.tech2 = staff('wsb_tech2', 'Kỹ Thuật B', 'Kỹ thuật', 'WSB2')
        self.idle = staff('wsb_idle', 'Kỹ Thuật Rảnh', 'Kỹ thuật', 'WSB3')
        self.ext = staff('wsb_ext', 'Đội Ngoài C', 'Đội ngoài', 'WSB4')
        self.lead = staff('wsb_lead', 'Phụ Trách D', 'Kỹ thuật', 'WSB5')
        self.work = ConstructionWork.objects.create(
            name='WSB-1', building_name='Tòa A', status='in_progress', leader=self.lead,
            start_date=aware(D1, 8), end_date=aware(D2, 11),
        )
        bulk_set_work_daily_staffing(self.work, days=[
            {'work_date': D1.isoformat(), 'assignments': [
                {'user_id': self.tech.id, 'shift': 'full'},
                {'user_id': self.ext.id, 'shift': 'full'},
            ]},
            {'work_date': D2.isoformat(), 'assignments': [
                {'user_id': self.tech2.id, 'shift': 'am'},
            ]},
        ])

    def board(self, **params):
        res = self.client.get('/api/work-schedule/board/', {
            'from': D1.isoformat(), 'to': D3.isoformat(), **params,
        })
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    @staticmethod
    def day(data, d):
        return next(x for x in data['days'] if x['date'] == d.isoformat())

    def people_of(self, data, d):
        return {p['user_id']: p for j in self.day(data, d)['jobs'] for p in j['people']}

    def test_people_follow_daily_grid_and_team(self):
        data = self.board()
        d1 = self.people_of(data, D1)
        self.assertIn(self.tech.id, d1)
        self.assertNotIn(self.ext.id, d1)  # Đội ngoài xem ở tab riêng
        self.assertNotIn(self.tech2.id, d1)  # Không có tên trên lưới ngày 1
        d2 = self.people_of(data, D2)
        self.assertEqual(d2[self.tech2.id]['shift'], 'am')
        self.assertNotIn(self.tech.id, d2)
        self.assertEqual(self.day(data, D3)['jobs'], [])

        ext = self.board(team='external')
        self.assertEqual(set(self.people_of(ext, D1)), {self.ext.id})

    def test_other_team_count_on_shared_job(self):
        """Lộ trình A1: việc chung hai đội ghi số người của đội kia."""
        d1_jobs = self.day(self.board(), D1)['jobs']
        self.assertEqual(len(d1_jobs), 1)
        self.assertEqual(d1_jobs[0]['other_team_count'], 1)  # 1 người Đội ngoài
        ext_jobs = self.day(self.board(team='external'), D1)['jobs']
        self.assertGreaterEqual(ext_jobs[0]['other_team_count'], 1)  # kỹ thuật cùng việc
        d2_jobs = self.day(self.board(), D2)['jobs']
        self.assertEqual(d2_jobs[0]['other_team_count'], 0)

    def test_dashboard_people_split_by_team(self):
        """Lộ trình A1: Hôm nay đếm người theo đội, cùng luật hai tab Lịch công tác."""
        from app.services.dashboard_schedule_today import build_dashboard_schedule_today

        payload = build_dashboard_schedule_today(user=self.admin, day=D1)
        people = payload['people']
        self.assertEqual(people['external'], 1)
        self.assertEqual(people['total'], people['tech'] + people['external'])
        tech_ids = set(self.people_of(self.board(), D1))
        self.assertTrue(tech_ids)
        for item in payload['items']:
            for u in item['user_names']:
                if u['user_id'] == self.ext.id:
                    self.assertEqual(u['team'], 'external')
                if u['user_id'] in tech_ids:
                    self.assertEqual(u['team'], 'tech')

    def test_lead_not_on_grid_shows_as_lead(self):
        d1 = self.people_of(self.board(), D1)
        self.assertTrue(d1[self.lead.id]['lead'])
        self.assertFalse(d1[self.lead.id]['worker'])
        job = self.day(self.board(), D1)['jobs'][0]
        self.assertIn('Phụ Trách D', job['leads'])

    def test_time_label_on_edge_days(self):
        # Ngày đầu: giờ bắt đầu phiếu → hết ca; ngày cuối: đầu ca → giờ kết thúc phiếu (ca theo Cài đặt OT)
        from app.services.project_day_display import day_hours

        hhmm = lambda m: f'{m // 60:02d}:{m % 60:02d}'
        data = self.board()
        self.assertEqual(self.day(data, D1)['jobs'][0]['time_label'], f"08:00–{hhmm(day_hours(D1)['full'][1])}")
        self.assertEqual(self.day(data, D2)['jobs'][0]['time_label'], f"{hhmm(day_hours(D2)['full'][0])}–11:00")
        self.assertIn(D1.isoformat(), data['day_hours'])

    def test_saturday_hours_follow_ot_settings(self):
        from app.services import ot_policy
        from app.services.project_day_display import day_range

        ot_policy.save_policy(self.lead, date(2026, 1, 1), {
            'weekday_hours': [['08:00', '11:30'], ['13:00', '17:00']],
            'saturday_hours': [['08:00', '11:30'], ['13:00', '16:00']],
            'lunch_start': '11:30', 'lunch_end': '13:00',
        })
        ot_policy.clear_cache()
        sat = date(2026, 11, 21)
        self.assertEqual(day_range(sat, None, None, ['full']), (8 * 60, 16 * 60))
        self.assertEqual(day_range(sat, None, None, ['am']), (8 * 60, 11 * 60 + 30))
        self.assertEqual(day_range(sat, None, None, ['pm']), (13 * 60, 16 * 60))
        self.assertEqual(day_range(sat - timedelta(days=1), None, None, ['full']), (8 * 60, 17 * 60))
        ot_policy.clear_cache()

    def test_ot_from_timesheet_records(self):
        OvertimeRecord.objects.create(
            employee=self.tech, source_type='CONSTRUCTION', source_id=self.work.id, work_type='construction',
            work_date=D1, ot_start_time=time(17, 30), ot_end_time=time(20, 0), ot_hours=2.5,
        )
        # OT của người không có lịch ngày đó → báo riêng, không gắn bừa vào việc
        OvertimeRecord.objects.create(
            employee=self.idle, source_type='CONSTRUCTION', source_id=self.work.id, work_type='construction',
            work_date=D1, ot_start_time=time(18, 0), ot_end_time=time(19, 0), ot_hours=1,
        )
        data = self.board()
        person = self.people_of(data, D1)[self.tech.id]
        self.assertEqual(person['ot']['hours'], 2.5)
        self.assertEqual(person['ot']['start'], '17:30')
        self.assertEqual([o['user_id'] for o in self.day(data, D1)['ot_unmatched']], [self.idle.id])
        self.assertEqual(data['summary']['ot_hours'], 3.5)
        # Đội ngoài không có OT
        self.assertEqual(self.board(team='external')['summary']['ot_hours'], 0)

    def test_person_matrix_includes_idle_roster_and_leave(self):
        Timesheet.objects.create(employee=self.idle, year=D2.year, month=D2.month, day=D2.day, status='LEAVE')
        data = self.board()
        people = {p['user_id']: p for p in data['people']}
        self.assertIn(self.idle.id, people)  # Không có việc vẫn hiện để thấy ai còn trống
        self.assertEqual(people[self.idle.id]['cells'][D2.isoformat()]['leave'], 'full')
        self.assertEqual(people[self.idle.id]['cells'][D2.isoformat()]['leave_type'], 'LEAVE')
        self.assertEqual(people[self.tech.id]['work_days'], 1)
        self.assertEqual(people[self.tech2.id]['work_days'], 0.5)
        self.assertNotIn(self.ext.id, people)
        self.assertEqual(data['summary']['idle_people'], 1 + 0)  # tech, tech2, lead có lịch; idle thì không

    def test_comp_half_day_keeps_raw_type(self):
        """Lịch theo kỹ thuật viên phân biệt nghỉ phép / nghỉ bù và buổi qua `leave_type` (2026-11-13)."""
        Timesheet.objects.create(employee=self.idle, year=D2.year, month=D2.month, day=D2.day, status='COMP_MORNING')
        cell = {p['user_id']: p for p in self.board()['people']}[self.idle.id]['cells'][D2.isoformat()]
        self.assertEqual((cell['leave'], cell['leave_type']), ('half', 'COMP_MORNING'))

    def test_linked_login_account_is_same_person_in_roster(self):
        # Tài khoản đăng nhập (cùng phòng Kỹ thuật) liên kết hồ sơ đang có lịch → không thành người "trống" thứ hai
        account = staff('wsb_tech_login', 'Kỹ Thuật A', 'Kỹ thuật', None)
        account.staff_profile = self.tech
        account.save(update_fields=['staff_profile'])
        idle_account = staff('wsb_idle_login', 'Kỹ Thuật Rảnh', 'Kỹ thuật', None)
        idle_account.staff_profile = self.idle
        idle_account.save(update_fields=['staff_profile'])
        data = self.board()
        ids = [p['user_id'] for p in data['people']]
        self.assertNotIn(account.id, ids)
        self.assertNotIn(idle_account.id, ids)
        self.assertEqual(ids.count(self.idle.id), 1)
        self.assertEqual(data['summary']['idle_people'], 1)

    def test_field_marks_per_day(self):
        """Ảnh hiện trường + «Đã làm ngày này» gắn vào việc theo đúng ngày (chỉ đọc)."""
        WorkPhoto.objects.create(
            source_type='construction', source_id=self.work.id, work_date=D1, file='work_photos/a.jpg',
        )
        WorkDailyNote.objects.create(
            source_type='construction', source_id=self.work.id, work_date=D1, done_at=timezone.now(),
        )
        data = self.board()
        d1 = self.day(data, D1)['jobs'][0]['field']
        self.assertEqual((d1['photos'], d1['day_done']), (1, True))
        d2 = self.day(data, D2)['jobs'][0]['field']
        self.assertEqual((d2['photos'], d2['day_done'], d2['first_photo_at']), (0, False, None))

    def test_filter_by_user(self):
        data = self.board(user_id=str(self.tech2.id))
        self.assertEqual(self.day(data, D1)['jobs'], [])
        self.assertEqual(set(self.people_of(data, D2)), {self.tech2.id})

    def test_requires_login(self):
        self.client.force_authenticate(user=None)
        res = self.client.get('/api/work-schedule/board/', {'from': D1.isoformat(), 'to': D3.isoformat()})
        self.assertEqual(res.status_code, 401)


@override_settings(CACHES=LOCMEM)
class ProjectJobDisplayTests(TestCase):
    """Việc Dự án: trạng thái theo dự án (không theo Công việc 0%), tiêu đề = mã, có hệ thống —
    cùng luật Dashboard / Bảng công việc (services/project_day_display.py)."""

    def setUp(self):
        from app.models import Building, Organization, Project, ProjectItem, ProjectPhase, ProjectTask, ProjectTaskDailyStaffing

        self.client = APIClient()
        admin = User.objects.create_user(
            username='wsbp_admin', email='wsbp_admin@test.com', password='x',
            full_name='WSBP Admin', role=UserRole.ADMIN,
        )
        self.client.force_authenticate(user=admin)
        worker = staff('wsbp_tech', 'Kỹ Thuật P', 'Kỹ thuật', 'WSBP1')
        org = Organization.objects.create(name='Org WSBP', code='ORG-WSBP')
        building = Building.objects.create(name='Coopmart Thử', code='CM-THU', organization=org)
        self.project = Project.objects.create(
            code='DH-TEST-1', name='Coopmart Thử', building=building, status='in_progress',
            work_scope='Lắp đặt hệ thống an ninh gồm ( Camera - Cổng từ )',
        )
        phase = ProjectPhase.objects.create(project=self.project, name='GĐ 1', order=1)
        ProjectItem.objects.create(phase=phase, name='Hệ thống Camera')
        task = ProjectTask.objects.create(
            project=self.project, phase=phase, name='Hướng dẫn', start_date=D1, due_date=D1, status='pending',
        )
        ProjectTaskDailyStaffing.objects.create(task=task, user=worker, work_date=D1)

    def job(self):
        res = self.client.get('/api/work-schedule/board/', {'from': D1.isoformat(), 'to': D1.isoformat()})
        self.assertEqual(res.status_code, 200, res.content)
        jobs = [j for d in res.json()['days'] for j in d['jobs'] if j['source'] == 'project']
        self.assertEqual(len(jobs), 1)
        return jobs[0]

    def test_status_follows_project_not_first_task(self):
        job = self.job()
        self.assertEqual(job['status'], 'in_progress')
        self.assertEqual(job['status_label'], 'Đang làm')
        self.assertEqual(job['title'], 'DH-TEST-1')
        self.assertIn('Camera', job['system_type_name'])
        self.assertEqual(job['task_titles'], ['Hướng dẫn'])

    def test_planning_and_acceptance(self):
        self.project.status = 'pending_acceptance'
        self.project.save(update_fields=['status'])
        self.assertEqual(self.job()['status_label'], 'Chờ nghiệm thu')
