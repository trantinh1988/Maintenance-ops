"""
Tổng quan «Quản lý công trình» — gom Dự án + Hạng mục nhỏ trong một lần gọi.

Trả về:
- `projects` / `construction`: số liệu theo trạng thái + các nhóm cần chú ý;
- `health`: sức khỏe từng dự án đang chạy (tiến độ thực tế so với kế hoạch, trễ hạn);
- `insights`: gợi ý việc cần xử lý, sắp theo mức độ, mỗi mục có bộ lọc mở đúng danh sách;
- `deadlines`: mốc kết thúc trong 14 ngày tới (dự án, công việc dự án, hạng mục nhỏ);
- `workload`: ngày công theo tháng trong năm + nhân sự đang ở công trình hôm nay;
- `owners`: tải việc theo người phụ trách (QL dự án / người phụ trách hạng mục).

Số trên Tổng quan dùng cùng bộ lọc `?due=` với trang danh sách để bấm vào là khớp.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Optional

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth

from app.services.construction_overview_kpi import (
    CW_ENDING_SOON_DAYS,
    CW_OPEN_STATUSES,
    PROJECT_ACTIVE_STATUSES,
    PROJECT_ENDING_SOON_DAYS,
    _shift_weight_expression,
    behind_schedule_project_qs,
    construction_period_q,
    filter_construction_due,
    filter_projects_due,
    project_period_q,
)
from app.services.project_planned_progress import SCHEDULE_STATUS_THRESHOLD

DEADLINE_DAYS = 14
DEADLINE_LIMIT = 30
HEALTH_LIMIT = 60
OWNER_LIMIT = 20

# Thứ tự nghiêm trọng của sức khỏe dự án (nhỏ = cần xem trước)
HEALTH_ORDER = {
    'overdue': 0,
    'behind': 1,
    'at_risk': 2,
    'late_start': 3,
    'ready': 4,
    'acceptance': 5,
    'on_track': 6,
    'upcoming': 7,
}


def _name(user) -> Optional[str]:
    if not user:
        return None
    return getattr(user, 'full_name', None) or getattr(user, 'username', None)


def _project_health(p, today: date, overdue_tasks: int) -> str:
    progress = int(p.overall_progress or 0)
    planned = int(p.planned_progress or 0)
    if p.status == 'planning':
        return 'late_start' if p.start_date and p.start_date < today else 'upcoming'
    if p.status == 'pending_acceptance':
        return 'acceptance'
    if progress >= 100:
        return 'ready'
    if p.planned_end_date and p.planned_end_date < today:
        return 'overdue'
    variance = progress - planned
    if variance < -SCHEDULE_STATUS_THRESHOLD and overdue_tasks > 0:
        return 'behind'
    if variance < -SCHEDULE_STATUS_THRESHOLD:
        return 'at_risk'
    return 'on_track'


def _build_health(projects_qs, today: date):
    from app.models import ProjectTask

    active = list(
        projects_qs.filter(status__in=PROJECT_ACTIVE_STATUSES)
        .select_related('project_manager')
        .only(
            'id', 'code', 'name', 'status', 'overall_progress', 'planned_progress',
            'start_date', 'planned_end_date', 'project_manager__full_name',
            'project_manager__username', 'building_name',
        )
    )
    ids = [p.id for p in active]
    task_stats = {}
    if ids:
        rows = (
            ProjectTask.objects.filter(project_id__in=ids)
            .values('project_id')
            .annotate(
                total=Count('id'),
                done=Count('id', filter=Q(status='completed')),
                overdue=Count(
                    'id',
                    filter=Q(status='overdue') | (Q(due_date__lt=today) & ~Q(status='completed')),
                ),
            )
        )
        task_stats = {r['project_id']: r for r in rows}

    out = []
    for p in active:
        st = task_stats.get(p.id) or {}
        overdue_tasks = int(st.get('overdue') or 0)
        health = _project_health(p, today, overdue_tasks)
        end = p.planned_end_date
        out.append({
            'id': p.id,
            'code': p.code,
            'name': p.name,
            'building_name': p.building_name,
            'status': p.status,
            'manager_name': _name(p.project_manager),
            'overall_progress': int(p.overall_progress or 0),
            'planned_progress': int(p.planned_progress or 0),
            'variance': int(p.overall_progress or 0) - int(p.planned_progress or 0),
            'start_date': p.start_date.isoformat() if p.start_date else None,
            'planned_end_date': end.isoformat() if end else None,
            'days_left': (end - today).days if end else None,
            'tasks_total': int(st.get('total') or 0),
            'tasks_done': int(st.get('done') or 0),
            'tasks_overdue': overdue_tasks,
            'health': health,
        })
    out.sort(key=lambda r: (
        HEALTH_ORDER.get(r['health'], 9),
        r['days_left'] if r['days_left'] is not None else 10 ** 6,
        r['code'] or '',
    ))
    counts = defaultdict(int)
    for row in out:
        counts[row['health']] += 1
    return out[:HEALTH_LIMIT], dict(counts), len(out)


def _project_block(projects_qs, today: date):
    by_status = {
        r['status']: r['n'] for r in projects_qs.values('status').annotate(n=Count('id'))
    }
    active_qs = projects_qs.filter(status__in=PROJECT_ACTIVE_STATUSES)
    running = projects_qs.filter(status='in_progress')
    avg = running.values_list('overall_progress', flat=True)
    avg_progress = round(sum(avg) / len(avg), 1) if avg else 0.0
    planned = running.values_list('planned_progress', flat=True)
    avg_planned = round(sum(planned) / len(planned), 1) if planned else 0.0
    return {
        'total': sum(by_status.values()),
        'by_status': by_status,
        'active': active_qs.count(),
        'avg_progress': avg_progress,
        'avg_planned_progress': avg_planned,
        'behind': behind_schedule_project_qs(projects_qs, today).count(),
        'overdue': filter_projects_due(projects_qs, 'overdue', today).count(),
        'ending_soon': filter_projects_due(projects_qs, 'ending_soon', today).count(),
        'late_start': filter_projects_due(projects_qs, 'late_start', today).count(),
        'with_overdue_tasks': filter_projects_due(projects_qs, 'overdue_tasks', today).count(),
        'ready_for_acceptance': filter_projects_due(projects_qs, 'ready_for_acceptance', today).count(),
        'no_warranty': filter_projects_due(projects_qs, 'no_warranty', today).count(),
        'no_manager': filter_projects_due(projects_qs, 'no_manager', today).count(),
    }


def _overdue_task_count(projects_qs, today: date) -> int:
    from app.models import ProjectTask

    return ProjectTask.objects.filter(
        project__in=projects_qs.filter(status__in=PROJECT_ACTIVE_STATUSES),
    ).filter(Q(status='overdue') | (Q(due_date__lt=today) & ~Q(status='completed'))).count()


def _construction_block(cw_qs, today: date):
    by_status = {
        (r['status'] or 'pending'): r['n'] for r in cw_qs.values('status').annotate(n=Count('id'))
    }
    total = sum(by_status.values())
    completed = by_status.get('completed', 0)
    cancelled = by_status.get('cancelled', 0)
    denom = max(total - cancelled, 0)
    return {
        'total': total,
        'by_status': by_status,
        'open': by_status.get('pending', 0) + by_status.get('in_progress', 0),
        'completion_rate': round(completed / denom * 100, 1) if denom else 0.0,
        'overdue': filter_construction_due(cw_qs, 'overdue', today).count(),
        'ending_soon': filter_construction_due(cw_qs, 'ending_soon', today).count(),
        'late_start': filter_construction_due(cw_qs, 'late_start', today).count(),
        'no_end': filter_construction_due(cw_qs, 'no_end', today).count(),
        'unstaffed': filter_construction_due(cw_qs, 'unstaffed', today).count(),
        'no_warranty': filter_construction_due(cw_qs, 'no_warranty', today).count(),
        'converted_to_warranty': cw_qs.filter(converted_to_warranty=True).count(),
    }


def _insights(proj: Optional[dict], cw: Optional[dict], overdue_tasks: int):
    """Gợi ý việc cần xử lý — chỉ hiện mục có số > 0, sắp theo mức độ."""
    items = []

    def add(key, severity, title, message, count, target, due=None, extra=None):
        if not count:
            return
        query = dict(extra or {})
        if due:
            query['due'] = due
        items.append({
            'key': key,
            'severity': severity,
            'title': title,
            'message': message,
            'count': count,
            'target': target,
            'query': query,
        })

    if proj is not None:
        add('project_overdue', 'danger', 'Dự án quá hạn kết thúc',
            'Đã qua ngày kết thúc dự kiến nhưng chưa xong — cần gia hạn hoặc đẩy nhanh.',
            proj['overdue'], 'projects', 'overdue')
        add('project_behind', 'danger', 'Dự án chậm tiến độ',
            f'Thực tế thấp hơn kế hoạch trên {SCHEDULE_STATUS_THRESHOLD}% và có công việc quá hạn.',
            proj['behind'], 'projects', extra={'behind_schedule': 'true'})
        add('project_overdue_tasks', 'danger', 'Công việc dự án quá hạn',
            f'{overdue_tasks} công việc đã quá hạn chưa xong, nằm ở các dự án này.',
            proj['with_overdue_tasks'], 'projects', 'overdue_tasks')
        add('project_ready', 'warning', 'Đã xong 100% nhưng chưa gửi nghiệm thu',
            'Chuyển sang "Chờ nghiệm thu" hoặc nghiệm thu để đóng dòng tiền.',
            proj['ready_for_acceptance'], 'projects', 'ready_for_acceptance')
        add('project_late_start', 'warning', 'Dự án chưa khởi công dù đã tới ngày',
            'Vẫn ở "Lập kế hoạch" sau ngày bắt đầu — cập nhật trạng thái hoặc dời lịch.',
            proj['late_start'], 'projects', 'late_start')
        add('project_no_manager', 'warning', 'Dự án chưa có người phụ trách',
            'Gán người quản lý để có người chịu trách nhiệm tiến độ.',
            proj['no_manager'], 'projects', 'no_manager')
        add('project_no_warranty', 'info', 'Đã nghiệm thu nhưng chưa chuyển bảo hành',
            'Tạo công trình bảo hành để theo dõi thời hạn bảo hành.',
            proj['no_warranty'], 'projects', 'no_warranty')

    if cw is not None:
        add('cw_overdue', 'danger', 'Hạng mục nhỏ quá hạn',
            'Đã qua thời gian kết thúc nhưng chưa hoàn thành.',
            cw['overdue'], 'construction', 'overdue')
        add('cw_late_start', 'warning', 'Hạng mục chưa bắt đầu dù đã tới ngày',
            'Còn "Chờ thực hiện" sau thời gian bắt đầu.',
            cw['late_start'], 'construction', 'late_start')
        add('cw_unstaffed', 'warning', 'Hạng mục chưa phân công nhân sự',
            'Chưa có ai trong lưới phân công theo ngày — sẽ không hiện ở Lịch công tác / Telegram.',
            cw['unstaffed'], 'construction', 'unstaffed')
        add('cw_no_end', 'info', 'Hạng mục chưa có thời gian kết thúc',
            'Không tính được quá hạn / sắp hết hạn cho các hạng mục này.',
            cw['no_end'], 'construction', 'no_end')
        add('cw_no_warranty', 'info', 'Hạng mục hoàn thành chưa chuyển bảo hành',
            'Chuyển sang công trình bảo hành nếu có cam kết bảo hành.',
            cw['no_warranty'], 'construction', 'no_warranty')

    order = {'danger': 0, 'warning': 1, 'info': 2}
    items.sort(key=lambda x: (order.get(x['severity'], 3), -x['count']))
    return items


def _deadlines(projects_qs, cw_qs, today: date):
    from app.models import ProjectTask

    until = today + timedelta(days=DEADLINE_DAYS)
    rows = []
    if projects_qs is not None:
        for p in projects_qs.filter(
            status__in=PROJECT_ACTIVE_STATUSES,
            overall_progress__lt=100,
            planned_end_date__gte=today,
            planned_end_date__lte=until,
        ).only('id', 'code', 'name', 'planned_end_date', 'overall_progress')[:DEADLINE_LIMIT]:
            rows.append({
                'kind': 'project',
                'id': p.id,
                'project_id': p.id,
                'title': p.name,
                'sub': p.code,
                'date': p.planned_end_date.isoformat(),
                'days_left': (p.planned_end_date - today).days,
                'progress': int(p.overall_progress or 0),
            })
        tasks = (
            ProjectTask.objects.filter(
                project__in=projects_qs.filter(status__in=PROJECT_ACTIVE_STATUSES),
                due_date__gte=today,
                due_date__lte=until,
            )
            .exclude(status='completed')
            .filter(subtasks__isnull=True)
            .select_related('project')
            .only('id', 'name', 'due_date', 'progress_percent', 'project__id', 'project__code', 'project__name')
            .order_by('due_date', 'id')[:DEADLINE_LIMIT]
        )
        for t in tasks:
            rows.append({
                'kind': 'project_task',
                'id': t.id,
                'project_id': t.project_id,
                'title': t.name,
                'sub': ' · '.join(x for x in (t.project.code, t.project.name) if x),
                'date': t.due_date.isoformat(),
                'days_left': (t.due_date - today).days,
                'progress': int(t.progress_percent or 0),
            })
    if cw_qs is not None:
        for w in (
            cw_qs.filter(
                status__in=CW_OPEN_STATUSES,
                end_date__isnull=False,
                end_date__date__gte=today,
                end_date__date__lte=until,
            )
            .select_related('leader')
            .order_by('end_date')[:DEADLINE_LIMIT]
        ):
            end = w.end_date.date()
            rows.append({
                'kind': 'construction',
                'id': w.id,
                'project_id': None,
                'title': w.building_name or w.name,
                'sub': ' · '.join(x for x in (w.name, _name(w.leader)) if x),
                'date': end.isoformat(),
                'days_left': (end - today).days,
                'progress': None,
            })
    rows.sort(key=lambda r: (r['date'], r['kind']))
    return rows[:DEADLINE_LIMIT]


def _workload(project_ids_all, cw_ids_all, year: int, today: date):
    from app.models import ConstructionWorkDailyStaffing, ProjectTaskDailyStaffing

    months = {m: {'month': m, 'project_days': 0.0, 'construction_days': 0.0} for m in range(1, 13)}
    weight = _shift_weight_expression()
    site_people = defaultdict(set)
    sites = {}

    if project_ids_all is not None:
        base = ProjectTaskDailyStaffing.objects.filter(task__project_id__in=project_ids_all)
        for r in (
            base.filter(work_date__year=year)
            .annotate(m=TruncMonth('work_date'))
            .values('m')
            .annotate(days=Sum(weight))
        ):
            if r['m']:
                months[r['m'].month]['project_days'] = round(float(r['days'] or 0), 1)
        for r in base.filter(work_date=today).values(
            'user_id', 'task__project_id', 'task__project__code', 'task__project__name',
        ):
            key = ('project', r['task__project_id'])
            site_people[key].add(r['user_id'])
            sites[key] = {
                'kind': 'project',
                'id': r['task__project_id'],
                'title': r['task__project__name'],
                'sub': r['task__project__code'],
            }

    if cw_ids_all is not None:
        base = ConstructionWorkDailyStaffing.objects.filter(construction_work_id__in=cw_ids_all)
        for r in (
            base.filter(work_date__year=year)
            .annotate(m=TruncMonth('work_date'))
            .values('m')
            .annotate(days=Sum(weight))
        ):
            if r['m']:
                months[r['m'].month]['construction_days'] = round(float(r['days'] or 0), 1)
        for r in base.filter(work_date=today).values(
            'user_id', 'construction_work_id',
            'construction_work__name', 'construction_work__building_name',
        ):
            key = ('construction', r['construction_work_id'])
            site_people[key].add(r['user_id'])
            sites[key] = {
                'kind': 'construction',
                'id': r['construction_work_id'],
                'title': r['construction_work__building_name'] or r['construction_work__name'],
                'sub': r['construction_work__name'],
            }

    all_people = set()
    project_people = set()
    construction_people = set()
    site_rows = []
    for key, people in site_people.items():
        all_people |= people
        if key[0] == 'project':
            project_people |= people
        else:
            construction_people |= people
        site_rows.append({**sites[key], 'people': len(people)})
    site_rows.sort(key=lambda r: (-r['people'], r['title'] or ''))

    month_rows = [months[m] for m in range(1, 13)]
    return {
        'year': year,
        'months': month_rows,
        'total_project_days': round(sum(r['project_days'] for r in month_rows), 1),
        'total_construction_days': round(sum(r['construction_days'] for r in month_rows), 1),
        'today': {
            'date': today.isoformat(),
            'headcount': len(all_people),
            'project_people': len(project_people),
            'construction_people': len(construction_people),
            'sites': site_rows[:12],
        },
    }


def _owners(projects_qs, cw_qs, today: date):
    """Tải việc theo người: QL dự án (tài khoản) và người phụ trách hạng mục (hồ sơ NV) gộp
    khi tài khoản đã liên kết hồ sơ (User.staff_profile)."""
    from app.models import User

    rows = {}

    def row_for(user):
        key = user.staff_profile_id or user.id
        if key not in rows:
            rows[key] = {
                'key': key,
                'name': _name(user),
                'projects_active': 0,
                'projects_alert': 0,
                'works_open': 0,
                'works_overdue': 0,
            }
        return rows[key]

    if projects_qs is not None:
        active = projects_qs.filter(status__in=PROJECT_ACTIVE_STATUSES, project_manager__isnull=False)
        alert_ids = set(filter_projects_due(active, 'overdue', today).values_list('id', flat=True))
        alert_ids |= set(behind_schedule_project_qs(active, today).values_list('id', flat=True))
        per_user = defaultdict(lambda: [0, 0])
        for pid, uid in active.values_list('id', 'project_manager_id'):
            per_user[uid][0] += 1
            if pid in alert_ids:
                per_user[uid][1] += 1
        users = User.objects.filter(id__in=per_user.keys()).only('id', 'full_name', 'username', 'staff_profile_id')
        for u in users:
            r = row_for(u)
            r['projects_active'] += per_user[u.id][0]
            r['projects_alert'] += per_user[u.id][1]

    if cw_qs is not None:
        open_qs = cw_qs.filter(status__in=CW_OPEN_STATUSES, leader__isnull=False)
        overdue_ids = set(filter_construction_due(open_qs, 'overdue', today).values_list('id', flat=True))
        per_user = defaultdict(lambda: [0, 0])
        for wid, uid in open_qs.values_list('id', 'leader_id'):
            per_user[uid][0] += 1
            if wid in overdue_ids:
                per_user[uid][1] += 1
        users = User.objects.filter(id__in=per_user.keys()).only('id', 'full_name', 'username', 'staff_profile_id')
        for u in users:
            r = row_for(u)
            r['works_open'] += per_user[u.id][0]
            r['works_overdue'] += per_user[u.id][1]

    out = list(rows.values())
    out.sort(key=lambda r: (
        -(r['projects_alert'] + r['works_overdue']),
        -(r['projects_active'] + r['works_open']),
        r['name'] or '',
    ))
    return out[:OWNER_LIMIT]


def build_construction_overview(user, *, year: int, month: Optional[int] = None,
                                can_view_projects: bool, can_view_construction: bool,
                                today: Optional[date] = None) -> dict:
    from app.models import ConstructionWork, Project
    from app.services.construction_work_access import filter_construction_works_queryset_for_user
    from app.services.project_access import filter_projects_queryset_for_user

    today = today or date.today()
    projects_all = filter_projects_queryset_for_user(Project.objects.all(), user) if can_view_projects else None
    cw_all = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), user) if can_view_construction else None

    projects_qs = projects_all.filter(project_period_q(year, month)) if projects_all is not None else None
    cw_qs = cw_all.filter(construction_period_q(year, month)) if cw_all is not None else None

    proj_block = None
    health = []
    health_counts = {}
    overdue_tasks = 0
    if projects_qs is not None:
        proj_block = _project_block(projects_qs, today)
        health, health_counts, health_total = _build_health(projects_qs, today)
        proj_block['health_counts'] = health_counts
        proj_block['health_total'] = health_total
        overdue_tasks = _overdue_task_count(projects_qs, today)
        proj_block['overdue_tasks'] = overdue_tasks

    cw_block = _construction_block(cw_qs, today) if cw_qs is not None else None

    workload = _workload(
        list(projects_all.values_list('id', flat=True)) if projects_all is not None else None,
        list(cw_all.values_list('id', flat=True)) if cw_all is not None else None,
        year,
        today,
    )

    return {
        'today': today.isoformat(),
        'period': {'year': year, 'month': month},
        'can_view_projects': can_view_projects,
        'can_view_construction': can_view_construction,
        'projects': proj_block,
        'construction': cw_block,
        'health': health,
        'insights': _insights(proj_block, cw_block, overdue_tasks),
        'deadlines': _deadlines(projects_qs, cw_qs, today),
        'workload': workload,
        'owners': _owners(projects_qs, cw_qs, today),
        'thresholds': {
            'schedule_variance': SCHEDULE_STATUS_THRESHOLD,
            'project_ending_soon_days': PROJECT_ENDING_SOON_DAYS,
            'construction_ending_soon_days': CW_ENDING_SOON_DAYS,
            'deadline_days': DEADLINE_DAYS,
        },
    }
