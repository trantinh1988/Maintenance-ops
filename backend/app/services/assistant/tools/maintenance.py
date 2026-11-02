"""Bảo trì: tình trạng công trình (Quá hạn / Tới hạn / Đang làm) và đợt bảo trì theo kỳ.

Cùng luật với Kế hoạch / Tổng quan bảo trì (`services/maintenance_overview.py`, chốt 2026-10-24):
Ngày bắt đầu đợt trên kế hoạch = ngày đến hạn; Tới hạn = còn ≤ 20 ngày; HĐ hết hạn không tính.

Danh sách đợt CHỈ đọc từ cache Redis do `plan-cache-warmer` nạp (mỗi 240 giây): tính lại đợt
(`from_schedules`) có ghi DB (tạo kế hoạch / đợt còn thiếu), nên trợ lý không bao giờ tự tính lại.
"""
from collections import defaultdict
from datetime import date

from app.permissions import is_scoped_role
from app.services.assistant import access, periods
from app.services.assistant.text import name_matches
from app.services.assistant.tools import Table, ToolError, ToolResult, date_text, register, sort_by_site

STATE_LABELS = {
    'overdue': 'Quá hạn',
    'due': 'Tới hạn',
    'in_progress': 'Đang làm',
    'ok': 'Ổn',
    'complete': 'Đủ đợt HĐ',
}
ROUND_STATUS_LABELS = {'planned': 'Chưa làm', 'in_progress': 'Đã lên lịch / đang làm', 'done': 'Đã làm'}

RULE = (
    'Ngày đến hạn = Ngày bắt đầu đợt trên kế hoạch (đợt đầu theo ngày bắt đầu HĐ, đợt sau = ngày làm đợt trước + '
    'chu kỳ). Quá hạn = đợt kế tiếp chưa làm đã qua ngày đến hạn; Tới hạn = còn ≤ 20 ngày; Đang làm = có việc '
    'đang thực hiện trên Điều phối. HĐ đã hết hạn không tính. Đếm theo công trình (một công trình nhiều hệ thống = 1).'
)


def _allowed(user):
    return not is_scoped_role(user) and access.can_any(
        user, 'maintenance_plans', 'maintenance_overview', 'assignments_maintenance',
    )


def cached_batches():
    """Danh sách đợt từ cache (cùng khóa với `maintenance_overview.load_batches`), hoặc lỗi nếu cache nguội."""
    import hashlib

    from app.services.maintenance_overview import FROM_SCHEDULES_PATH
    from app.views import _cache_get_safe, _get_from_schedules_cache_version

    ver = _get_from_schedules_cache_version()
    key = f"mo:from_schedules:v{ver}:{hashlib.md5(FROM_SCHEDULES_PATH.encode('utf-8')).hexdigest()}"
    batches = _cache_get_safe(key)
    if not isinstance(batches, list):
        raise ToolError(
            'data_warming',
            'Dữ liệu kế hoạch bảo trì đang được làm mới sau thay đổi gần đây (tối đa khoảng 4 phút). '
            'Hãy thử lại sau ít phút, hoặc xem trang Kế hoạch bảo trì.',
        )
    return batches


def _building_filter(args):
    building_id = args.get('building_id')
    query = args.get('building_name') or ''

    def keep(row):
        if building_id and row.get('building_id') != building_id:
            return False
        return name_matches(query, row.get('building_name') or '')
    return keep


def _system_filter(args):
    query = args.get('system') or ''

    def keep(row):
        return name_matches(query, row.get('system_type_name') or '')
    return keep


FILTER_PARAMS = {
    'building_id': {'type': 'integer', 'description': 'building_id từ find_buildings'},
    'building_name': {'type': 'string', 'description': 'Lọc theo tên công trình (khớp một phần, không dấu)'},
    'system': {'type': 'string', 'description': 'Lọc theo tên hệ thống, vd. "PCCC", "camera", "điện nhẹ"'},
}


