"""Thiết bị (trang Thiết bị) — đếm theo Số lượng như trang Thiết bị / ma trận Theo công trình
(`maintenance_overview.build_equipment_coverage`): một dòng thiết bị có thể khai báo nhiều cái (quantity).

Lọc: công trình (building_id hoặc tên — "coopmart trảng bàng" khớp cả "Co.opmart Trảng Bàng"), hệ thống
(Camera, PCCC…), từ khóa trong tên / model / serial ("camera", "đầu báo khói"), tình trạng.
"""
from collections import defaultdict

from app.services.assistant import access
from app.services.assistant.text import clip, fold, name_matches
from app.services.assistant.tools import Table, ToolError, ToolResult, register, sort_by_site

STATUS_LABELS = {
    'active': 'Hoạt động',
    'maintenance': 'Đang bảo trì',
    'error': 'Hỏng',
    'warranty': 'Đang bảo hành',
    'inactive': 'Ngừng sử dụng',
}
GROUPS = ('building', 'system', 'name', 'status', 'none')
GROUP_LABELS = {'building': 'Công trình', 'system': 'Hệ thống', 'name': 'Thiết bị', 'status': 'Tình trạng'}
RULE = 'Số lượng = tổng ô "Số lượng" của các dòng thiết bị đã khai báo (một dòng có thể nhiều cái).'


def _allowed(user):
    return access.can(user, 'equipment')


