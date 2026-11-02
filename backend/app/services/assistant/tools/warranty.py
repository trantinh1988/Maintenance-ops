"""Công trình bảo hành — cùng luật tình trạng với trang Công trình bảo hành (`pages/warranty/utils.js`):
Còn bảo hành = hôm nay trong [bắt đầu, kết thúc]; Sắp hết = còn bảo hành và ≤ 30 ngày nữa hết; Hết bảo hành =
đã qua ngày kết thúc; Chưa hiệu lực = chưa tới ngày bắt đầu.
"""
from app.services.assistant import access, periods
from app.services.assistant.text import clip, fold, tokens
from app.services.assistant.tools import Table, ToolResult, date_text, register, sort_by_site

EXPIRING_SOON_DAYS = 30
STATE_LABELS = {
    'in_warranty': 'Còn bảo hành',
    'expiring_soon': 'Sắp hết bảo hành',
    'expired': 'Hết bảo hành',
    'not_started': 'Chưa hiệu lực',
}
RULE = (
    'Còn bảo hành = hôm nay nằm trong khoảng bắt đầu – kết thúc bảo hành; Sắp hết = còn ≤ 30 ngày; '
    'Hết bảo hành = đã qua ngày kết thúc.'
)


def _allowed(user):
    return access.can(user, 'maintenance_warranty')


def warranty_state(item, today):
    if item.end_date and item.end_date < today:
        return 'expired'
    if item.start_date and item.start_date > today:
        return 'not_started'
    if item.end_date and (item.end_date - today).days <= EXPIRING_SOON_DAYS:
        return 'expiring_soon'
    return 'in_warranty'


@register(
    'query_warranty_projects',
    'Công trình bảo hành: còn bảo hành / sắp hết (≤ 30 ngày) / đã hết, thời hạn, người phụ trách, nguồn (dự án / '
    'hạng mục nhỏ). Có kỳ (period / date_from / date_to) = lọc theo NGÀY HẾT HẠN bảo hành nằm trong kỳ '
    '(vd. "tháng này công trình nào hết bảo hành").',
    {
        'state': {
            'type': 'string',
            'enum': ['all', 'in_warranty', 'expiring_soon', 'expired', 'not_started'],
            'description': 'all (mặc định) · in_warranty = còn bảo hành (gồm sắp hết) · expiring_soon · expired · not_started',
        },
        **periods.schema('this_month'),
        'name': {'type': 'string', 'description': 'Lọc theo tên / mã công trình (khớp một phần)'},
        'leader_id': {'type': 'integer', 'description': 'Người phụ trách (person_id từ find_people)'},
    },
    allowed=_allowed,
)
def query_warranty_projects(user, args):
    from app.models import WarrantyProject

    today = periods.today()
    qs = WarrantyProject.objects.select_related('leader')
    period = None
    if any(args.get(k) for k in ('period', 'date_from', 'date_to')):
        period = periods.resolve(args, max_days=3 * 366)
        qs = qs.filter(end_date__gte=period.date_from, end_date__lte=period.date_to)
    if args.get('leader_id'):
        qs = qs.filter(leader_id__in=access.person_ids(args['leader_id']))
    items = list(qs[:3000])
    words = tokens(args.get('name') or '')
    if words:
        items = [w for w in items if all(any(p.startswith(q) for p in fold(f'{w.name} {w.code}').split()) for q in words)]
    states = {w.id: warranty_state(w, today) for w in items}
    state = args.get('state') or 'all'
    if state == 'in_warranty':
        items = [w for w in items if states[w.id] in ('in_warranty', 'expiring_soon')]
    elif state != 'all':
        items = [w for w in items if states[w.id] == state]

    counts = {key: sum(1 for w in items if states[w.id] == key) for key in STATE_LABELS}
    data = {
        'today': today.isoformat(),
        'definition': RULE + (' Kỳ = ngày hết hạn bảo hành nằm trong kỳ.' if period else ''),
        'total': len(items),
        'by_state': {STATE_LABELS[k]: v for k, v in counts.items() if v},
    }
    if period:
        data['period'] = period.as_dict()
    source = lambda w: 'Dự án' if w.source_project_id else ('Hạng mục nhỏ' if w.source_construction_work_id else 'Tạo tay')  # noqa: E731
    table_rows = sort_by_site([
        {
            'site': clip(w.name, 100),
            'code': w.code,
            'system': clip(w.system or '', 60),
            'start': date_text(w.start_date),
            'end': date_text(w.end_date),
            'days_left': (w.end_date - today).days if w.end_date and w.end_date >= today else None,
            'state': STATE_LABELS[states[w.id]],
            'leader': getattr(w.leader, 'full_name', '') or '',
            'source': source(w),
            'link': '/maintenance/warranty-projects',
        }
        for w in items
    ], 'site')
    headline = [{'label': 'Số công trình bảo hành', 'value': len(items)}]
    if state in ('all', 'in_warranty'):
        headline += [
            {'label': 'Còn bảo hành', 'value': counts['in_warranty'] + counts['expiring_soon'], 'tone': 'success'},
            {'label': 'Sắp hết (≤ 30 ngày)', 'value': counts['expiring_soon'], 'tone': 'warning' if counts['expiring_soon'] else None},
        ]
    if state == 'all':
        headline.append({'label': 'Hết bảo hành', 'value': counts['expired'], 'tone': 'neutral'})
    title = 'Công trình bảo hành' + (f" {STATE_LABELS[state].lower()}" if state not in ('all', 'in_warranty') else '')
    if period:
        title += f' — hết hạn trong {period.label}'
    return ToolResult(data, Table(title, [
        {'key': 'site', 'label': 'Công trình'},
        {'key': 'code', 'label': 'Mã'},
        {'key': 'system', 'label': 'Hệ thống'},
        {'key': 'state', 'label': 'Tình trạng', 'hide_if_uniform': True},
        {'key': 'start', 'label': 'Bắt đầu'},
        {'key': 'end', 'label': 'Hết hạn'},
        {'key': 'days_left', 'label': 'Còn (ngày)', 'type': 'number'},
        {'key': 'leader', 'label': 'Phụ trách'},
        {'key': 'source', 'label': 'Nguồn', 'hide_if_uniform': True},
    ], table_rows, headline=headline))
