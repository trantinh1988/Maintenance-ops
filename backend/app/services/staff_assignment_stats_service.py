"""
Thống kê Phân công Nhân sự — gom lead/worker từ 5 nguồn Lịch công tác.

Nguồn:
  project | construction | repair | incident | maintenance

Quy tắc (đã chốt):
  - Overlap khoảng ngày filter với khoảng CV
  - Thiếu ngày kết thúc → chỉ tính ngày bắt đầu (khớp expand Lịch công tác)
  - Đã lập daily staffing → chỉ NV có mặt trong khoảng; ngày trống ẩn cả lead
  - Bảo trì / Sự cố: cùng công trình + khoảng ngày chồng lấn (nhiều hệ thống) đếm 1
  - NV đã nghỉ việc: ẩn khi date_from > termination_date (tháng/ngày sau nghỉ);
    năm nghỉ vẫn hiện nếu khoảng lọc còn giao trước/ngày nghỉ
  - Repair chỉ at_site
  - Project: TH chỉ NV có trên lưới Phân công (daily staffing) trong khoảng lọc;
    Quản lý dự án / Chỉ huy trưởng = Người phụ trách (tài khoản đăng nhập tính theo hồ sơ NV đã liên kết);
    mỗi người phụ trách chưa có tên trên lưới vẫn đếm việc phụ trách (một dòng / người)
  - KPI (services/staff_kpi.py): chuyên cần 20 + khối lượng 50 + phụ trách 10 + đúng hạn 20, điểm cộng
    tăng ca ≤ 10 (tổng ≤ 100); công phụ trách theo ngày ĐỘI làm (lead_days); luôn tính trên mọi
    nguồn / vai trò, chỉ phần đã diễn ra tới hôm nay
"""
from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Iterable

from django.db.models import Q
from django.utils import timezone

from app.services.shift_day_weight import weight_from_shift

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

# Nguồn đếm theo công trình (không nhân theo từng hệ thống/task)
# Khớp Lịch công tác: group Ngày + Công trình + Loại
SITE_CLUSTER_SOURCES = frozenset({'maintenance', 'incident'})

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

# Dự án hủy: bỏ hẳn. Dự án đã đóng (xong, đã nghiệm thu): giữ ngày đã làm (tới hôm nay) để KPI /
# Lịch công tác các tháng trước không mất công, bỏ lịch tương lai còn sót trên lưới.
EXCLUDED_PROJECT_STATUSES = frozenset({'cancelled'})
CLOSED_PROJECT_STATUSES = frozenset({'closed'})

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


def _round_kpi(value: float) -> float:
    return round(float(value) + 1e-9, 2)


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


def _day_map_from_weights(weight_map: dict | None) -> dict:
    """{day: {uid: w}} → {day: set(uid)} cho resolve/visibility."""
    if not weight_map:
        return {}
    out: dict = {}
    for day_str, users in weight_map.items():
        out[day_str] = set(users.keys()) if users else set()
    return out


def _span_assigned_days(
    start_d: date | None,
    end_d: date | None,
    date_from: date,
    date_to: date,
) -> float:
    clipped = _clip_interval(start_d, end_d, date_from, date_to)
    if not clipped:
        return 1.0
    return float((clipped[1] - clipped[0]).days + 1)


def _user_day_weights_in_range(
    weight_by_day_user: dict | None,
    user_id: int,
    date_from: date,
    date_to: date,
) -> dict[str, float]:
    """Lấy {YYYY-MM-DD: weight} của user trong khoảng lọc."""
    out: dict[str, float] = {}
    if not weight_by_day_user or user_id is None:
        return out
    uid = int(user_id)
    for day_str, users in weight_by_day_user.items():
        try:
            d = date.fromisoformat(str(day_str)[:10])
        except ValueError:
            continue
        if d < date_from or d > date_to:
            continue
        if not users:
            continue
        w = users.get(uid)
        if w is None:
            continue
        out[str(day_str)[:10]] = float(w)
    return out


def _assigned_days_for_user(
    user_id: int,
    weight_by_day_user: dict | None,
    start_d: date | None,
    end_d: date | None,
    date_from: date,
    date_to: date,
    *,
    role: str = 'worker',
) -> tuple[float, dict[str, float]]:
    """
    Ngày phân công để nhân KPI.
    - Đã lập lưới «Phân công theo ngày» → chỉ ngày user được tick
      (full=1, am/pm=0.5). Ngày trống trên lưới (0/0) không tính.
    - Worker không tick trên lưới đã lập → 0 (không tính).
    - Lead (Người phụ trách) của CV đang chạy trong kỳ mà chưa tick
      → credit 1.0 (vẫn đếm CV Phụ trách; không lấy cả span lịch).
    - Chưa lập lưới → số ngày lịch clip khoảng CV (thiếu end = 1).
    """
    day_weights = _user_day_weights_in_range(
        weight_by_day_user, user_id, date_from, date_to,
    )
    if day_weights:
        total = round(sum(day_weights.values()), 2)
        return total, day_weights
    if _has_daily_staffing(_day_map_from_weights(weight_by_day_user)):
        if role == 'lead':
            return 1.0, {}
        return 0.0, {}
    return _span_assigned_days(start_d, end_d, date_from, date_to), {}


def _should_emit_assignment_row(
    *,
    day_map: dict | None,
    assigned_days: float,
    role: str = 'worker',
) -> bool:
    """Worker trên lưới mà không có ngày tick → bỏ. Lead vẫn được đếm."""
    if role == 'lead':
        return True
    if _has_daily_staffing(day_map) and float(assigned_days or 0) <= 0:
        return False
    return True


def _append_stats_row(
    rows: list,
    row: dict,
    *,
    day_map: dict | None,
    assigned_days: float,
    day_weights: dict | None,
    weight_map: dict | None = None,
    span_start: date | None = None,
    span_end: date | None = None,
    filter_from: date | None = None,
    filter_to: date | None = None,
) -> None:
    role = row.get('role') or 'worker'
    if not _should_emit_assignment_row(
        day_map=day_map, assigned_days=assigned_days, role=role,
    ):
        return
    row['assigned_days'] = assigned_days
    row['day_weights'] = day_weights or {}
    row['credit_only'] = role == 'lead' and _has_daily_staffing(day_map) and not day_weights
    # Hiển thị / gom theo ngày thực phân công (không bung span kế hoạch đợt)
    if filter_from and filter_to and weight_map is not None:
        row_from, row_to = _resolve_row_dates(
            day_weights=day_weights,
            weight_map=weight_map,
            start_d=span_start or _to_date(row.get('date_from')),
            end_d=span_end or _to_date(row.get('date_to')),
            date_from=filter_from,
            date_to=filter_to,
        )
        if row_from:
            row['date_from'] = row_from.isoformat()
            row['date_to'] = (row_to or row_from).isoformat()
    rows.append(row)


def _row_day_map(row: dict, date_from: date | None, date_to: date | None) -> dict[str, float]:
    """
    Ngày có mặt của một dòng: lưới theo ngày (ca N = 1, S/C = 0,5); phiếu chưa có lưới →
    mỗi ngày trong khoảng của dòng (cắt theo kỳ) = 1. Dòng phụ trách chỉ ghi công (credit_only) → {}.
    """
    weights = row.get('day_weights') or {}
    if weights:
        return {str(k)[:10]: float(v or 0) for k, v in weights.items() if v and float(v) > 0}
    if row.get('credit_only'):
        return {}
    start, end = _to_date(row.get('date_from')), _to_date(row.get('date_to'))
    if date_from and date_to:
        clipped = _clip_interval(start, end, date_from, date_to)
        if not clipped:
            return {}
        start, end = clipped
    if not start:
        return {}
    out: dict[str, float] = {}
    cur = start
    while cur <= (end or start):
        out[cur.isoformat()] = 1.0
        cur += timedelta(days=1)
    return out


def _plan_key(source: str, source_id) -> tuple | None:
    """Khóa kế hoạch gốc (services/work_plan.py) của một dòng: dự án theo Công việc, còn lại theo phiếu."""
    try:
        sid = int(source_id)
    except (TypeError, ValueError):
        return None
    if sid <= 0:
        return None  # dòng ghi công người phụ trách dự án (source_id âm)
    if source == 'project':
        return ('project_task', sid)
    if source in ('maintenance', 'incident', 'repair', 'construction'):
        return (source, sid)
    return None


