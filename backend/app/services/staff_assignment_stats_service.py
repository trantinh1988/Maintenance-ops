"""
Thống kê Phân công Nhân sự — gom lead/worker từ 5 nguồn Lịch công tác.

Nguồn:
  project | construction | repair | incident | maintenance

Quy tắc (đã chốt):
  - Overlap khoảng ngày filter với khoảng CV
  - Thiếu ngày kết thúc → chỉ tính ngày bắt đầu (khớp expand Lịch công tác)
  - Đã lập daily staffing → chỉ NV có mặt trong khoảng; ngày trống ẩn cả lead
  - Repair chỉ at_site
  - Project: worker từ ProjectTaskAssignment hoặc daily staffing trong khoảng;
    lead = Project.project_manager (+ ProjectAssignment manager/chief)
"""
from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Iterable

from django.db.models import Q
from django.utils import timezone

logger = logging.getLogger(__name__)

VALID_SOURCES = frozenset({
    'project',
    'construction',
    'repair',
    'incident',
    'maintenance',
})
VALID_ROLES = frozenset({'all', 'lead', 'worker'})

# Nhóm phòng ban tab Thống kê (khớp FE: Kỹ thuật / Đội ngoài)
DEPT_GROUP_KY_THUAT = 'ky_thuat'
DEPT_GROUP_DOI_NGOAI = 'doi_ngoai'
VALID_DEPT_GROUPS = frozenset({DEPT_GROUP_KY_THUAT, DEPT_GROUP_DOI_NGOAI})
DEPT_GROUP_NAMES = {
    DEPT_GROUP_KY_THUAT: 'kỹ thuật',
    DEPT_GROUP_DOI_NGOAI: 'đội ngoài',
}

SOURCE_LABELS = {
    'project': 'Dự án',
    'construction': 'Hạng mục nhỏ',
    'repair': 'Sửa chữa',
    'incident': 'Sự cố',
    'maintenance': 'Bảo trì',
}

ROLE_LABELS = {
    'lead': 'Người phụ trách',
    'worker': 'Nhân sự thực hiện',
    'both': 'Người phụ trách + Nhân sự thực hiện',
}

COMPLETED_STATUSES = frozenset({
    'completed', 'done', 'returned', 'closed', 'resolved', 'accepted',
})

CANCELLED_STATUSES = frozenset({
    'cancelled', 'deleted', 'inactive',
})

EXCLUDED_PROJECT_STATUSES = frozenset({'closed', 'cancelled'})

MAX_RANGE_DAYS = 366


def _to_date(value) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            try:
                from zoneinfo import ZoneInfo
                local = value.astimezone(ZoneInfo('Asia/Ho_Chi_Minh'))
            except Exception:
                local = value
            return local.replace(tzinfo=None).date()
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        try:
            parsed = datetime.fromisoformat(raw.replace('Z', '+00:00'))
            return _to_date(parsed)
        except ValueError:
            try:
                return date.fromisoformat(raw[:10])
            except ValueError:
                return None
    return None


def _extract_user_ids(raw) -> list[int]:
    if not raw:
        return []
    if not isinstance(raw, (list, tuple)):
        raw = [raw]
    ids: list[int] = []
    seen: set[int] = set()
    for item in raw:
        uid = None
        if isinstance(item, dict):
            uid = item.get('id') or item.get('user_id') or item.get('user')
        elif isinstance(item, int):
            uid = item
        elif isinstance(item, str) and item.strip().isdigit():
            uid = int(item.strip())
        if uid is None:
            continue
        try:
            uid = int(uid)
        except (TypeError, ValueError):
            continue
        if uid in seen:
            continue
        seen.add(uid)
        ids.append(uid)
    return ids


def _ranges_overlap(a_start: date | None, a_end: date | None, b_start: date, b_end: date) -> bool:
    if not a_start:
        return False
    end = a_end or a_start
    if end < a_start:
        end = a_start
    return a_start <= b_end and end >= b_start


def _effective_end(
    start_d: date | None,
    end_d: date | None,
    status: str | None = None,
    filter_to: date | None = None,
) -> date | None:
    """
    Ngày kết thúc hiệu lực để overlap.
    Khớp Lịch công tác (expandTasksByCalendarDay): thiếu end → chỉ tính ngày bắt đầu.
    """
    if not start_d:
        return None
    if end_d:
        return end_d if end_d >= start_d else start_d
    return start_d


def _users_in_daily_map(
    day_map: dict | None,
    date_from: date,
    date_to: date,
) -> list[int]:
    """Gom distinct user_id có trong daily staffing overlap khoảng lọc."""
    if not day_map:
        return []
    out: list[int] = []
    seen: set[int] = set()
    for day_str, uids in day_map.items():
        try:
            d = date.fromisoformat(str(day_str)[:10])
        except ValueError:
            continue
        if d < date_from or d > date_to:
            continue
        for uid in uids or []:
            try:
                uid = int(uid)
            except (TypeError, ValueError):
                continue
            if uid in seen:
                continue
            seen.add(uid)
            out.append(uid)
    return out


def _has_daily_staffing(day_map: dict | None) -> bool:
    if not day_map:
        return False
    for uids in day_map.values():
        if uids:
            return True
    return False


def _visible_with_daily(
    day_map: dict | None,
    date_from: date,
    date_to: date,
) -> bool:
    """
    Khớp expandTasksByCalendarDay: đã lập lưới ngày mà không có NV
    trong khoảng lọc → không hiện CV (kể cả lead).
    """
    if not _has_daily_staffing(day_map):
        return True
    return bool(_users_in_daily_map(day_map, date_from, date_to))


