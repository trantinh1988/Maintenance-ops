"""Lịch công tác: việc theo ngày / khoảng ngày và việc của một người — cùng nguồn với trang Lịch công tác
và Thống kê KPI (`StaffAssignmentStatsService`, 5 nguồn: bảo trì, sự cố, sửa chữa, hạng mục nhỏ, dự án).

Định nghĩa "một việc" giống Lịch công tác / KPI: dự án = 1 việc / dự án; bảo trì, sự cố cùng công trình và
cùng ngày bắt đầu = 1 việc; còn lại = 1 phiếu. Việc "cần thực hiện" = có người phụ trách hoặc người được
phân công trên lưới trong khoảng ngày và chưa xong.
"""
from datetime import timedelta

from app.services.assistant import access, periods
from app.services.assistant.text import clip
from app.services.assistant.tools import Table, ToolError, ToolResult, date_text, register, sort_by_site

KINDS = ('maintenance', 'incident', 'repair', 'construction', 'project')
KIND_LABELS = {
    'maintenance': 'Bảo trì',
    'incident': 'Sự cố',
    'repair': 'Sửa chữa',
    'construction': 'Hạng mục nhỏ',
    'project': 'Dự án',
}
BY_DAY_MAX_DAYS = 7

JOB_DEFINITION = (
    'Việc = phiếu có người phụ trách / người được phân công trên lưới phân công trong khoảng ngày (như Lịch công '
    'tác). Dự án tính 1 việc / dự án; Bảo trì và Sự cố cùng công trình, cùng ngày bắt đầu tính 1 việc.'
)


def _allowed(user):
    return access.can_any(user, 'hr_schedule', 'tasks')


def _kind_param():
    return {
        'type': 'array',
        'items': {'type': 'string', 'enum': list(KINDS)},
        'description': 'Lọc loại việc (bỏ trống = cả 5 loại): maintenance=Bảo trì, incident=Sự cố, repair=Sửa chữa, '
                       'construction=Hạng mục nhỏ, project=Dự án',
    }


def _service():
    from app.services.staff_assignment_stats_service import StaffAssignmentStatsService

    return StaffAssignmentStatsService


def _job_key(row):
    from app.services.staff_assignment_stats_service import SITE_CLUSTER_SOURCES, _site_cluster_key

    source = row.get('source')
    if source == 'project' and row.get('project_id') is not None:
        return ('project', row['project_id'])
    if source in SITE_CLUSTER_SOURCES:
        return ('cluster', source, _site_cluster_key(row), row.get('date_from'))
    return ('job', source, row.get('source_id'))


def _scope_user_ids(user, person_id=None):
    """Người được xem: None = mọi người. Không có quyền xem toàn bộ → chỉ chính người hỏi."""
    if access.sees_everyone(user):
        return sorted(access.person_ids(person_id)) if person_id else None
    own = access.subject_ids(user)
    if person_id:
        wanted = access.person_ids(person_id)
        if not wanted & own:
            raise ToolError('forbidden', 'Người hỏi chỉ được xem việc của chính mình (không có quyền xem việc của người khác).')
    return sorted(own)


def _jobs(rows, names):
    jobs = {}
    for row in rows:
        key = _job_key(row)
        job = jobs.get(key)
        if job is None:
            title = row.get('project_name') if row.get('source') == 'project' else row.get('title')
            job = jobs[key] = {
                'kind': row.get('source'),
                'kind_label': KIND_LABELS.get(row.get('source'), row.get('source_label')),
                'title': clip(title or row.get('title')),
                'site': clip(row.get('site_name') or '', 80),
                'date_from': row.get('date_from'),
                'date_to': row.get('date_to'),
                'done': row.get('status_bucket') == 'completed',
                'leads': set(),
                'workers': set(),
                'link': f"/projects/{row['project_id']}" if row.get('source') == 'project' else row.get('detail_path'),
            }
        else:
            job['done'] = job['done'] and row.get('status_bucket') == 'completed'
            if (row.get('date_from') or '9999') < (job['date_from'] or '9999'):
                job['date_from'] = row.get('date_from')
            if (row.get('date_to') or '') > (job['date_to'] or ''):
                job['date_to'] = row.get('date_to')
        name = names.get(row.get('user_id')) or f"#{row.get('user_id')}"
        (job['leads'] if row.get('role') == 'lead' else job['workers']).add(name)
    return list(jobs.values())


