"""Dự án và Hạng mục nhỏ — cùng luật kỳ và bộ lọc `?due=` với Tổng quan công trình và danh sách
(`services/construction_overview_kpi.py`). Phạm vi: QL dự án chỉ thấy dự án / hạng mục mình phụ trách.
"""
from app.services.assistant import access, periods
from app.services.assistant.text import clip, name_matches, tokens
from app.services.assistant.tools import Table, ToolResult, counts, date_text, register, sort_by_site

PROJECT_STATUS_LABELS = {
    'planning': 'Lập kế hoạch',
    'in_progress': 'Đang thực hiện',
    'pending_acceptance': 'Chờ nghiệm thu',
    'accepted': 'Đã nghiệm thu',
    'closed': 'Đã đóng',
    'cancelled': 'Đã hủy',
}
PROJECT_DUE_LABELS = {
    'overdue': 'quá hạn kết thúc dự kiến (chưa đủ 100%)',
    'ending_soon': 'sắp đến hạn kết thúc (≤ 14 ngày)',
    'late_start': 'trễ bắt đầu (còn Lập kế hoạch đã qua ngày bắt đầu)',
    'overdue_tasks': 'có công việc quá hạn',
    'ready_for_acceptance': 'đủ 100% chờ chuyển nghiệm thu',
    'no_warranty': 'đã nghiệm thu / đóng chưa chuyển bảo hành',
    'no_manager': 'chưa có quản lý dự án',
}
CW_STATUS_LABELS = {'pending': 'Chờ thực hiện', 'in_progress': 'Đang làm', 'completed': 'Hoàn thành', 'cancelled': 'Đã hủy'}
CW_DUE_LABELS = {
    'overdue': 'quá ngày kết thúc',
    'ending_soon': 'sắp đến hạn (≤ 7 ngày)',
    'late_start': 'trễ bắt đầu',
    'no_end': 'chưa có ngày kết thúc',
    'unstaffed': 'chưa phân công nhân sự',
    'no_warranty': 'hoàn thành chưa chuyển bảo hành',
}
PERIOD_RULE = 'Kỳ = khoảng thực hiện (bắt đầu → kết thúc) giao với kỳ; việc đang chạy từ kỳ trước vẫn tính.'


def _name_has(name, words):
    return name_matches(' '.join(words), name)


def _projects_allowed(user):
    return access.can(user, 'projects')


