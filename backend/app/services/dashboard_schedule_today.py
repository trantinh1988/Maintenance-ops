"""
Dashboard card "Lịch công tác" — payload gọn cho 1 ngày.

Tránh pattern FE cũ: nhiều trang /personnel/tasks/?full=1 + expand client.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

from django.db.models import Q
from django.utils import timezone

from app.models import (
    ConstructionWork,
    ConstructionWorkDailyStaffing,
    Incident,
    PersonnelTask,
    PersonnelTaskDailyStaffing,
    Repair,
    RepairDailyStaffing,
    User,
    UserBuildingAssignment,
)

MAX_ITEMS = 100
SKIP_STATUSES = frozenset({'paused', 'cancelled', 'deleted', 'inactive'})


def _day_bounds(day: date):
    """(đầu ngày, đầu ngày hôm sau) theo giờ địa phương.

    Lọc cột datetime bằng mốc giờ thay vì `__date`: `__date` cần bảng múi giờ của
    MySQL (CONVERT_TZ trả NULL khi thiếu → lịch hôm nay trống).
    """
    tz = timezone.get_current_timezone()
    start = timezone.make_aware(datetime.combine(day, time.min), tz)
    end = timezone.make_aware(datetime.combine(day + timedelta(days=1), time.min), tz)
    return start, end


def _active_on_day_q(start_field: str, end_field: str, day: date) -> Q:
    """Việc chạm ngày `day`: không có giờ kết thúc = bắt đầu trong ngày; có = bắt đầu ≤ ngày ≤ kết thúc."""
    lo, hi = _day_bounds(day)
    return Q(**{f'{end_field}__isnull': True, f'{start_field}__gte': lo, f'{start_field}__lt': hi}) | Q(
        **{f'{end_field}__isnull': False, f'{start_field}__lt': hi, f'{end_field}__gte': lo}
    )


def _to_local_date(value) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            return timezone.localtime(value).date()
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        try:
            if 'T' in raw:
                dt = datetime.fromisoformat(raw.replace('Z', '+00:00'))
                if timezone.is_aware(dt):
                    return timezone.localtime(dt).date()
                return dt.date()
            return date.fromisoformat(raw[:10])
        except ValueError:
            return None
    return None


def _iso(value) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            value = timezone.localtime(value)
        return value.isoformat(timespec='seconds')
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def _normalize_key_text(value) -> str:
    try:
        import unicodedata
        return ' '.join(unicodedata.normalize('NFKC', str(value or '')).split()).strip().lower()
    except Exception:
        return ' '.join(str(value or '').split()).strip().lower()


def _excluded_set(raw) -> Set[str]:
    if not raw:
        return set()
    if isinstance(raw, list):
        return {str(d)[:10] for d in raw if d}
    return set()


def _day_bounds(day: date) -> Tuple[datetime, datetime]:
    tz = timezone.get_current_timezone()
    start = timezone.make_aware(datetime.combine(day, time.min), tz)
    end = timezone.make_aware(datetime.combine(day, time.max.replace(microsecond=0)), tz)
    return start, end


def _day_window(
    day: date,
    range_start: Optional[datetime],
    range_end: Optional[datetime],
    users: Optional[Sequence[dict]] = None,
) -> Tuple[str, str]:
    """Khung giờ hiển thị cho đúng 1 ngày: giờ phiếu ở ngày đầu / cuối, phía còn lại theo ca trên lưới và giờ
    hành chính của Cài đặt OT ngày đó (`project_day_display.day_range` — cùng Lịch công tác / timeline đội)."""
    from app.services.project_day_display import day_range

    lo, hi = day_range(day, range_start, range_end, [u.get('shift') for u in users or []])
    day_str = day.isoformat()
    return f'{day_str}T{lo // 60:02d}:{lo % 60:02d}:00', f'{day_str}T{hi // 60:02d}:{hi % 60:02d}:00'


def _building_key(building_id, building_name: str) -> str:
    if building_id not in (None, ''):
        return f'id:{building_id}'
    return f'name:{_normalize_key_text(building_name)}'


def _merge_users(existing: List[dict], incoming: Sequence[dict]) -> None:
    seen = {u.get('user_id') for u in existing if u.get('user_id') is not None}
    for u in incoming:
        uid = u.get('user_id')
        if uid is None or uid in seen:
            continue
        seen.add(uid)
        existing.append(u)


def _users_display(user_names: List[dict]) -> Optional[str]:
    names = [u.get('user_name') for u in user_names if u.get('user_name')]
    return ', '.join(names) if names else None


def _load_user_names(user_ids: Iterable[int]) -> Dict[int, str]:
    ids = {int(uid) for uid in user_ids if uid is not None}
    if not ids:
        return {}
    out = {}
    for u in User.objects.filter(id__in=ids).only('id', 'full_name', 'username'):
        out[u.id] = (u.full_name or u.username or f'User {u.id}').strip()
    return out


def _hhmm(value) -> Optional[str]:
    return value.strftime('%H:%M') if value else None


def _load_ot_plan_users(day: date) -> Dict[tuple, List[dict]]:
    """Ô Tăng ca hôm nay (`OvertimePlanCell`) theo phiếu: (source_type, source_id) → người;
    dự án theo Công việc: ('project_task', task_id). Người chỉ làm ngoài giờ không có ca trên lưới nên
    trước đây việc «chỉ OT» không hiện ở Việc hôm nay."""
    from app.models import OvertimePlanCell
    from app.services import ot_plan

    if not ot_plan.table_ready():
        return {}
    cells = list(OvertimePlanCell.objects.filter(work_date=day).values(
        'source_type', 'source_id', 'project_task_id', 'user_id', 'planned_start', 'planned_end',
    ))
    if not cells:
        return {}
    names = _load_user_names(c['user_id'] for c in cells)
    out: Dict[tuple, List[dict]] = defaultdict(list)
    for c in cells:
        if c['source_type'] == 'project':
            key = ('project_task', c['project_task_id']) if c['project_task_id'] else ('project', c['source_id'])
        else:
            key = (c['source_type'], c['source_id'])
        out[key].append({
            'user_id': c['user_id'],
            'user_name': names.get(c['user_id']) or f"User {c['user_id']}",
            'shift': None,
            'ot_only': True,
            'ot_plan': {'start': _hhmm(c['planned_start']), 'end': _hhmm(c['planned_end'])},
        })
    return dict(out)


def _with_ot_users(users: Sequence[dict], extra: Sequence[dict]) -> List[dict]:
    """Gộp người có ô Tăng ca: chưa có trên việc → thêm `ot_only`; đã có (có ca) → chỉ gắn `ot_plan`."""
    out = [dict(u) for u in users]
    if not extra:
        return out
    by_id = {u.get('user_id'): u for u in out if u.get('user_id') is not None}
    for e in extra:
        cur = by_id.get(e['user_id'])
        if cur is None:
            cur = dict(e)
            out.append(cur)
            by_id[e['user_id']] = cur
        elif not cur.get('ot_only'):
            cur['ot_plan'] = dict(e['ot_plan'])
            continue
        prev = cur.get('ot_plan') or {}
        cur['ot_plan'] = {
            'start': min(filter(None, [prev.get('start'), e['ot_plan']['start']]), default=None),
            'end': max(filter(None, [prev.get('end'), e['ot_plan']['end']]), default=None),
        }
    return out


def _ot_window(day: date, users: Sequence[dict]) -> Optional[Tuple[str, str]]:
    """Cả việc chỉ có người làm Tăng ca hôm nay → khung giờ = giờ Tăng ca (không phải giờ hành chính)."""
    if not users or not all(u.get('ot_only') for u in users):
        return None
    starts = [u['ot_plan']['start'] for u in users if (u.get('ot_plan') or {}).get('start')]
    if not starts:
        return None
    start = min(starts)
    ends = [u['ot_plan']['end'] for u in users if (u.get('ot_plan') or {}).get('end')]
    # Qua đêm (giờ xong < giờ bắt đầu) → dòng hôm nay kết thúc cuối ngày
    end = max(ends) if ends and max(ends) > start else '23:59'
    day_str = day.isoformat()
    return f'{day_str}T{start}:00', f'{day_str}T{end}:00'


def _item_window(day: date, range_start, range_end, users: Sequence[dict]) -> Tuple[str, str]:
    """`_day_window` theo người có ca; việc chỉ Tăng ca thì theo giờ Tăng ca."""
    window = _ot_window(day, users)
    if window:
        return window
    return _day_window(day, range_start, range_end, [u for u in users if not u.get('ot_only')])


def _collect_personnel_items(day: date, ot_users: Optional[Dict[tuple, List[dict]]] = None) -> List[dict]:
    day_str = day.isoformat()

    # Chỉ bảo trì — sự cố lấy từ phiếu Incident (tránh double-count với Công việc sự cố)
    qs = (
        PersonnelTask.objects.filter(
            from_execution_plan=False,
            work_type='maintenance',
            execution_date__isnull=False,
        )
        .exclude(status__in=SKIP_STATUSES)
        .filter(_active_on_day_q('execution_date', 'end_date', day))
        .select_related('building', 'system_type', 'leader', 'incident')
        .order_by('-execution_date')[:500]
    )
    tasks = list(qs)
    if not tasks:
        return []

    task_ids = [t.id for t in tasks]

    # Task nào đã có daily staffing (bất kỳ ngày) → chỉ hiện ngày có NV.
    tasks_with_daily: Set[int] = set(
        PersonnelTaskDailyStaffing.objects.filter(personnel_task_id__in=task_ids)
        .values_list('personnel_task_id', flat=True)
        .distinct()
    )

    today_staffing: Dict[int, List[dict]] = defaultdict(list)
    for row in PersonnelTaskDailyStaffing.objects.filter(
        personnel_task_id__in=task_ids,
        work_date=day,
    ).select_related('user'):
        name = ''
        if row.user_id and row.user:
            name = (row.user.full_name or row.user.username or '').strip()
        today_staffing[row.personnel_task_id].append({
            'user_id': row.user_id,
            'user_name': name or f'User {row.user_id}',
            'shift': row.shift or 'full',
        })

    pool: Dict[int, List[dict]] = defaultdict(list)
    for a in UserBuildingAssignment.objects.filter(
        personnel_task_id__in=task_ids,
    ).select_related('user'):
        name = ''
        if a.user_id and a.user:
            name = (a.user.full_name or a.user.username or '').strip()
        pool[a.personnel_task_id].append({
            'user_id': a.user_id,
            'user_name': name or f'User {a.user_id}',
            'shift': None,
        })

    items: List[dict] = []
    for task in tasks:
        excluded = _excluded_set(getattr(task, 'excluded_dates', None))
        if day_str in excluded:
            continue

        if task.id in tasks_with_daily:
            users = today_staffing.get(task.id) or []
        else:
            users = pool.get(task.id) or []
        users = _with_ot_users(users, (ot_users or {}).get(('maintenance', task.id)) or [])
        if not users:
            continue

        building_name = (task.building.name if task.building_id and task.building else '') or ''
        system_name = (
            task.system_type.name if task.system_type_id and task.system_type else None
        )
        start_iso, end_iso = _item_window(day, task.execution_date, task.end_date, users)
        incident_desc = None
        if task.work_type == 'incident' and task.incident_id and task.incident:
            incident_desc = task.incident.error_description

        items.append({
            'id': f'{day_str}|{_building_key(task.building_id, building_name)}|{task.work_type}|pt:{task.id}',
            'execution_date': day_str,
            'end_date': _iso(task.end_date) if task.end_date else day_str,
            'incident_execution_datetime': start_iso,
            'incident_end_datetime': end_iso,
            'building_name': building_name,
            'building_id': task.building_id,
            'work_type': task.work_type,
            'status': task.status,
            'so_thu_tu_dot': task.so_thu_tu_dot,
            'system_type_names': [system_name] if system_name else [],
            'user_names': users,
            'user_name': _users_display(users),
            'leader_id': task.leader_id,
            'leader_name': (
                task.leader.full_name if task.leader_id and task.leader else None
            ),
            'incident_error_description': incident_desc,
            'task_refs': [{
                'source': 'personnel_task',
                'task_id': task.id,
                'work_type': task.work_type,
                'label': ' · '.join(
                    x for x in (system_name, f'Đợt {task.so_thu_tu_dot}' if task.so_thu_tu_dot else None) if x
                ) or None,
                'building_name': building_name,
                'status': task.status,
            }],
        })
    return items


def _collect_incident_ticket_items(day: date, ot_users: Optional[Dict[tuple, List[dict]]] = None) -> List[dict]:
    """
    Lịch sự cố từ phiếu Incident (nguồn sự thật).
    Staffing ngày lấy từ PersonnelTask linked (proxy), nhưng item gắn source=incident.
    """
    day_str = day.isoformat()
    qs = (
        Incident.objects.filter(execution_start__isnull=False)
        .exclude(status__in=['closed', 'cancelled'])
        .filter(_active_on_day_q('execution_start', 'execution_end', day))
        .select_related('building', 'system_type', 'leader')
        .order_by('-execution_start')[:500]
    )
    incidents = list(qs)
    if not incidents:
        return []

    incident_ids = [i.id for i in incidents]
    task_by_incident: Dict[int, PersonnelTask] = {}
    for task in (
        PersonnelTask.objects.filter(
            incident_id__in=incident_ids,
            work_type='incident',
        )
        .exclude(status__in=SKIP_STATUSES)
        .order_by('-id')
    ):
        if task.incident_id not in task_by_incident:
            task_by_incident[task.incident_id] = task

    task_ids = [t.id for t in task_by_incident.values()]
    tasks_with_daily: Set[int] = set()
    today_staffing: Dict[int, List[dict]] = defaultdict(list)
    pool: Dict[int, List[dict]] = defaultdict(list)

    if task_ids:
        tasks_with_daily = set(
            PersonnelTaskDailyStaffing.objects.filter(personnel_task_id__in=task_ids)
            .values_list('personnel_task_id', flat=True)
            .distinct()
        )
        for row in PersonnelTaskDailyStaffing.objects.filter(
            personnel_task_id__in=task_ids,
            work_date=day,
        ).select_related('user'):
            name = ''
            if row.user_id and row.user:
                name = (row.user.full_name or row.user.username or '').strip()
            today_staffing[row.personnel_task_id].append({
                'user_id': row.user_id,
                'user_name': name or f'User {row.user_id}',
                'shift': row.shift or 'full',
            })
        for a in UserBuildingAssignment.objects.filter(
            personnel_task_id__in=task_ids,
            status='active',
        ).select_related('user'):
            name = ''
            if a.user_id and a.user:
                name = (a.user.full_name or a.user.username or '').strip()
            pool[a.personnel_task_id].append({
                'user_id': a.user_id,
                'user_name': name or f'User {a.user_id}',
                'shift': None,
            })

    # Fallback names for assigned_user_ids without PT pool
    fallback_ids: Set[int] = set()
    for inc in incidents:
        for uid in (inc.assigned_user_ids or []):
            try:
                fallback_ids.add(int(uid))
            except (TypeError, ValueError):
                pass
        if inc.leader_id:
            fallback_ids.add(inc.leader_id)
    name_map = _load_user_names(fallback_ids)

    items: List[dict] = []
    for inc in incidents:
        task = task_by_incident.get(inc.id)
        users: List[dict] = []
        if task:
            if task.id in tasks_with_daily:
                users = today_staffing.get(task.id) or []
            else:
                users = pool.get(task.id) or []
        users = _with_ot_users(users, (ot_users or {}).get(('incident', inc.id)) or [])
        # Ngày trống trên lưới (hoặc chưa có NV) → fallback Người phụ trách / assigned pool
        if not users:
            ids = list(inc.assigned_user_ids or [])
            if inc.leader_id and inc.leader_id not in ids:
                ids = [inc.leader_id] + ids
            users = [
                {
                    'user_id': uid,
                    'user_name': name_map.get(uid) or f'User {uid}',
                    'shift': None,
                }
                for uid in ids
            ]
        if not users:
            continue

        building_name = (inc.building.name if inc.building_id and inc.building else '') or ''
        system_name = (
            inc.system_type.name if inc.system_type_id and inc.system_type else None
        )
        start_iso, end_iso = _item_window(day, inc.execution_start, inc.execution_end, users)
        items.append({
            'id': f'{day_str}|{_building_key(inc.building_id, building_name)}|incident|inc:{inc.id}',
            'execution_date': day_str,
            'end_date': _iso(inc.execution_end) if inc.execution_end else day_str,
            'incident_execution_datetime': start_iso,
            'incident_end_datetime': end_iso,
            'building_name': building_name,
            'building_id': inc.building_id,
            'work_type': 'incident',
            'status': inc.status,
            'so_thu_tu_dot': None,
            'system_type_names': [system_name] if system_name else [],
            'user_names': users,
            'user_name': _users_display(users),
            'leader_id': inc.leader_id,
            'leader_name': (
                inc.leader.full_name if inc.leader_id and inc.leader else None
            ),
            'incident_error_description': inc.error_description,
            'task_refs': [{
                'source': 'incident',
                'task_id': inc.id,
                'label': inc.title or None,
                'incident_id': inc.id,
                'personnel_task_id': task.id if task else None,
                'work_type': 'incident',
                'building_name': building_name,
                'status': inc.status,
            }],
        })
    return items


def _collect_construction_items(day: date, ot_users: Optional[Dict[tuple, List[dict]]] = None) -> List[dict]:
    day_start, day_end = _day_bounds(day)
    day_str = day.isoformat()

    qs = (
        ConstructionWork.objects.exclude(status__in=['cancelled', 'paused'])
        .filter(start_date__isnull=False)
        .filter(
            Q(start_date__lte=day_end)
            & (Q(end_date__isnull=True) | Q(end_date__gte=day_start))
        )
        .select_related('leader')
        .prefetch_related('assignments__user')[:300]
    )
    works = list(qs)
    if not works:
        return []

    work_ids = [w.id for w in works]
    from app.services.construction_work_daily_staffing import load_daily_user_ids_by_work_date

    daily_by_work = load_daily_user_ids_by_work_date(work_ids)
    works_with_daily = {wid for wid, days in daily_by_work.items() if days}

    # Staffing đúng ngày kèm ca (N/S/C) — khớp personnel maintenance.
    today_staffing: Dict[int, List[dict]] = defaultdict(list)
    for row in ConstructionWorkDailyStaffing.objects.filter(
        construction_work_id__in=work_ids,
        work_date=day,
    ).select_related('user'):
        name = ''
        if row.user_id and row.user:
            name = (row.user.full_name or row.user.username or '').strip()
        today_staffing[row.construction_work_id].append({
            'user_id': row.user_id,
            'user_name': name or f'User {row.user_id}',
            'shift': row.shift or 'full',
        })

    # Collect user ids for names (fallback khi chưa có daily staffing)
    needed_ids: Set[int] = set()
    assign_map: Dict[int, List[int]] = defaultdict(list)
    for w in works:
        for a in w.assignments.all():
            if a.user_id:
                assign_map[w.id].append(a.user_id)
                needed_ids.add(a.user_id)
        if w.employee_id:
            needed_ids.add(w.employee_id)
        for uid in (w.employee_ids or []):
            try:
                needed_ids.add(int(uid) if not isinstance(uid, dict) else int(uid.get('id')))
            except (TypeError, ValueError):
                pass

    names = _load_user_names(needed_ids)
    items: List[dict] = []

    for w in works:
        excluded = _excluded_set(getattr(w, 'excluded_dates', None))
        if day_str in excluded:
            continue

        start_d = _to_local_date(w.start_date)
        end_d = _to_local_date(w.end_date) or start_d
        if not start_d or day < start_d or (end_d and day > end_d):
            continue

        if w.id in works_with_daily:
            users = list(today_staffing.get(w.id) or [])
        else:
            uid_list = list(assign_map.get(w.id) or [])
            if w.employee_id and w.employee_id not in uid_list:
                uid_list.append(w.employee_id)
            for raw in (w.employee_ids or []):
                try:
                    uid = int(raw) if not isinstance(raw, dict) else int(raw.get('id'))
                except (TypeError, ValueError):
                    continue
                if uid not in uid_list:
                    uid_list.append(uid)
            users = [
                {
                    'user_id': uid,
                    'user_name': names.get(uid) or f'User {uid}',
                    'shift': None,
                }
                for uid in uid_list
            ]

        users = _with_ot_users(users, (ot_users or {}).get(('construction', w.id)) or [])
        if not users:
            continue
        building_name = (w.building_name or '').strip()
        start_iso, end_iso = _item_window(day, w.start_date, w.end_date, users)
        items.append({
            'id': f'{day_str}|{_building_key(None, building_name)}|construction|cw:{w.id}',
            'execution_date': day_str,
            'end_date': _iso(w.end_date) if w.end_date else day_str,
            'incident_execution_datetime': start_iso,
            'incident_end_datetime': end_iso,
            'building_name': building_name,
            'building_id': None,
            'work_type': 'construction',
            'status': w.status,
            'so_thu_tu_dot': None,
            'system_type_names': [w.system] if w.system else [],
            'user_names': users,
            'user_name': _users_display(users),
            'leader_id': w.leader_id,
            'leader_name': w.leader.full_name if w.leader_id and w.leader else None,
            'construction_description': w.description or None,
            'task_refs': [{
                'source': 'construction_work',
                'source_id': w.id,
                'label': w.name or None,
                'work_type': 'construction',
                'building_name': building_name,
                'status': w.status,
            }],
        })
    return items


def _collect_repair_items(day: date, ot_users: Optional[Dict[tuple, List[dict]]] = None) -> List[dict]:
    day_start, day_end = _day_bounds(day)
    day_str = day.isoformat()

    # Khoảng hiệu lực: receive → actual_return | expected_return | receive
    from django.db.models.functions import Coalesce

    qs = (
        Repair.objects.filter(repair_location='at_site')
        .exclude(status__in=['cancelled'])
        .annotate(
            effective_end=Coalesce(
                'actual_return_date',
                'expected_return_date',
                'receive_date',
            )
        )
        .filter(receive_date__lte=day_end, effective_end__gte=day_start)
        .select_related(
            'equipment',
            'equipment__building',
            'equipment__system_type',
            'leader',
        )
        .order_by('-receive_date')[:300]
    )
    repairs = list(qs)
    if not repairs:
        return []

    repair_ids = [r.id for r in repairs]
    from app.services.repair_daily_staffing import load_daily_user_ids_by_repair_date

    daily_by_repair = load_daily_user_ids_by_repair_date(repair_ids)
    repairs_with_daily = {rid for rid, days in daily_by_repair.items() if days}

    today_staffing: Dict[int, List[dict]] = defaultdict(list)
    for row in RepairDailyStaffing.objects.filter(
        repair_id__in=repair_ids,
        work_date=day,
    ).select_related('user'):
        name = ''
        if row.user_id and row.user:
            name = (row.user.full_name or row.user.username or '').strip()
        today_staffing[row.repair_id].append({
            'user_id': row.user_id,
            'user_name': name or f'User {row.user_id}',
            'shift': row.shift or 'full',
        })

    needed_ids: Set[int] = set()
    for r in repairs:
        for uid in (r.assigned_to_ids or []):
            try:
                needed_ids.add(int(uid))
            except (TypeError, ValueError):
                pass
    names = _load_user_names(needed_ids)
    from app.services.repair_code import codes_for
    repairs = list(repairs)
    repair_codes = codes_for(repairs)
    items: List[dict] = []

    for r in repairs:
        excluded = _excluded_set(getattr(r, 'excluded_dates', None))
        if day_str in excluded:
            continue

        start_d = _to_local_date(r.receive_date)
        end_d = (
            _to_local_date(r.actual_return_date)
            or _to_local_date(r.expected_return_date)
            or start_d
        )
        if not start_d or day < start_d or (end_d and day > end_d):
            continue

        if r.id in repairs_with_daily:
            users = list(today_staffing.get(r.id) or [])
        else:
            ids = []
            for uid in (r.assigned_to_ids or []):
                try:
                    ids.append(int(uid))
                except (TypeError, ValueError):
                    pass
            users = [
                {
                    'user_id': uid,
                    'user_name': names.get(uid) or f'User {uid}',
                    'shift': None,
                }
                for uid in ids
            ]

        users = _with_ot_users(users, (ot_users or {}).get(('repair', r.id)) or [])
        if not users:
            continue

        building_name = (
            r.building_name
            or (r.equipment.building.name if r.equipment_id and r.equipment and r.equipment.building_id else None)
            or ''
        )
        system_name = (
            r.system_type_name
            or (
                r.equipment.system_type.name
                if r.equipment_id and r.equipment and r.equipment.system_type_id
                else None
            )
        )
        range_end = r.actual_return_date or r.expected_return_date or r.receive_date
        start_iso, end_iso = _item_window(day, r.receive_date, range_end, users)
        building_id = r.equipment.building_id if r.equipment_id and r.equipment else None
        items.append({
            'id': f'{day_str}|{_building_key(building_id, building_name)}|repair|rp:{r.id}',
            'execution_date': day_str,
            'end_date': _iso(range_end) if range_end else day_str,
            'incident_execution_datetime': start_iso,
            'incident_end_datetime': end_iso,
            'building_name': building_name,
            'building_id': building_id,
            'work_type': 'repair',
            'status': r.status,
            'so_thu_tu_dot': None,
            'system_type_names': [system_name] if system_name else [],
            'user_names': users,
            'user_name': _users_display(users),
            'leader_id': r.leader_id,
            'leader_name': r.leader.full_name if r.leader_id and r.leader else None,
            'repair_description': r.description or None,
            'task_refs': [{
                'source': 'repair',
                'source_id': r.id,
                'label': _repair_ref_label(repair_codes.get(r.id), r.description),
                'work_type': 'repair',
                'building_name': building_name,
                'status': r.status,
            }],
        })
    return items


def _repair_ref_label(code, description):
    """Nhãn chip phiếu sửa chữa: mã (services/repair_code.py) · dòng đầu mô tả."""
    title = ((str(description or '').strip().splitlines() or [''])[0].strip()[:80])
    if code and title and title.casefold() != code.casefold():
        return f'{code} · {title}'
    return code or title or None


def _collect_project_items(day: date, user, ot_users: Optional[Dict[tuple, List[dict]]] = None) -> List[dict]:
    try:
        from app.services.work_schedule_project import build_work_schedule_project_entries
    except Exception:
        return []

    try:
        rows = build_work_schedule_project_entries(
            user=user,
            date_from=day,
            date_to=day,
        )
    except Exception:
        return []

    from app.services.project_day_display import project_day_status, project_display, shift_window

    day_str = day.isoformat()
    items: List[dict] = []
    covered: Set = set()
    project_meta = project_display({e.get('project_id') for e in rows or []})
    for entry in rows or []:
        if (entry.get('status') or '') == 'paused':
            continue
        assignments = entry.get('assignments') or []
        if not assignments and entry.get('user_ids'):
            assignments = [
                {'user_id': uid, 'user_name': None}
                for uid in entry['user_ids']
            ]
        if not assignments:
            continue

        users = [
            {
                'user_id': a.get('user_id'),
                'user_name': a.get('user_name'),
                'shift': a.get('shift'),
            }
            for a in assignments
            if a.get('user_id') is not None
        ]
        entry_task_id = entry.get('original_task_id') or entry.get('task_id')
        covered.add(entry_task_id)
        users = _with_ot_users(users, (ot_users or {}).get(('project_task', entry_task_id)) or [])
        if not users:
            continue

        building_name = (entry.get('building_name') or '').strip()
        building_id = entry.get('building_id') or entry.get('building')
        task_name = entry.get('task_name')
        meta = project_meta.get(entry.get('project_id')) or {}
        # Giờ = ca trên lưới + giờ hành chính của Cài đặt OT hôm đó (project_day_display.shift_window)
        window = shift_window([u.get('shift') for u in users if not u.get('ot_only')], day)
        start_iso = f'{day_str}T{window[0] // 60:02d}:{window[0] % 60:02d}:00' if window else None
        end_iso = f'{day_str}T{window[1] // 60:02d}:{window[1] % 60:02d}:00' if window else None
        ot_win = _ot_window(day, users)
        if ot_win:
            start_iso, end_iso = ot_win
        code = meta.get('code') or (entry.get('project_code') or '').strip()
        items.append({
            'id': f'{day_str}|{_building_key(building_id, building_name)}|project|{entry.get("id")}',
            'execution_date': day_str,
            'end_date': day_str,
            'incident_execution_datetime': start_iso,
            'incident_end_datetime': end_iso,
            'building_name': building_name,
            'building_id': building_id,
            'work_type': 'project',
            # Trạng thái việc Dự án trong ngày = theo dự án, cùng Lịch công tác (project_day_display)
            'status': meta.get('status') or project_day_status(entry.get('project_status')),
            'project_status': entry.get('project_status'),
            'project_code': code or None,
            'so_thu_tu_dot': None,
            'system_type_names': list(meta.get('systems') or []),
            'task_name': task_name,
            'task_names': [task_name] if task_name else [],
            'user_names': users,
            'user_name': _users_display(users),
            'leader_id': entry.get('leader_id'),
            'leader_name': entry.get('leader_name'),
            'project_id': entry.get('project_id'),
            'task_refs': [{
                'source': 'project_task',
                'task_id': entry.get('original_task_id') or entry.get('task_id'),
                'project_id': entry.get('project_id'),
                'source_id': entry.get('project_id'),
                'work_type': 'project',
                'building_name': building_name,
                'status': entry.get('status'),
                'task_name': task_name,
                'label': (f'{code} · {task_name}' if code and task_name else (task_name or code)) or None,
            }],
        })
    items.extend(_project_ot_only_items(day, user, ot_users or {}, covered))
    return items


def _project_ot_only_items(day: date, user, ot_users: Dict[tuple, List[dict]], covered: Set) -> List[dict]:
    """Công việc dự án hôm nay chỉ có ô Tăng ca (không ai có ca trên lưới) — không có trong
    `build_work_schedule_project_entries` (chỉ đọc lưới), dựng dòng từ Công việc + dự án."""
    task_ids = [sid for (kind, sid) in ot_users if kind == 'project_task' and sid not in covered]
    if not task_ids:
        return []
    from app.models import Project, ProjectTask
    from app.services.project_access import filter_projects_queryset_for_user
    from app.services.project_day_display import project_day_status, project_display

    from app.services.work_schedule_project import EXCLUDED_PROJECT_STATUSES

    visible = filter_projects_queryset_for_user(
        Project.objects.exclude(status__in=EXCLUDED_PROJECT_STATUSES), user,
    ).values_list('id', flat=True)
    tasks = list(
        ProjectTask.objects.filter(id__in=task_ids, project_id__in=visible)
        .select_related('project', 'project__building', 'project__project_manager')
    )
    meta_by = project_display({t.project_id for t in tasks})
    day_str = day.isoformat()
    out: List[dict] = []
    for task in tasks:
        project = task.project
        users = _with_ot_users([], ot_users.get(('project_task', task.id)) or [])
        if not users:
            continue
        building_name = ((project.building.name if project.building_id and project.building else '') or project.name or '').strip()
        meta = meta_by.get(project.id) or {}
        code = meta.get('code') or (project.code or '').strip()
        window = _ot_window(day, users) or (None, None)
        task_name = (task.name or '').strip() or None
        out.append({
            'id': f'{day_str}|{_building_key(project.building_id, building_name)}|project|ot:{task.id}',
            'execution_date': day_str,
            'end_date': day_str,
            'incident_execution_datetime': window[0],
            'incident_end_datetime': window[1],
            'building_name': building_name,
            'building_id': project.building_id,
            'work_type': 'project',
            'status': meta.get('status') or project_day_status(project.status),
            'project_status': project.status,
            'project_code': code or None,
            'so_thu_tu_dot': None,
            'system_type_names': list(meta.get('systems') or []),
            'task_name': task_name,
            'task_names': [task_name] if task_name else [],
            'user_names': users,
            'user_name': _users_display(users),
            'leader_id': project.project_manager_id,
            'leader_name': project.project_manager.full_name if project.project_manager_id and project.project_manager else None,
            'project_id': project.id,
            'task_refs': [{
                'source': 'project_task',
                'task_id': task.id,
                'project_id': project.id,
                'source_id': project.id,
                'work_type': 'project',
                'building_name': building_name,
                'status': task.status,
                'task_name': task_name,
                'label': (f'{code} · {task_name}' if code and task_name else (task_name or code)) or None,
            }],
        })
    return out


def _dots_from_item(item: dict) -> List:
    """Lấy danh sách đợt từ item (list hoặc so_thu_tu_dot đơn)."""
    dots = []
    raw_list = item.get('so_thu_tu_dot_list')
    if isinstance(raw_list, list) and raw_list:
        for d in raw_list:
            if d is not None and d not in dots:
                dots.append(d)
    elif item.get('so_thu_tu_dot') is not None:
        dots.append(item['so_thu_tu_dot'])
    return dots


def _finalize_dot_fields(row: dict) -> None:
    dots = _dots_from_item(row)
    # Sắp xếp số trước, giữ ổn định nếu không so được
    try:
        dots = sorted(dots, key=lambda d: (d is None, d if isinstance(d, (int, float)) else str(d)))
    except Exception:
        pass
    row['so_thu_tu_dot_list'] = dots
    if len(dots) == 1:
        row['so_thu_tu_dot'] = dots[0]
    elif dots:
        row['so_thu_tu_dot'] = None
    # else: giữ so_thu_tu_dot gốc nếu có


def _group_items(raw_items: List[dict], day: date) -> List[dict]:
    """Gộp theo Ngày + Công trình + Loại — khớp FE fetchScheduleToday."""
    day_str = day.isoformat()
    grouped: Dict[str, dict] = {}

    for item in raw_items:
        work_type = item.get('work_type')
        if not work_type:
            continue
        building_name = (item.get('building_name') or '').strip()
        key = f'{day_str}|{_building_key(item.get("building_id"), building_name)}|{work_type}'

        if key not in grouped:
            users = list(item.get('user_names') or [])
            dots = _dots_from_item(item)
            grouped[key] = {
                **item,
                'id': key,
                'system_type_names': list(item.get('system_type_names') or []),
                'task_names': list(item.get('task_names') or []),
                'so_thu_tu_dot_list': dots,
                'so_thu_tu_dot': dots[0] if len(dots) == 1 else (None if dots else item.get('so_thu_tu_dot')),
                'user_names': users,
                'user_ids': [u.get('user_id') for u in users if u.get('user_id') is not None],
                'user_name': _users_display(users),
                'task_refs': list(item.get('task_refs') or []),
            }
            continue

        existing = grouped[key]
        _merge_users(existing['user_names'], item.get('user_names') or [])
        existing['user_name'] = _users_display(existing['user_names'])
        existing['user_ids'] = [
            u.get('user_id') for u in existing['user_names'] if u.get('user_id') is not None
        ]

        for sys_name in item.get('system_type_names') or []:
            if sys_name and sys_name not in existing['system_type_names']:
                existing['system_type_names'].append(sys_name)

        if not isinstance(existing.get('so_thu_tu_dot_list'), list):
            existing['so_thu_tu_dot_list'] = _dots_from_item(existing)
        for d in _dots_from_item(item):
            if d not in existing['so_thu_tu_dot_list']:
                existing['so_thu_tu_dot_list'].append(d)
        existing['so_thu_tu_dot'] = (
            existing['so_thu_tu_dot_list'][0]
            if len(existing['so_thu_tu_dot_list']) == 1
            else (None if existing['so_thu_tu_dot_list'] else existing.get('so_thu_tu_dot'))
        )

        for tn in item.get('task_names') or []:
            if tn and tn not in existing['task_names']:
                existing['task_names'].append(tn)
        if not existing.get('task_name') and item.get('task_name'):
            existing['task_name'] = item['task_name']

        if not existing.get('leader_name') and item.get('leader_name'):
            existing['leader_name'] = item['leader_name']
            existing['leader_id'] = item.get('leader_id')

        for field in (
            'incident_error_description',
            'repair_description',
            'construction_description',
        ):
            if not existing.get(field) and item.get(field):
                existing[field] = item[field]

        existing['task_refs'].extend(item.get('task_refs') or [])

        # Mở rộng cửa sổ thời gian
        try:
            if item.get('incident_execution_datetime') and (
                not existing.get('incident_execution_datetime')
                or str(item['incident_execution_datetime']) < str(existing['incident_execution_datetime'])
            ):
                existing['incident_execution_datetime'] = item['incident_execution_datetime']
            if item.get('incident_end_datetime') and (
                not existing.get('incident_end_datetime')
                or str(item['incident_end_datetime']) > str(existing['incident_end_datetime'])
            ):
                existing['incident_end_datetime'] = item['incident_end_datetime']
        except Exception:
            pass

    result = list(grouped.values())
    for row in result:
        _finalize_dot_fields(row)
    result.sort(
        key=lambda x: str(x.get('incident_execution_datetime') or x.get('execution_date') or ''),
        reverse=True,
    )
    return result[:MAX_ITEMS]


def _attach_field_marks(items: List[dict], day: date) -> None:
    """`field` = ảnh hiện trường + «Đã làm ngày này» của các phiếu trong dòng (chỉ đọc, services/field_presence.py)."""
    from app.services.field_presence import merge_marks, presence_marks, schedule_ref_keys

    keys_by_item = [schedule_ref_keys(item.get('task_refs')) for item in items]
    marks = presence_marks(set().union(*keys_by_item) if keys_by_item else set(), day)
    iso = day.isoformat()
    for item, keys in zip(items, keys_by_item):
        item['field'] = merge_marks(marks, keys, iso)


def attach_teams(items: List[dict]) -> dict:
    """Lộ trình A1: gắn đội (Kỹ thuật / Đội ngoài) cho từng người trên dòng lịch và đếm người theo đội.

    Một người có ở nhiều việc chỉ đếm một lần; việc chung hai đội vẫn là một dòng. Đội theo cùng luật
    Lịch công tác (`work_schedule_board.team_of`) nên số mỗi đội khớp hai tab của trang đó.
    """
    from app.services.work_schedule_board import TEAM_EXTERNAL, team_of

    ids = {u.get('user_id') for it in items for u in (it.get('user_names') or [])
           if isinstance(u, dict) and u.get('user_id') is not None}
    teams = {u.id: team_of(u) for u in User.objects.filter(id__in=ids).only('id', 'department')}
    tech, external = set(), set()
    for it in items:
        ext_count = 0
        for u in it.get('user_names') or []:
            if not isinstance(u, dict) or u.get('user_id') is None:
                continue
            team = teams.get(u['user_id'])
            u['team'] = team
            if team == TEAM_EXTERNAL:
                external.add(u['user_id'])
                ext_count += 1
            else:
                tech.add(u['user_id'])
        it['external_count'] = ext_count
    return {'total': len(tech | external), 'tech': len(tech), 'external': len(external)}


# Lộ trình A4 (2026-12-03): việc chưa hoàn thành mà đã qua giờ kết thúc của NGÀY CUỐI ≥ ngưỡng này → cờ
# «Quá giờ chưa đóng». Việc nhiều ngày chưa tới ngày cuối không gắn cờ (mai làm tiếp); Dự án đo theo ngày → bỏ qua.
OVERRUN_GRACE_MINUTES = 30
OVERRUN_DONE_STATUSES = frozenset({
    'completed', 'done', 'resolved', 'closed', 'returned', 'cancelled', 'accepted',
})


def _parse_local(value) -> Optional[datetime]:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    except ValueError:
        return None
    tz = timezone.get_current_timezone()
    return timezone.localtime(dt, tz) if timezone.is_aware(dt) else timezone.make_aware(dt, tz)


def attach_overrun(items: List[dict], day: date, now: Optional[datetime] = None) -> None:
    """Gắn `overrun` (+ `overrun_minutes`) cho dòng lịch hôm nay đã quá giờ kết thúc mà chưa xong."""
    now = timezone.localtime(now or timezone.now())
    for item in items:
        item['overrun'] = False
        if day != now.date() or item.get('work_type') == 'project':
            continue
        if (item.get('status') or '') in OVERRUN_DONE_STATUSES:
            continue
        last_day = _to_local_date(item.get('end_date')) or day
        if last_day != day:
            continue
        end_at = _parse_local(item.get('incident_end_datetime'))
        if end_at is None:
            continue
        late = int((now - end_at).total_seconds() // 60)
        if late >= OVERRUN_GRACE_MINUTES:
            item['overrun'] = True
            item['overrun_minutes'] = late


def build_dashboard_schedule_today(*, user, day: Optional[date] = None) -> dict:
    """
    Payload cho GET /dashboard/schedule-today/.
    """
    target = day or timezone.localdate()
    ot_users = _load_ot_plan_users(target)
    raw: List[dict] = []
    raw.extend(_collect_personnel_items(target, ot_users))
    raw.extend(_collect_incident_ticket_items(target, ot_users))
    raw.extend(_collect_construction_items(target, ot_users))
    raw.extend(_collect_repair_items(target, ot_users))
    raw.extend(_collect_project_items(target, user, ot_users))

    items = _group_items(raw, target)
    for item in items:
        # Cả dòng chỉ có người làm Tăng ca (không ai có ca giờ hành chính) — thẻ ghi «Chỉ OT»
        people = item.get('user_names') or []
        item['ot_only'] = bool(people) and all(isinstance(u, dict) and u.get('ot_only') for u in people)
    _attach_field_marks(items, target)
    people = attach_teams(items)
    attach_overrun(items, target)
    return {
        'date': target.isoformat(),
        'updated_at': timezone.now().isoformat(timespec='seconds'),
        'items': items,
        'total': len(items),
        'people': people,
    }