def _canonical_names(rows):
    raw = sorted({r['user_id'] for r in rows if r.get('user_id')})
    user_map, to_canonical, _linked = _service()._canonical_user_map(raw)
    for row in rows:
        if row.get('user_id') is not None:
            row['user_id'] = to_canonical.get(row['user_id'], row['user_id'])
    return {uid: (getattr(u, 'full_name', None) or f'#{uid}') for uid, u in user_map.items()}


def _collect(period_start, period_end, user_ids, kinds):
    return _service().collect_rows(date_from=period_start, date_to=period_end, user_ids=user_ids, sources=kinds or None)


@register(
    'work_schedule',
    'Lịch công tác: các việc trong một ngày / khoảng ngày (bảo trì, sự cố, sửa chữa, hạng mục nhỏ, dự án) — ai phụ '
    'trách, ai thực hiện, trạng thái. Dùng cho "hôm nay có bao nhiêu việc", "tuần này công trình X có ai làm". '
    'Mặc định chỉ việc chưa xong (cần thực hiện); include_completed=true để tính cả việc đã xong.',
    {
        **periods.schema('today'),
        'kinds': _kind_param(),
        'person_id': {'type': 'integer', 'description': 'Chỉ việc của một người (person_id từ find_people)'},
        'include_completed': {'type': 'boolean', 'description': 'Gồm cả việc đã hoàn thành (mặc định false)'},
    },
    allowed=_allowed,
)
def work_schedule(user, args):
    period = periods.resolve(args, default='today', max_days=93)
    kinds = args.get('kinds') or None
    user_ids = _scope_user_ids(user, args.get('person_id'))
    rows = _collect(period.date_from, period.date_to, user_ids, kinds)
    names = _canonical_names(rows)
    jobs = _jobs(rows, names)
    include_done = bool(args.get('include_completed'))
    shown = [j for j in jobs if include_done or not j['done']]
    shown.sort(key=lambda j: (j['date_from'] or '', j['kind_label'] or '', j['title'] or ''))

    by_kind = {KIND_LABELS[k]: 0 for k in KINDS if not kinds or k in kinds}
    for job in shown:
        by_kind[job['kind_label']] = by_kind.get(job['kind_label'], 0) + 1
    data = {
        'period': period.as_dict(),
        'definition': JOB_DEFINITION + (' Gồm cả việc đã xong.' if include_done else ' Chỉ việc chưa xong.'),
        'total_jobs': len(shown),
        'by_kind': by_kind,
        'completed_jobs': sum(1 for j in jobs if j['done']),
        'people': len({n for j in shown for n in (j['leads'] | j['workers'])}),
        'scope': 'all' if user_ids is None else 'own',
    }
    span = (period.date_to - period.date_from).days + 1
    if 1 < span <= BY_DAY_MAX_DAYS:
        by_day = []
        for offset in range(span):
            day = period.date_from + timedelta(days=offset)
            day_rows = _collect(day, day, user_ids, kinds)
            day_names = _canonical_names(day_rows)
            day_jobs = [j for j in _jobs(day_rows, day_names) if include_done or not j['done']]
            by_day.append({'date': day.isoformat(), 'weekday': periods.WEEKDAYS[day.weekday()], 'jobs': len(day_jobs)})
        data['by_day'] = by_day
    today = periods.today()
    if period.contains(today) and user_ids is None and access.can(user, 'incidents'):
        data['open_incidents_without_leader'] = _unassigned_incidents(user)
        data['open_incidents_note'] = 'Sự cố đang mở chưa có người phụ trách: chưa nằm trên lịch, cần điều phối.'
    table_rows = sort_by_site([
        {
            'site': j['site'],
            'title': j['title'],
            'kind_label': j['kind_label'],
            'dates': _span(j['date_from'], j['date_to']),
            'leads': ', '.join(sorted(j['leads'])),
            'workers': ', '.join(sorted(j['workers'])),
            'status': 'Hoàn thành' if j['done'] else 'Chưa xong',
            'link': j['link'],
            '_sort': j['date_from'] or '',
        }
        for j in shown
    ], 'site', '_sort')
    headline = [{'label': 'Việc cần thực hiện' if not include_done else 'Số việc', 'value': len(shown), 'tone': 'info'}]
    headline += [{'label': label, 'value': n} for label, n in by_kind.items() if n]
    headline.append({'label': 'Người tham gia', 'value': data['people']})
    if data.get('open_incidents_without_leader'):
        headline.append({'label': 'Sự cố mở chưa phân công', 'value': data['open_incidents_without_leader'], 'tone': 'danger'})
    return ToolResult(data, Table(
        f'Lịch công tác — {period.label}',
        [
            {'key': 'site', 'label': 'Công trình'},
            {'key': 'title', 'label': 'Công việc'},
            {'key': 'kind_label', 'label': 'Loại', 'hide_if_uniform': True},
            {'key': 'dates', 'label': 'Ngày', 'hide_if_uniform': True},
            {'key': 'leads', 'label': 'Phụ trách'},
            {'key': 'workers', 'label': 'Thực hiện'},
            {'key': 'status', 'label': 'Trạng thái', 'hide_if_uniform': True},
        ],
        table_rows,
        headline=headline,
    ))