@register(
    'query_projects',
    'Dự án: đếm theo trạng thái, tiến độ, hạn; lọc theo kỳ thực hiện, trạng thái, cảnh báo (due), quản lý dự án, tên.',
    {
        **periods.schema('this_year'),
        'status': {
            'type': 'string', 'enum': ['active', *PROJECT_STATUS_LABELS],
            'description': 'active = Lập kế hoạch + Đang thực hiện + Chờ nghiệm thu',
        },
        'due': {'type': 'string', 'enum': list(PROJECT_DUE_LABELS), 'description': 'Cảnh báo (tính tới hôm nay, bỏ qua kỳ)'},
        'manager_id': {'type': 'integer', 'description': 'Quản lý dự án (person_id từ find_people)'},
        'name': {'type': 'string', 'description': 'Lọc theo tên / mã dự án hoặc tên công trình'},
    },
    allowed=_projects_allowed,
)
def query_projects(user, args):
    from app.models import Project
    from app.services.construction_overview_kpi import (
        PROJECT_ACTIVE_STATUSES,
        filter_projects_due,
        project_range_q,
    )
    from app.services.project_access import filter_projects_queryset_for_user

    today = periods.today()
    qs = filter_projects_queryset_for_user(Project.objects.all(), user).select_related('project_manager', 'building')
    due = args.get('due')
    period = None
    if due:
        qs = filter_projects_due(qs, due, today)
    else:
        period = periods.resolve(args, default='this_year', max_days=3 * 366)
        qs = qs.filter(project_range_q(period.date_from, period.date_to))
    status = args.get('status')
    if status == 'active':
        qs = qs.filter(status__in=PROJECT_ACTIVE_STATUSES)
    elif status:
        qs = qs.filter(status=status)
    if args.get('manager_id'):
        qs = qs.filter(project_manager_id__in=access.person_ids(args['manager_id']))
    items = list(qs.order_by('planned_end_date', 'name')[:2000])
    words = tokens(args.get('name') or '')
    if words:
        items = [
            p for p in items
            if _name_has(f'{p.name} {p.code} {p.building_name or getattr(p.building, "name", "")}', words)
        ]
    data = {
        'definition': PERIOD_RULE + ' Quá hạn = đang chạy, chưa đủ 100% và đã qua ngày kết thúc dự kiến.',
        'total': len(items),
        'by_status': {
            g['label']: g['count']
            for g in counts([{'s': PROJECT_STATUS_LABELS.get(p.status, p.status)} for p in items], 's')
        },
    }
    if period:
        data['period'] = period.as_dict()
    else:
        data['due'] = PROJECT_DUE_LABELS[due]
    running = [p for p in items if p.status in PROJECT_ACTIVE_STATUSES]
    if running:
        data['avg_progress_active'] = round(sum(p.overall_progress or 0 for p in running) / len(running), 1)
    def is_overdue(p):
        return (
            p.status in PROJECT_ACTIVE_STATUSES and (p.overall_progress or 0) < 100
            and p.planned_end_date and p.planned_end_date < today
        )

    table_rows = sort_by_site([
        {
            'site': clip(p.building_name or getattr(p.building, 'name', '') or '', 80),
            'code': p.code,
            'name': clip(p.name, 120),
            'status': PROJECT_STATUS_LABELS.get(p.status, p.status),
            'progress': p.overall_progress,
            'planned_progress': p.planned_progress,
            'planned_end': date_text(p.planned_end_date),
            'overdue': 'Quá hạn' if is_overdue(p) else '',
            'manager': getattr(p.project_manager, 'full_name', '') or '',
            'link': f'/projects/{p.id}',
        }
        for p in items
    ], 'site', 'name')
    overdue_count = sum(1 for p in items if is_overdue(p))
    headline = [
        {'label': 'Số dự án', 'value': len(items)},
        {'label': 'Đang chạy', 'value': len(running), 'tone': 'info'},
        {'label': 'Quá hạn', 'value': overdue_count, 'tone': 'danger' if overdue_count else None},
    ]
    if running:
        headline.append({'label': 'Tiến độ TB (đang chạy)', 'value': f"{data['avg_progress_active']}%"})
    title = f'Dự án {PROJECT_DUE_LABELS[due]}' if due else f'Dự án — {period.label}'
    return ToolResult(data, Table(title, [
        {'key': 'site', 'label': 'Công trình'},
        {'key': 'name', 'label': 'Dự án'},
        {'key': 'code', 'label': 'Mã'},
        {'key': 'status', 'label': 'Trạng thái', 'hide_if_uniform': True},
        {'key': 'progress', 'label': 'Tiến độ %', 'type': 'number'},
        {'key': 'planned_progress', 'label': 'Kế hoạch %', 'type': 'number'},
        {'key': 'planned_end', 'label': 'Kết thúc dự kiến'},
        {'key': 'overdue', 'label': 'Quá hạn', 'hide_if_uniform': True},
        {'key': 'manager', 'label': 'Quản lý dự án'},
    ], table_rows, headline=headline))


def _cw_allowed(user):
    return access.can(user, 'assignments_construction')


