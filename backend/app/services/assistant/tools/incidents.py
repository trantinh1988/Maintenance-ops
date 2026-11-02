"""Sự cố: đếm, nhóm, liệt kê — cùng luật "cần xử lý" với trang Sự cố (`services/incidents_repairs_kpi.py`).

Kỳ lọc theo thời gian báo (`reported_at`). Lọc `attention` (đang mở / quá hạn / chưa phân công / ưu tiên cao /
lặp lại) tính MỌI thời điểm như thẻ KPI của trang (bỏ kỳ). Phạm vi: vai trò giới hạn chỉ thấy sự cố mình phụ trách.
"""
from django.utils import timezone

from app.services.assistant import access, periods
from app.services.assistant.text import clip, name_matches, tokens
from app.services.assistant.tools import Table, ToolResult, counts, date_text, day_range, register, sort_by_site

STATUS_LABELS = {
    'open': 'Ghi nhận',
    'pending': 'Chờ thực hiện',
    'in_progress': 'Đang làm',
    'resolved': 'Hoàn thành',
    'closed': 'Đã đóng',
    'transferred': 'Chờ thực hiện',
}
PRIORITY_LABELS = {'low': 'Thấp', 'medium': 'Trung bình', 'high': 'Cao', 'urgent': 'Khẩn cấp'}
ATTENTION_LABELS = {
    'open': 'đang mở',
    'overdue': 'quá hạn xử lý',
    'unassigned': 'chưa có người phụ trách',
    'urgent': 'ưu tiên Cao / Khẩn cấp đang mở',
    'repeat': 'lặp lại (cùng công trình + hệ thống ≥ 2 lần / 90 ngày)',
}
RULE = (
    'Đang mở = chưa Hoàn thành / Đã đóng. Hạn xử lý = giờ kết thúc đã phân công, nếu chưa có thì thời gian báo + '
    'SLA theo mức độ (Khẩn cấp 4 giờ, Cao 8, Trung bình 24, Thấp 72). Quá hạn = đang mở và đã qua hạn.'
)
GROUPS = ('status', 'priority', 'building', 'system', 'leader', 'month')


def _allowed(user):
    return access.can(user, 'incidents')


def scoped_incidents(user):
    from app.models import Incident
    from app.services.technician_work_access import filter_led_queryset

    return filter_led_queryset(Incident.objects.all(), user, 'leader_id')