def _span(start, end):
    if not start:
        return ''
    if not end or end == start:
        return date_text(start)
    return f'{date_text(start)} – {date_text(end)}'


def _unassigned_incidents(user):
    from app.models import Incident
    from app.services.incidents_repairs_kpi import incident_unassigned_q
    from app.services.technician_work_access import filter_led_queryset

    return filter_led_queryset(Incident.objects.all(), user, 'leader_id').filter(incident_unassigned_q()).count()


@register(
    'person_work',
    'Các việc của MỘT người trong khoảng ngày (phụ trách và / hoặc thực hiện), số ngày làm, trạng thái. '
    'Gọi find_people trước để có person_id. "Đã làm những việc gì" → only_past_days=true (chỉ tính tới hôm nay).',
    {
        'person_id': {'type': 'integer', 'description': 'person_id từ find_people'},
        **periods.schema('this_week'),
        'kinds': _kind_param(),
        'role': {
            'type': 'string', 'enum': ['all', 'lead', 'worker'],
            'description': 'all = cả hai (mặc định), lead = chỉ việc phụ trách, worker = chỉ việc được phân công thực hiện',
        },
        'only_past_days': {'type': 'boolean', 'description': 'Chỉ tính các ngày đã qua tới hôm nay (cho câu "đã làm")'},
        'include_kpi': {'type': 'boolean', 'description': 'Kèm điểm KPI 0–100 của người đó (cần quyền Lịch công tác)'},
    },
    required=('person_id',),
    allowed=_allowed,
)
def person_work(user, args):
    from app.models import User

    person_id = args['person_id']
    person = User.objects.filter(pk=person_id).only('id', 'full_name', 'department').first()
    if person is None:
        raise ToolError('not_found', 'Không có người này. Gọi find_people để lấy person_id.')
    user_ids = _scope_user_ids(user, person_id)
    period = periods.resolve(args, default='this_week')
    date_to = period.date_to
    if args.get('only_past_days'):
        date_to = min(date_to, periods.today())
        if date_to < period.date_from:
            raise ToolError('empty_period', 'Khoảng ngày này chưa diễn ra nên chưa có việc "đã làm".')
    role = args.get('role') or 'all'
    details = _service().build_details(
        date_from=period.date_from, date_to=date_to, user_ids=user_ids, role=role, sources=args.get('kinds') or None,
    )
    items = details.get('items') or []
    by_kind, lead, worker, done = {}, 0, 0, 0
    for item in items:
        label = KIND_LABELS.get(item.get('source'), item.get('source_label'))
        by_kind[label] = by_kind.get(label, 0) + 1
        roles = item.get('roles') or [item.get('role')]
        lead += 'lead' in roles
        worker += 'worker' in roles
        done += item.get('status_bucket') == 'completed'
    data = {
        'person': {'person_id': person.id, 'full_name': person.full_name, 'department': person.department or ''},
        'period': {**period.as_dict(), 'to': date_to.isoformat()},
        'definition': JOB_DEFINITION + ' Vai trò: Phụ trách = người phụ trách phiếu; Thực hiện = có tên trên lưới phân công.'
                      + (' Chỉ tính tới hôm nay.' if args.get('only_past_days') else ''),
        'total_jobs': len(items),
        'by_kind': by_kind,
        'as_lead': lead,
        'as_worker': worker,
        'completed': done,
        'work_days': round(sum(float(i.get('work_days') or 0) for i in items), 1),
    }
    if args.get('include_kpi'):
        if not access.can(user, 'hr_schedule'):
            data['kpi'] = {'error': 'forbidden', 'message': 'Cần quyền Lịch công tác để xem KPI.'}
        else:
            summary = _service().build_summary(date_from=period.date_from, date_to=date_to, user_ids=user_ids)
            employee = next(iter(summary.get('employees') or []), None)
            data['kpi'] = {
                'score': employee.get('kpi_score') if employee else None,
                'grade': employee.get('kpi_grade') if employee else None,
                'note': 'KPI 0–100 như tab Thống kê KPI của Lịch công tác (kỳ < 5 ngày công không chấm điểm).',
            }
    roles_label = {'lead': 'Phụ trách', 'worker': 'Thực hiện'}
    table_rows = sort_by_site([
        {
            'site': clip(item.get('site_name') or '', 80),
            'title': clip(item.get('title')),
            'kind_label': KIND_LABELS.get(item.get('source'), item.get('source_label')),
            'dates': _span(item.get('date_from'), item.get('date_to')),
            'role': ' + '.join(roles_label.get(r, r) for r in (item.get('roles') or [item.get('role')]) if r),
            'work_days': item.get('work_days'),
            'status': item.get('status_label') or '',
            'link': item.get('detail_path'),
            '_sort': item.get('date_from') or '',
        }
        for item in items
    ], 'site', '_sort')
    headline = [
        {'label': 'Số việc', 'value': len(items), 'tone': 'info'},
        {'label': 'Số ngày làm', 'value': data['work_days']},
        {'label': 'Phụ trách', 'value': lead},
        {'label': 'Thực hiện', 'value': worker},
        {'label': 'Đã hoàn thành', 'value': done, 'tone': 'success' if done else None},
    ]
    if isinstance(data.get('kpi'), dict) and data['kpi'].get('score') is not None:
        headline.append({'label': 'KPI', 'value': f"{data['kpi']['score']} ({data['kpi']['grade']})"})
    return ToolResult(data, Table(
        f'Việc của {person.full_name} — {period.label}',
        [
            {'key': 'site', 'label': 'Công trình'},
            {'key': 'title', 'label': 'Công việc'},
            {'key': 'kind_label', 'label': 'Loại', 'hide_if_uniform': True},
            {'key': 'dates', 'label': 'Ngày'},
            {'key': 'role', 'label': 'Vai trò', 'hide_if_uniform': True},
            {'key': 'work_days', 'label': 'Số ngày làm', 'type': 'number'},
            {'key': 'status', 'label': 'Trạng thái', 'hide_if_uniform': True},
        ],
        table_rows,
        headline=headline,
    ))
