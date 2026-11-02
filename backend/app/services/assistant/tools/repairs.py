"""Sửa chữa và doanh thu sửa chữa — cùng luật với trang Sửa chữa (`services/incidents_repairs_kpi.py`)
và tab Doanh thu (`views._annotate_repair_revenue`: ngày ghi nhận = ngày trả → dự kiến → cập nhật).

Chi phí / doanh thu chỉ trả khi người hỏi có quyền Doanh thu (`repairs_revenue`).
"""
from collections import defaultdict

from django.db.models import Count, Sum
from django.utils import timezone

from app.services.assistant import access, periods
from app.services.assistant.text import clip, name_matches, tokens
from app.services.assistant.tools import Table, ToolResult, counts, date_text, day_range, register, sort_by_site

STATUS_LABELS = {
    'received': 'Chờ thực hiện',
    'in_progress': 'Đang làm',
    'completed': 'Hoàn thành',
    'returned': 'Đã trả',
    'cancelled': 'Đã hủy',
}
LOCATION_LABELS = {'at_company': 'Sửa tại công ty', 'at_site': 'Sửa tại công trình'}
ATTENTION_LABELS = {
    'open': 'đang mở',
    'received': 'chờ thực hiện',
    'in_progress': 'đang làm',
    'overdue': 'quá ngày dự kiến kết thúc',
    'no_due': 'chưa hẹn ngày kết thúc',
    'unassigned': 'chưa giao người',
    'not_returned': 'đã xong, chờ trả khách (sửa tại công ty)',
    'no_cost': 'có thu phí nhưng chưa nhập chi phí thực tế',
}
RULE = (
    'Đang mở = Chờ thực hiện / Đang làm. Quá hạn = đang mở và đã qua ngày dự kiến kết thúc. '
    'Kỳ lọc theo ngày nhận phiếu (ngày bắt đầu).'
)
GROUPS = ('status', 'location', 'building', 'leader', 'month')


def _allowed(user):
    return access.can(user, 'repairs')


def _scoped(user):
    from app.models import Repair
    from app.services.technician_work_access import filter_repairs_queryset_for_user

    return filter_repairs_queryset_for_user(Repair.objects.all(), user)


def _name_has(name, words):
    return name_matches(' '.join(words), name)


def _money(value):
    return float(value) if value is not None else None