def _plan_summary(outs: dict) -> dict:
    """Tóm tắt kết quả kế hoạch của một việc (một hoặc nhiều phiếu / Công việc) cho thẻ chi tiết."""
    items = list(outs.values())
    counts: dict[str, int] = {}
    for o in items:
        key = 'excused' if o['excused'] and o['status'] in ('late', 'overdue') else o['status']
        counts[key] = counts.get(key, 0) + 1
    single = items[0] if len(items) == 1 else None
    return {
        'count': len(items),
        'counts': counts,
        'planned_days': single['planned_days'] if single else None,
        'actual_start': single['actual_start'] if single else None,
        'actual_days': single['actual_days'] if single else None,
        'late_days': single['late_days'] if single else None,
        'early_days': single['early_days'] if single else None,
        'late_hours': single['late_hours'] if single else None,
        'planned_end': single['planned_end'] if single else None,
        'extended': single['extended'] if single else sum(o['extended'] for o in items),
        'factor': single['factor'] if single else None,
        'status': single['status'] if single else None,
        'excused': single['excused'] if single else False,
        'delay_reason': single['delay_reason'] if single else '',
    }


def _merge_day_weights(*maps: dict | None) -> dict[str, float]:
    """Union ngày: cùng ngày lấy max (tránh nhân đôi khi nhiều hệ thống)."""
    out: dict[str, float] = {}
    for m in maps:
        if not m:
            continue
        for day_str, w in m.items():
            key = str(day_str)[:10]
            try:
                val = float(w)
            except (TypeError, ValueError):
                continue
            if val <= 0:
                continue
            out[key] = max(out.get(key, 0.0), val)
    return out


def _days_factor(assigned_days: float | None, day_weights: dict | None = None) -> float:
    """Hệ số ngày nhân KPI. 0 = không tính (ngày trống trên lưới)."""
    if day_weights:
        return round(sum(float(w) for w in day_weights.values() if w), 2)
    if assigned_days is None:
        return 1.0
    try:
        return max(0.0, float(assigned_days))
    except (TypeError, ValueError):
        return 0.0


def _staff_identity_map(user_ids: Iterable[int]) -> dict[int, int]:
    """
    id → id hồ sơ nhân viên của cùng một người, chỉ theo liên kết tường minh
    (tài khoản đăng nhập → User.staff_profile). Không khớp theo họ tên.
    """
    from app.models import User

    ids = {int(x) for x in (user_ids or ()) if x is not None}
    if not ids:
        return {}
    identity = {uid: uid for uid in ids}
    for uid, profile_id in User.objects.filter(
        id__in=ids, staff_profile_id__isnull=False,
    ).values_list('id', 'staff_profile_id'):
        identity[uid] = profile_id
    return identity


def _expand_lead_ids_by_identity(lead_ids: set[int], peer_ids: set[int]) -> set[int]:
    """
    Quản lý dự án thường là tài khoản đăng nhập; lưới Phân công tick hồ sơ nhân viên.
    Tài khoản đã liên kết hồ sơ (User.staff_profile) → hồ sơ đó cũng là người phụ trách.
    """
    seeds = {int(x) for x in (lead_ids or set()) if x is not None}
    if not seeds:
        return set()
    peers = {int(x) for x in (peer_ids or set()) if x is not None}
    identity = _staff_identity_map(seeds | peers)
    lead_people = {identity.get(uid, uid) for uid in seeds}
    expanded = set(seeds)
    for uid, person in identity.items():
        if person in lead_people:
            expanded.add(uid)
    return expanded


def _dates_from_day_weights(day_weights: dict | None) -> tuple[date | None, date | None]:
    """Min/max ngày từ map {YYYY-MM-DD: weight}."""
    if not day_weights:
        return None, None
    days: list[date] = []
    for key in day_weights:
        if str(key).startswith('_'):
            continue
        try:
            days.append(date.fromisoformat(str(key)[:10]))
        except ValueError:
            continue
    if not days:
        return None, None
    return min(days), max(days)


def _staffed_days_in_range(
    weight_map: dict | None,
    date_from: date,
    date_to: date,
) -> dict[str, float]:
    """Mọi ngày có ≥1 NV trên lưới trong khoảng lọc (để hiển thị khoảng thực tế)."""
    out: dict[str, float] = {}
    if not weight_map:
        return out
    for day_str, users in weight_map.items():
        if not users:
            continue
        try:
            d = date.fromisoformat(str(day_str)[:10])
        except ValueError:
            continue
        if d < date_from or d > date_to:
            continue
        out[str(day_str)[:10]] = 1.0
    return out


def _resolve_row_dates(
    *,
    day_weights: dict | None,
    weight_map: dict | None,
    start_d: date | None,
    end_d: date | None,
    date_from: date,
    date_to: date,
) -> tuple[date | None, date | None]:
    """
    Ngày hiển thị / gom cluster:
    ưu tiên ngày user được tick → ngày có phân công trên lưới CV → span CV.
    """
    d0, d1 = _dates_from_day_weights(day_weights)
    if d0:
        return d0, d1
    if _has_daily_staffing(_day_map_from_weights(weight_map)):
        d0, d1 = _dates_from_day_weights(
            _staffed_days_in_range(weight_map, date_from, date_to)
        )
        if d0:
            return d0, d1
    clipped = _clip_interval(start_d, end_d, date_from, date_to)
    if clipped:
        return clipped[0], clipped[1]
    return start_d, end_d or start_d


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


def _normalize_text_key(value) -> str:
    try:
        return ' '.join(str(value or '').split()).casefold()
    except Exception:
        return str(value or '').strip().casefold()


def _site_cluster_key(row: dict) -> str:
    """Khóa công trình — ưu tiên building id, fallback tên (khớp Lịch công tác)."""
    site_id = row.get('site_id')
    if site_id is not None and site_id != '':
        try:
            return f'id:{int(site_id)}'
        except (TypeError, ValueError):
            return f'id:{site_id}'
    name = _normalize_text_key(row.get('site_name'))
    if name:
        return f'name:{name}'
    return f"fallback:{row.get('source')}:{row.get('source_id')}"


def _clip_interval(
    start_d: date | None,
    end_d: date | None,
    range_from: date | None,
    range_to: date | None,
) -> tuple[date, date] | None:
    if not start_d:
        return None
    end = end_d or start_d
    if end < start_d:
        end = start_d
    if range_from and end < range_from:
        return None
    if range_to and start_d > range_to:
        return None
    clipped_start = max(start_d, range_from) if range_from else start_d
    clipped_end = min(end, range_to) if range_to else end
    if clipped_end < clipped_start:
        return None
    return clipped_start, clipped_end


def _merge_dated_role_intervals(items: list[dict]) -> list[dict]:
    """
    Gộp khoảng ngày chồng lấn; giữ union role.
    items: [{start, end, role, ...}]
    """
    if not items:
        return []
    ordered = sorted(items, key=lambda x: (x['start'], x['end'], x.get('role') or ''))
    merged: list[dict] = []
    for item in ordered:
        if not merged or item['start'] > merged[-1]['end']:
            merged.append({
                'start': item['start'],
                'end': item['end'],
                'roles': {item.get('role')} if item.get('role') else set(),
                'titles': [item.get('title')] if item.get('title') else [],
                'system_names': (
                    [item.get('system_type_name')]
                    if item.get('system_type_name') else []
                ),
                'source_ids': [item.get('source_id')] if item.get('source_id') is not None else [],
                'day_weights': dict(item.get('day_weights') or {}),
                'assigned_days': float(item.get('assigned_days') or 0),
                'sample': item.get('sample') or item,
            })
            continue
        cur = merged[-1]
        cur['end'] = max(cur['end'], item['end'])
        if item.get('role'):
            cur['roles'].add(item['role'])
        if item.get('title') and item['title'] not in cur['titles']:
            cur['titles'].append(item['title'])
        sys_name = item.get('system_type_name')
        if sys_name and sys_name not in cur['system_names']:
            cur['system_names'].append(sys_name)
        if item.get('source_id') is not None and item['source_id'] not in cur['source_ids']:
            cur['source_ids'].append(item['source_id'])
        cur['day_weights'] = _merge_day_weights(
            cur.get('day_weights'),
            item.get('day_weights'),
        )
        cur['assigned_days'] = max(
            float(cur.get('assigned_days') or 0),
            float(item.get('assigned_days') or 0),
        )
    return merged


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


