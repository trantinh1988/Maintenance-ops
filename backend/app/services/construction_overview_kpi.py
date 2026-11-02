"""KPI + attention lists for Construction Overview (Dự án / Hạng mục nhỏ)."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Sequence

from django.db.models import Case, Count, F, FloatField, Q, Sum, Value, When

from app.services.shift_day_weight import SHIFT_AM, SHIFT_FULL, SHIFT_PM

ATTENTION_LIMIT = 8
PROJECT_ENDING_SOON_DAYS = 14
CW_ENDING_SOON_DAYS = 7
PROJECT_ACTIVE_STATUSES = ('planning', 'in_progress', 'pending_acceptance')
PROJECT_RUNNING_STATUSES = ('in_progress', 'pending_acceptance')
CW_OPEN_STATUSES = ('pending', 'in_progress')


# ---------------------------------------------------------------------------
# Kỳ báo cáo (năm / tháng)
# Một dự án / hạng mục thuộc kỳ khi khoảng thực hiện giao với kỳ, không chỉ khi
# bắt đầu trong kỳ: dự án khởi công 12/2025 đang thi công vẫn phải hiện ở năm 2026.
# Việc đang thi công (chưa xong) được tính vào mọi kỳ từ khi bắt đầu tới nay.
# ---------------------------------------------------------------------------

def period_bounds(year: int, month: Optional[int] = None):
    if month:
        start = date(year, month, 1)
        end = (date(year + (month // 12), month % 12 + 1, 1) - timedelta(days=1))
        return start, end
    return date(year, 1, 1), date(year, 12, 31)


def project_period_q(year: int, month: Optional[int] = None) -> Q:
    return project_range_q(*period_bounds(year, month))


def project_range_q(start: date, end: date) -> Q:
    """Dự án có khoảng thực hiện giao [start, end] (dự án đang chạy từ trước vẫn tính)."""
    return (
        Q(start_date__isnull=True, created_at__date__gte=start, created_at__date__lte=end)
        | (
            Q(start_date__isnull=False, start_date__lte=end)
            & (
                Q(start_date__gte=start)
                | Q(actual_end_date__gte=start)
                | Q(actual_end_date__isnull=True, planned_end_date__gte=start)
                | Q(status__in=PROJECT_RUNNING_STATUSES)
            )
        )
    )


def construction_period_q(year: int, month: Optional[int] = None) -> Q:
    return construction_range_q(*period_bounds(year, month))


def construction_range_q(start: date, end: date) -> Q:
    """Hạng mục nhỏ có khoảng thực hiện giao [start, end] (đang làm từ trước vẫn tính)."""
    return (
        Q(start_date__isnull=True, created_at__date__gte=start, created_at__date__lte=end)
        | (
            Q(start_date__isnull=False, start_date__date__lte=end)
            & (
                Q(start_date__date__gte=start)
                | Q(end_date__date__gte=start)
                | Q(status='in_progress')
            )
        )
    )


def parse_year_month(params, year_keys=('year',)):
    """Đọc ?year=&month= an toàn; trả (year|None, month|None)."""
    year = None
    for key in year_keys:
        raw = params.get(key)
        if raw not in (None, ''):
            try:
                year = int(raw)
            except (TypeError, ValueError):
                year = None
            break
    month = None
    raw_month = params.get('month')
    if raw_month not in (None, ''):
        try:
            month = int(raw_month)
        except (TypeError, ValueError):
            month = None
        if month is not None and not 1 <= month <= 12:
            month = None
    return year, month


# ---------------------------------------------------------------------------
# Bộ lọc "cần xử lý" (?due=) — dùng chung cho Tổng quan và trang danh sách,
# để số trên Tổng quan khớp đúng danh sách mở ra khi bấm vào.
# ---------------------------------------------------------------------------

PROJECT_DUE_FILTERS = (
    'overdue', 'ending_soon', 'late_start', 'overdue_tasks',
    'ready_for_acceptance', 'no_warranty', 'no_manager',
)
CW_DUE_FILTERS = ('overdue', 'ending_soon', 'late_start', 'no_end', 'unstaffed', 'no_warranty')


def filter_projects_due(qs, due: str, today: Optional[date] = None):
    today = today or date.today()
    if due == 'overdue':
        return qs.filter(
            status__in=PROJECT_ACTIVE_STATUSES,
            overall_progress__lt=100,
            planned_end_date__lt=today,
        )
    if due == 'ending_soon':
        return ending_soon_project_qs(qs, today)
    if due == 'late_start':
        return qs.filter(status='planning', start_date__lt=today)
    if due == 'overdue_tasks':
        from app.models import ProjectTask

        project_ids = ProjectTask.objects.filter(
            Q(status='overdue') | (Q(due_date__lt=today) & ~Q(status='completed')),
        ).values('project_id')
        return qs.filter(status__in=PROJECT_ACTIVE_STATUSES, id__in=project_ids)
    if due == 'ready_for_acceptance':
        return qs.filter(status='in_progress', overall_progress__gte=100)
    if due == 'no_warranty':
        return qs.filter(status__in=('accepted', 'closed'), converted_to_warranty=False)
    if due == 'no_manager':
        return qs.filter(status__in=PROJECT_ACTIVE_STATUSES, project_manager__isnull=True)
    return qs


def filter_construction_due(qs, due: str, today: Optional[date] = None):
    today = today or date.today()
    open_qs = qs.filter(status__in=CW_OPEN_STATUSES)
    if due == 'overdue':
        return open_qs.filter(end_date__isnull=False, end_date__date__lt=today)
    if due == 'ending_soon':
        return open_qs.filter(
            end_date__isnull=False,
            end_date__date__gte=today,
            end_date__date__lte=today + timedelta(days=CW_ENDING_SOON_DAYS),
        )
    if due == 'late_start':
        return qs.filter(status='pending', start_date__isnull=False, start_date__date__lt=today)
    if due == 'no_end':
        return open_qs.filter(end_date__isnull=True)
    if due == 'unstaffed':
        from app.models import ConstructionWorkDailyStaffing

        staffed = ConstructionWorkDailyStaffing.objects.values('construction_work_id')
        return open_qs.exclude(id__in=staffed)
    if due == 'no_warranty':
        return qs.filter(status='completed', converted_to_warranty=False)
    return qs


def _shift_weight_expression():
    return Case(
        When(shift=SHIFT_FULL, then=Value(1.0)),
        When(shift=SHIFT_AM, then=Value(0.5)),
        When(shift=SHIFT_PM, then=Value(0.5)),
        default=Value(1.0),
        output_field=FloatField(),
    )


def sum_project_person_days(project_ids: Sequence[int]) -> float:
    if not project_ids:
        return 0.0
    from app.models import ProjectTaskDailyStaffing
    from app.services.project_schema import _table_exists

    if not _table_exists(ProjectTaskDailyStaffing._meta.db_table):
        return 0.0
    total = (
        ProjectTaskDailyStaffing.objects.filter(task__project_id__in=project_ids)
        .aggregate(total=Sum(_shift_weight_expression()))
        .get('total')
    )
    return round(float(total or 0), 2)


def sum_construction_person_days(work_ids: Sequence[int]) -> float:
    if not work_ids:
        return 0.0
    from app.models import ConstructionWorkDailyStaffing
    from app.services.project_schema import _table_exists

    if not _table_exists(ConstructionWorkDailyStaffing._meta.db_table):
        return 0.0
    total = (
        ConstructionWorkDailyStaffing.objects.filter(construction_work_id__in=work_ids)
        .aggregate(total=Sum(_shift_weight_expression()))
        .get('total')
    )
    return round(float(total or 0), 2)


def behind_schedule_project_qs(projects_qs, today: Optional[date] = None):
    """Same rule as ProjectViewSet.kpi_summary behind_schedule_count."""
    today = today or date.today()
    from app.services.project_planned_progress import SCHEDULE_STATUS_THRESHOLD

    return projects_qs.annotate(
        _tasks_overdue_open=Count(
            'tasks',
            filter=Q(tasks__due_date__lt=today) & ~Q(tasks__status='completed'),
            distinct=True,
        ),
    ).filter(
        ~Q(status='planning'),
        Q(overall_progress__lt=100),
        overall_progress__lt=F('planned_progress') - SCHEDULE_STATUS_THRESHOLD,
        _tasks_overdue_open__gt=0,
    )


def ending_soon_project_qs(projects_qs, today: Optional[date] = None, days: int = PROJECT_ENDING_SOON_DAYS):
    today = today or date.today()
    end = today + timedelta(days=days)
    return projects_qs.filter(
        status__in=PROJECT_ACTIVE_STATUSES,
        planned_end_date__isnull=False,
        planned_end_date__gte=today,
        planned_end_date__lte=end,
    ).order_by('planned_end_date', 'code')


def build_project_attention(projects_qs, project_ids: Sequence[int], today: Optional[date] = None) -> Dict[str, List[dict]]:
    today = today or date.today()
    from app.models import ProjectTask

    behind_rows = list(
        behind_schedule_project_qs(projects_qs, today)
        .order_by('planned_end_date', 'code')
        .values('id', 'code', 'name', 'overall_progress', 'planned_progress', 'status')[:ATTENTION_LIMIT]
    )

    overdue_task_rows = []
    if project_ids:
        overdue_qs = (
            ProjectTask.objects.filter(project_id__in=project_ids)
            .filter(Q(status='overdue') | (Q(due_date__lt=today) & ~Q(status='completed')))
            .select_related('project')
            .order_by('due_date', 'id')[:ATTENTION_LIMIT]
        )
        for task in overdue_qs:
            overdue_task_rows.append({
                'id': task.id,
                'name': task.name,
                'due_date': task.due_date.isoformat() if task.due_date else None,
                'project_id': task.project_id,
                'project_code': getattr(task.project, 'code', None),
                'project_name': getattr(task.project, 'name', None),
            })

    ending_rows = []
    for row in ending_soon_project_qs(projects_qs, today).values(
        'id', 'code', 'name', 'planned_end_date', 'start_date', 'overall_progress'
    )[:ATTENTION_LIMIT]:
        planned_end = row.get('planned_end_date')
        remaining = (planned_end - today).days if planned_end else None
        ending_rows.append({
            'id': row['id'],
            'code': row['code'],
            'name': row['name'],
            'planned_end_date': planned_end.isoformat() if planned_end else None,
            'remaining_days': remaining,
            'overall_progress': row.get('overall_progress') or 0,
        })

    return {
        'behind_schedule': behind_rows,
        'overdue_tasks': overdue_task_rows,
        'ending_soon': ending_rows,
    }


def _leader_display_name(leader) -> Optional[str]:
    if not leader:
        return None
    return getattr(leader, 'full_name', None) or getattr(leader, 'username', None)


def _serialize_cw_attention_row(work, today: date) -> dict:
    end_date = work.end_date.date() if work.end_date else None
    remaining = None
    if end_date:
        remaining = (end_date - today).days
    return {
        'id': work.id,
        'name': work.name,
        'building_name': work.building_name,
        'end_date': end_date.isoformat() if end_date else None,
        'status': work.status,
        'leader_name': _leader_display_name(work.leader),
        'remaining_days': remaining,
    }


def build_construction_attention(qs, today: Optional[date] = None) -> Dict[str, Any]:
    today = today or date.today()
    end = today + timedelta(days=CW_ENDING_SOON_DAYS)
    open_qs = qs.filter(status__in=CW_OPEN_STATUSES)

    overdue_qs = open_qs.filter(end_date__isnull=False, end_date__date__lt=today).order_by('end_date', 'id')
    ending_qs = open_qs.filter(
        end_date__isnull=False,
        end_date__date__gte=today,
        end_date__date__lte=end,
    ).order_by('end_date', 'id')
    no_end_qs = open_qs.filter(end_date__isnull=True).order_by('-updated_at', 'id')

    overdue_count = overdue_qs.count()
    ending_soon_count = ending_qs.count()
    active_without_end_count = no_end_qs.count()

    overdue_items = [
        _serialize_cw_attention_row(w, today)
        for w in overdue_qs.select_related('leader')[:ATTENTION_LIMIT]
    ]
    ending_items = [
        _serialize_cw_attention_row(w, today)
        for w in ending_qs.select_related('leader')[:ATTENTION_LIMIT]
    ]
    no_end_items = [
        _serialize_cw_attention_row(w, today)
        for w in no_end_qs.select_related('leader')[:ATTENTION_LIMIT]
    ]

    return {
        'overdue_count': overdue_count,
        'ending_soon_count': ending_soon_count,
        'active_without_end_count': active_without_end_count,
        'attention': {
            'overdue': overdue_items,
            'ending_soon': ending_items,
            'no_end_date': no_end_items,
        },
    }