@register(
    'maintenance_status',
    'Tình trạng bảo trì HIỆN TẠI theo luật của trang Kế hoạch: công trình Quá hạn / Tới hạn (≤ 20 ngày) / Đang làm, '
    'hoặc hợp đồng đã hết hạn chưa gia hạn. Dùng cho "công trình nào quá hạn bảo trì", "đang cần bảo trì".',
    {
        'state': {
            'type': 'string',
            'enum': ['attention', 'overdue', 'due', 'in_progress', 'expired_contract'],
            'description': 'attention = Quá hạn + Tới hạn + Đang làm (mặc định)',
        },
        **FILTER_PARAMS,
    },
    allowed=_allowed,
)
def maintenance_status(user, args):
    from app.services.maintenance_overview import compliance_summary, load_building_tree, load_contracts, schedule_states

    today = periods.today()
    state = args.get('state') or 'attention'
    keep_building, keep_system = _building_filter(args), _system_filter(args)
    if state == 'expired_contract':
        rows = [
            r for r in load_contracts(today)
            if r['state'] == 'expired' and keep_building(r) and keep_system(r)
        ]
        table_rows = sort_by_site([
            {
                'building_name': r['building_name'],
                'system': r['system_type_name'],
                'end_date': date_text(r['end']),
                'days_ago': -(r['days_left'] or 0),
                'link': f"/maintenance/projects?tab=plan&building={r['building_id']}&system_type={r['system_type_id']}",
            }
            for r in rows
        ], 'building_name', 'system')
        buildings = len({r['building_id'] for r in rows})
        return ToolResult({
            'today': today.isoformat(),
            'definition': 'HĐ bảo trì đã qua ngày hết hạn và chưa có HĐ gia hạn cho cùng công trình + hệ thống.',
            'contracts': len(rows),
            'buildings': buildings,
        }, Table('Hợp đồng bảo trì hết hạn chưa gia hạn', [
            {'key': 'building_name', 'label': 'Công trình'},
            {'key': 'system', 'label': 'Hệ thống'},
            {'key': 'end_date', 'label': 'Hết hạn'},
            {'key': 'days_ago', 'label': 'Đã quá (ngày)', 'type': 'number'},
        ], table_rows, headline=[
            {'label': 'Công trình có HĐ hết hạn chưa gia hạn', 'value': buildings, 'tone': 'warning'},
            {'label': 'Số hợp đồng', 'value': len(rows)},
        ]))

    states = schedule_states(cached_batches(), today)
    summary = compliance_summary(states)
    def matches(r):
        # Khớp compliance_summary: Đang làm = có việc trên Điều phối (`scheduled`), kể cả đợt đang quá hạn.
        if not (keep_building(r) and keep_system(r)):
            return False
        if state == 'in_progress':
            return r['state'] == 'in_progress' or bool(r.get('scheduled'))
        if state == 'attention':
            return r['state'] in ('overdue', 'due', 'in_progress') or bool(r.get('scheduled'))
        return r['state'] == state

    picked = [r for r in states if matches(r)]
    tree = load_building_tree()
    by_building = defaultdict(list)
    for r in picked:
        by_building[r['building_id']].append(r)
    table_rows = []
    for building_id, systems in by_building.items():
        systems.sort(key=lambda r: (r['days'] if r['days'] is not None else 0))
        worst = min(systems, key=lambda r: ({'overdue': 0, 'due': 1}.get(r['state'], 2), r['days'] or 0))
        info = tree.get(building_id) or {}
        table_rows.append({
            'building_name': worst['building_name'],
            'zone': info.get('zone_name') or worst.get('zone_name') or '',
            'state': STATE_LABELS.get(worst['state'], worst['state']),
            'systems': '; '.join(_system_text(r) for r in systems),
            'due_date': date_text(worst['due_date']),
            'scheduled': 'Đã lên lịch' if any(r.get('scheduled') for r in systems) else 'Chưa điều phối',
            'link': f'/buildings/{building_id}/dashboard',
        })
    table_rows = sort_by_site(table_rows, 'building_name')
    data = {
        'today': today.isoformat(),
        'definition': RULE,
        'buildings': len(table_rows),
        'systems': len(picked),
        'summary_all_buildings': {
            'overdue_buildings': summary['overdue_buildings'],
            'overdue_not_dispatched_buildings': summary['overdue_unplanned_buildings'],
            'overdue_scheduled_buildings': summary['overdue_scheduled_buildings'],
            'due_buildings': summary['due_buildings'],
            'in_progress_buildings': summary['in_progress_buildings'],
            'in_progress_started_buildings': summary['in_progress_started_buildings'],
        },
    }
    filtered = any(args.get(k) for k in FILTER_PARAMS)
    if filtered:
        data['filtered'] = True
    if filtered or state != 'attention':
        headline = [{'label': 'Số công trình', 'value': len(table_rows), 'tone': _STATE_TONE.get(state)}]
    else:
        headline = [
            {'label': 'Quá hạn', 'value': summary['overdue_buildings'], 'tone': 'danger'},
            {'label': '— chưa điều phối', 'value': summary['overdue_unplanned_buildings'], 'tone': 'danger'},
            {'label': 'Tới hạn (≤ 20 ngày)', 'value': summary['due_buildings'], 'tone': 'warning'},
            {'label': 'Đang làm', 'value': summary['in_progress_buildings'], 'tone': 'info'},
        ]
    title = {'attention': 'Công trình cần theo dõi bảo trì'}.get(state, f'Công trình {STATE_LABELS.get(state, state).lower()} bảo trì')
    return ToolResult(data, Table(title, [
        {'key': 'building_name', 'label': 'Công trình'},
        {'key': 'state', 'label': 'Tình trạng', 'hide_if_uniform': True},
        {'key': 'systems', 'label': 'Hệ thống · đợt · hạn'},
        {'key': 'scheduled', 'label': 'Điều phối'},
        {'key': 'zone', 'label': 'Khu vực'},
    ], table_rows, headline=headline))


