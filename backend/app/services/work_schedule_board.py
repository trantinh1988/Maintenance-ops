"""Lịch công tác: ngày → việc → người (chốt 2026-10-30).

Một nguồn với Thống kê KPI: người / ngày lấy từ `StaffAssignmentStatsService.collect_rows`
(lưới phân công theo ngày của 5 nguồn, người phụ trách, bỏ việc hủy / tạm ngưng, người đã nghỉ việc).
Ca từng ô lấy thẳng từ bảng lưới; giờ OT = bảng OT của Chấm công (`OvertimeRecord`, gồm cả bản ghi
từ phiên OT đã duyệt) — không tự đoán OT theo giờ hành chính ở trình duyệt nữa.

Đội ngoài (phòng ban "Đội ngoài") xem riêng với Kỹ thuật (mọi người còn lại); Đội ngoài không có OT
và không chấm công nên không có nghỉ phép.
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, datetime, time, timedelta

from app.services.hr_overview_service import _is_external
from app.services.shift_day_weight import SHIFT_AM, SHIFT_FULL, SHIFT_PM, to_local_datetime
from app.services.staff_assignment_stats_service import SOURCE_LABELS, StaffAssignmentStatsService, _staff_identity_map

TEAM_TECH = 'tech'
TEAM_EXTERNAL = 'external'
VALID_TEAMS = frozenset({TEAM_TECH, TEAM_EXTERNAL})
MAX_BOARD_DAYS = 62
WEEKDAY_LABELS = ('T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN')
SESSION_NOTE_MARK = '[Phiên OT]'
DOT_RE = re.compile(r'\(Đợt (\d+)\)')

OT_SOURCE = {
    'MAINTENANCE': 'maintenance',
    'INCIDENT': 'incident',
    'CONSTRUCTION': 'construction',
    'REPAIR': 'repair',
    'PROJECT_TASK': 'project_task',
}
# Bảng chấm công: nghỉ cả ngày / nửa buổi (cùng luật HROverviewService)
LEAVE_STATUS = {'LEAVE': 'full', 'MORNING': 'half', 'AFTERNOON': 'half',
                'COMP': 'full', 'COMP_MORNING': 'half', 'COMP_AFTERNOON': 'half'}  # nghỉ bù cũng vắng mặt


def team_of(user) -> str:
    return TEAM_EXTERNAL if _is_external(getattr(user, 'department', None)) else TEAM_TECH


def _iso_days(date_from: date, date_to: date) -> list[str]:
    return [(date_from + timedelta(days=i)).isoformat() for i in range((date_to - date_from).days + 1)]


def _merge_shift(a: str | None, b: str | None) -> str | None:
    """Hai ô cùng người / ngày / việc (vd. hai Công việc dự án) → ca rộng hơn; S + C = N."""
    if not a:
        return b
    if not b or a == b:
        return a
    return SHIFT_FULL


def _row_key(row: dict) -> tuple:
    """Phiếu gốc của dòng (khóa lưới / OT / giờ phiếu)."""
    return (row.get('source'), row.get('source_id'))


def _site_key(row: dict) -> str:
    return f"id{row['site_id']}" if row.get('site_id') else (row.get('site_name') or '').strip().casefold()


def _job_key(row: dict) -> tuple:
    """Việc hiển thị: dự án = 1 việc / dự án; bảo trì cùng công trình = 1 việc (các hệ thống gom lại,
    như Thống kê KPI và lịch cũ); còn lại = 1 phiếu."""
    if row.get('source') == 'project' and row.get('project_id') is not None:
        return ('project', row['project_id'])
    if row.get('source') == 'maintenance':
        return ('maintenance', _site_key(row))
    return _row_key(row)


def _key_str(key: tuple) -> str:
    return f'{key[0]}:{key[1]}'


def _load_shifts(rows: list[dict], date_from: date, date_to: date, to_canon: dict) -> dict:
    """{(job_key, user_id, iso): shift} đọc thẳng từ các bảng lưới theo ngày."""
    from app.models import (
        ConstructionWorkDailyStaffing,
        PersonnelTask,
        PersonnelTaskDailyStaffing,
        ProjectTaskDailyStaffing,
        RepairDailyStaffing,
    )

    ids: dict[str, set] = defaultdict(set)
    task_project: dict[int, int] = {}
    for row in rows:
        sid = row.get('source_id')
        if sid is None or sid < 0:
            continue
        ids[row['source']].add(sid)
        if row['source'] == 'project' and row.get('project_id') is not None:
            task_project[sid] = row['project_id']

    out: dict = {}

    def put(key, uid, work_date, shift):
        k = (key, to_canon.get(uid, uid), work_date.isoformat())
        out[k] = _merge_shift(out.get(k), shift or SHIFT_FULL)

    rng = {'work_date__gte': date_from, 'work_date__lte': date_to}
    if ids['maintenance']:
        for fk, uid, wd, shift in PersonnelTaskDailyStaffing.objects.filter(
            personnel_task_id__in=ids['maintenance'], **rng,
        ).values_list('personnel_task_id', 'user_id', 'work_date', 'shift'):
            put(('maintenance', fk), uid, wd, shift)
    if ids['incident']:
        pt_incident = dict(
            PersonnelTask.objects.filter(incident_id__in=ids['incident']).values_list('id', 'incident_id')
        )
        for fk, uid, wd, shift in PersonnelTaskDailyStaffing.objects.filter(
            personnel_task_id__in=list(pt_incident), **rng,
        ).values_list('personnel_task_id', 'user_id', 'work_date', 'shift'):
            put(('incident', pt_incident[fk]), uid, wd, shift)
    if ids['construction']:
        for fk, uid, wd, shift in ConstructionWorkDailyStaffing.objects.filter(
            construction_work_id__in=ids['construction'], **rng,
        ).values_list('construction_work_id', 'user_id', 'work_date', 'shift'):
            put(('construction', fk), uid, wd, shift)
    if ids['repair']:
        for fk, uid, wd, shift in RepairDailyStaffing.objects.filter(
            repair_id__in=ids['repair'], **rng,
        ).values_list('repair_id', 'user_id', 'work_date', 'shift'):
            put(('repair', fk), uid, wd, shift)
    if ids['project']:
        for fk, uid, wd, shift in ProjectTaskDailyStaffing.objects.filter(
            task_id__in=ids['project'], **rng,
        ).values_list('task_id', 'user_id', 'work_date', 'shift'):
            if fk in task_project:
                put(('project', task_project[fk]), uid, wd, shift)
    return out


def _load_windows(rows: list[dict]) -> dict:
    """{job_key: (bắt đầu, kết thúc)} giờ local của phiếu — để hiện giờ ở ngày đầu / cuối."""
    from app.models import ConstructionWork, Incident, PersonnelTask, Repair

    ids: dict[str, set] = defaultdict(set)
    for row in rows:
        if row.get('source_id') is not None and row['source_id'] > 0:
            ids[row['source']].add(row['source_id'])
    out: dict = {}
    for pk, start, end in PersonnelTask.objects.filter(id__in=ids['maintenance']).values_list(
        'id', 'execution_date', 'end_date',
    ):
        out[('maintenance', pk)] = (to_local_datetime(start), to_local_datetime(end))
    for pk, start, end in Incident.objects.filter(id__in=ids['incident']).values_list(
        'id', 'execution_start', 'execution_end',
    ):
        out[('incident', pk)] = (to_local_datetime(start), to_local_datetime(end))
    for pk, start, end in ConstructionWork.objects.filter(id__in=ids['construction']).values_list(
        'id', 'start_date', 'end_date',
    ):
        out[('construction', pk)] = (to_local_datetime(start), to_local_datetime(end))
    for pk, start, actual, expected in Repair.objects.filter(id__in=ids['repair']).values_list(
        'id', 'receive_date', 'actual_return_date', 'expected_return_date',
    ):
        out[('repair', pk)] = (to_local_datetime(start), to_local_datetime(actual or expected))
    return out


def _load_plan_cells(date_from: date, date_to: date) -> list:
    from app.models import OvertimePlanCell
    from app.services import ot_plan

    if not ot_plan.table_ready():
        return []
    return list(OvertimePlanCell.objects.filter(work_date__gte=date_from, work_date__lte=date_to).values(
        'source_type', 'source_id', 'project_task_id', 'user_id', 'work_date', 'planned_start', 'planned_end',
    ))


def _attach_plan_cells(cells, rows, jobs, job_for, to_canon, user_map) -> None:
    """Gắn ô Tăng ca vào việc của ngày: người đã có trên việc → `ot_plan`; chưa có → thêm `ot_only`.
    Việc chưa có trong ngày (cả đội chỉ làm ngoài giờ) dựng từ một dòng bất kỳ của phiếu (thường người phụ trách)."""
    template: dict = {}
    for row in rows:
        template.setdefault(_row_key(row), row)
        if row.get('source') == 'project' and row.get('project_id') is not None:
            template.setdefault(('project_of', row['project_id']), row)
    for cell in cells:
        kind, sid = cell['source_type'], cell['source_id']
        if kind == 'project':
            row = template.get(('project', cell['project_task_id'])) or template.get(('project_of', sid))
        else:
            row = template.get((kind, sid))
        if row is None:
            continue
        iso = cell['work_date'].isoformat()
        job = job_for(iso, row)
        uid = to_canon.get(cell['user_id'], cell['user_id'])
        entry = job['people'].get(uid)
        if entry is None:
            entry = {**_person(user_map.get(uid), uid), 'lead': False, 'worker': True, 'shift': None, 'ot': None,
                     'ot_only': True}
            job['people'][uid] = entry
        start = cell['planned_start'].strftime('%H:%M') if cell['planned_start'] else None
        end = cell['planned_end'].strftime('%H:%M') if cell['planned_end'] else None
        prev = entry.get('ot_plan')
        entry['ot_plan'] = {
            'start': min(filter(None, [start, prev and prev['start']]), default=None),
            'end': max(filter(None, [end, prev and prev['end']]), default=None),
        }


def _person(user, uid: int) -> dict:
    return {
        'user_id': uid,
        'full_name': (getattr(user, 'full_name', None) or getattr(user, 'username', None) or f'#{uid}') if user else f'#{uid}',
        'employee_code': getattr(user, 'employee_code', None) if user else None,
        'team': team_of(user) if user else TEAM_TECH,
    }


def _roster(team: str) -> list:
    from app.models import User

    qs = User.objects.filter(status='active', is_terminated=False).only(
        'id', 'full_name', 'username', 'employee_code', 'department',
    )
    out = []
    for user in qs:
        dept = (user.department or '').strip().casefold()
        if team == TEAM_EXTERNAL and dept == 'đội ngoài':
            out.append(user)
        elif team == TEAM_TECH and dept == 'kỹ thuật':
            out.append(user)
    # Tài khoản đăng nhập đã liên kết hồ sơ (User.staff_profile) = cùng một người với hồ sơ đó:
    # quy về hồ sơ (như việc trên lịch), nếu không người đang có việc vẫn hiện "chưa có việc" và tên bị lặp.
    identity = _staff_identity_map([u.id for u in out])
    missing = {identity[u.id] for u in out} - {u.id for u in out}
    profiles = {
        u.id: u for u in User.objects.filter(id__in=missing, status='active', is_terminated=False).only(
            'id', 'full_name', 'username', 'employee_code', 'department',
        )
    } if missing else {}
    by_id = {u.id: u for u in out}
    seen = set()
    canonical = []
    for user in out:
        cid = identity.get(user.id, user.id)
        person = by_id.get(cid) or profiles.get(cid) or user
        if person.id in seen:
            continue
        seen.add(person.id)
        canonical.append(person)
    return canonical


def build_board(
    *,
    date_from: date,
    date_to: date,
    team: str = TEAM_TECH,
    user_ids: list[int] | None = None,
    sources: set[str] | None = None,
    scope_user_ids: set[int] | None = None,
) -> dict:
    """
    scope_user_ids: vai trò giới hạn (kỹ thuật viên, QL dự án) chỉ thấy việc có mình.
    """
    from app.models import OvertimeRecord, PublicHoliday, ProjectTask, Timesheet, WorkScheduleSettings

    if date_to < date_from:
        date_from, date_to = date_to, date_from
    if (date_to - date_from).days >= MAX_BOARD_DAYS:
        date_to = date_from + timedelta(days=MAX_BOARD_DAYS - 1)
    team = team if team in VALID_TEAMS else TEAM_TECH
    days_iso = _iso_days(date_from, date_to)
    in_range = set(days_iso)

    plan_cells = _load_plan_cells(date_from, date_to) if team == TEAM_TECH else []
    # Phiếu chỉ có ô Tăng ca trong khoảng xem (lưới không ai có ca): collect_rows vẫn giữ dòng phụ trách
    # làm dòng mẫu cho _attach_plan_cells — trước đây phiếu bị loại, xem 1 ngày thì việc chỉ OT biến mất
    rows = StaffAssignmentStatsService.collect_rows(
        date_from=date_from, date_to=date_to, sources=sources,
        keep_visible={(c['source_type'], c['source_id']) for c in plan_cells},
    )
    ot_records = list(
        OvertimeRecord.objects.filter(work_date__gte=date_from, work_date__lte=date_to).values(
            'employee_id', 'source_type', 'source_id', 'work_date', 'ot_hours', 'ot_start_time',
            'ot_end_time', 'note',
        )
    ) if team == TEAM_TECH else []

    raw_ids = sorted(
        {r['user_id'] for r in rows if r.get('user_id')} | {r['employee_id'] for r in ot_records}
        | {c['user_id'] for c in plan_cells}
    )
    user_map, to_canon, linked = StaffAssignmentStatsService._canonical_user_map(raw_ids)
    for row in rows:
        if row.get('user_id') is not None:
            row['user_id'] = to_canon.get(row['user_id'], row['user_id'])

    if scope_user_ids is not None:
        scope = {to_canon.get(uid, uid) for uid in scope_user_ids}
        visible_keys = {_job_key(r) for r in rows if r.get('user_id') in scope}
        # Người chỉ có ô Tăng ca (không có ca trên lưới) cũng thấy việc đó
        own_cells = {
            (c['source_type'], c['source_id']) for c in plan_cells
            if to_canon.get(c['user_id'], c['user_id']) in scope
        }
        visible_keys |= {
            _job_key(r) for r in rows
            if _row_key(r) in own_cells
            or (r.get('source') == 'project' and ('project', r.get('project_id')) in own_cells)
        }
        rows = [r for r in rows if _job_key(r) in visible_keys]

    shifts = _load_shifts(rows, date_from, date_to, to_canon)
    windows = _load_windows(rows)
    job_windows: dict = {}

    # ── Ngày → việc → người ──
    jobs: dict[tuple, dict] = {}  # (iso, job_key) → job

    def job_for(iso: str, row: dict) -> dict:
        key = _job_key(row)
        job = jobs.get((iso, key))
        if job is None:
            is_project = key[0] == 'project'
            is_maint = key[0] == 'maintenance'
            job = {
                'key': _key_str(key),
                'source': key[0],
                'source_label': SOURCE_LABELS.get(key[0], key[0]),
                'source_id': row.get('source_id') if not (is_project or is_maint) else None,
                'project_id': row.get('project_id'),
                'title': (
                    row.get('project_name') if is_project
                    else (f"Bảo trì — {row['site_name']}" if is_maint and row.get('site_name') else row.get('title'))
                ) or row.get('title') or '',
                'site_id': row.get('site_id'),
                'site_name': row.get('site_name'),
                'system_type_name': None if is_maint else row.get('system_type_name'),
                'systems': [],
                'dots': [],
                'status': row.get('status'),
                'status_label': row.get('status_label'),
                'status_bucket': row.get('status_bucket'),
                'detail_path': f"/projects/{row['project_id']}?tab=staffing" if is_project else row.get('detail_path'),
                'time_label': None,
                'task_titles': [],
                'task_ids': [],
                'people': {},
            }
            jobs[(iso, key)] = job
            job_windows[(iso, key)] = windows.get(_row_key(row))
        if key[0] in ('project', 'maintenance') and row.get('source_id') and row['source_id'] > 0:
            if row['source_id'] not in job['task_ids']:
                job['task_ids'].append(row['source_id'])
                if key[0] == 'project':
                    job['task_titles'].append(row.get('title') or '')
                else:
                    # Nhãn từng phiếu bảo trì của việc gom (chip chọn phiếu trong Xem nhanh): hệ thống · Đợt N
                    dot_match = DOT_RE.search(row.get('title') or '')
                    job['task_titles'].append(' · '.join(x for x in (
                        row.get('system_type_name'),
                        f'Đợt {dot_match.group(1)}' if dot_match else None,
                    ) if x))
        if key[0] == 'maintenance':
            system = row.get('system_type_name')
            if system and system not in job['systems']:
                job['systems'].append(system)
                job['system_type_name'] = ', '.join(job['systems'])
            dot = DOT_RE.search(row.get('title') or '')
            if dot and int(dot.group(1)) not in job['dots']:
                job['dots'].append(int(dot.group(1)))
                base = f"Bảo trì — {row['site_name']}" if row.get('site_name') else 'Bảo trì'
                job['title'] = f"{base} (Đợt {', '.join(str(d) for d in sorted(job['dots']))})"
        return job

    def add_person(job: dict, row: dict, iso: str, *, with_shift: bool) -> None:
        uid = row['user_id']
        entry = job['people'].get(uid)
        if entry is None:
            entry = {**_person(user_map.get(uid), uid), 'lead': False, 'worker': False, 'shift': None, 'ot': None}
            job['people'][uid] = entry
        if row.get('role') == 'lead':
            entry['lead'] = True
        else:
            entry['worker'] = True
        if with_shift:
            entry['shift'] = _merge_shift(entry['shift'], shifts.get((_row_key(row), uid, iso)) or SHIFT_FULL)

    pending_leads = []
    for row in rows:
        if not row.get('user_id'):
            continue
        weights = {d: w for d, w in (row.get('day_weights') or {}).items() if d in in_range and (w or 0) > 0}
        if weights:
            for iso in weights:
                add_person(job_for(iso, row), row, iso, with_shift=True)
        elif row.get('credit_only'):
            pending_leads.append(row)
        else:
            # Phiếu chưa có lưới theo ngày (dữ liệu cũ): có mặt cả khoảng phiếu, không rõ ca
            start = date.fromisoformat(row['date_from']) if row.get('date_from') else date_from
            end = date.fromisoformat(row['date_to']) if row.get('date_to') else start
            for iso in _iso_days(max(start, date_from), min(end, date_to)) if start <= date_to and end >= date_from else []:
                add_person(job_for(iso, row), row, iso, with_shift=False)
    # Ô Tăng ca (OvertimePlanCell): người chỉ làm ngoài giờ (không có ca trên lưới) vẫn hiện trên việc —
    # `ot_only` (không vẽ thanh giờ hành chính), mọi người có ô thì kèm `ot_plan` {start, end} (thẻ Đội kỹ thuật hôm nay)
    if plan_cells:
        _attach_plan_cells(plan_cells, rows, jobs, job_for, to_canon, user_map)

    # Người phụ trách không có tên trên lưới: hiện "PT" ở những ngày việc có người làm
    # (sau ô Tăng ca: việc cả đội chỉ làm ngoài giờ cũng có PT)
    for row in pending_leads:
        key = _job_key(row)
        for (iso, k), job in list(jobs.items()):
            if k == key:
                add_person(job, row, iso, with_shift=False)

    # Dự án: trạng thái theo dự án (không theo Công việc đầu tiên), tiêu đề = mã, hệ thống —
    # cùng luật Dashboard / Bảng công việc (services/project_day_display.py)
    from app.services.project_day_display import (
        day_hours, day_range, project_display, project_title, range_label, shift_label,
    )

    project_meta = project_display(
        {job['project_id'] for job in jobs.values() if job['source'] == 'project' and job.get('project_id')}
    )
    for (j_iso, _k), job in jobs.items():
        meta = project_meta.get(job.get('project_id')) if job['source'] == 'project' else None
        if not meta:
            if job['source'] != 'project':
                # Giờ phiếu ở ngày đầu / cuối, phía còn lại (và ngày giữa) theo ca trên lưới + Cài đặt OT ngày đó —
                # trước đây ngày giữa không có giờ, Dashboard tự lấp 08:00–17:00 (sai Thứ 7)
                start, end = job_windows.get((j_iso, _k)) or (None, None)
                job['time_label'] = range_label(day_range(
                    date.fromisoformat(j_iso), start, end,
                    [p['shift'] for p in job['people'].values() if p.get('shift')],
                ))
            continue
        job['title'] = project_title(meta['code'], meta['name'], job.get('site_name') or meta['site_name'])
        job['project_code'] = meta['code']
        job['project_name'] = meta['name']
        job['system_type_name'] = ', '.join(meta['systems']) or None
        job['status'] = meta['status']
        job['status_label'] = meta['status_label']
        job['status_bucket'] = 'completed' if meta['status'] == 'completed' else 'in_progress'
        # Giờ theo ca trên lưới + giờ hành chính của Cài đặt OT ngày đó
        job['shift_label'] = shift_label(
            (p['shift'] for p in job['people'].values() if p.get('shift')), date.fromisoformat(j_iso),
        )
        # time_label dạng «08:00–11:30» → thanh timeline Dashboard vẽ đúng giờ Cài đặt OT
        # (chỉ khi mọi người cùng ca — ca khác nhau thì timeline vẽ theo ca từng người)
        same_shift = len({p['shift'] for p in job['people'].values() if p.get('shift')}) <= 1
        if same_shift and ':' in job['shift_label'] and not job.get('time_label'):
            job['time_label'] = job['shift_label']

    # Việc trong ngày chỉ có người làm Tăng ca (không ai có ca giờ hành chính; người phụ trách «PT» không tính)
    # → `ot_only` + giờ = giờ Tăng ca, không phải khung giờ hành chính cả ngày
    for job in jobs.values():
        workers = [p for p in job['people'].values() if p.get('worker') or p.get('shift')]
        if not workers or not all(p.get('ot_only') for p in workers):
            continue
        job['ot_only'] = True
        starts = [p['ot_plan']['start'] for p in workers if (p.get('ot_plan') or {}).get('start')]
        ends = [p['ot_plan']['end'] for p in workers if (p.get('ot_plan') or {}).get('end')]
        if starts:
            job['time_label'] = f"{min(starts)}–{max(ends)}" if ends else f"từ {min(starts)}"
            job['shift_label'] = job['time_label']

    # ── OT của Chấm công ──
    project_of_task = {}
    task_ids = {r['source_id'] for r in ot_records if r['source_type'] == 'PROJECT_TASK'}
    if task_ids:
        project_of_task = dict(ProjectTask.objects.filter(id__in=task_ids).values_list('id', 'project_id'))
    maint_job_key = {r['source_id']: _job_key(r) for r in rows if r.get('source') == 'maintenance'}
    jobs_by_person_day: dict[tuple, list] = defaultdict(list)
    for (iso, _key), job in jobs.items():
        for uid in job['people']:
            jobs_by_person_day[(uid, iso)].append(job)
    unmatched_ot: dict[str, list] = defaultdict(list)
    for rec in ot_records:
        uid = to_canon.get(rec['employee_id'], rec['employee_id'])
        iso = rec['work_date'].isoformat()
        kind = OT_SOURCE.get(rec['source_type'])
        if kind == 'project_task':
            key = ('project', project_of_task.get(rec['source_id']))
        elif kind == 'maintenance':
            key = maint_job_key.get(rec['source_id'], (kind, rec['source_id']))
        else:
            key = (kind, rec['source_id'])
        ot = {
            'hours': float(rec['ot_hours'] or 0),
            'start': rec['ot_start_time'].strftime('%H:%M') if rec['ot_start_time'] else None,
            'end': rec['ot_end_time'].strftime('%H:%M') if rec['ot_end_time'] else None,
            'from_session': str(rec['note'] or '').startswith(SESSION_NOTE_MARK),
        }
        job = jobs.get((iso, key))
        person = job['people'].get(uid) if job else None
        if person is None:
            same_day = jobs_by_person_day.get((uid, iso)) or []
            person = same_day[0]['people'][uid] if same_day else None
        if person is None:
            user = user_map.get(uid)
            if user and team_of(user) == team:
                unmatched_ot[iso].append({**_person(user, uid), 'ot': ot, 'source': kind, 'source_id': rec['source_id']})
            continue
        if person['ot']:
            person['ot'] = {
                'hours': round(person['ot']['hours'] + ot['hours'], 2),
                'start': min(filter(None, [person['ot']['start'], ot['start']]), default=None),
                'end': max(filter(None, [person['ot']['end'], ot['end']]), default=None),
                'from_session': person['ot']['from_session'] or ot['from_session'],
            }
        else:
            person['ot'] = ot

    # ── Nghỉ phép (Kỹ thuật) ──
    leaves: dict[tuple, str] = {}
    if team == TEAM_TECH:
        months = {(int(d[:4]), int(d[5:7])) for d in days_iso}
        ts_ids = set(to_canon.values()) | {u.id for u in _roster(TEAM_TECH)}
        for year, month in months:
            for uid, day, status in Timesheet.objects.filter(
                year=year, month=month, employee_id__in=ts_ids, status__in=list(LEAVE_STATUS),
            ).values_list('employee_id', 'day', 'status'):
                try:
                    iso = date(year, month, day).isoformat()
                except ValueError:
                    continue
                if iso in in_range:
                    leaves[(uid, iso)] = status

    # ── Lọc theo đội / người ──
    selected = {to_canon.get(uid, uid) for uid in (user_ids or [])}
    holidays = dict(
        (d.isoformat(), name) for d, name in PublicHoliday.objects.filter(
            date__gte=date_from, date__lte=date_to,
        ).values_list('date', 'name')
    )
    settings = WorkScheduleSettings.objects.first()
    saturday_off = bool(settings and settings.saturday_off)
    sunday_off = not settings or settings.sunday_off
    today_iso = date.today().isoformat()

    # Dấu hiện trường (ảnh, «Đã làm ngày này») theo phiếu của từng việc — chỉ đọc
    from app.services.field_presence import merge_marks, presence_marks

    def _job_refs(job: dict) -> set:
        if job['source'] == 'project':
            return {('project', job['project_id'])} if job.get('project_id') else set()
        if job['source'] == 'maintenance':
            return {('maintenance', tid) for tid in job['task_ids']}
        return {(job['source'], job['source_id'])} if job.get('source_id') else set()

    field_marks = presence_marks(
        {ref for job in jobs.values() for ref in _job_refs(job)}, date_from, date_to,
    )
    # Việc / ngày do phiếu OT quản lý: Lịch công tác không cho ghi giờ OT kiểu cũ (Bảng OT bỏ qua), chỉ xem phiếu
    from app.services.ot_sync_rules import managed_scope, scope_covers

    ot_scope = managed_scope()
    for (j_iso, _key), job in jobs.items():
        job['field'] = merge_marks(field_marks, _job_refs(job), j_iso)
        job['ot_managed'] = scope_covers(ot_scope, _job_refs(job), date.fromisoformat(j_iso))

    day_out = []
    person_days: dict[int, dict] = defaultdict(dict)
    people_info: dict[int, dict] = {}
    for iso in days_iso:
        d = date.fromisoformat(iso)
        day_jobs = []
        for (j_iso, _key), job in jobs.items():
            if j_iso != iso:
                continue
            members = [
                p for p in job['people'].values()
                if p['team'] == team and (not selected or p['user_id'] in selected)
            ]
            if not members:
                continue
            leads_all = [p['full_name'] for p in job['people'].values() if p['lead']]
            members.sort(key=lambda p: (not p['lead'], p['full_name']))
            # Lộ trình A1: người của đội kia cùng việc (tab Kỹ thuật hiện «+N đội ngoài» và ngược lại)
            other_team = sum(1 for p in job['people'].values() if p['team'] != team)
            day_jobs.append({**job, 'people': members, 'leads': leads_all, 'other_team_count': other_team})
            for p in members:
                people_info[p['user_id']] = {k: p[k] for k in ('user_id', 'full_name', 'employee_code', 'team')}
                cell = person_days[p['user_id']].setdefault(iso, {'shift': None, 'jobs': 0, 'lead_only': True, 'ot_hours': 0.0})
                cell['jobs'] += 1
                if p.get('ot_only'):
                    cell['ot_only'] = True  # có việc chỉ làm Tăng ca (ô «OT» trên bảng Theo người)
                if (p['worker'] or p['shift']) and not p.get('ot_only'):
                    cell['lead_only'] = False
                    cell['shift'] = _merge_shift(cell['shift'], p['shift'] or SHIFT_FULL)
                if p['ot']:
                    cell['ot_hours'] = round(cell['ot_hours'] + p['ot']['hours'], 2)
        day_jobs.sort(key=lambda j: (j['source_label'], j['site_name'] or '', j['title']))
        ot_unmatched = [
            o for o in unmatched_ot.get(iso, []) if not selected or o['user_id'] in selected
        ]
        for o in ot_unmatched:
            people_info.setdefault(o['user_id'], {k: o[k] for k in ('user_id', 'full_name', 'employee_code', 'team')})
            cell = person_days[o['user_id']].setdefault(iso, {'shift': None, 'jobs': 0, 'lead_only': True, 'ot_hours': 0.0})
            cell['ot_hours'] = round(cell['ot_hours'] + o['ot']['hours'], 2)
        people_on_day = {p['user_id'] for j in day_jobs for p in j['people']}
        day_out.append({
            'date': iso,
            'weekday': WEEKDAY_LABELS[d.weekday()],
            'is_today': iso == today_iso,
            'is_off_day': (d.weekday() == 6 and sunday_off) or (d.weekday() == 5 and saturday_off),
            'holiday': holidays.get(iso),
            'jobs': day_jobs,
            'ot_unmatched': ot_unmatched,
            'people_count': len(people_on_day),
            'person_days': round(sum(
                0.5 if cell['shift'] in (SHIFT_AM, SHIFT_PM) else 1.0
                for uid in people_on_day
                for cell in [person_days[uid][iso]] if not cell['lead_only']
            ), 2),
            'ot_hours': round(sum(person_days[uid][iso]['ot_hours'] for uid in person_days if iso in person_days[uid]), 2),
        })

    # Bảng theo người: cả người trong đội không có việc nào (để thấy ai còn trống)
    roster = _roster(team)
    for user in roster:
        if selected and user.id not in selected:
            continue
        people_info.setdefault(user.id, _person(user, user.id))
    people_out = []
    for uid, info in people_info.items():
        cells = {}
        for iso in days_iso:
            cell = person_days.get(uid, {}).get(iso)
            leave_type = leaves.get((uid, iso))
            if cell or leave_type:
                # leave = full / half (như cũ); leave_type = mã ô bảng công gốc (LEAVE, MORNING, AFTERNOON,
                # COMP, COMP_MORNING, COMP_AFTERNOON) — phân biệt nghỉ phép / nghỉ bù và buổi (2026-11-13)
                cells[iso] = {
                    **(cell or {'shift': None, 'jobs': 0, 'lead_only': False, 'ot_hours': 0.0}),
                    'leave': LEAVE_STATUS.get(leave_type) if leave_type else None,
                    'leave_type': leave_type,
                }
        worked = [c for c in cells.values() if c.get('jobs') and not c.get('lead_only')]
        people_out.append({
            **info,
            'cells': cells,
            'work_days': round(sum(0.5 if c['shift'] in (SHIFT_AM, SHIFT_PM) else 1.0 for c in worked), 2),
            'ot_hours': round(sum(c.get('ot_hours') or 0 for c in cells.values()), 2),
        })
    people_out.sort(key=lambda p: (p['employee_code'] or '~', p['full_name']))

    scheduled = {p['user_id'] for d in day_out for j in d['jobs'] for p in j['people']}
    roster_ids = {u.id for u in roster}
    return {
        'date_from': date_from.isoformat(),
        'date_to': date_to.isoformat(),
        'team': team,
        'ot_managed_from': ot_scope.start.isoformat() if ot_scope.start else None,
        'days': day_out,
        'people': people_out,
        # Khung ca từng ngày theo Cài đặt OT (phút) — timeline «Đội kỹ thuật hôm nay» quy ca ra giờ bằng số này
        'day_hours': {
            iso: {k: list(v) for k, v in hours.items()}
            for iso in days_iso if (hours := day_hours(date.fromisoformat(iso)))
        },
        'summary': {
            'jobs': len({j['key'] for d in day_out for j in d['jobs']}),
            'job_days': sum(len(d['jobs']) for d in day_out),
            'scheduled_people': len(scheduled),
            'roster': len(roster_ids),
            'idle_people': len(roster_ids - scheduled),
            'person_days': round(sum(d['person_days'] for d in day_out), 2),
            'ot_hours': round(sum(d['ot_hours'] for d in day_out), 2),
            'ot_unmatched': sum(len(d['ot_unmatched']) for d in day_out),
        },
    }