def _filter_rows_for_terminated_users(rows: list[dict], date_from: date) -> list[dict]:
    """
    NV đã xác nhận nghỉ việc:
    - Khoảng lọc bắt đầu sau ngày nghỉ (ngày/tháng từ sau nghỉ, hoặc năm sau)
      → bỏ khỏi thống kê / xuất.
    - Khoảng vẫn giao trước hoặc đúng ngày nghỉ (vd. cả năm nghỉ)
      → vẫn hiện; bỏ các dòng CV bắt đầu sau ngày nghỉ.
    """
    if not rows:
        return rows
    from app.models import User

    uids = sorted({r['user_id'] for r in rows if r.get('user_id') is not None})
    if not uids:
        return rows

    term_by_uid: dict[int, date | None] = {}
    for uid, is_term, term_date, updated_at in User.objects.filter(
        id__in=uids,
        is_terminated=True,
    ).values_list('id', 'is_terminated', 'termination_date', 'updated_at'):
        if not is_term:
            continue
        term = _to_date(term_date)
        if term is None:
            term = _to_date(updated_at)
        term_by_uid[uid] = term

    if not term_by_uid:
        return rows

    out: list[dict] = []
    for row in rows:
        uid = row.get('user_id')
        if uid not in term_by_uid:
            out.append(row)
            continue
        term = term_by_uid[uid]
        if term is None:
            # Đã nghỉ nhưng không suy ra được ngày → ẩn khi lọc từ năm sau năm hiện tại
            if date_from.year > timezone.localdate().year:
                continue
            out.append(row)
            continue
        if date_from > term:
            continue
        row_start = _to_date(row.get('date_from'))
        if row_start and row_start > term:
            continue
        out.append(row)
    return out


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
        # Union hệ thống nếu có
        sys_name = row.get('system_type_name')
        if sys_name:
            names = list(existing.get('system_type_names') or [])
            if existing.get('system_type_name') and existing['system_type_name'] not in names:
                names.append(existing['system_type_name'])
            if sys_name not in names:
                names.append(sys_name)
            existing['system_type_names'] = names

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


def _merge_project_detail_rows(rows: list[dict]) -> list[dict]:
    """Dự án: mỗi người một thẻ / dự án (khớp số "Dự án" trên bảng), liệt kê các Công việc."""
    out: list[dict] = []
    by_key: dict[tuple, dict] = {}
    for row in rows:
        pid = row.get('project_id')
        if row.get('source') != 'project' or pid is None:
            out.append(row)
            continue
        key = (row.get('user_id'), pid)
        merged = by_key.get(key)
        task = row.get('title') if row.get('source_id', 0) and int(row.get('source_id') or 0) > 0 else None
        if merged is None:
            merged = dict(row)
            merged['title'] = row.get('project_name') or row.get('title') or f'Dự án #{pid}'
            merged['task_titles'] = [task] if task else []
            merged['_roles'] = set(row.get('roles') or [row.get('role')])
            merged['_done'] = row.get('status_bucket') == 'completed'
            merged['detail_path'] = f'/projects/{pid}'
            by_key[key] = merged
            out.append(merged)
            continue
        if task and task not in merged['task_titles']:
            merged['task_titles'].append(task)
        merged['_roles'] |= set(row.get('roles') or [row.get('role')])
        merged['_done'] = merged['_done'] and row.get('status_bucket') == 'completed'
        if (row.get('date_from') or '9999') < (merged.get('date_from') or '9999'):
            merged['date_from'] = row['date_from']
        if (row.get('date_to') or '') > (merged.get('date_to') or ''):
            merged['date_to'] = row['date_to']
    for merged in by_key.values():
        roles = {r for r in merged.pop('_roles') if r}
        if 'both' in roles:
            roles |= {'lead', 'worker'}
        role = 'both' if {'lead', 'worker'} <= roles else ('lead' if 'lead' in roles else 'worker')
        merged['role'] = role
        merged['role_label'] = ROLE_LABELS[role]
        merged['roles'] = ['lead', 'worker'] if role == 'both' else [role]
        done = merged.pop('_done')
        merged['status_bucket'] = 'completed' if done else 'in_progress'
        merged['status_label'] = 'Hoàn thành' if done else 'Đang làm'
        if merged['task_titles']:
            merged['system_type_name'] = f"{len(merged['task_titles'])} công việc: " + ', '.join(merged['task_titles'][:4])
    return out