@register(
    'query_repairs',
    'Phiếu sửa chữa: đếm / thống kê / liệt kê. Kỳ theo ngày nhận phiếu. attention = việc tồn đọng tính mọi thời '
    'điểm (quá hạn, chưa hẹn ngày, chưa giao người, chờ trả khách, thu phí chưa nhập giá).',
    {
        **periods.schema('this_month'),
        'attention': {'type': 'string', 'enum': list(ATTENTION_LABELS), 'description': 'Việc cần xử lý (bỏ qua kỳ)'},
        'status': {'type': 'string', 'enum': ['open_all', *STATUS_LABELS], 'description': 'open_all = đang mở'},
        'location': {'type': 'string', 'enum': list(LOCATION_LABELS)},
        'building_name': {'type': 'string', 'description': 'Lọc theo tên công trình / khách hàng (khớp một phần)'},
        'leader_id': {'type': 'integer', 'description': 'Người phụ trách (person_id từ find_people)'},
        'chargeable': {'type': 'boolean', 'description': 'true = chỉ phiếu có thu phí'},
        'group_by': {'type': 'string', 'enum': list(GROUPS)},
    },
    allowed=_allowed,
)
def query_repairs(user, args):
    from app.services.incidents_repairs_kpi import (
        OPEN_REPAIR_STATUSES,
        filter_repairs_attention,
        repair_attention_counts,
    )

    now = timezone.now()
    base = _scoped(user)
    qs = base.select_related('leader')
    attention = args.get('attention')
    period = None
    if attention:
        qs = filter_repairs_attention(qs, attention, now)
    else:
        period = periods.resolve(args, default='this_month')
        start, end = day_range(period)
        qs = qs.filter(receive_date__gte=start, receive_date__lt=end)
    status = args.get('status')
    if status == 'open_all':
        qs = qs.filter(status__in=OPEN_REPAIR_STATUSES)
    elif status:
        qs = qs.filter(status=status)
    if args.get('location'):
        qs = qs.filter(repair_location=args['location'])
    if args.get('chargeable') is not None:
        qs = qs.filter(is_chargeable=args['chargeable'])
    if args.get('leader_id'):
        qs = qs.filter(leader_id__in=access.person_ids(args['leader_id']))
    items = list(qs.order_by('-receive_date')[:5000])
    words = tokens(args.get('building_name') or '')
    if words:
        items = [r for r in items if _name_has(r.building_name or '', words)]
    show_cost = access.can(user, 'repairs_revenue')

    data = {
        'definition': RULE,
        'total': len(items),
        'by_status': {g['label']: g['count'] for g in counts([{'s': STATUS_LABELS.get(r.status, r.status)} for r in items], 's')},
        'backlog_now': repair_attention_counts(base, now),
    }
    if period:
        data['period'] = period.as_dict()
        data['period_basis'] = 'Ngày nhận phiếu'
    else:
        data['attention'] = ATTENTION_LABELS[attention]
        data['period'] = {'label': 'Mọi thời điểm (việc tồn đọng)'}
    if show_cost:
        data['actual_cost_total'] = sum(float(r.actual_cost or 0) for r in items)
    else:
        data['cost_note'] = 'Không hiện chi phí: người hỏi không có quyền Doanh thu sửa chữa.'
    title = f"Sửa chữa {ATTENTION_LABELS[attention]}" if attention else f'Sửa chữa — {period.label}'
    open_count = sum(1 for r in items if r.status in OPEN_REPAIR_STATUSES)
    overdue_count = sum(
        1 for r in items
        if r.status in OPEN_REPAIR_STATUSES and r.expected_return_date and r.expected_return_date < now
    )
    headline = [{'label': 'Số phiếu sửa chữa', 'value': len(items), 'tone': 'danger' if attention == 'overdue' else None}]
    if attention not in ('overdue', 'open', 'received', 'in_progress'):
        headline.append({'label': 'Đang mở', 'value': open_count, 'tone': 'warning' if open_count else None})
    if attention != 'overdue':
        headline.append({'label': 'Quá ngày dự kiến', 'value': overdue_count, 'tone': 'danger' if overdue_count else None})
    if show_cost:
        headline.append({'label': 'Chi phí thực tế', 'value': f"{data['actual_cost_total']:,.0f} đ".replace(',', '.')})

    group_by = args.get('group_by')
    if group_by:
        groups = _groups(items, group_by)
        data['groups'] = groups[:30]
        label = GROUP_LABELS[group_by]
        return ToolResult(data, Table(f'{title} — theo {label.lower()}', [
            {'key': 'group', 'label': label},
            {'key': 'count', 'label': 'Số phiếu', 'type': 'number'},
            {'key': 'share', 'label': 'Tỉ lệ %', 'type': 'number'},
        ], [
            {**g, 'share': round(g['count'] * 100 / len(items), 1) if items else 0}
            for g in groups
        ], headline=headline))

    columns = [
        {'key': 'building', 'label': 'Công trình / khách hàng'},
        {'key': 'equipment', 'label': 'Thiết bị'},
        {'key': 'receive_date', 'label': 'Ngày nhận'},
        {'key': 'location', 'label': 'Nơi sửa', 'hide_if_uniform': True},
        {'key': 'status', 'label': 'Trạng thái', 'hide_if_uniform': True},
        {'key': 'leader', 'label': 'Phụ trách'},
        {'key': 'expected', 'label': 'Dự kiến xong'},
        {'key': 'overdue', 'label': 'Quá hạn', 'hide_if_uniform': True},
    ]
    if show_cost:
        columns.append({'key': 'cost', 'label': 'Chi phí thực tế', 'type': 'money'})
    table_rows = []
    for r in items:
        is_open = r.status in OPEN_REPAIR_STATUSES
        row = {
            'building': clip(r.building_name or '', 80),
            'equipment': clip(r.equipment_name or r.system_type_name or '', 80),
            'receive_date': date_text(r.receive_date),
            'location': LOCATION_LABELS.get(r.repair_location, r.repair_location or ''),
            'status': STATUS_LABELS.get(r.status, r.status),
            'leader': getattr(r.leader, 'full_name', '') or '',
            'expected': date_text(r.expected_return_date) if is_open else '',
            'overdue': 'Quá hạn' if is_open and r.expected_return_date and r.expected_return_date < now else '',
            'link': f'/repairs?id={r.id}',
            '_sort': r.receive_date.isoformat() if r.receive_date else '',
        }
        if show_cost:
            row['cost'] = _money(r.actual_cost)
        table_rows.append(row)
    return ToolResult(data, Table(title, columns, sort_by_site(table_rows, 'building', '_sort'), headline=headline))


GROUP_LABELS = {
    'status': 'Trạng thái',
    'location': 'Nơi sửa',
    'building': 'Công trình / khách hàng',
    'leader': 'Người phụ trách',
    'month': 'Tháng',
}