def _resolve_worker_ids(
    pool_ids,
    day_map: dict | None,
    date_from: date,
    date_to: date,
) -> list[int]:
    """
    Khớp Lịch công tác:
    - Đã có lưới daily staffing → chỉ lấy NV có mặt trong khoảng lọc (không fallback pool).
    - Chưa lập lưới → dùng pool phân công.
    """
    if _has_daily_staffing(day_map):
        return _users_in_daily_map(day_map, date_from, date_to)
    return _merge_worker_ids(pool_ids)


def _merge_worker_ids(*groups) -> list[int]:
    out: list[int] = []
    seen: set[int] = set()
    for group in groups:
        for uid in group or []:
            try:
                uid = int(uid)
            except (TypeError, ValueError):
                continue
            if uid in seen:
                continue
            seen.add(uid)
            out.append(uid)
    return out


def _status_bucket(status: str | None) -> str:
    s = (status or '').strip().lower()
    if s in COMPLETED_STATUSES:
        return 'completed'
    return 'in_progress'


def _status_label(status: str | None) -> str:
    return 'Hoàn thành' if _status_bucket(status) == 'completed' else 'Đang làm'


def _repair_building_name(repair) -> str:
    name = (getattr(repair, 'building_name', None) or '').strip()
    if name:
        return name
    equipment = getattr(repair, 'equipment', None)
    if equipment is not None:
        eq_name = (getattr(equipment, 'building_name', None) or '').strip()
        if eq_name:
            return eq_name
        building = getattr(equipment, 'building', None)
        if building is not None:
            return (getattr(building, 'name', None) or '').strip()
    return ''


def _parse_id_list(raw: str | None) -> list[int] | None:
    if raw is None or str(raw).strip() == '':
        return None
    out: list[int] = []
    seen: set[int] = set()
    for part in str(raw).replace(' ', '').split(','):
        if not part:
            continue
        try:
            uid = int(part)
        except (TypeError, ValueError):
            continue
        if uid in seen:
            continue
        seen.add(uid)
        out.append(uid)
    return out


def _parse_sources(raw: str | None) -> set[str]:
    if raw is None or str(raw).strip() == '' or str(raw).strip().lower() == 'all':
        return set(VALID_SOURCES)
    selected = set()
    for part in str(raw).replace(' ', '').split(','):
        if part in VALID_SOURCES:
            selected.add(part)
    return selected or set(VALID_SOURCES)


def _normalize_dept(department: str | None) -> str:
    if not department:
        return ''
    return department.strip().casefold()


def _resolve_department_user_ids(department_group: str | None) -> set[int] | None:
    """Trả về set user_id thuộc nhóm phòng ban, hoặc None nếu không lọc."""
    if not department_group:
        return None
    target = DEPT_GROUP_NAMES.get(department_group)
    if not target:
        return None
    from app.models import User

    ids: set[int] = set()
    for uid, dept in User.objects.values_list('id', 'department'):
        if _normalize_dept(dept) == target:
            ids.add(uid)
    return ids


def _merge_dual_role_rows(rows: list[dict]) -> list[dict]:
    """
    Cùng user + nguồn + bản ghi mà vừa lead vừa worker → 1 dòng (role=both).
    Dùng cho nhật ký / drill-down / xuất.
    """
    by_key: dict[tuple, dict] = {}
    order: list[tuple] = []
    for row in rows:
        key = (
            int(row['user_id']) if row.get('user_id') is not None else None,
            row.get('source'),
            int(row['source_id']) if row.get('source_id') is not None else row.get('source_id'),
        )
        existing = by_key.get(key)
        if existing is None:
            copied = dict(row)
            copied['_roles'] = {row.get('role')}
            by_key[key] = copied
            order.append(key)
            continue
        existing['_roles'].add(row.get('role'))
        # Giữ khoảng ngày rộng nhất nếu lệch
        if (row.get('date_from') or '') < (existing.get('date_from') or '9999'):
            if row.get('date_from'):
                existing['date_from'] = row['date_from']
        if (row.get('date_to') or '') > (existing.get('date_to') or ''):
            if row.get('date_to'):
                existing['date_to'] = row['date_to']

    merged: list[dict] = []
    for key in order:
        row = by_key[key]
        roles = {r for r in (row.pop('_roles', set()) or set()) if r}
        if 'lead' in roles and 'worker' in roles:
            row['role'] = 'both'
            row['role_label'] = ROLE_LABELS['both']
            row['roles'] = ['lead', 'worker']
        elif 'lead' in roles:
            row['role'] = 'lead'
            row['role_label'] = ROLE_LABELS['lead']
            row['roles'] = ['lead']
        else:
            row['role'] = 'worker'
            row['role_label'] = ROLE_LABELS['worker']
            row['roles'] = ['worker']
        merged.append(row)
    return merged


def _make_row(
    *,
    user_id: int,
    role: str,
    source: str,
    source_id: int,
    title: str,
    site_id: int | None,
    site_name: str | None,
    date_from: date | None,
    date_to: date | None,
    status: str | None,
    detail_path: str,
    source_code: str | None = None,
    project_id: int | None = None,
) -> dict:
    df = _to_date(date_from)
    dt = _to_date(date_to) or df
    return {
        'user_id': user_id,
        'role': role,
        'role_label': ROLE_LABELS.get(role, role),
        'source': source,
        'source_label': SOURCE_LABELS.get(source, source),
        'source_id': source_id,
        'source_code': source_code,
        'title': title or '',
        'site_id': site_id,
        'site_name': (site_name or '').strip() or None,
        'date_from': df.isoformat() if df else None,
        'date_to': dt.isoformat() if dt else None,
        'status': status or '',
        'status_bucket': _status_bucket(status),
        'status_label': _status_label(status),
        'detail_path': detail_path,
        'project_id': project_id,
    }