def _merge_site_cluster_detail_rows(
    rows: list[dict],
    date_from: date,
    date_to: date,
) -> list[dict]:
    """
    Bảo trì / Sự cố: cùng NV + công trình + khoảng ngày chồng lấn
    (nhiều hệ thống) → 1 dòng chi tiết.
    """
    passthrough: list[dict] = []
    groups: dict[tuple, list[dict]] = defaultdict(list)
    group_order: list[tuple] = []

    for row in rows:
        src = row.get('source')
        if src not in SITE_CLUSTER_SOURCES:
            passthrough.append(row)
            continue
        clipped = _clip_interval(
            _to_date(row.get('date_from')),
            _to_date(row.get('date_to')),
            date_from,
            date_to,
        )
        if not clipped:
            continue
        gkey = (row.get('user_id'), src, _site_cluster_key(row))
        if gkey not in groups:
            group_order.append(gkey)
        groups[gkey].append({
            'start': clipped[0],
            'end': clipped[1],
            'role': row.get('role'),
            'title': row.get('title'),
            'system_type_name': row.get('system_type_name'),
            'source_id': row.get('source_id'),
            'sample': row,
        })

    out: list[dict] = list(passthrough)
    for gkey in group_order:
        uid, src, _site = gkey
        for block in _merge_dated_role_intervals(groups[gkey]):
            sample = dict(block['sample'])
            sample['user_id'] = uid
            sample['source'] = src
            sample['date_from'] = block['start'].isoformat()
            sample['date_to'] = block['end'].isoformat()
            roles = set()
            for r in (block.get('roles') or set()):
                if r == 'both':
                    roles.update({'lead', 'worker'})
                elif r in ('lead', 'worker'):
                    roles.add(r)
            sample_roles = sample.get('roles') or []
            for r in sample_roles:
                if r == 'both':
                    roles.update({'lead', 'worker'})
                elif r in ('lead', 'worker'):
                    roles.add(r)
            if sample.get('role') == 'both':
                roles.update({'lead', 'worker'})
            elif sample.get('role') in ('lead', 'worker'):
                roles.add(sample['role'])

            if 'lead' in roles and 'worker' in roles:
                sample['role'] = 'both'
                sample['role_label'] = ROLE_LABELS['both']
                sample['roles'] = ['lead', 'worker']
            elif 'lead' in roles:
                sample['role'] = 'lead'
                sample['role_label'] = ROLE_LABELS['lead']
                sample['roles'] = ['lead']
            else:
                sample['role'] = 'worker'
                sample['role_label'] = ROLE_LABELS['worker']
                sample['roles'] = ['worker']

            sys_names = [s for s in (block.get('system_names') or []) if s]
            if not sys_names and sample.get('system_type_name'):
                sys_names = [sample['system_type_name']]
            sample['system_type_names'] = sys_names
            if len(sys_names) > 1:
                site_name = (sample.get('site_name') or '').strip()
                label = SOURCE_LABELS.get(src, src)
                base = f'{label} — {site_name}' if site_name else label
                sample['title'] = f"{base} — {', '.join(sys_names)}"
                sample['system_type_name'] = ', '.join(sys_names)
            elif sys_names:
                sample['system_type_name'] = sys_names[0]
            if block.get('source_ids'):
                sample['source_id'] = block['source_ids'][0]
                sample['source_ids'] = block['source_ids']
            out.append(sample)
    return out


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
        'due_date': dt.isoformat() if dt else None,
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
        keep_visible: Iterable[tuple] | None = None,
    ) -> list[dict]:
        """keep_visible: {(source, source_id)} — phiếu luôn giữ dù lưới không có ai trong khoảng
        (Lịch công tác: phiếu có ô Tăng ca mà ngày đó không ai có ca). Dự án: source_id = id dự án.
        Chỉ để có dòng phụ trách (dòng mẫu của việc); KPI / Thống kê không truyền."""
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

        keep = frozenset(keep_visible or ())
        rows: list[dict] = []
        if 'maintenance' in source_set:
            rows.extend(cls._from_maintenance(date_from, date_to, user_filter, keep))
        if 'incident' in source_set:
            rows.extend(cls._from_incidents(date_from, date_to, user_filter, keep))
        if 'construction' in source_set:
            rows.extend(cls._from_construction(date_from, date_to, user_filter, keep))
        if 'repair' in source_set:
            rows.extend(cls._from_repairs(date_from, date_to, user_filter, keep))
        if 'project' in source_set:
            rows.extend(cls._from_projects(date_from, date_to, user_filter, keep))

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
        return _filter_rows_for_terminated_users(unique, date_from)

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
        # KPI và "ai cùng làm" luôn dựa trên toàn bộ phân công: lọc nguồn / vai trò / người /
        # phòng ban chỉ đổi số đếm, không đổi điểm của từng người
        selected = set(sources or ()) & VALID_SOURCES
        filtered = bool(
            user_ids or department_group or (role or 'all') != 'all'
            or (selected and selected != VALID_SOURCES)
        )
        all_rows = cls.collect_rows(date_from=date_from, date_to=date_to) if filtered else rows
        partial = (role or 'all') != 'all' or bool(selected and selected != VALID_SOURCES)
        return cls._aggregate(
            rows, date_from=date_from, date_to=date_to, kpi_rows=all_rows, kpi_partial=partial,
        )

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

        all_rows = cls.collect_rows(date_from=date_from, date_to=date_to)
        _u, team_canonical, _l = cls._canonical_user_map(
            sorted({r['user_id'] for r in all_rows if r.get('user_id')}),
        )
        for row in all_rows:
            if row.get('user_id') is not None:
                row['user_id'] = team_canonical.get(row['user_id'], row['user_id'])
        jobs_by_user = cls._jobs_by_user(rows, date_from, date_to, {}, team_rows=all_rows)
        # Chia ngày trùng theo TOÀN BỘ việc của người đó (không theo bộ lọc loại việc) → thẻ khớp bảng
        shown = set(jobs_by_user)
        context = cls._jobs_by_user(
            [r for r in all_rows if r.get('user_id') in shown], date_from, date_to, {}, team_rows=all_rows,
        )
        cls._score_jobs(jobs_by_user, date_from, date_to, context=context)
        job_lookup = {(uid, job['key']): job for uid, jobs in jobs_by_user.items() for job in jobs}

        rows = _merge_dual_role_rows(rows)
        rows = _merge_project_detail_rows(rows)
        if role_filter == 'lead':
            rows = [r for r in rows if 'lead' in (r.get('roles') or [])]
        elif role_filter == 'worker':
            rows = [r for r in rows if 'worker' in (r.get('roles') or [])]

        rows = _merge_site_cluster_detail_rows(rows, date_from, date_to)

        for row in rows:
            src = row.get('source')
            if src == 'project' and row.get('project_id') is not None:
                key = ('project', row['project_id'])
            elif src in SITE_CLUSTER_SOURCES:
                key = ('cluster', src, _site_cluster_key(row), row.get('date_from'))
            else:
                key = ('job', src, row.get('source_id'))
            job = job_lookup.get((row.get('user_id'), key))
            row['work_days'] = job['work_days'] if job else None
            row['kpi_points'] = job['kpi_points'] if job else None
            row['kpi_points_worker'] = job['kpi_points_worker'] if job else None
            row['kpi_points_lead'] = job['kpi_points_lead'] if job else None
            row['is_due'] = job['is_due'] if job else False
            row['due_total'] = job['due_total'] if job else 0
            row['due_done'] = job['due_done'] if job else 0
            row['solo'] = job['solo'] if job else False
            row['worker_days'] = job['worker_days_count'] if job else None
            row['lead_days'] = job['lead_days_count'] if job else None
            row['team_size'] = job['team_size'] if job else None
            row['plan'] = job.get('plan_summary') if job else None
            row['plan_factor'] = job.get('plan_factor', 1.0) if job else 1.0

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
        Gộp tài khoản đăng nhập với hồ sơ nhân viên đã liên kết (User.staff_profile) về hồ sơ.
        Hai người trùng họ tên mà không liên kết vẫn là hai dòng.
        Returns: user_map, id→canonical_id, canonical_id→[linked_ids]
        """
        from app.models import User

        identity = _staff_identity_map(user_ids)
        all_ids = set(identity) | set(identity.values())
        user_map = {
            u.id: u
            for u in User.objects.filter(id__in=all_ids).only(
                'id', 'full_name', 'employee_code', 'department', 'username',
            )
        }
        groups: dict[int, list[int]] = defaultdict(list)
        for uid in user_ids:
            groups[identity.get(uid, uid)].append(uid)

        id_to_canonical: dict[int, int] = {}
        linked: dict[int, list[int]] = {}
        for canonical, ids in groups.items():
            linked[canonical] = sorted(set(ids) | {canonical})
            for i in ids:
                id_to_canonical[i] = canonical
        return user_map, id_to_canonical, linked

    @classmethod
    def _jobs_by_user(
        cls,
        rows: list[dict],
        date_from: date | None,
        date_to: date | None,
        id_to_canonical: dict[int, int],
        team_rows: list[dict] | None = None,
    ) -> dict[int, list[dict]]:
        """
        team_rows: toàn bộ phân công (không lọc người / phòng ban / nguồn) để biết ai cùng làm —
        thiếu thì dùng `rows`.
        "Việc" của từng người — một định nghĩa dùng chung cho số đếm trên bảng, thẻ chi tiết và KPI:
          - Dự án: một việc / dự án (nhiều Công việc cùng ngày chỉ tính 1 ngày công).
          - Bảo trì / Sự cố: cùng công trình, khoảng ngày chồng lấn = một việc (khớp Lịch công tác).
          - Còn lại: một việc / phiếu.
        Mỗi việc: key, source, roles, day_weights, start/end (đã cắt theo kỳ), credit_only,
        due (ngày kết thúc muộn nhất), done (mọi phiếu đã hoàn thành), sites.
        """
        groups: dict[tuple, dict] = {}
        clusters: dict[tuple, list[dict]] = defaultdict(list)

        def record_key(row):
            if row['source'] == 'project' and row.get('project_id') is not None:
                return ('project', row['project_id'])
            return (row['source'], row.get('source_id'))

        # Ai THỰC HIỆN mỗi phiếu / dự án và vào những ngày nào — để biết người phụ trách điều phối
        # ai, bao nhiêu ngày (công phụ trách tính theo ngày ĐỘI làm, không theo ngày PT có tên trên lưới)
        workers_by_record: dict[tuple, set[int]] = defaultdict(set)
        worker_days_by_record: dict[tuple, dict[int, dict[str, float]]] = defaultdict(dict)
        for row in (team_rows if team_rows is not None else rows):
            if row.get('user_id') is not None and (row.get('role') or 'worker') == 'worker':
                rec = record_key(row)
                wuid = id_to_canonical.get(row['user_id'], row['user_id'])
                workers_by_record[rec].add(wuid)
                cur = worker_days_by_record[rec].get(wuid) or {}
                # Dự án: nhiều Công việc cùng ngày → ngày đó vẫn 1
                for day, w in _row_day_map(row, date_from, date_to).items():
                    cur[day] = min(1.0, cur.get(day, 0.0) + w) if rec[0] == 'project' else max(cur.get(day, 0.0), w)
                worker_days_by_record[rec][wuid] = cur

        for row in rows:
            raw_uid = row.get('user_id')
            if raw_uid is None:
                continue
            uid = id_to_canonical.get(raw_uid, raw_uid)
            src = row['source']
            clipped = None
            if date_from and date_to:
                clipped = _clip_interval(
                    _to_date(row.get('date_from')), _to_date(row.get('date_to')), date_from, date_to,
                )
            site = row.get('site_name') or (f"id:{row['site_id']}" if row.get('site_id') is not None else None)
            item = {
                'source': src,
                'role': row.get('role') or 'worker',
                'day_weights': dict(row.get('day_weights') or {}),
                'start': clipped[0] if clipped else None,
                'end': clipped[1] if clipped else None,
                'credit_only': bool(row.get('credit_only')),
                'due': _to_date(row.get('due_date')),
                'done': row.get('status_bucket') == 'completed',
                'site': site.casefold() if isinstance(site, str) else (str(site) if site else None),
                'record': record_key(row),
                'part': row.get('source_id'),
                'wdays': _row_day_map(row, date_from, date_to) if (row.get('role') or 'worker') == 'worker' else {},
                'plan_key': _plan_key(src, row.get('source_id')),
            }
            # Ngày công của riêng phiếu / Công việc này (trọng số tỉ lệ hoàn thành)
            if item['day_weights']:
                item['days'] = sum(float(w or 0) for w in item['day_weights'].values())
            elif item['start']:
                item['days'] = 0.5 if item['credit_only'] else float((item['end'] - item['start']).days + 1)
            else:
                item['days'] = 0.5
            if src in SITE_CLUSTER_SOURCES and item['start']:
                clusters[(uid, src, _site_cluster_key(row))].append(item)
                continue
            if src == 'project' and row.get('project_id') is not None:
                key = ('project', row['project_id'])
            else:
                key = ('job', src, row.get('source_id'))
            job = groups.get((uid, key))
            if job is None:
                job = groups[(uid, key)] = {
                    'uid': uid, 'key': key, 'source': src, 'roles': set(), 'by_part': {}, 'worker_parts': {},
                    'start': item['start'], 'end': item['end'], 'credit_only': item['credit_only'],
                    'due': None, 'done': True, 'sites': set(), 'records': set(), 'lead_records': set(),
                    'due_items': {},
                }
            cls._absorb_item(job, item)
            # Cùng một phiếu / Công việc (dòng PT + TH trùng ngày) → lấy max;
            # khác Công việc trong một dự án → cộng (sáng việc A + chiều việc B = 1 ngày)
            part = row.get('source_id')
            job['by_part'][part] = _merge_day_weights(job['by_part'].get(part), item['day_weights'])
            if item['wdays']:
                job['worker_parts'][part] = _merge_day_weights(job['worker_parts'].get(part), item['wdays'])

        out: dict[int, list[dict]] = defaultdict(list)
        def _sum_parts(parts: dict) -> dict[str, float]:
            weights: dict[str, float] = {}
            for part_weights in parts.values():
                for day, w in part_weights.items():
                    weights[day] = min(1.0, weights.get(day, 0.0) + w)
            return weights

        for job in groups.values():
            job['day_weights'] = _sum_parts(job.pop('by_part'))
            job['worker_days'] = _sum_parts(job.pop('worker_parts'))
            out[job['uid']].append(job)
        for (uid, src, site_key), items in clusters.items():
            items.sort(key=lambda i: (i['start'], i['end'] or i['start']))
            block = None
            for item in items:
                end = item['end'] or item['start']
                if block is None or item['start'] > block['end']:
                    block = {
                        'uid': uid, 'key': ('cluster', src, site_key, item['start'].isoformat()),
                        'source': src, 'roles': set(), 'day_weights': {}, 'worker_days': {},
                        'start': item['start'], 'end': end, 'credit_only': item['credit_only'],
                        'due': None, 'done': True, 'sites': set(), 'records': set(),
                        'lead_records': set(), 'due_items': {},
                    }
                    out[uid].append(block)
                block['end'] = max(block['end'], end)
                block['day_weights'] = _merge_day_weights(block['day_weights'], item['day_weights'])
                block['worker_days'] = _merge_day_weights(block['worker_days'], item['wdays'])
                cls._absorb_item(block, item)

        # Làm một mình: vừa phụ trách vừa thực hiện mà không có ai khác thực hiện cùng
        for uid, jobs in out.items():
            for job in jobs:
                others = set()
                for rec in job.pop('records'):
                    others |= workers_by_record.get(rec, set())
                others.discard(uid)
                job['team_size'] = len(others) + (1 if 'worker' in job['roles'] else 0)
                job['solo'] = 'worker' in job['roles'] and not others
                # Ngày đội (người khác) làm trên các phiếu mình phụ trách → công phụ trách.
                # Không có ai khác → None: staff_kpi tính theo số ngày của việc như trước.
                team_days: dict[str, float] = {}
                team_people: dict[str, set] = defaultdict(set)
                has_team = False
                for rec in job.pop('lead_records'):
                    for wuid, days in worker_days_by_record.get(rec, {}).items():
                        if wuid == uid:
                            continue
                        has_team = True
                        team_days = _merge_day_weights(team_days, days)
                        for day, w in days.items():
                            if w and float(w) > 0:
                                team_people[day].add(wuid)
                job['lead_days'] = team_days if has_team else None
                # Số người khác có tên mỗi ngày → hệ số quy mô đội
                job['lead_team_size'] = {d: len(p) for d, p in team_people.items()} if has_team else None
        return out

    @staticmethod
    def _absorb_item(job: dict, item: dict) -> None:
        job['roles'].add(item['role'])
        if item['start'] and (not job['start'] or item['start'] < job['start']):
            job['start'] = item['start']
        if item['end'] and (not job['end'] or item['end'] > job['end']):
            job['end'] = item['end']
        job['credit_only'] = job['credit_only'] and item['credit_only']
        if item['due'] and (not job['due'] or item['due'] > job['due']):
            job['due'] = item['due']
        job['done'] = job['done'] and item['done']
        if item['site']:
            job['sites'].add(item['site'])
        job['records'].add(item['record'])
        if item['role'] == 'lead':
            job['lead_records'].add(item['record'])
        if item.get('plan_key'):
            parts = job.setdefault('plan_parts', {})
            prev = parts.get(item['part'])
            parts[item['part']] = (item['plan_key'], max(item['days'], prev[1] if prev else 0.0))
        # Mỗi phiếu / Công việc có hạn riêng; dòng PT + TH cùng phiếu gộp lại (ngày lấy max)
        if item['due']:
            cur = job['due_items'].get(item['part'])
            if cur is None:
                job['due_items'][item['part']] = {'due': item['due'], 'done': item['done'], 'days': item['days']}
            else:
                cur['due'] = max(cur['due'], item['due'])
                cur['done'] = cur['done'] and item['done']
                cur['days'] = max(cur['days'], item['days'])

    @classmethod
    def _score_jobs(
        cls,
        jobs_by_user: dict[int, list[dict]],
        date_from: date | None,
        date_to: date | None,
        context: dict[int, list[dict]] | None = None,
    ) -> dict[int, dict]:
        """
        Gắn ngày công / điểm việc cho từng việc và chấm KPI 0–100 từng người (services/staff_kpi.py).
        Chỉ tính phần đã diễn ra tới hôm nay. context = toàn bộ việc của từng người (khi jobs_by_user
        đã lọc theo loại việc) để chia ngày trùng giống bảng tổng.
        """
        from app.services import staff_kpi

        if not date_from or not date_to:
            return {}
        until = min(date_to, timezone.localdate())
        holidays = staff_kpi.holidays_between(date_from, date_to)
        workday_list = staff_kpi.available_days(date_from, until, holidays) if until >= date_from else []
        workdays = len(workday_list)
        sheet = staff_kpi.timesheet_days_by_user(jobs_by_user.keys(), date_from, until, holidays) if until >= date_from else {}
        ot = staff_kpi.ot_by_user(jobs_by_user.keys(), date_from, until) if until >= date_from else {}

        from app.services import work_plan

        plan_keys = {key for jobs in jobs_by_user.values() for job in jobs
                     for key, _d in (job.get('plan_parts') or {}).values()}
        plan = work_plan.outcomes(plan_keys, until, holidays) if plan_keys and until >= date_from else {}

        result = {}
        for uid, jobs in jobs_by_user.items():
            staff_kpi.apportion_days(jobs, (context or {}).get(uid))
            for job in jobs:
                cls._apply_plan(job, plan)
            for job in jobs:
                worker_days = staff_kpi.job_worker_days(job, until)
                lead_days = staff_kpi.job_lead_days(job, until)
                # Ngày hiển thị trên thẻ: ngày mình làm; chỉ phụ trách → ngày đội làm
                job['work_days'] = round(
                    worker_days if 'worker' in job['roles'] else (lead_days or staff_kpi.job_days_elapsed(job, until)),
                    2,
                )
                job['worker_days_count'] = round(worker_days, 2)
                job['lead_days_count'] = round(lead_days, 2)
                worker_pts, lead_pts = staff_kpi.job_points_split(job, until)
                job['kpi_points_worker'] = round(worker_pts, 2)
                job['kpi_points_lead'] = round(lead_pts, 2)
                job['kpi_points'] = round(job['kpi_points_worker'] + job['kpi_points_lead'], 2)
                due = []
                for part, d in job['due_items'].items():
                    o = job['plan_outcomes'].get(part)
                    if o is not None:
                        continue  # có kế hoạch gốc → chấm theo kết quả tiến độ bên dưới
                    if date_from <= d['due'] <= until:
                        due.append({**d, 'score': 1.0 if d['done'] else 0.0, 'status': 'done' if d['done'] else 'overdue'})
                for part, o in job['plan_outcomes'].items():
                    if o['score'] is None or not o.get('due_on'):
                        continue
                    if date_from <= date.fromisoformat(o['due_on']) <= until:
                        days = (job.get('plan_parts') or {}).get(part, (None, 1.0))[1]
                        due.append({'score': o['score'], 'days': days, 'status': o['status'], 'excused': o['excused']})
                job['due_list'] = due
                job['due_total'] = len(due)
                job['due_done'] = sum(1 for d in due if d['score'] >= 1)
                job['is_due'] = bool(due)
            result[uid] = staff_kpi.compute_kpi(
                jobs=jobs,
                due_jobs={
                    (job['key'], i): (max(0.5, d['days']), d['score'])
                    for job in jobs for i, d in enumerate(job['due_list'])
                },
                leave_days=(sheet.get(uid) or {}).get('leave', 0.0),
                absent_days=(sheet[uid]['absent'] if uid in sheet else None),
                workday_list=workday_list,
                sheet_days=(sheet[uid]['days'] if uid in sheet else None),
                ot_hours=ot.get(uid) or 0.0,
                workdays=workdays,
                until=until,
            )
            result[uid]['until'] = until.isoformat()
            # Tiến độ: đếm theo kết quả (chỉ việc có kế hoạch gốc mới phân biệt sớm / trễ)
            counts = {'early': 0, 'on_time': 0, 'late': 0, 'overdue': 0, 'excused': 0, 'planned': 0, 'done': 0}
            for job in jobs:
                for d in job['due_list']:
                    st = d.get('status')
                    if d.get('excused') and st in ('late', 'overdue'):
                        counts['excused'] += 1
                    elif st in counts:
                        counts[st] += 1
                    if 'excused' in d:  # dòng tính theo kế hoạch gốc
                        counts['planned'] += 1
            result[uid]['progress'] = counts
        return result

    @staticmethod
    def _apply_plan(job: dict, plan: dict) -> None:
        """
        Gắn kết quả kế hoạch gốc vào việc: job['plan_outcomes'] = {part: kết quả}, job['plan_factor'] =
        hệ số tiến độ (trung bình theo ngày công của các phần; phần chưa xong / không có kế hoạch = 1).
        """
        outs = {}
        weighted = total = 0.0
        for part, (key, days) in (job.get('plan_parts') or {}).items():
            o = plan.get(key)
            if o is not None:
                outs[part] = o
            w = max(0.5, float(days or 0))
            total += w
            weighted += w * (o['factor'] if o is not None else 1.0)
        job['plan_outcomes'] = outs
        job['plan_factor'] = round(weighted / total, 3) if total and outs else 1.0
        job['plan_summary'] = _plan_summary(outs) if outs else None

    @classmethod
    def _aggregate(
        cls,
        rows: list[dict],
        date_from: date | None = None,
        date_to: date | None = None,
        kpi_rows: list[dict] | None = None,
        kpi_partial: bool = False,
    ) -> dict:
        """
        Bảng nhân viên + thẻ tổng: mọi số đếm lấy từ cùng danh sách "việc" (_jobs_by_user)
        mà thẻ chi tiết hiển thị, nên số trên bảng = số thẻ khi bấm vào.
        """
        from app.services.staff_kpi import field_day_map

        kpi_rows = rows if kpi_rows is None else kpi_rows
        raw_user_ids = sorted({r['user_id'] for r in (*rows, *kpi_rows) if r.get('user_id')})
        user_map, id_to_canonical, linked = cls._canonical_user_map(raw_user_ids)
        jobs_by_user = cls._jobs_by_user(rows, date_from, date_to, id_to_canonical, team_rows=kpi_rows)
        if kpi_rows is rows:
            kpi_jobs = jobs_by_user
        else:
            shown = set(jobs_by_user)
            kpi_jobs = {
                uid: jobs
                for uid, jobs in cls._jobs_by_user(kpi_rows, date_from, date_to, id_to_canonical).items()
                if uid in shown
            }
        kpi_by_person = cls._score_jobs(kpi_jobs, date_from, date_to)
        from app.services.kpi_groups import manager_ids

        managers = manager_ids()

        employees = []
        all_sites: set[str] = set()
        for uid, jobs in jobs_by_user.items():
            user = user_map.get(uid)
            kpi = kpi_by_person.get(uid) or {}
            by_source = {s: 0 for s in sorted(VALID_SOURCES)}
            sites: set[str] = set()
            for job in jobs:
                by_source[job['source']] = by_source.get(job['source'], 0) + 1
                sites |= job['sites']
            all_sites |= sites
            is_manager = uid in managers
            if is_manager and kpi:
                # Quản lý: vẫn thấy số liệu, không chấm điểm / xếp loại
                kpi = {**kpi, 'score': None, 'grade': None, 'manager': True}
            employees.append({
                'kpi_group': 'manager' if is_manager else None,
                'user_id': uid,
                'linked_user_ids': linked.get(uid, [uid]),
                'employee_code': getattr(user, 'employee_code', None) if user else None,
                'full_name': (
                    (getattr(user, 'full_name', None) or getattr(user, 'username', None) or f'#{uid}')
                    if user else f'#{uid}'
                ),
                'department': getattr(user, 'department', None) if user else None,
                'lead_count': sum(1 for j in jobs if 'lead' in j['roles']),
                'worker_count': sum(1 for j in jobs if 'worker' in j['roles']),
                'total_assignments': len(jobs),
                'distinct_sites': len(sites),
                'by_source': by_source,
                # Ngày PC = ngày có mặt trên lịch (hợp các việc, tối đa 1 / ngày lịch, cả khoảng lọc)
                'assigned_days': _round_kpi(sum(field_day_map(jobs).values())),
                'kpi_score': kpi.get('score'),
                'kpi_grade': kpi.get('grade'),
                'kpi_detail': kpi or None,
            })

        # Cùng điểm → ai nhiều công quy đổi hơn (TH + PT) đứng trước, không xếp theo số việc
        employees.sort(
            key=lambda e: (
                e['kpi_group'] == 'manager',  # Quản lý xếp cuối bảng
                -(e['kpi_score'] if e['kpi_score'] is not None else -1),
                -((e['kpi_detail'] or {}).get('output_points') or 0),
                (e['full_name'] or '').casefold(),
            ),
        )

        scored = [e['kpi_score'] for e in employees if e['kpi_score'] is not None]
        until = min(date_to, timezone.localdate()) if date_to else None
        return {
            'metrics': {
                'total_assignments': sum(e['total_assignments'] for e in employees),
                'lead_count': sum(e['lead_count'] for e in employees),
                'worker_count': sum(e['worker_count'] for e in employees),
                'distinct_sites': len(all_sites),
                'avg_kpi': round(sum(scored) / len(scored), 1) if scored else None,
                'grade_counts': {
                    g: sum(1 for e in employees if e['kpi_grade'] == g) for g in ('A', 'B', 'C', 'D')
                },
                'total_assigned_days': _round_kpi(sum(e['assigned_days'] for e in employees)),
                'kpi_until': until.isoformat() if until else None,
                'kpi_partial': kpi_partial,
                'manager_count': sum(1 for e in employees if e['kpi_group'] == 'manager'),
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
        keep: frozenset = frozenset(),
    ) -> list[dict]:
        from app.models import PersonnelTask, UserBuildingAssignment
        from app.services.personnel_task_daily_staffing import (
            load_daily_user_weights_by_task_date,
        )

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

        weights_by_task = load_daily_user_weights_by_task_date(task_ids)

        rows: list[dict] = []
        for task in tasks:
            start_d = _to_date(task.execution_date)
            end_d = _effective_end(start_d, _to_date(task.end_date), task.status, date_to)
            if not _ranges_overlap(start_d, end_d, date_from, date_to):
                continue

            weight_map = weights_by_task.get(task.id) or {}
            day_map = _day_map_from_weights(weight_map)
            if not _visible_with_daily(day_map, date_from, date_to) and ('maintenance', task.id) not in keep:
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
            system_name = (
                task.system_type.name.strip()
                if getattr(task, 'system_type', None) and task.system_type.name
                else None
            )

            if task.leader_id and (user_filter is None or task.leader_id in user_filter):
                days, day_weights = _assigned_days_for_user(
                    task.leader_id, weight_map, start_d, end_d, date_from, date_to,
                    role='lead',
                )
                lead_row = _make_row(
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
                )
                lead_row['system_type_name'] = system_name
                _append_stats_row(
                    rows, lead_row,
                    day_map=day_map, assigned_days=days, day_weights=day_weights,
                    weight_map=weight_map, span_start=start_d, span_end=end_d,
                    filter_from=date_from, filter_to=date_to,
                )

            worker_ids = _resolve_worker_ids(
                assign_map.get(task.id, []),
                day_map,
                date_from,
                date_to,
            )
            for uid in worker_ids:
                if user_filter is not None and uid not in user_filter:
                    continue
                days, day_weights = _assigned_days_for_user(
                    uid, weight_map, start_d, end_d, date_from, date_to,
                )
                worker_row = _make_row(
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
                )
                worker_row['system_type_name'] = system_name
                _append_stats_row(
                    rows, worker_row,
                    day_map=day_map, assigned_days=days, day_weights=day_weights,
                    weight_map=weight_map, span_start=start_d, span_end=end_d,
                    filter_from=date_from, filter_to=date_to,
                )
        return rows

    @classmethod
    def _from_incidents(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
        keep: frozenset = frozenset(),
    ) -> list[dict]:
        from app.models import Incident, IncidentAssignment, PersonnelTask
        from app.services.personnel_task_daily_staffing import (
            load_daily_user_weights_by_task_date,
        )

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
        weights_by_pt = load_daily_user_weights_by_task_date(pt_ids)
        weights_by_inc: dict[int, dict] = defaultdict(lambda: defaultdict(dict))
        for pt in pt_list:
            if not pt.incident_id:
                continue
            for day_str, users in (weights_by_pt.get(pt.id) or {}).items():
                bucket = weights_by_inc[pt.incident_id].setdefault(day_str, {})
                for uid, w in (users or {}).items():
                    bucket[uid] = max(float(bucket.get(uid) or 0), float(w or 0))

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

            weight_map = weights_by_inc.get(inc.id) or {}
            day_map = _day_map_from_weights(weight_map)
            if not _visible_with_daily(day_map, date_from, date_to) and ('incident', inc.id) not in keep:
                continue

            site_id = inc.building_id
            site_name = ''
            if getattr(inc, 'building', None):
                site_name = (inc.building.name or '').strip()
            title = (inc.title or '').strip() or f'Sự cố #{inc.id}'
            detail = f'/incidents?id={inc.id}'
            system_name = (
                inc.system_type.name.strip()
                if getattr(inc, 'system_type', None) and inc.system_type.name
                else None
            )

            if inc.leader_id and (user_filter is None or inc.leader_id in user_filter):
                days, day_weights = _assigned_days_for_user(
                    inc.leader_id, weight_map, start_d, end_d, date_from, date_to,
                    role='lead',
                )
                lead_row = _make_row(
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
                )
                lead_row['system_type_name'] = system_name
                _append_stats_row(
                    rows, lead_row,
                    day_map=day_map, assigned_days=days, day_weights=day_weights,
                    weight_map=weight_map, span_start=start_d, span_end=end_d,
                    filter_from=date_from, filter_to=date_to,
                )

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
                days, day_weights = _assigned_days_for_user(
                    uid, weight_map, start_d, end_d, date_from, date_to,
                )
                worker_row = _make_row(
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
                )
                worker_row['system_type_name'] = system_name
                _append_stats_row(
                    rows, worker_row,
                    day_map=day_map, assigned_days=days, day_weights=day_weights,
                    weight_map=weight_map, span_start=start_d, span_end=end_d,
                    filter_from=date_from, filter_to=date_to,
                )
        return rows

    @classmethod
    def _from_construction(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
        keep: frozenset = frozenset(),
    ) -> list[dict]:
        from app.models import ConstructionWork, ConstructionWorkAssignment
        from app.services.construction_work_daily_staffing import (
            load_daily_user_weights_by_work_date,
        )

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

        weights_by_cw = load_daily_user_weights_by_work_date(cw_ids)

        rows: list[dict] = []
        for cw in works:
            start_d = _to_date(cw.start_date)
            end_d = _effective_end(start_d, _to_date(cw.end_date), cw.status, date_to)
            if not _ranges_overlap(start_d, end_d, date_from, date_to):
                continue

            weight_map = weights_by_cw.get(cw.id) or {}
            day_map = _day_map_from_weights(weight_map)
            if not _visible_with_daily(day_map, date_from, date_to) and ('construction', cw.id) not in keep:
                continue

            site_name = (cw.building_name or '').strip() or 'Công trình'
            title = (cw.name or '').strip() or f'Hạng mục nhỏ #{cw.id}'
            detail = f'/assignments/construction?id={cw.id}'

            if cw.leader_id and (user_filter is None or cw.leader_id in user_filter):
                days, day_weights = _assigned_days_for_user(
                    cw.leader_id, weight_map, start_d, end_d, date_from, date_to,
                    role='lead',
                )
                lead_row = _make_row(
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
                )
                _append_stats_row(
                    rows, lead_row,
                    day_map=day_map, assigned_days=days, day_weights=day_weights,
                    weight_map=weight_map, span_start=start_d, span_end=end_d,
                    filter_from=date_from, filter_to=date_to,
                )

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
                days, day_weights = _assigned_days_for_user(
                    uid, weight_map, start_d, end_d, date_from, date_to,
                )
                worker_row = _make_row(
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
                )
                _append_stats_row(
                    rows, worker_row,
                    day_map=day_map, assigned_days=days, day_weights=day_weights,
                    weight_map=weight_map, span_start=start_d, span_end=end_d,
                    filter_from=date_from, filter_to=date_to,
                )
        return rows

    @classmethod
    def _from_repairs(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
        keep: frozenset = frozenset(),
    ) -> list[dict]:
        from app.models import Repair
        from app.services.repair_daily_staffing import (
            load_daily_user_weights_by_repair_date,
        )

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
        weights_by_repair = load_daily_user_weights_by_repair_date(repair_ids)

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

            weight_map = weights_by_repair.get(repair.id) or {}
            day_map = _day_map_from_weights(weight_map)
            if not _visible_with_daily(day_map, date_from, date_to) and ('repair', repair.id) not in keep:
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
                days, day_weights = _assigned_days_for_user(
                    repair.leader_id, weight_map, start_d, end_d, date_from, date_to,
                    role='lead',
                )
                lead_row = _make_row(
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
                )
                _append_stats_row(
                    rows, lead_row,
                    day_map=day_map, assigned_days=days, day_weights=day_weights,
                    weight_map=weight_map, span_start=start_d, span_end=end_d,
                    filter_from=date_from, filter_to=date_to,
                )

            worker_ids = _resolve_worker_ids(
                _extract_user_ids(repair.assigned_to_ids),
                day_map,
                date_from,
                date_to,
            )
            for uid in worker_ids:
                if user_filter is not None and uid not in user_filter:
                    continue
                days, day_weights = _assigned_days_for_user(
                    uid, weight_map, start_d, end_d, date_from, date_to,
                )
                worker_row = _make_row(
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
                )
                _append_stats_row(
                    rows, worker_row,
                    day_map=day_map, assigned_days=days, day_weights=day_weights,
                    weight_map=weight_map, span_start=start_d, span_end=end_d,
                    filter_from=date_from, filter_to=date_to,
                )
        return rows

    @classmethod
    def _from_projects(
        cls,
        date_from: date,
        date_to: date,
        user_filter: set[int] | None,
        keep: frozenset = frozenset(),
    ) -> list[dict]:
        """
        Khớp Lịch công tác / Tab Phân công:
        - TH: NV có mặt trên ProjectTaskDailyStaffing trong khoảng lọc
        - PT: Quản lý dự án / Chỉ huy trưởng (tài khoản đã liên kết hồ sơ NV trên lưới = cùng người)
        """
        from app.models import Project, ProjectAssignment

        PROJECT_LEAD_ROLES = frozenset({'manager', 'chief_commander'})

        try:
            from app.services.project_schema import project_daily_staffing_table_ready
            if not project_daily_staffing_table_ready():
                return []
            from app.models import ProjectTaskDailyStaffing
        except Exception:
            logger.exception('[StaffAssignmentStats] project daily staffing unavailable')
            return []

        # Không filter user ở đây: cần đủ lưới dự án để nhận diện lead + union ngày PT.
        staffing_qs = (
            ProjectTaskDailyStaffing.objects
            .filter(work_date__gte=date_from, work_date__lte=date_to)
            .exclude(task__project__status__in=list(EXCLUDED_PROJECT_STATUSES))
            .exclude(
                task__project__status__in=list(CLOSED_PROJECT_STATUSES),
                work_date__gt=timezone.localdate(),
            )
            .select_related('task', 'task__project', 'task__project__building')
        )

        # Lead roles theo ProjectAssignment (manager / chief)
        lead_by_project: dict[int, set[int]] = defaultdict(set)
        project_ids_seen: set[int] = set()
        task_rows: dict[int, list] = defaultdict(list)

        for row in staffing_qs.iterator(chunk_size=500):
            task = row.task
            if not task or not row.user_id or not row.work_date:
                continue
            project = getattr(task, 'project', None)
            if project is None:
                continue
            project_ids_seen.add(project.id)
            task_rows[task.id].append(row)

        # Dự án có ô Tăng ca mà lưới không có ai trong khoảng (keep_visible): vẫn dựng dòng phụ trách
        kept_projects = {sid for src, sid in keep if src == 'project'}
        if kept_projects:
            project_ids_seen |= set(
                Project.objects.filter(id__in=kept_projects)
                .exclude(status__in=list(EXCLUDED_PROJECT_STATUSES))
                .values_list('id', flat=True)
            )

        if not task_rows and not project_ids_seen:
            return []

        if project_ids_seen:
            for pid, uid, role_code in ProjectAssignment.objects.filter(
                project_id__in=project_ids_seen,
                status='active',
            ).values_list('project_id', 'user_id', 'role'):
                if (role_code or '').strip().lower() in PROJECT_LEAD_ROLES:
                    lead_by_project[pid].add(uid)

        # PM mặc định là lead dự án (Quản lý dự án)
        project_meta: dict[int, dict] = {}
        for pid, pm_id, code, name, building_id, building_name, status, planned_end in Project.objects.filter(
            id__in=project_ids_seen,
        ).values_list(
            'id',
            'project_manager_id',
            'code',
            'name',
            'building_id',
            'building__name',
            'status',
            'planned_end_date',
        ):
            if pm_id:
                lead_by_project[pid].add(pm_id)
            project_meta[pid] = {
                'code': code,
                'name': name,
                'building_id': building_id,
                'building_name': (building_name or '').strip(),
                'status': status,
                'planned_end': planned_end,
            }

        rows: list[dict] = []
        # Dedup (user, role, task) trong khoảng
        seen: set[tuple] = set()
        # Theo dõi lead đã được emit + union ngày có phân công / dự án
        lead_emitted_by_project: dict[int, set[int]] = defaultdict(set)
        project_union_days: dict[int, dict[str, float]] = defaultdict(dict)
        project_staff_ids: dict[int, set[int]] = defaultdict(set)
        expanded_leads: dict[int, set[int]] = {}

        # Pass 1: thu thập user trên lưới để expand lead theo tên
        for task_id, day_rows in task_rows.items():
            task = day_rows[0].task
            project = getattr(task, 'project', None)
            if project is None:
                continue
            pid = project.id
            for r in day_rows:
                if not r.user_id or not r.work_date:
                    continue
                if r.work_date < date_from or r.work_date > date_to:
                    continue
                project_staff_ids[pid].add(int(r.user_id))

        for pid, seeds in lead_by_project.items():
            expanded_leads[pid] = _expand_lead_ids_by_identity(
                seeds,
                project_staff_ids.get(pid, set()),
            )

        for task_id, day_rows in task_rows.items():
            task = day_rows[0].task
            project = task.project
            if project is None:
                continue
            pid = project.id
            site_id = project.building_id
            site_name = ''
            if getattr(project, 'building', None):
                site_name = (project.building.name or '').strip()
            if not site_name:
                site_name = (project.name or '').strip()
            title = (task.name or '').strip() or f'Task #{task.id}'
            detail = f'/projects?id={pid}'
            # Ngày có mặt trong khoảng lọc (Project chưa có ca 0.5 → mỗi ngày = 1.0)
            work_dates = sorted({r.work_date for r in day_rows if r.work_date})
            if not work_dates:
                continue
            d_from = work_dates[0]
            d_to = work_dates[-1]
            lead_ids = expanded_leads.get(pid) or set()

            days_by_user: dict[int, dict[str, float]] = defaultdict(dict)
            for r in day_rows:
                if not r.user_id or not r.work_date:
                    continue
                if r.work_date < date_from or r.work_date > date_to:
                    continue
                uid = int(r.user_id)
                day_key = r.work_date.isoformat()
                # N=1.0, S/C=0.5 (null → 1.0)
                w = weight_from_shift(getattr(r, 'shift', None))
                days_by_user[uid][day_key] = max(
                    float(days_by_user[uid].get(day_key) or 0),
                    float(w),
                )
                project_union_days[pid][day_key] = max(
                    float(project_union_days[pid].get(day_key) or 0),
                    float(w),
                )

            for uid, day_weights in sorted(days_by_user.items()):
                if user_filter is not None and uid not in user_filter:
                    continue
                days = round(sum(day_weights.values()), 2) or 1.0
                is_lead = uid in lead_ids
                roles = ['lead', 'worker'] if is_lead else ['worker']
                for role in roles:
                    key = (uid, role, task_id)
                    if key in seen:
                        continue
                    seen.add(key)
                    if role == 'lead':
                        lead_emitted_by_project[pid].add(uid)
                    row = _make_row(
                        user_id=uid,
                        role=role,
                        source='project',
                        source_id=task_id,
                        title=title,
                        site_id=site_id,
                        site_name=site_name,
                        date_from=d_from,
                        date_to=d_to,
                        status=task.status,
                        detail_path=detail,
                        source_code=getattr(project, 'code', None),
                        project_id=pid,
                    )
                    row['assigned_days'] = days
                    row['day_weights'] = dict(day_weights)
                    row['project_name'] = (getattr(project, 'name', None) or '').strip()
                    # Hạn = hạn của Công việc (WBS), không phải ngày cuối có phân công trong kỳ:
                    # công việc dài chưa tới hạn thì không bị tính "đến hạn chưa xong"
                    row['due_date'] = task.due_date.isoformat() if task.due_date else None
                    rows.append(row)

        # Pass 2: người phụ trách (Phụ trách dự án, Chỉ huy trưởng) không có tên trên lưới → vẫn ghi
        # công phụ trách. Xét TỪNG NGƯỜI (gộp tài khoản ↔ hồ sơ): trước đây chỉ một người / dự án,
        # nên Chỉ huy trưởng có tên trên lưới làm Phụ trách dự án không có tên mất công phụ trách.
        lead_people: list[tuple[int, set[int]]] = []
        for pid, lead_ids in expanded_leads.items():
            identity = _staff_identity_map(lead_ids)
            by_person: dict[int, set[int]] = defaultdict(set)
            for lid in lead_ids:
                by_person[identity.get(lid, lid)].add(lid)
            for person, ids in by_person.items():
                lead_people.append((pid, ids | {person}))

        for pid, lead_ids in lead_people:
            already = lead_emitted_by_project.get(pid) or set()
            if already & lead_ids:
                continue

            meta = project_meta.get(pid) or {}
            site_name = meta.get('building_name') or (meta.get('name') or '').strip()
            site_id = meta.get('building_id')
            detail = f'/projects?id={pid}'
            title = (meta.get('name') or '').strip() or f'Project #{pid}'
            union_days = dict(project_union_days.get(pid) or {})
            if union_days:
                days = round(sum(union_days.values()), 2) or 1.0
                day_weights = union_days
                d_keys = sorted(union_days.keys())
                d_from = date.fromisoformat(d_keys[0])
                d_to = date.fromisoformat(d_keys[-1])
            else:
                days = 1.0
                day_weights = {}
                d_from = date_from
                d_to = date_from

            # source_id âm theo project để không trùng task_id; aggregate dùng project_id cho KPI PT
            lead_source_id = -int(pid)
            # Một dòng / người phụ trách (ưu tiên id trong user_filter, rồi id nhỏ)
            candidates = sorted(lead_ids)
            if user_filter is not None:
                in_filter = [uid for uid in candidates if uid in user_filter]
                if not in_filter:
                    continue
                candidates = in_filter

            uid = candidates[0]
            key = (uid, 'lead', lead_source_id)
            if key in seen:
                continue
            seen.add(key)
            lead_emitted_by_project[pid].add(uid)
            row = _make_row(
                user_id=uid,
                role='lead',
                source='project',
                source_id=lead_source_id,
                title=title,
                site_id=site_id,
                site_name=site_name,
                date_from=d_from,
                date_to=d_to,
                status=meta.get('status'),
                detail_path=detail,
                source_code=meta.get('code'),
                project_id=pid,
            )
            row['assigned_days'] = days
            row['day_weights'] = dict(day_weights)
            row['project_name'] = title
            # Không có mặt trên lưới: tính việc phụ trách, không tính ngày ra hiện trường
            row['credit_only'] = True
            # Quản lý dự án chịu hạn của cả dự án (ngày kết thúc kế hoạch)
            planned_end = meta.get('planned_end')
            row['due_date'] = planned_end.isoformat() if planned_end else None
            rows.append(row)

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