def _groups(items, group_by):
    def key(r):
        if group_by == 'status':
            return STATUS_LABELS.get(r.status, r.status)
        if group_by == 'location':
            return LOCATION_LABELS.get(r.repair_location, r.repair_location or 'Không rõ')
        if group_by == 'building':
            return (r.building_name or '').strip() or 'Không rõ'
        if group_by == 'leader':
            return getattr(r.leader, 'full_name', '') or 'Chưa giao'
        local = timezone.localtime(r.receive_date) if r.receive_date else None
        return local.strftime('%m/%Y') if local else 'Không rõ'
    return [{'group': g['label'], 'count': g['count']} for g in counts(items, key)]


def _revenue_allowed(user):
    return access.can(user, 'repairs') and access.can(user, 'repairs_revenue')


@register(
    'repair_revenue',
    'Doanh thu sửa chữa theo ngày ghi nhận (ngày trả thực tế → ngày dự kiến → lần cập nhật), như tab Doanh thu: '
    'tổng tiền, số phiếu, theo tháng, công trình nhiều doanh thu nhất, phiếu thu phí đang mở, phiếu thiếu giá.',
    {**periods.schema('this_month')},
    allowed=_revenue_allowed,
)
def repair_revenue(user, args):
    from app.services.incidents_repairs_kpi import repair_no_cost_q, repair_open_q
    from app.views import _annotate_repair_revenue

    period = periods.resolve(args, default='this_month')
    start, end = day_range(period)
    base = _scoped(user)
    revenue = _annotate_repair_revenue(base).filter(revenue_date__gte=start, revenue_date__lt=end)
    rows = list(revenue.values('id', 'building_name', 'equipment_name', 'actual_cost', 'revenue_date').order_by('revenue_date'))
    by_month = defaultdict(float)
    for r in rows:
        local = timezone.localtime(r['revenue_date']) if timezone.is_aware(r['revenue_date']) else r['revenue_date']
        by_month[local.strftime('%m/%Y')] += float(r['actual_cost'] or 0)
    top = (
        revenue.exclude(building_name__isnull=True).exclude(building_name='')
        .values('building_name').annotate(n=Count('id'), total=Sum('actual_cost')).order_by('-total')[:10]
    )
    pipeline = base.filter(repair_open_q(), is_chargeable=True).aggregate(count=Count('id'), estimated=Sum('estimated_cost'))
    data = {
        'period': period.as_dict(),
        'definition': 'Doanh thu = phiếu có chi phí thực tế > 0 đã trả / hoàn thành, tính theo ngày ghi nhận doanh thu.',
        'total_revenue': round(sum(float(r['actual_cost'] or 0) for r in rows), 0),
        'invoices': len(rows),
        'by_month': [{'month': m, 'revenue': round(v, 0)} for m, v in by_month.items()],
        'top_buildings': [
            {'building': clip(t['building_name'], 80), 'invoices': t['n'], 'revenue': float(t['total'] or 0)} for t in top
        ],
        'open_chargeable': pipeline['count'] or 0,
        'open_chargeable_estimated': float(pipeline['estimated'] or 0),
        'done_missing_cost': base.filter(repair_no_cost_q()).count(),
        'currency': 'VND',
    }
    by_building = defaultdict(lambda: {'count': 0, 'total': 0.0, 'last': None})
    for r in rows:
        name = (r['building_name'] or '').strip() or 'Không ghi công trình'
        slot = by_building[name]
        slot['count'] += 1
        slot['total'] += float(r['actual_cost'] or 0)
        slot['last'] = max(filter(None, [slot['last'], r['revenue_date']]))
    table_rows = sort_by_site([
        {
            'building': clip(name, 80),
            'invoices': slot['count'],
            'revenue': round(slot['total'], 0),
            'last': date_text(slot['last']),
            'link': '/repairs?tab=revenue',
        }
        for name, slot in by_building.items()
    ], 'building')
    money = lambda v: f'{v:,.0f} đ'.replace(',', '.')  # noqa: E731
    headline = [
        {'label': 'Doanh thu', 'value': money(data['total_revenue']), 'tone': 'success'},
        {'label': 'Số phiếu', 'value': data['invoices']},
        {'label': 'Phiếu thu phí đang mở', 'value': data['open_chargeable'], 'tone': 'info' if data['open_chargeable'] else None},
        {'label': 'Đã xong thiếu giá', 'value': data['done_missing_cost'], 'tone': 'warning' if data['done_missing_cost'] else None},
    ]
    return ToolResult(data, Table(f'Doanh thu sửa chữa theo công trình — {period.label}', [
        {'key': 'building', 'label': 'Công trình / khách hàng'},
        {'key': 'invoices', 'label': 'Số phiếu', 'type': 'number'},
        {'key': 'revenue', 'label': 'Doanh thu', 'type': 'money'},
        {'key': 'last', 'label': 'Ghi nhận gần nhất'},
    ], table_rows, headline=headline))