class StaffAssignmentStatsService:
    """Gom và tổng hợp phân công nhân sự theo khoảng ngày."""

    @classmethod
    def collect_rows(
        cls,
        *,
        date_from: date,
        date_to: date,
        user_ids: list[int] | None = None,
        role: str = 'all',
        sources: Iterable[str] | None = None,
        department_group: str | None = None,
    ) -> list[dict]:
        if date_to < date_from:
            date_from, date_to = date_to, date_from
        if (date_to - date_from).days > MAX_RANGE_DAYS:
            date_to = date_from + timedelta(days=MAX_RANGE_DAYS)

        source_set = set(sources) if sources is not None else set(VALID_SOURCES)
        source_set &= VALID_SOURCES
        if not source_set:
            source_set = set(VALID_SOURCES)

        role_filter = role if role in VALID_ROLES else 'all'
        user_filter = set(user_ids) if user_ids else None

        dept_ids = _resolve_department_user_ids(department_group)
        if dept_ids is not None:
            if user_filter is None:
                user_filter = dept_ids
            else:
                user_filter &= dept_ids
            # Nhóm phòng ban không có NV → không có dữ liệu
            if not user_filter:
                return []

        rows: list[dict] = []
        if 'maintenance' in source_set:
            rows.extend(cls._from_maintenance(date_from, date_to, user_filter))
        if 'incident' in source_set:
            rows.extend(cls._from_incidents(date_from, date_to, user_filter))
        if 'construction' in source_set:
            rows.extend(cls._from_construction(date_from, date_to, user_filter))
        if 'repair' in source_set:
            rows.extend(cls._from_repairs(date_from, date_to, user_filter))
        if 'project' in source_set:
            rows.extend(cls._from_projects(date_from, date_to, user_filter))

        if role_filter == 'lead':
            rows = [r for r in rows if r['role'] == 'lead']
        elif role_filter == 'worker':
            rows = [r for r in rows if r['role'] == 'worker']

        # Dedup: cùng user + role + source + source_id
        seen: set[tuple] = set()
        unique: list[dict] = []
        for row in rows:
            key = (row['user_id'], row['role'], row['source'], row['source_id'])
            if key in seen:
                continue
            seen.add(key)
            unique.append(row)
        return unique

    @classmethod
    def build_summary(
        cls,
        *,
        date_from: date,
        date_to: date,
        user_ids: list[int] | None = None,
        role: str = 'all',
        sources: Iterable[str] | None = None,
        department_group: str | None = None,
    ) -> dict:
        rows = cls.collect_rows(
            date_from=date_from,
            date_to=date_to,
            user_ids=user_ids,
            role=role,
            sources=sources,
            department_group=department_group,
        )
        return cls._aggregate(rows)

    @classmethod
    def build_details(
        cls,
        *,
        date_from: date,
        date_to: date,
        user_id: int | None = None,
        user_ids: list[int] | None = None,
        role: str = 'all',
        sources: Iterable[str] | None = None,
        department_group: str | None = None,
    ) -> dict:
        filter_ids = list(user_ids) if user_ids else None
        if user_id is not None:
            filter_ids = [int(user_id)]
        role_filter = role if role in VALID_ROLES else 'all'
        # Luôn lấy cả lead + worker để gộp dual-role, rồi lọc theo role sau.
        rows = cls.collect_rows(
            date_from=date_from,
            date_to=date_to,
            user_ids=filter_ids,
            role='all',
            sources=sources,
            department_group=department_group,
        )

        raw_ids = sorted({r['user_id'] for r in rows if r.get('user_id')})
        user_map, id_to_canonical, _linked = cls._canonical_user_map(raw_ids)
        for row in rows:
            uid = row.get('user_id')
            if uid is not None:
                row['user_id'] = id_to_canonical.get(uid, uid)

        rows = _merge_dual_role_rows(rows)
        if role_filter == 'lead':
            rows = [r for r in rows if 'lead' in (r.get('roles') or [])]
        elif role_filter == 'worker':
            rows = [r for r in rows if 'worker' in (r.get('roles') or [])]

        for row in rows:
            uid = row.get('user_id')
            user = user_map.get(uid)
            if user:
                row['employee_code'] = getattr(user, 'employee_code', None)
                row['full_name'] = (
                    getattr(user, 'full_name', None)
                    or getattr(user, 'username', None)
                    or f'#{uid}'
                )
                row['department'] = getattr(user, 'department', None)
            else:
                row['employee_code'] = None
                row['full_name'] = f'#{uid}' if uid else None
                row['department'] = None

        rows.sort(
            key=lambda r: (
                r.get('date_from') or '',
                r.get('source_label') or '',
                r.get('title') or '',
            ),
            reverse=True,
        )
        return {'items': rows, 'total': len(rows)}

    # ── Aggregation ───────────────────────────────────────────────────────────

    @classmethod
    def _canonical_user_map(cls, user_ids: list[int]) -> tuple[dict[int, object], dict[int, int], dict[int, list[int]]]:
        """
        Gộp tài khoản trùng tên (cùng full_name, khác id) về 1 canonical user.
        Ưu tiên bản ghi có employee_code.
        Returns: user_map, id→canonical_id, canonical_id→[linked_ids]
        """
        from app.models import User

        user_map = {
            u.id: u
            for u in User.objects.filter(id__in=user_ids).only(
                'id', 'full_name', 'employee_code', 'department', 'username',
            )
        }
        by_name: dict[str, list[int]] = defaultdict(list)
        for uid in user_ids:
            user = user_map.get(uid)
            raw_name = (
                (getattr(user, 'full_name', None) or getattr(user, 'username', None) or f'#{uid}')
                if user else f'#{uid}'
            )
            key = ' '.join(str(raw_name).split()).casefold()
            by_name[key].append(uid)

        id_to_canonical: dict[int, int] = {}
        linked: dict[int, list[int]] = {}
        for ids in by_name.values():
            preferred = sorted(
                ids,
                key=lambda i: (
                    0 if (user_map.get(i) and getattr(user_map[i], 'employee_code', None)) else 1,
                    i,
                ),
            )[0]
            linked[preferred] = sorted(set(ids))
            for i in ids:
                id_to_canonical[i] = preferred
        return user_map, id_to_canonical, linked

    @classmethod
    def _aggregate(cls, rows: list[dict]) -> dict:
        raw_user_ids = sorted({row['user_id'] for row in rows if row.get('user_id')})
        user_map, id_to_canonical, linked = cls._canonical_user_map(raw_user_ids)

        by_user: dict[int, dict] = {}
        assignment_keys: set[tuple] = set()
        lead_keys: set[tuple] = set()
        worker_keys: set[tuple] = set()
        sites: set[str] = set()

        for row in rows:
            raw_uid = row['user_id']
            uid = id_to_canonical.get(raw_uid, raw_uid)
            src = row['source']
            sid = row['source_id']
            role = row['role']
            # Dedup theo người (canonical) + nguồn + bản ghi
            key = (uid, src, sid)
            assignment_keys.add(key)
            if role == 'lead':
                lead_keys.add(key)
            else:
                worker_keys.add(key)

            site_key = row.get('site_name') or (f"id:{row['site_id']}" if row.get('site_id') else None)
            if site_key:
                sites.add(site_key.casefold() if isinstance(site_key, str) else str(site_key))

            bucket = by_user.get(uid)
            if bucket is None:
                bucket = {
                    'user_id': uid,
                    'lead_count': 0,
                    'worker_count': 0,
                    'by_source': {s: 0 for s in sorted(VALID_SOURCES)},
                    '_lead_keys': set(),
                    '_worker_keys': set(),
                    '_assign_keys': set(),
                    '_sites': set(),
                }
                by_user[uid] = bucket

            assign_key = (src, sid)
            if assign_key not in bucket['_assign_keys']:
                bucket['_assign_keys'].add(assign_key)
                bucket['by_source'][src] = bucket['by_source'].get(src, 0) + 1
            if role == 'lead':
                if assign_key not in bucket['_lead_keys']:
                    bucket['_lead_keys'].add(assign_key)
                    bucket['lead_count'] += 1
            else:
                if assign_key not in bucket['_worker_keys']:
                    bucket['_worker_keys'].add(assign_key)
                    bucket['worker_count'] += 1
            if site_key:
                bucket['_sites'].add(
                    site_key.casefold() if isinstance(site_key, str) else str(site_key)
                )

        employees = []
        for uid, bucket in by_user.items():
            user = user_map.get(uid)
            employees.append({
                'user_id': uid,
                'linked_user_ids': linked.get(uid, [uid]),
                'employee_code': getattr(user, 'employee_code', None) if user else None,
                'full_name': (
                    (getattr(user, 'full_name', None) or getattr(user, 'username', None) or f'#{uid}')
                    if user else f'#{uid}'
                ),
                'department': getattr(user, 'department', None) if user else None,
                'lead_count': bucket['lead_count'],
                'worker_count': bucket['worker_count'],
                'total_assignments': len(bucket['_assign_keys']),
                'distinct_sites': len(bucket['_sites']),
                'by_source': dict(bucket['by_source']),
            })

        employees.sort(
            key=lambda e: (-e['total_assignments'], (e['full_name'] or '').casefold()),
        )

        return {
            'metrics': {
                'total_assignments': len(assignment_keys),
                'lead_count': len(lead_keys),
                'worker_count': len(worker_keys),
                'distinct_sites': len(sites),
            },
            'employees': employees,
        }

    # ── Sources ───────────────────────────────────────────────────────────────

    @classmethod
    def _from_maintenance(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
    ) -> list[dict]:
        from app.models import PersonnelTask, UserBuildingAssignment
        from app.services.personnel_task_daily_staffing import load_daily_user_ids_by_task_date

        pad_start = timezone.make_aware(
            datetime.combine(date_from - timedelta(days=1), time(0, 0)),
            timezone.get_current_timezone(),
        )
        pad_end = timezone.make_aware(
            datetime.combine(date_to + timedelta(days=1), time(23, 59, 59)),
            timezone.get_current_timezone(),
        )

        tasks = list(
            PersonnelTask.objects
            .filter(work_type='maintenance', from_execution_plan=False)
            .exclude(status__in=list(CANCELLED_STATUSES | {'paused'}))
            .filter(execution_date__isnull=False)
            .filter(
                Q(execution_date__lte=pad_end)
                & (Q(end_date__isnull=True) | Q(end_date__gte=pad_start))
            )
            .select_related('building', 'leader', 'system_type')
        )
        if not tasks:
            return []

        task_ids = [t.id for t in tasks]
        assign_map: dict[int, list[int]] = defaultdict(list)
        for task_id, uid in UserBuildingAssignment.objects.filter(
            personnel_task_id__in=task_ids,
        ).values_list('personnel_task_id', 'user_id'):
            assign_map[task_id].append(uid)

        daily_by_task = load_daily_user_ids_by_task_date(task_ids)

        rows: list[dict] = []
        for task in tasks:
            start_d = _to_date(task.execution_date)
            end_d = _effective_end(start_d, _to_date(task.end_date), task.status, date_to)
            if not _ranges_overlap(start_d, end_d, date_from, date_to):
                continue

            day_map = daily_by_task.get(task.id)
            if not _visible_with_daily(day_map, date_from, date_to):
                continue

            site_id = task.building_id
            site_name = ''
            if getattr(task, 'building', None):
                site_name = (task.building.name or '').strip()
            title = (
                f"Bảo trì — {site_name}"
                if site_name else 'Bảo trì'
            )
            if task.so_thu_tu_dot:
                title = f"{title} (Đợt {task.so_thu_tu_dot})"
            if getattr(task, 'system_type', None) and task.system_type.name:
                title = f"{title} — {task.system_type.name}"

            detail = f'/assignments/add?id={task.id}'

            if task.leader_id and (user_filter is None or task.leader_id in user_filter):
                rows.append(_make_row(
                    user_id=task.leader_id,
                    role='lead',
                    source='maintenance',
                    source_id=task.id,
                    title=title,
                    site_id=site_id,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=task.status,
                    detail_path=detail,
                ))

            worker_ids = _resolve_worker_ids(
                assign_map.get(task.id, []),
                day_map,
                date_from,
                date_to,
            )
            for uid in worker_ids:
                if user_filter is not None and uid not in user_filter:
                    continue
                rows.append(_make_row(
                    user_id=uid,
                    role='worker',
                    source='maintenance',
                    source_id=task.id,
                    title=title,
                    site_id=site_id,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=task.status,
                    detail_path=detail,
                ))
        return rows

    @classmethod
    def _from_incidents(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
    ) -> list[dict]:
        from app.models import Incident, IncidentAssignment, PersonnelTask
        from app.services.personnel_task_daily_staffing import load_daily_user_ids_by_task_date

        pad_start = timezone.make_aware(
            datetime.combine(date_from - timedelta(days=1), time(0, 0)),
            timezone.get_current_timezone(),
        )
        pad_end = timezone.make_aware(
            datetime.combine(date_to + timedelta(days=1), time(23, 59, 59)),
            timezone.get_current_timezone(),
        )

        # Lấy rộng: có ngày bắt đầu trước cuối khoảng, hoặc chưa có ngày bắt đầu
        # nhưng reported/created trong/trước khoảng (sẽ lọc overlap sau).
        incidents = list(
            Incident.objects
            .exclude(status__in=list(CANCELLED_STATUSES))
            .filter(
                Q(execution_start__lte=pad_end)
                | Q(execution_start__isnull=True, reported_at__lte=pad_end)
                | Q(execution_start__isnull=True, reported_at__isnull=True, created_at__lte=pad_end)
            )
            .select_related('building', 'leader', 'system_type')
        )
        if not incidents:
            return []

        inc_ids = [i.id for i in incidents]
        assign_map: dict[int, list[int]] = defaultdict(list)
        for inc_id, uid in IncidentAssignment.objects.filter(
            incident_id__in=inc_ids,
        ).values_list('incident_id', 'user_id'):
            assign_map[inc_id].append(uid)

        # Daily staffing qua PersonnelTask gắn incident (nguồn lưới ngày trên lịch)
        pt_list = list(
            PersonnelTask.objects
            .filter(incident_id__in=inc_ids, from_execution_plan=False)
            .exclude(status__in=list(CANCELLED_STATUSES | {'paused'}))
            .only('id', 'incident_id')
        )
        pt_ids = [p.id for p in pt_list]
        daily_by_pt = load_daily_user_ids_by_task_date(pt_ids)
        daily_maps_by_inc: dict[int, dict] = defaultdict(dict)
        for pt in pt_list:
            if not pt.incident_id:
                continue
            for day_str, uids in (daily_by_pt.get(pt.id) or {}).items():
                bucket = daily_maps_by_inc[pt.incident_id].setdefault(day_str, set())
                bucket.update(uids or [])

        rows: list[dict] = []
        for inc in incidents:
            start_d = (
                _to_date(inc.execution_start)
                or _to_date(inc.reported_at)
                or _to_date(inc.created_at)
            )
            raw_end = (
                _to_date(inc.execution_end)
                or _to_date(inc.resolved_at)
                or _to_date(inc.closed_at)
            )
            end_d = _effective_end(start_d, raw_end, inc.status, date_to)
            if not _ranges_overlap(start_d, end_d, date_from, date_to):
                continue

            day_map = daily_maps_by_inc.get(inc.id) or None
            if not _visible_with_daily(day_map, date_from, date_to):
                continue

            site_id = inc.building_id
            site_name = ''
            if getattr(inc, 'building', None):
                site_name = (inc.building.name or '').strip()
            title = (inc.title or '').strip() or f'Sự cố #{inc.id}'
            detail = f'/incidents?id={inc.id}'

            if inc.leader_id and (user_filter is None or inc.leader_id in user_filter):
                rows.append(_make_row(
                    user_id=inc.leader_id,
                    role='lead',
                    source='incident',
                    source_id=inc.id,
                    title=title,
                    site_id=site_id,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=inc.status,
                    detail_path=detail,
                    source_code=str(inc.id),
                ))

            worker_ids = _resolve_worker_ids(
                _merge_worker_ids(
                    _extract_user_ids(inc.assigned_user_ids),
                    assign_map.get(inc.id, []),
                ),
                day_map,
                date_from,
                date_to,
            )
            for uid in worker_ids:
                if user_filter is not None and uid not in user_filter:
                    continue
                rows.append(_make_row(
                    user_id=uid,
                    role='worker',
                    source='incident',
                    source_id=inc.id,
                    title=title,
                    site_id=site_id,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=inc.status,
                    detail_path=detail,
                    source_code=str(inc.id),
                ))
        return rows

    @classmethod
    def _from_construction(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
    ) -> list[dict]:
        from app.models import ConstructionWork, ConstructionWorkAssignment
        from app.services.construction_work_daily_staffing import load_daily_user_ids_by_work_date

        pad_start = timezone.make_aware(
            datetime.combine(date_from - timedelta(days=1), time(0, 0)),
            timezone.get_current_timezone(),
        )
        pad_end = timezone.make_aware(
            datetime.combine(date_to + timedelta(days=1), time(23, 59, 59)),
            timezone.get_current_timezone(),
        )

        works = list(
            ConstructionWork.objects
            .exclude(status__in=list(CANCELLED_STATUSES | {'paused'}))
            .filter(
                Q(start_date__isnull=False)
                & Q(start_date__lte=pad_end)
                & (Q(end_date__isnull=True) | Q(end_date__gte=pad_start))
            )
            .select_related('leader', 'employee')
        )
        if not works:
            return []

        cw_ids = [w.id for w in works]
        cw_assign: dict[int, list[int]] = defaultdict(list)
        for cw_id, uid in ConstructionWorkAssignment.objects.filter(
            construction_work_id__in=cw_ids,
        ).values_list('construction_work_id', 'user_id'):
            cw_assign[cw_id].append(uid)

        daily_by_cw = load_daily_user_ids_by_work_date(cw_ids)

        rows: list[dict] = []
        for cw in works:
            start_d = _to_date(cw.start_date)
            end_d = _effective_end(start_d, _to_date(cw.end_date), cw.status, date_to)
            if not _ranges_overlap(start_d, end_d, date_from, date_to):
                continue

            day_map = daily_by_cw.get(cw.id)
            if not _visible_with_daily(day_map, date_from, date_to):
                continue

            site_name = (cw.building_name or '').strip() or 'Công trình'
            title = (cw.name or '').strip() or f'Hạng mục nhỏ #{cw.id}'
            detail = f'/assignments/construction?id={cw.id}'

            if cw.leader_id and (user_filter is None or cw.leader_id in user_filter):
                rows.append(_make_row(
                    user_id=cw.leader_id,
                    role='lead',
                    source='construction',
                    source_id=cw.id,
                    title=title,
                    site_id=None,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=cw.status,
                    detail_path=detail,
                ))

            worker_ids = _resolve_worker_ids(
                _merge_worker_ids(
                    _extract_user_ids(cw.employee_ids),
                    cw_assign.get(cw.id, []),
                    [cw.employee_id] if cw.employee_id else [],
                ),
                day_map,
                date_from,
                date_to,
            )
            for uid in worker_ids:
                if user_filter is not None and uid not in user_filter:
                    continue
                rows.append(_make_row(
                    user_id=uid,
                    role='worker',
                    source='construction',
                    source_id=cw.id,
                    title=title,
                    site_id=None,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=cw.status,
                    detail_path=detail,
                ))
        return rows

    @classmethod
    def _from_repairs(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
    ) -> list[dict]:
        from app.models import Repair
        from app.services.repair_daily_staffing import load_daily_user_ids_by_repair_date

        pad_start = timezone.make_aware(
            datetime.combine(date_from - timedelta(days=1), time(0, 0)),
            timezone.get_current_timezone(),
        )
        pad_end = timezone.make_aware(
            datetime.combine(date_to + timedelta(days=1), time(23, 59, 59)),
            timezone.get_current_timezone(),
        )

        repairs = list(
            Repair.objects
            .filter(repair_location='at_site')
            .exclude(status__in=list(CANCELLED_STATUSES | {'paused'}))
            .filter(
                Q(receive_date__isnull=False)
                & Q(receive_date__lte=pad_end)
                & (
                    Q(actual_return_date__isnull=True, expected_return_date__isnull=True)
                    | Q(actual_return_date__gte=pad_start)
                    | Q(expected_return_date__gte=pad_start)
                )
            )
            .select_related('equipment', 'equipment__building', 'leader')
        )
        if not repairs:
            return []

        repair_ids = [r.id for r in repairs]
        daily_by_repair = load_daily_user_ids_by_repair_date(repair_ids)

        rows: list[dict] = []
        for repair in repairs:
            start_d = _to_date(repair.receive_date)
            raw_end = (
                _to_date(repair.actual_return_date)
                or _to_date(repair.expected_return_date)
            )
            end_d = _effective_end(start_d, raw_end, repair.status, date_to)
            if not _ranges_overlap(start_d, end_d, date_from, date_to):
                continue

            day_map = daily_by_repair.get(repair.id)
            if not _visible_with_daily(day_map, date_from, date_to):
                continue

            site_name = _repair_building_name(repair) or 'Công trình'
            equipment_name = (
                (getattr(getattr(repair, 'equipment', None), 'name', None) or '').strip()
                or (repair.equipment_name or '').strip()
                or f'Sửa chữa #{repair.id}'
            )
            title = equipment_name
            detail = f'/repairs?id={repair.id}'
            site_id = None
            if getattr(repair, 'equipment', None) and repair.equipment.building_id:
                site_id = repair.equipment.building_id

            if repair.leader_id and (user_filter is None or repair.leader_id in user_filter):
                rows.append(_make_row(
                    user_id=repair.leader_id,
                    role='lead',
                    source='repair',
                    source_id=repair.id,
                    title=title,
                    site_id=site_id,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=repair.status,
                    detail_path=detail,
                ))

            worker_ids = _resolve_worker_ids(
                _extract_user_ids(repair.assigned_to_ids),
                day_map,
                date_from,
                date_to,
            )
            for uid in worker_ids:
                if user_filter is not None and uid not in user_filter:
                    continue
                rows.append(_make_row(
                    user_id=uid,
                    role='worker',
                    source='repair',
                    source_id=repair.id,
                    title=title,
                    site_id=site_id,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=repair.status,
                    detail_path=detail,
                ))
        return rows

    @classmethod
    def _from_projects(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
    ) -> list[dict]:
        from app.models import Project, ProjectAssignment, ProjectTask, ProjectTaskAssignment

        PROJECT_LEAD_ROLES = frozenset({'manager', 'chief_commander'})

        projects = list(
            Project.objects
            .exclude(status__in=list(EXCLUDED_PROJECT_STATUSES))
            .select_related('building', 'project_manager')
        )
        if not projects:
            return []

        project_ids = [p.id for p in projects]

        task_span: dict[int, tuple[date | None, date | None]] = {}
        for pid, t_start, t_due, t_done in ProjectTask.objects.filter(
            project_id__in=project_ids,
        ).values_list('project_id', 'start_date', 'due_date', 'completed_date'):
            s = _to_date(t_start) or _to_date(t_due)
            e = _to_date(t_done) or _to_date(t_due) or s
            if not s:
                continue
            prev = task_span.get(pid)
            if not prev:
                task_span[pid] = (s, e or s)
            else:
                ps, pe = prev
                task_span[pid] = (
                    min(ps, s) if ps else s,
                    max(pe, e or s) if pe else (e or s),
                )

        rows: list[dict] = []
        project_meta: dict[int, dict] = {}

        for project in projects:
            start_d = _to_date(project.start_date)
            raw_end = (
                _to_date(project.actual_end_date)
                or _to_date(project.planned_end_date)
            )
            if not start_d and project.id in task_span:
                start_d, span_end = task_span[project.id]
                raw_end = raw_end or span_end
            end_d = _effective_end(start_d, raw_end, project.status, date_to)
            if not _ranges_overlap(start_d, end_d, date_from, date_to):
                continue

            site_name = ''
            site_id = project.building_id
            if getattr(project, 'building', None):
                site_name = (project.building.name or '').strip()
            if not site_name:
                site_name = (project.name or '').strip()
            title = (project.name or '').strip() or f'Dự án {project.code}'
            detail = f'/projects?id={project.id}'
            project_meta[project.id] = {
                'site_id': site_id,
                'site_name': site_name,
                'date_from': start_d,
                'date_to': end_d,
                'status': project.status,
                'title': title,
                'code': project.code,
            }

            pm_id = project.project_manager_id
            if pm_id and (user_filter is None or pm_id in user_filter):
                rows.append(_make_row(
                    user_id=pm_id,
                    role='lead',
                    source='project',
                    source_id=project.id,
                    title=title,
                    site_id=site_id,
                    site_name=site_name,
                    date_from=start_d,
                    date_to=end_d,
                    status=project.status,
                    detail_path=detail,
                    source_code=project.code,
                    project_id=project.id,
                ))

        for row in ProjectAssignment.objects.filter(
            project_id__in=list(project_meta.keys()),
            status='active',
        ).values('project_id', 'user_id', 'role', 'participation_from', 'participation_to'):
            meta = project_meta.get(row['project_id'])
            if not meta:
                continue
            uid = row['user_id']
            if user_filter is not None and uid not in user_filter:
                continue
            p_start = _to_date(row.get('participation_from')) or meta['date_from']
            p_end = _effective_end(
                p_start,
                _to_date(row.get('participation_to')),
                'active',
                date_to,
            )
            if not _ranges_overlap(p_start, p_end, date_from, date_to):
                continue
            role_code = (row.get('role') or '').strip().lower()
            is_lead = role_code in PROJECT_LEAD_ROLES
            pid = row['project_id']
            rows.append(_make_row(
                user_id=uid,
                role='lead' if is_lead else 'worker',
                source='project',
                source_id=pid,
                title=meta['title'],
                site_id=meta['site_id'],
                site_name=meta['site_name'],
                date_from=p_start,
                date_to=p_end,
                status=meta['status'],
                detail_path=f'/projects?id={pid}',
                source_code=meta.get('code'),
                project_id=pid,
            ))

        tasks = list(
            ProjectTask.objects
            .filter(project_id__in=list(project_meta.keys()))
            .filter(Q(start_date__isnull=False) | Q(due_date__isnull=False))
            .select_related('project', 'project__building')
        )

        task_ids = []
        task_meta: dict[int, dict] = {}
        for task in tasks:
            start_d = _to_date(task.start_date) or _to_date(task.due_date)
            end_d = _effective_end(
                start_d,
                _to_date(task.completed_date) or _to_date(task.due_date),
                task.status,
                date_to,
            )
            if not _ranges_overlap(start_d, end_d, date_from, date_to):
                continue
            task_ids.append(task.id)
            project = task.project
            site_name = ''
            site_id = None
            if project is not None:
                site_id = project.building_id
                if getattr(project, 'building', None):
                    site_name = (project.building.name or '').strip()
                if not site_name:
                    site_name = (project.name or '').strip()
            task_meta[task.id] = {
                'title': (task.name or '').strip() or f'Task #{task.id}',
                'site_id': site_id,
                'site_name': site_name,
                'date_from': start_d,
                'date_to': end_d,
                'status': task.status,
                'project_id': project.id if project else None,
                'project_code': getattr(project, 'code', None) if project else None,
            }

        assign_by_task: dict[int, list[int]] = defaultdict(list)
        if task_ids:
            for task_id, uid in ProjectTaskAssignment.objects.filter(
                task_id__in=task_ids,
            ).values_list('task_id', 'user_id'):
                assign_by_task[task_id].append(uid)

        daily_by_task: dict[int, dict] = {}
        try:
            from app.services.project_schema import project_daily_staffing_table_ready
            if project_daily_staffing_table_ready():
                from app.models import ProjectTaskDailyStaffing

                # Mọi lưới của task overlap + task có staffing trong khoảng (kể cả lệch span)
                staffing_qs = ProjectTaskDailyStaffing.objects.filter(
                    Q(task_id__in=task_ids)
                    | Q(work_date__gte=date_from, work_date__lte=date_to)
                ).exclude(
                    task__project__status__in=list(EXCLUDED_PROJECT_STATUSES),
                ).select_related('task', 'task__project', 'task__project__building')

                for row in staffing_qs.iterator(chunk_size=500):
                    task = row.task
                    if not task or not row.user_id or not row.work_date:
                        continue
                    day_str = row.work_date.isoformat()
                    daily_by_task.setdefault(task.id, {}).setdefault(day_str, set()).add(row.user_id)
                    if task.id not in task_meta and date_from <= row.work_date <= date_to:
                        project = getattr(task, 'project', None)
                        if project is None or project.id not in project_meta:
                            continue
                        site_name = ''
                        site_id = project.building_id
                        if getattr(project, 'building', None):
                            site_name = (project.building.name or '').strip()
                        if not site_name:
                            site_name = (project.name or '').strip()
                        start_d = _to_date(task.start_date) or row.work_date
                        end_d = _effective_end(
                            start_d,
                            _to_date(task.completed_date) or _to_date(task.due_date),
                            task.status,
                            date_to,
                        )
                        task_meta[task.id] = {
                            'title': (task.name or '').strip() or f'Task #{task.id}',
                            'site_id': site_id,
                            'site_name': site_name,
                            'date_from': start_d,
                            'date_to': end_d,
                            'status': task.status,
                            'project_id': project.id,
                            'project_code': getattr(project, 'code', None),
                        }
        except Exception:
            logger.exception('[StaffAssignmentStats] project daily staffing failed')

        for task_id, meta in list(task_meta.items()):
            day_map = daily_by_task.get(task_id)
            if not _visible_with_daily(day_map, date_from, date_to):
                task_meta.pop(task_id, None)
                continue
            worker_ids = _resolve_worker_ids(
                assign_by_task.get(task_id, []),
                day_map,
                date_from,
                date_to,
            )
            pid = meta['project_id']
            for uid in worker_ids:
                if user_filter is not None and uid not in user_filter:
                    continue
                rows.append(_make_row(
                    user_id=uid,
                    role='worker',
                    source='project',
                    source_id=task_id,
                    title=meta['title'],
                    site_id=meta['site_id'],
                    site_name=meta['site_name'],
                    date_from=meta['date_from'],
                    date_to=meta['date_to'],
                    status=meta['status'],
                    detail_path=f'/projects?id={pid}' if pid else '/projects',
                    source_code=meta.get('project_code'),
                    project_id=pid,
                ))

        return rows