@register(
    'query_incidents',
    'Sự cố: đếm / thống kê / liệt kê. Kỳ theo thời gian báo. attention = việc tồn đọng tính mọi thời điểm '
    '(đang mở, quá hạn, chưa phân công, ưu tiên cao, lặp lại). group_by để thống kê theo trạng thái / mức độ / '
    'công trình / hệ thống / người phụ trách / tháng.',
    {
        **periods.schema('this_month'),
        'attention': {'type': 'string', 'enum': list(ATTENTION_LABELS), 'description': 'Việc cần xử lý (bỏ qua kỳ)'},
        'status': {
            'type': 'string', 'enum': ['open_all', 'done_all', *STATUS_LABELS],
            'description': 'open_all = đang mở, done_all = Hoàn thành + Đã đóng, hoặc một trạng thái',
        },
        'priority': {'type': 'string', 'enum': list(PRIORITY_LABELS)},
        'building_id': {'type': 'integer', 'description': 'building_id từ find_buildings'},
        'building_name': {'type': 'string', 'description': 'Lọc theo tên công trình (khớp một phần)'},
        'leader_id': {'type': 'integer', 'description': 'Người phụ trách (person_id từ find_people)'},
        'group_by': {'type': 'string', 'enum': list(GROUPS)},
    },
    allowed=_allowed,
)
def query_incidents(user, args):
    from app.services.incidents_repairs_kpi import (
        CLOSED_INCIDENT_STATUSES,
        OPEN_INCIDENT_STATUSES,
        filter_incidents_attention,
        incident_attention_counts,
        incident_deadline,
    )

    now = timezone.now()
    base = scoped_incidents(user)
    qs = base.select_related('building', 'system_type', 'leader')
    attention = args.get('attention')
    period = None
    if attention:
        qs = filter_incidents_attention(qs, attention, now)
    else:
        period = periods.resolve(args, default='this_month')
        start, end = day_range(period)
        qs = qs.filter(reported_at__gte=start, reported_at__lt=end)
    status = args.get('status')
    if status == 'open_all':
        qs = qs.filter(status__in=OPEN_INCIDENT_STATUSES)
    elif status == 'done_all':
        qs = qs.filter(status__in=CLOSED_INCIDENT_STATUSES)
    elif status:
        qs = qs.filter(status=status)
    if args.get('priority'):
        qs = qs.filter(priority=args['priority'])
    if args.get('building_id'):
        qs = qs.filter(building_id=args['building_id'])
    if args.get('leader_id'):
        qs = qs.filter(leader_id__in=access.person_ids(args['leader_id']))
    items = list(qs.order_by('-reported_at')[:5000])
    words = tokens(args.get('building_name') or '')
    if words:
        items = [i for i in items if _name_has(getattr(i.building, 'name', ''), words)]

    data = {
        'definition': RULE,
        'total': len(items),
        'by_status': {g['label']: g['count'] for g in counts([{'s': STATUS_LABELS.get(i.status, i.status)} for i in items], 's')},
        'by_priority': {g['label']: g['count'] for g in counts([{'p': PRIORITY_LABELS.get(i.priority, i.priority)} for i in items], 'p')},
    }
    if period:
        data['period'] = period.as_dict()
        data['period_basis'] = 'Thời gian báo sự cố'
    else:
        data['attention'] = ATTENTION_LABELS[attention]
        data['period'] = {'label': 'Mọi thời điểm (việc tồn đọng)'}
    data['backlog_now'] = incident_attention_counts(base, now)
    title = f"Sự cố {ATTENTION_LABELS[attention]}" if attention else f'Sự cố — {period.label}'
    open_count = sum(1 for i in items if i.status in OPEN_INCIDENT_STATUSES)
    overdue_count = sum(
        1 for i in items
        if i.status in OPEN_INCIDENT_STATUSES and incident_deadline(i) and incident_deadline(i) < now
    )
    headline = [{'label': 'Số sự cố', 'value': len(items), 'tone': 'danger' if attention == 'overdue' else None}]
    if attention != 'overdue':
        headline += [
            {'label': 'Đang mở', 'value': open_count, 'tone': 'warning' if open_count else None},
            {'label': 'Quá hạn xử lý', 'value': overdue_count, 'tone': 'danger' if overdue_count else None},
        ]
    headline.append({'label': 'Số công trình', 'value': len({i.building_id for i in items})})

    group_by = args.get('group_by')
    if group_by:
        # Hỏi "theo công trình / mức độ / …" → bảng là các nhóm (nhiều → ít), không phải từng phiếu.
        groups = _groups(items, group_by)
        data['groups'] = groups[:30]
        label = GROUP_LABELS[group_by]
        return ToolResult(data, Table(f'{title} — theo {label.lower()}', [
            {'key': 'group', 'label': label},
            {'key': 'count', 'label': 'Số sự cố', 'type': 'number'},
            {'key': 'share', 'label': 'Tỉ lệ %', 'type': 'number'},
        ], [
            {**g, 'share': round(g['count'] * 100 / len(items), 1) if items else 0}
            for g in groups
        ], headline=headline))

    table_rows = []
    for i in items:
        deadline = incident_deadline(i)
        is_open = i.status in OPEN_INCIDENT_STATUSES
        table_rows.append({
            'building': clip(getattr(i.building, 'name', ''), 80),
            'title': clip(i.title),
            'system': getattr(i.system_type, 'name', '') or '',
            'reported_at': date_text(i.reported_at),
            'priority': PRIORITY_LABELS.get(i.priority, i.priority),
            'status': STATUS_LABELS.get(i.status, i.status),
            'leader': getattr(i.leader, 'full_name', '') or '',
            'deadline': date_text(deadline) if is_open and deadline else '',
            'overdue': 'Quá hạn' if is_open and deadline and deadline < now else '',
            'link': f'/incidents?id={i.id}',
            '_sort': i.reported_at.isoformat() if i.reported_at else '',
        })
    return ToolResult(data, Table(title, [
        {'key': 'building', 'label': 'Công trình'},
        {'key': 'title', 'label': 'Sự cố'},
        {'key': 'system', 'label': 'Hệ thống'},
        {'key': 'reported_at', 'label': 'Thời gian báo'},
        {'key': 'priority', 'label': 'Mức độ', 'hide_if_uniform': True},
        {'key': 'status', 'label': 'Trạng thái', 'hide_if_uniform': True},
        {'key': 'leader', 'label': 'Phụ trách'},
        {'key': 'deadline', 'label': 'Hạn xử lý'},
        {'key': 'overdue', 'label': 'Quá hạn', 'hide_if_uniform': True},
    ], sort_by_site(table_rows, 'building', '_sort'), headline=headline))


GROUP_LABELS = {
    'status': 'Trạng thái',
    'priority': 'Mức độ',
    'building': 'Công trình',
    'system': 'Hệ thống',
    'leader': 'Người phụ trách',
    'month': 'Tháng',
}


def _name_has(name, words):
    return name_matches(' '.join(words), name)


def _groups(items, group_by):
    def key(i):
        if group_by == 'status':
            return STATUS_LABELS.get(i.status, i.status)
        if group_by == 'priority':
            return PRIORITY_LABELS.get(i.priority, i.priority)
        if group_by == 'building':
            return getattr(i.building, 'name', '') or 'Không rõ'
        if group_by == 'system':
            return getattr(i.system_type, 'name', '') or 'Không rõ'
        if group_by == 'leader':
            return getattr(i.leader, 'full_name', '') or 'Chưa phân công'
        local = timezone.localtime(i.reported_at) if i.reported_at else None
        return local.strftime('%m/%Y') if local else 'Không rõ'
    return [{'group': g['label'], 'count': g['count']} for g in counts(items, key)]