@register(
    'query_construction_works',
    'Hạng mục nhỏ (công việc thi công nhỏ): đếm / liệt kê theo kỳ thực hiện, trạng thái, cảnh báo (due), '
    'người phụ trách, tên công trình.',
    {
        **periods.schema('this_month'),
        'status': {'type': 'string', 'enum': ['open_all', *CW_STATUS_LABELS], 'description': 'open_all = Chờ + Đang làm'},
        'due': {'type': 'string', 'enum': list(CW_DUE_LABELS), 'description': 'Cảnh báo (tính tới hôm nay, bỏ qua kỳ)'},
        'leader_id': {'type': 'integer', 'description': 'Người phụ trách (person_id từ find_people)'},
        'building_name': {'type': 'string', 'description': 'Lọc theo tên công trình / tên hạng mục (khớp một phần)'},
    },
    allowed=_cw_allowed,
)
def query_construction_works(user, args):
    from django.utils import timezone

    from app.models import ConstructionWork
    from app.services.construction_overview_kpi import CW_OPEN_STATUSES, construction_range_q, filter_construction_due
    from app.services.construction_work_access import filter_construction_works_queryset_for_user

    today = periods.today()
    qs = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), user).select_related('leader')
    due = args.get('due')
    period = None
    if due:
        qs = filter_construction_due(qs, due, today)
    else:
        period = periods.resolve(args, default='this_month')
        qs = qs.filter(construction_range_q(period.date_from, period.date_to))
    status = args.get('status')
    if status == 'open_all':
        qs = qs.filter(status__in=CW_OPEN_STATUSES)
    elif status:
        qs = qs.filter(status=status)
    if args.get('leader_id'):
        qs = qs.filter(leader_id__in=access.person_ids(args['leader_id']))
    items = list(qs.order_by('start_date', 'name')[:2000])
    words = tokens(args.get('building_name') or '')
    if words:
        items = [w for w in items if _name_has(f'{w.building_name} {w.name}', words)]
    data = {
        'definition': PERIOD_RULE,
        'total': len(items),
        'by_status': {
            g['label']: g['count']
            for g in counts([{'s': CW_STATUS_LABELS.get(w.status, w.status)} for w in items], 's')
        },
    }
    if period:
        data['period'] = period.as_dict()
    else:
        data['due'] = CW_DUE_LABELS[due]
    now = timezone.now()

    def is_overdue(w):
        return w.status in CW_OPEN_STATUSES and w.end_date and w.end_date < now

    table_rows = sort_by_site([
        {
            'site': clip(w.building_name or '', 80),
            'name': clip(w.name, 120),
            'system': clip(w.system or '', 60),
            'status': CW_STATUS_LABELS.get(w.status, w.status),
            'start': date_text(w.start_date),
            'end': date_text(w.end_date),
            'overdue': 'Quá hạn' if is_overdue(w) else '',
            'leader': getattr(w.leader, 'full_name', '') or '',
            'link': f'/assignments/construction?id={w.id}',
            '_sort': w.start_date.isoformat() if w.start_date else '',
        }
        for w in items
    ], 'site', '_sort')
    open_count = sum(1 for w in items if w.status in CW_OPEN_STATUSES)
    overdue_count = sum(1 for w in items if is_overdue(w))
    headline = [
        {'label': 'Số hạng mục', 'value': len(items)},
        {'label': 'Đang mở', 'value': open_count, 'tone': 'info' if open_count else None},
        {'label': 'Quá hạn', 'value': overdue_count, 'tone': 'danger' if overdue_count else None},
        {'label': 'Số công trình', 'value': len({(w.building_name or '').strip().lower() for w in items if w.building_name})},
    ]
    title = f'Hạng mục nhỏ {CW_DUE_LABELS[due]}' if due else f'Hạng mục nhỏ — {period.label}'
    return ToolResult(data, Table(title, [
        {'key': 'site', 'label': 'Công trình'},
        {'key': 'name', 'label': 'Hạng mục'},
        {'key': 'system', 'label': 'Hệ thống'},
        {'key': 'status', 'label': 'Trạng thái', 'hide_if_uniform': True},
        {'key': 'start', 'label': 'Bắt đầu'},
        {'key': 'end', 'label': 'Kết thúc'},
        {'key': 'overdue', 'label': 'Quá hạn', 'hide_if_uniform': True},
        {'key': 'leader', 'label': 'Phụ trách'},
    ], table_rows, headline=headline))