def parse_stats_query(params) -> dict:
    """Parse query params chung cho summary & details."""
    raw_from = params.get('date_from') or params.get('from')
    raw_to = params.get('date_to') or params.get('to')
    if not raw_from or not raw_to:
        raise ValueError('date_from and date_to are required (YYYY-MM-DD)')
    try:
        date_from = date.fromisoformat(str(raw_from)[:10])
        date_to = date.fromisoformat(str(raw_to)[:10])
    except ValueError as exc:
        raise ValueError('date_from/date_to must be ISO date YYYY-MM-DD') from exc

    role = (params.get('role') or 'all').strip().lower()
    if role not in VALID_ROLES:
        raise ValueError('role must be all|lead|worker')

    user_ids = _parse_id_list(params.get('user_ids'))
    raw_user = params.get('user_id')
    if raw_user not in (None, ''):
        try:
            uid = int(raw_user)
        except (TypeError, ValueError) as exc:
            raise ValueError('user_id must be an integer') from exc
        user_ids = [uid]

    sources = _parse_sources(params.get('sources'))

    raw_dept = (params.get('department_group') or params.get('department') or '').strip().lower()
    department_group = None
    if raw_dept:
        # Cho phép alias thân thiện
        aliases = {
            'ky_thuat': DEPT_GROUP_KY_THUAT,
            'kỹ thuật': DEPT_GROUP_KY_THUAT,
            'ky thuat': DEPT_GROUP_KY_THUAT,
            'doi_ngoai': DEPT_GROUP_DOI_NGOAI,
            'đội ngoài': DEPT_GROUP_DOI_NGOAI,
            'doi ngoai': DEPT_GROUP_DOI_NGOAI,
        }
        department_group = aliases.get(raw_dept, raw_dept)
        if department_group not in VALID_DEPT_GROUPS:
            raise ValueError('department_group must be ky_thuat|doi_ngoai')

    return {
        'date_from': date_from,
        'date_to': date_to,
        'user_ids': user_ids,
        'role': role,
        'sources': sources,
        'department_group': department_group,
    }