_STATE_TONE = {'overdue': 'danger', 'due': 'warning', 'in_progress': 'info'}


def _system_text(r):
    parts = [STATE_LABELS.get(r['state'], r['state'])]
    if r.get('dot'):
        parts.append(f"đợt {r['dot']}")
    if r.get('due_date'):
        parts.append(f"hạn {date_text(r['due_date'])}")
    if r['state'] == 'overdue' and r.get('days') is not None:
        parts.append(f"quá {-r['days']} ngày")
    if r.get('scheduled'):
        parts.append('đã lên lịch')
    return f"{r['system_type_name']}: {', '.join(parts)}"


@register(
    'maintenance_rounds',
    'Đợt bảo trì có ngày đến hạn trong một kỳ (tháng / quý…), theo kế hoạch: đã làm / chưa làm. Dùng cho '
    '"tháng này có bao nhiêu công trình cần bảo trì": status=pending + include_overdue=true (gồm cả đợt quá hạn từ '
    'trước chưa làm). "Tháng trước đã bảo trì bao nhiêu công trình": status=done.',
    {
        **periods.schema('this_month'),
        'status': {
            'type': 'string', 'enum': ['pending', 'done', 'all'],
            'description': 'pending = chưa làm (mặc định), done = đã làm, all = tất cả',
        },
        'include_overdue': {
            'type': 'boolean',
            'description': 'Với pending: gồm cả đợt đến hạn trước kỳ mà vẫn chưa làm (đang quá hạn). Mặc định true.',
        },
        'detail': {
            'type': 'string', 'enum': ['building', 'round'],
            'description': 'building = mỗi công trình một dòng (mặc định); round = từng đợt (khi hỏi chi tiết đợt / hệ thống)',
        },
        **FILTER_PARAMS,
    },
    allowed=_allowed,
)
def maintenance_rounds(user, args):
    from app.services.maintenance_overview import _active_batches, _d, _int, _status, schedule_states

    period = periods.resolve(args, default='this_month')
    today = periods.today()
    status = args.get('status') or 'pending'
    include_overdue = args.get('include_overdue', True) and status == 'pending'
    keep_building, keep_system = _building_filter(args), _system_filter(args)
    batches = cached_batches()
    rows = []
    for b in _active_batches(batches):
        if _int(b.get('so_thu_tu_dot')) <= 0 or not keep_building(b) or not keep_system(b):
            continue
        due = _d(b.get('ngay_bat_dau')) or _d(b.get('ngay_du_kien'))
        if not due or not period.contains(due):
            continue
        round_status = _status(b.get('trang_thai'))
        end_hd = _d(b.get('end_date_hd'))
        if round_status != 'done' and end_hd and end_hd < today:
            continue
        if status == 'pending' and round_status == 'done':
            continue
        if status == 'done' and round_status != 'done':
            continue
        rows.append(_round_row(b, due, round_status, 'Trong kỳ'))
    carried = 0
    if include_overdue:
        in_period = {(r['building_id'], r['system_type_id']) for r in rows}
        for s in schedule_states(batches, today):
            if s['state'] != 'overdue' or not s.get('due_date') or not keep_building(s) or not keep_system(s):
                continue
            due = date.fromisoformat(s['due_date'])
            if due >= period.date_from or (s['building_id'], s['system_type_id']) in in_period:
                continue
            carried += 1
            rows.append({
                'building_id': s['building_id'],
                'system_type_id': s['system_type_id'],
                'building_name': s['building_name'],
                'system': s['system_type_name'],
                'dot': s.get('dot'),
                'due_date': date_text(due),
                'status': f"Quá hạn {-(s['days'] or 0)} ngày" + (' (đã lên lịch)' if s.get('scheduled') else ''),
                'done_date': '',
                'leader': s.get('dot_leader') or '',
                'group': 'Quá hạn từ trước',
                'link': f"/buildings/{s['building_id']}/dashboard",
                '_due': due,
            })
    buildings_all = {r['building_id'] for r in rows}
    buildings_in_period = {r['building_id'] for r in rows if r['group'] == 'Trong kỳ'}
    status_label = {'pending': 'chưa làm', 'done': 'đã làm', 'all': ''}[status]
    data = {
        'period': period.as_dict(),
        'definition': (
            RULE + ' Đợt "trong kỳ" = đợt có ngày đến hạn nằm trong kỳ.'
            + (' Gồm cả đợt đến hạn trước kỳ còn quá hạn (nhóm "Quá hạn từ trước").' if include_overdue else '')
        ),
        'status': status,
        'buildings': len(buildings_all),
        'buildings_in_period': len(buildings_in_period),
        'buildings_only_overdue_from_before': len(buildings_all - buildings_in_period),
        'rounds': len(rows),
        'rounds_in_period': len(rows) - carried,
        'rounds_overdue_from_before': carried,
    }
    noun = {'pending': 'cần bảo trì', 'done': 'đã bảo trì', 'all': 'có đợt bảo trì'}[status]
    headline = [{'label': f'Công trình {noun}', 'value': len(buildings_all), 'tone': 'info' if status == 'done' else 'warning'}]
    if include_overdue:
        headline += [
            {'label': '— có đợt đến hạn trong kỳ', 'value': len(buildings_in_period)},
            {'label': '— chỉ còn đợt quá hạn từ trước', 'value': len(buildings_all - buildings_in_period), 'tone': 'danger'},
        ]
    headline.append({'label': f'Số đợt {status_label}'.strip(), 'value': len(rows)})

    if (args.get('detail') or 'building') == 'round':
        round_rows = sort_by_site([{k: v for k, v in r.items() if k != '_due'} | {'_sort': r['_due'].isoformat()} for r in rows],
                                  'building_name', 'system', '_sort')
        return ToolResult(data, Table(
            f"Đợt bảo trì {status_label} — {period.label}".replace('  ', ' '),
            [
                {'key': 'building_name', 'label': 'Công trình'},
                {'key': 'system', 'label': 'Hệ thống'},
                {'key': 'dot', 'label': 'Đợt', 'type': 'number'},
                {'key': 'due_date', 'label': 'Ngày đến hạn'},
                {'key': 'status', 'label': 'Trạng thái', 'hide_if_uniform': True},
                {'key': 'done_date', 'label': 'Ngày làm'},
                {'key': 'leader', 'label': 'Phụ trách'},
                {'key': 'group', 'label': 'Nhóm', 'hide_if_uniform': True},
            ],
            round_rows,
            headline=headline,
        ))

    # Mặc định: mỗi công trình một dòng (câu hỏi thường là "bao nhiêu công trình"), hệ thống gom trong một ô.
    by_building = defaultdict(list)
    for r in rows:
        by_building[r['building_id']].append(r)
    building_rows = []
    for building_id, items in by_building.items():
        items.sort(key=lambda r: r['_due'])
        overdue = [r for r in items if r['group'] != 'Trong kỳ']
        building_rows.append({
            'building_name': items[0]['building_name'],
            'systems': '; '.join(
                f"{r['system']} (đợt {r['dot']}, {r['due_date']}{', ' + r['status'].lower() if r['group'] != 'Trong kỳ' or status == 'all' else ''})"
                for r in items
            ),
            'earliest': items[0]['due_date'],
            'rounds': len(items),
            'state': 'Có đợt quá hạn' if overdue else ('Đến hạn trong kỳ' if status == 'pending' else ''),
            'done_dates': ', '.join(sorted({r['done_date'] for r in items if r['done_date']})),
            'link': f'/buildings/{building_id}/dashboard',
        })
    building_rows = sort_by_site(building_rows, 'building_name')
    return ToolResult(data, Table(
        f"Công trình {noun} — {period.label}",
        [
            {'key': 'building_name', 'label': 'Công trình'},
            {'key': 'state', 'label': 'Tình trạng', 'hide_if_uniform': True},
            {'key': 'systems', 'label': 'Hệ thống (đợt, hạn)'},
            {'key': 'rounds', 'label': 'Số đợt', 'type': 'number'},
            {'key': 'earliest', 'label': 'Hạn sớm nhất'},
            {'key': 'done_dates', 'label': 'Ngày làm'},
        ],
        building_rows,
        headline=headline,
    ))


def _round_row(b, due, round_status, group):
    from app.services.maintenance_overview import _d

    return {
        'building_id': b.get('building_id'),
        'system_type_id': b.get('system_type_id'),
        'building_name': b.get('building_name') or '',
        'system': b.get('system_type_name') or '',
        'dot': b.get('so_thu_tu_dot'),
        'due_date': date_text(due),
        'status': ROUND_STATUS_LABELS.get(round_status, round_status),
        'done_date': date_text(_d(b.get('ngay_thuc_hien'))),
        'leader': b.get('leader_name') or '',
        'group': group,
        'link': f"/buildings/{b.get('building_id')}/dashboard",
        '_due': due,
    }