@register(
    'query_equipment',
    'Thiết bị đã khai báo ở các công trình: đếm SỐ LƯỢNG, liệt kê, thống kê theo công trình / hệ thống / tên thiết bị / '
    'tình trạng. Vd. "số lượng camera Coopmart Trảng Bàng" → building_name="Coopmart Trảng Bàng", keyword="camera" '
    '(đếm thiết bị có tên chứa camera); "thiết bị hệ thống Camera của …" → system="Camera" (cả đầu ghi, ổ cứng…). '
    'Không chắc thì dùng keyword — kết quả có kèm số lượng theo hệ thống để đối chiếu.',
    {
        'building_id': {'type': 'integer', 'description': 'building_id từ find_buildings'},
        'building_name': {'type': 'string', 'description': 'Tên công trình (khớp một phần, có / không dấu)'},
        'system': {'type': 'string', 'description': 'Tên hệ thống: Camera, PCCC, Báo cháy, Chống Đột Nhập, Access Control…'},
        'keyword': {'type': 'string', 'description': 'Từ khóa trong tên / model / serial thiết bị, vd. "camera", "đầu báo khói", "Vivotek"'},
        'status': {'type': 'string', 'enum': list(STATUS_LABELS), 'description': 'Tình trạng thiết bị'},
        'group_by': {
            'type': 'string', 'enum': list(GROUPS),
            'description': 'Bảng gộp theo: building / system / name (gộp cùng tên + model) / status / none (từng dòng). '
                           'Mặc định: một công trình → name; nhiều công trình → building.',
        },
    },
    allowed=_allowed,
)
def query_equipment(user, args):
    from app.models import Equipment

    qs = Equipment.objects.select_related('building', 'system_type').only(
        'id', 'name', 'model', 'serial_number', 'quantity', 'status', 'notes',
        'building__id', 'building__name', 'building__status', 'system_type__id', 'system_type__name',
    )
    if args.get('building_id'):
        qs = qs.filter(building_id=args['building_id'])
    if args.get('status'):
        qs = qs.filter(status=args['status'])
    items = list(qs[:20000])
    building_name = args.get('building_name') or ''
    system = args.get('system') or ''
    keyword = args.get('keyword') or ''
    if building_name:
        items = [e for e in items if name_matches(building_name, e.building.name)]
        if not items:
            raise ToolError('not_found', f'Không có thiết bị nào ở công trình khớp "{clip(building_name, 60)}". '
                                         'Gọi find_buildings để kiểm tra tên công trình.')
    if system:
        items = [e for e in items if name_matches(system, e.system_type.name)]
    before_keyword = items
    if keyword:
        items = [e for e in items if name_matches(keyword, f'{e.name} {e.model or ""} {e.serial_number or ""}')]

    qty = lambda e: e.quantity or 0  # noqa: E731
    total = sum(qty(e) for e in items)
    buildings = {e.building_id for e in items}
    attention = sum(qty(e) for e in items if e.status in ('error', 'maintenance'))
    by_system = defaultdict(int)
    by_status = defaultdict(int)
    by_name = defaultdict(int)
    for e in items:
        by_system[e.system_type.name] += qty(e)
        by_status[STATUS_LABELS.get(e.status, e.status)] += qty(e)
        by_name[e.name.strip()] += qty(e)
    data = {
        'definition': RULE,
        'filters': {k: args[k] for k in ('building_name', 'system', 'keyword', 'status') if args.get(k)},
        'total_quantity': total,
        'lines': len(items),
        'buildings': len(buildings),
        'by_system': dict(sorted(by_system.items(), key=lambda kv: -kv[1])),
        'by_status': dict(by_status),
        'top_names': dict(sorted(by_name.items(), key=lambda kv: -kv[1])[:15]),
    }
    if not items:
        data['note'] = 'Không có thiết bị khớp bộ lọc (có thể công trình chưa khai báo thiết bị loại này).'
    if keyword and items:
        # "Số lượng camera" (theo tên) khác "thiết bị hệ thống Camera" (gồm đầu ghi, ổ cứng…): báo cả hai để đối chiếu.
        pairs = {(e.building_id, e.system_type_id) for e in items}
        same_systems = [e for e in before_keyword if (e.building_id, e.system_type_id) in pairs]
        others = defaultdict(int)
        matched_ids = {e.id for e in items}
        for e in same_systems:
            if e.id not in matched_ids:
                others[e.name.strip()] += qty(e)
        data['same_systems_total_quantity'] = sum(qty(e) for e in same_systems)
        data['same_systems_other_devices'] = dict(sorted(others.items(), key=lambda kv: -kv[1])[:10])
    headline = [
        {'label': 'Tổng số lượng', 'value': total, 'tone': 'info'},
        {'label': 'Số dòng thiết bị', 'value': len(items)},
    ]
    if len(buildings) > 1:
        headline.append({'label': 'Số công trình', 'value': len(buildings)})
    if attention:
        headline.append({'label': 'Hỏng / đang bảo trì', 'value': attention, 'tone': 'danger'})
    if data.get('same_systems_other_devices'):
        headline.append({'label': f'Cả hệ thống {"/".join(sorted(by_system))}', 'value': data['same_systems_total_quantity']})

    scope = ' · '.join(filter(None, [
        clip(items[0].building.name, 60) if len(buildings) == 1 else '',
        system and f'hệ thống {system}', keyword and f'"{keyword}"',
    ]))
    title = 'Thiết bị' + (f' — {scope}' if scope else '')
    group_by = args.get('group_by') or ('name' if len(buildings) <= 1 else 'building')

    def link(e):
        return f'/equipment?building={e.building_id}&system_type={e.system_type_id}'

    if group_by == 'none':
        rows = sort_by_site([
            {
                'site': clip(e.building.name, 80),
                'system': e.system_type.name,
                'name': clip(e.name, 100),
                'model': clip(e.model or '', 60),
                'serial': clip(e.serial_number or '', 60),
                'quantity': qty(e),
                'status': STATUS_LABELS.get(e.status, e.status),
                'link': link(e),
            }
            for e in items
        ], 'site', 'system', 'name')
        return ToolResult(data, Table(title, [
            {'key': 'site', 'label': 'Công trình', 'hide_if_uniform': True},
            {'key': 'system', 'label': 'Hệ thống', 'hide_if_uniform': True},
            {'key': 'name', 'label': 'Thiết bị'},
            {'key': 'model', 'label': 'Model'},
            {'key': 'serial', 'label': 'Serial'},
            {'key': 'quantity', 'label': 'Số lượng', 'type': 'number'},
            {'key': 'status', 'label': 'Tình trạng', 'hide_if_uniform': True},
        ], rows, headline=headline))

    if group_by == 'name':
        # Gộp cùng công trình + hệ thống + tên + model (trang Thiết bị hay có nhiều dòng "Camera Vivotek" theo khu vực)
        groups = {}
        for e in items:
            key = (e.building_id, e.system_type_id, fold(e.name), fold(e.model or ''))
            g = groups.setdefault(key, {
                'site': clip(e.building.name, 80), 'system': e.system_type.name, 'name': clip(e.name, 100),
                'model': clip(e.model or '', 60), 'quantity': 0, 'lines': 0, 'statuses': set(), 'link': link(e),
            })
            g['quantity'] += qty(e)
            g['lines'] += 1
            g['statuses'].add(STATUS_LABELS.get(e.status, e.status))
        rows = sort_by_site([
            {**{k: v for k, v in g.items() if k != 'statuses'}, 'status': ', '.join(sorted(g['statuses']))}
            for g in groups.values()
        ], 'site', 'system', 'name')
        return ToolResult(data, Table(title, [
            {'key': 'site', 'label': 'Công trình', 'hide_if_uniform': True},
            {'key': 'system', 'label': 'Hệ thống', 'hide_if_uniform': True},
            {'key': 'name', 'label': 'Thiết bị'},
            {'key': 'model', 'label': 'Model'},
            {'key': 'quantity', 'label': 'Số lượng', 'type': 'number'},
            {'key': 'lines', 'label': 'Số dòng', 'type': 'number', 'hide_if_uniform': True},
            {'key': 'status', 'label': 'Tình trạng', 'hide_if_uniform': True},
        ], rows, headline=headline))

    # Gộp theo công trình / hệ thống / tình trạng
    groups = {}
    for e in items:
        if group_by == 'building':
            key, label, extra = e.building_id, e.building.name, {'link': f'/equipment?building={e.building_id}'}
        elif group_by == 'system':
            key, label, extra = e.system_type_id, e.system_type.name, {}
        else:
            key, label, extra = e.status, STATUS_LABELS.get(e.status, e.status), {}
        g = groups.setdefault(key, {'group': clip(label, 80), 'quantity': 0, 'lines': 0, 'systems': set(), **extra})
        g['quantity'] += qty(e)
        g['lines'] += 1
        g['systems'].add(e.system_type.name)
    rows = [
        {**{k: v for k, v in g.items() if k != 'systems'}, 'systems': ', '.join(sorted(g['systems']))}
        for g in groups.values()
    ]
    rows = sort_by_site(rows, 'group') if group_by == 'building' else sorted(rows, key=lambda r: -r['quantity'])
    columns = [
        {'key': 'group', 'label': GROUP_LABELS[group_by]},
        {'key': 'quantity', 'label': 'Số lượng', 'type': 'number'},
        {'key': 'lines', 'label': 'Số dòng', 'type': 'number'},
    ]
    if group_by == 'building':
        columns.append({'key': 'systems', 'label': 'Hệ thống', 'hide_if_uniform': True})
    return ToolResult(data, Table(f'{title} — theo {GROUP_LABELS[group_by].lower()}', columns, rows, headline=headline))
