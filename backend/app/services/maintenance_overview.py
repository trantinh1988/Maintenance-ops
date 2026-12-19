"""
Số liệu «Quản lý bảo trì» dùng chung cho Tổng quan, Công trình bảo trì và Kế hoạch.

Nguồn duy nhất là danh sách đợt của `from_schedules` (MaintenancePlanViewSet), đọc từ cache Redis
khi có. Luật (người dùng chốt 2026-10-24): **Ngày bắt đầu đợt trên kế hoạch là ngày đến hạn** — đợt
đầu theo ngày bắt đầu HĐ, đợt sau = ngày làm đợt trước + chu kỳ (`from_schedules` tự dời theo ngày làm).

- Quá hạn: đợt kế tiếp chưa làm mà đã qua ngày đến hạn (`missed` = số đợt chưa làm đã qua hạn).
- Tới hạn: đợt kế tiếp đến hạn trong ≤ DUE_DAYS ngày.
- Đang làm: đợt đã có việc đang thực hiện.
- Ổn: đợt kế tiếp còn > DUE_DAYS ngày. Đủ đợt HĐ: đã làm hết.
- Đợt chưa làm nằm trước một đợt đã làm / đang làm coi như đã gộp.
- Công trình «Ngừng» không tính. Đợt cũ trước 31/12/2025 đã được `from_schedules` đánh dấu xong.
- Đợt đã duyệt Bỏ / Gộp (`services/round_waivers.py`, lộ trình D2) mang khóa `waived`: coi như đã xử
  lý (đợt kế tiếp thành đợt theo dõi), không tính «trễ chưa làm» / «sắp tới».
- **Nợ đợt** (người dùng chốt 2026-12-05, `schedule_debts`): HĐ đã hết hạn (kể cả đã gia hạn) mà còn
  đợt chưa làm có khung chuẩn bắt đầu trong kỳ HĐ = công ty còn nợ khách đợt đó. Không tính vào Quá hạn /
  Tới hạn (nhóm riêng «Nợ đợt» — tab Kế hoạch, Tổng quan, Chi tiết hệ thống); theo dõi tới khi làm bù
  (việc Điều phối gắn về đợt qua `MaintenanceMakeupRound`, `services/round_debts.py`) hoặc được duyệt bỏ /
  gộp. Hạn của đợt nợ = Ngày bắt đầu đợt, không quá ngày hết HĐ. Đợt khung chuẩn bắt đầu sau ngày hết HĐ
  = «Ngoài thời hạn HĐ», không phải nợ.

Gom theo `building_id` (không theo tên). Mọi trang đọc chung một hàm nên số trên Tổng quan,
danh sách Công trình, tab Tới hạn / Quá hạn của Kế hoạch và Dashboard luôn khớp nhau.
"""
from __future__ import annotations

import hashlib
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Iterable, Optional

from dateutil.relativedelta import relativedelta

from django.db.models import Count, Q, Sum

DUE_DAYS = 20
EXPIRING_DAYS = 60
UPCOMING_DAYS = 30
LIST_LIMIT = 50
FROM_SCHEDULES_PATH = '/api/maintenance/plans/from_schedules/'

# Mức nghiêm trọng của một công trình / hệ thống (nhỏ = cần xem trước)
STATE_ORDER = {'overdue': 0, 'due': 1, 'in_progress': 2, 'ok': 3, 'complete': 4, 'none': 5}


def _d(val) -> Optional[date]:
    if val is None or val == '':
        return None
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    try:
        y, m, d = str(val)[:10].split('-')
        return date(int(y), int(m), int(d))
    except (TypeError, ValueError):
        return None


def _int(val, default=0) -> int:
    try:
        return int(val)
    except (TypeError, ValueError):
        return default


def _status(raw) -> str:
    s = str(raw or '').lower().strip()
    if s in ('done', 'completed'):
        return 'done'
    if s in ('in_progress', 'doing'):
        return 'in_progress'
    return 'planned'


def _iso(val) -> Optional[str]:
    d = _d(val)
    return d.isoformat() if d else None


# ---------------------------------------------------------------------------
# Nạp dữ liệu
# ---------------------------------------------------------------------------

class _QueryOnlyRequest:
    """Đủ cho `_from_schedules_impl`: hàm chỉ đọc `query_params`."""

    def __init__(self):
        from django.http import QueryDict

        self.query_params = QueryDict('')


def load_batches() -> list:
    """Tất cả đợt (mọi năm) — cùng key cache với trang Kế hoạch gọi không chọn năm."""
    from app.views import (
        MaintenancePlanViewSet,
        _cache_get_safe,
        _cache_set_safe,
        _get_from_schedules_cache_version,
    )
    import os

    ver = _get_from_schedules_cache_version()
    key = f"mo:from_schedules:v{ver}:{hashlib.md5(FROM_SCHEDULES_PATH.encode('utf-8')).hexdigest()}"
    from app.services.round_waivers import apply_waivers

    cached = _cache_get_safe(key)
    if isinstance(cached, list):
        return apply_waivers(cached)
    resp = MaintenancePlanViewSet()._from_schedules_impl(_QueryOnlyRequest())
    data = getattr(resp, 'data', None)
    batches = data if isinstance(data, list) else []
    ttl = int(os.getenv('CACHE_FROM_SCHEDULES_TTL', '300'))
    if ttl > 0 and batches:
        _cache_set_safe(key, batches, timeout=ttl)
    return apply_waivers(batches)


def load_contracts(today: date) -> list:
    """Mỗi MaintenanceSchedule = một hợp đồng (công trình + hệ thống + kỳ HĐ)."""
    from app.models import MaintenanceSchedule
    from app.views import _resolve_contract_dates

    rows = []
    qs = MaintenanceSchedule.objects.filter(status='active').select_related(
        'building', 'building__parent', 'system_type', 'plan'
    ).defer('building__responsible_user')
    for s in qs.iterator(chunk_size=500):
        try:
            plan = s.plan
        except Exception:
            plan = None
        start, end = _resolve_contract_dates(s, plan)
        b = s.building
        rows.append({
            'schedule_id': s.id,
            'building_id': s.building_id,
            'building_name': getattr(b, 'name', '') or '',
            'building_active': (getattr(b, 'status', None) or 'active') == 'active',
            'system_type_id': s.system_type_id,
            'system_type_name': getattr(s.system_type, 'name', '') or '',
            'cycle_months': s.cycle_months,
            'start': start,
            'end': end,
        })
    active_pairs = {
        (r['building_id'], r['system_type_id'])
        for r in rows
        if r['building_active'] and (r['end'] is None or r['end'] >= today)
    }
    for r in rows:
        end = r['end']
        if not r['building_active']:
            state = 'stopped'
        elif end is not None and end < today:
            state = 'renewed' if (r['building_id'], r['system_type_id']) in active_pairs else 'expired'
        elif end is not None and (end - today).days <= EXPIRING_DAYS:
            state = 'expiring'
        else:
            state = 'active'
        r['state'] = state
        r['days_left'] = (end - today).days if end else None
    return rows


def load_building_tree() -> dict:
    """building_id → {name, zone_id, zone_name, category_id, category_name, status, type}."""
    from app.models import Building

    nodes = {
        b['id']: b
        for b in Building.objects.values('id', 'name', 'parent_id', 'building_type', 'status', 'address')
    }
    out = {}
    for bid, b in nodes.items():
        zone = category = None
        parent = nodes.get(b['parent_id'])
        hops = 0
        while parent and hops < 5:
            if parent['building_type'] == 'zone' and zone is None:
                zone = parent
            if parent['building_type'] == 'category':
                category = parent
                break
            parent = nodes.get(parent['parent_id'])
            hops += 1
        out[bid] = {
            'name': b['name'],
            'type': b['building_type'],
            'status': b['status'] or 'active',
            'address': b['address'] or '',
            'zone_id': zone['id'] if zone else None,
            'zone_name': zone['name'] if zone else None,
            'category_id': category['id'] if category else None,
            'category_name': category['name'] if category else None,
        }
    return out


# ---------------------------------------------------------------------------
# Trạng thái từng hợp đồng (schedule)
# ---------------------------------------------------------------------------

def _active_batches(batches: Iterable[dict]) -> list:
    return [b for b in (batches or []) if (b.get('building_status') or 'active') == 'active']


def round_bounds(batch: dict) -> tuple:
    """
    Khung chuẩn của đợt theo hợp đồng: [bắt đầu HĐ + (đợt−1)×chu kỳ, bắt đầu HĐ + đợt×chu kỳ − 1 ngày],
    không vượt ngày hết HĐ. Không dùng Ngày bắt đầu / kết thúc đợt của `from_schedules` vì kế hoạch dời
    các đợt sau theo ngày làm thực tế — đợt làm trễ kéo cả chuỗi trôi theo và che mất quá hạn.
    Thiếu ngày HĐ / chu kỳ thì mới dùng ngày đợt trên kế hoạch.
    """
    dot = _int(batch.get('so_thu_tu_dot'))
    start = _d(batch.get('start_date_hd'))
    cycle = _int(batch.get('chu_ky_thang'))
    if dot > 0 and start and cycle > 0:
        w_start = start + relativedelta(months=cycle * (dot - 1))
        w_end = start + relativedelta(months=cycle * dot) - timedelta(days=1)
        end_hd = _d(batch.get('end_date_hd'))
        if end_hd and w_end > end_hd:
            w_end = end_hd
        return w_start, w_end
    return (
        _d(batch.get('ngay_bat_dau')) or _d(batch.get('ngay_du_kien')),
        _d(batch.get('ngay_ket_thuc')),
    )


def _staffed_ids_for(batches: Iterable[dict]) -> set:
    """Id việc Điều phối (đợt đang có việc) có người trên lưới phân công theo ngày.

    Bước của việc bảo trì (`maintenance_dispatch`, đầu file): chưa có người = Lên lịch, có người chưa
    tới ngày = Có người làm, có người + đã tới ngày = Đang làm — đợt chỉ «Đang làm» ở bước cuối.
    """
    from app.services.maintenance_dispatch import staffed_task_ids

    ids = [b.get('personnel_task_id') for b in batches if _status(b.get('trang_thai')) == 'in_progress']
    try:
        return staffed_task_ids(ids)
    except Exception:
        return set()


def batch_has_staff(batch: dict, staffed: set) -> bool:
    """Đợt có việc mà lưới có người. Đợt «đang làm» không gắn việc Điều phối (đánh dấu tay ở Kế hoạch)
    không có lưới để xét → coi như có người (giữ luật theo ngày như trước)."""
    pid = batch.get('personnel_task_id')
    return pid is None or pid in staffed


def work_step(scheduled: bool, has_staff: bool, task_start, today: date) -> Optional[str]:
    """scheduled (Lên lịch) | staffed (Có người làm) | working (Đang làm) | None (chưa có việc)."""
    if not scheduled:
        return None
    if not has_staff:
        return 'scheduled'
    return 'working' if task_start and task_start <= today else 'staffed'


def with_batch_steps(batches, today: Optional[date] = None):
    """
    Bản sao danh sách đợt (`from_schedules`, có thể đang nằm trong cache) kèm `buoc` cho đợt đang có việc:
    scheduled (Lên lịch) | staffed (Có người làm) | working (Đang làm). Lưới phân công đổi không làm cache
    đợt hết hạn nên bước tính lúc trả về (một truy vấn), không lưu vào cache.
    """
    if not isinstance(batches, list):
        return batches
    today = today or date.today()
    staffed = _staffed_ids_for(b for b in batches if isinstance(b, dict))
    out = []
    for b in batches:
        if isinstance(b, dict) and _status(b.get('trang_thai')) == 'in_progress':
            start = _d(b.get('ngay_bat_dau')) or _d(b.get('ngay_thuc_hien'))
            b = {**b, 'buoc': work_step(True, batch_has_staff(b, staffed), start, today)}
        out.append(b)
    return out


def schedule_states(batches: Iterable[dict], today: date) -> list:
    """
    Một dòng / hợp đồng (schedule) theo luật "Ngày bắt đầu đợt = ngày đến hạn" — xem đầu file.
    state: overdue | due | in_progress | ok | complete
    `days` = ngày đến hạn − hôm nay (âm = đã quá hạn bấy nhiêu ngày).
    """
    from app.services.round_waivers import apply_waivers

    by_schedule = defaultdict(list)
    active = list(_active_batches(apply_waivers(batches)))
    staffed = _staffed_ids_for(active)
    for b in active:
        if _int(b.get('so_thu_tu_dot')) <= 0:
            continue
        # HĐ đã hết hạn: không còn tới / quá hạn (theo dõi ở mục "HĐ hết hạn chưa gia hạn")
        end_hd = _d(b.get('end_date_hd'))
        if end_hd and end_hd < today:
            continue
        by_schedule[(b.get('schedule_id'), b.get('building_id'), b.get('system_type_id'))].append(b)

    rows = []
    for (schedule_id, building_id, system_type_id), items in by_schedule.items():
        items = sorted(items, key=lambda x: _int(x.get('so_thu_tu_dot')))
        cycle = next((_int(x.get('chu_ky_thang')) for x in items if _int(x.get('chu_ky_thang')) > 0), 3)
        rounds = [
            (x, _d(x.get('ngay_bat_dau')) or _d(x.get('ngay_du_kien')), _d(x.get('ngay_ket_thuc')),
             'waived' if x.get('waived') and _status(x.get('trang_thai')) == 'planned'
             else _status(x.get('trang_thai')))
            for x in items
        ]
        # Đợt đã làm / đang làm cuối cùng; đợt chưa làm nằm trước nó coi như đã gộp
        last_worked = max((i for i, r in enumerate(rounds) if r[3] != 'planned'), default=-1)
        worked = rounds[last_worked] if last_worked >= 0 else None
        pending = rounds[last_worked + 1:]
        nxt = pending[0] if pending else None
        done = [r for r in rounds if r[3] == 'done']
        last_done = max(done, key=lambda r: _d(r[0].get('ngay_thuc_hien')) or r[1] or date.min, default=None)

        # Đợt cần theo dõi: đợt đã có việc trên Điều phối nhưng chưa xong, nếu không thì đợt kế tiếp chưa làm.
        # Đợt có việc: kế hoạch dời Ngày bắt đầu đợt sang ngày của việc, nên ngày đến hạn thật
        # = Ngày bắt đầu đợt trước + chu kỳ (đợt đầu: khung chuẩn theo HĐ).
        rep = None
        due_date = None
        task_start = None
        if worked and worked[3] == 'in_progress':
            rep = worked
            # Ngày bắt đầu đợt của đợt có việc = ngày bắt đầu việc (from_schedules dời theo việc)
            task_start = worked[1] or _d(worked[0].get('ngay_thuc_hien'))
            prev = rounds[last_worked - 1] if last_worked > 0 else None
            if prev and prev[1]:
                due_date = prev[1] + relativedelta(months=cycle)
            else:
                due_date = round_bounds(worked[0])[0] or task_start
        elif nxt is not None:
            rep = nxt
            due_date = nxt[1]
        scheduled = bool(rep and rep[3] == 'in_progress')
        has_staff = bool(scheduled and batch_has_staff(rep[0], staffed))
        step = work_step(scheduled, has_staff, task_start, today)
        # Đang làm = có người trên lưới + đã tới ngày làm (lưới trống thì vẫn Lên lịch dù đã tới ngày)
        started = step == 'working'

        if rep is None:
            state = 'complete'
        elif due_date is None:
            state = 'ok'
        elif scheduled and task_start and task_start <= due_date:
            # Việc bắt đầu đúng / trước hạn: đã làm thì "Đang làm", chưa tới ngày làm thì theo hạn
            days_left = (due_date - today).days
            if started:
                state = 'in_progress'
            elif days_left < 0:
                # Đã tới ngày làm, qua hạn mà lưới chưa có ai → vẫn là quá hạn
                state = 'overdue'
            else:
                state = 'due' if days_left <= DUE_DAYS else 'ok'
        else:
            days_left = (due_date - today).days
            if days_left < 0:
                state = 'overdue'
            elif days_left <= DUE_DAYS:
                state = 'due'
            else:
                state = 'ok'
        missed = (
            max(1, sum(1 for r in pending if r[1] and r[1] < today)) if state == 'overdue' else 0
        )
        upcoming = next((r for r in pending if r[1] and r[1] > today), None)

        first = items[0]
        rep_batch = rep[0] if rep else None
        rows.append({
            'schedule_id': schedule_id,
            'building_id': building_id,
            'building_name': first.get('building_name') or '',
            'zone_id': first.get('zone_id'),
            'zone_name': first.get('zone_name'),
            'system_type_id': system_type_id,
            'system_type_name': first.get('system_type_name') or '',
            'cycle_months': cycle,
            'start_date_hd': _iso(first.get('start_date_hd')),
            'end_date_hd': _iso(first.get('end_date_hd')),
            'state': state,
            'due_date': _iso(due_date),
            'days': (due_date - today).days if due_date else None,
            'missed': missed,
            'dot': _int(rep_batch.get('so_thu_tu_dot')) if rep_batch else None,
            'dot_start': _iso(rep[1]) if rep else None,
            'dot_end': _iso(rep[2]) if rep else None,
            'dot_status': rep[3] if rep else None,
            'dot_task_id': rep_batch.get('personnel_task_id') if rep_batch else None,
            'dot_leader': rep_batch.get('leader_name') if rep_batch else None,
            'plan_item_id': rep_batch.get('id') if rep_batch else None,
            # Đã có việc trên Điều phối cho đợt này; task_start = ngày bắt đầu việc; started = đã tới ngày làm
            'scheduled': scheduled,
            'task_start': _iso(task_start),
            'started': started,
            'has_staff': has_staff,
            'step': step,
            'last_done_date': (
                _iso(last_done[0].get('ngay_thuc_hien')) or _iso(last_done[1])
            ) if last_done else None,
            'last_done_dot': _int(last_done[0].get('so_thu_tu_dot')) if last_done else None,
            'current_dot': _int(worked[0].get('so_thu_tu_dot')) if started else None,
            'current_status': 'in_progress' if started else None,
            'current_end': _iso(worked[2]) if started else None,
            'next_start': _iso(upcoming[1]) if upcoming else None,
            'next_dot': _int(upcoming[0].get('so_thu_tu_dot')) if upcoming else None,
            'total_dots': len(rounds),
            'done_dots': len(done),
            'waived_dots': sum(1 for r in rounds if r[3] == 'waived'),
        })
    return _dedupe_pairs(rows)


def _batch_state(x: dict) -> str:
    """done | in_progress | waived | planned của một đợt."""
    st = _status(x.get('trang_thai'))
    return 'waived' if st == 'planned' and x.get('waived') else st


def round_in_term(batch: dict, end_hd: Optional[date]) -> bool:
    """Đợt thuộc thời hạn HĐ: khung chuẩn bắt đầu không sau ngày hết HĐ."""
    if not end_hd:
        return True
    w_start = round_bounds(batch)[0]
    return w_start is None or w_start <= end_hd


def debt_deadline(batch: dict, end_hd: Optional[date]) -> Optional[date]:
    """Hạn của đợt nợ = Ngày bắt đầu đợt (ngày đến hạn), không quá ngày hết HĐ."""
    due = _d(batch.get('ngay_bat_dau')) or round_bounds(batch)[0]
    if due and end_hd and due > end_hd:
        return end_hd
    return due


def debt_dots(items: list, end_hd: Optional[date]) -> set:
    """
    Số đợt đang nợ của một HĐ đã hết hạn (items = các đợt của HĐ, đã gắn `waived`):
    đợt đang có việc làm bù (chưa xong) + đợt chưa làm, thuộc thời hạn HĐ, nằm sau đợt đã làm / đã
    xử lý cuối cùng (đợt chưa làm nằm trước đợt đã làm coi như đã gộp — cùng luật `schedule_states`).
    """
    items = sorted(items, key=lambda x: _int(x.get('so_thu_tu_dot')))
    states = [_batch_state(x) for x in items]
    last_worked = max((i for i, s in enumerate(states) if s != 'planned'), default=-1)
    out = set()
    for i, (x, s) in enumerate(zip(items, states)):
        if s == 'in_progress' or (s == 'planned' and i > last_worked and round_in_term(x, end_hd)):
            out.add(_int(x.get('so_thu_tu_dot')))
    return out


def schedule_debts(batches: Iterable[dict], today: date) -> list:
    """
    Một dòng / HĐ đã hết hạn còn nợ đợt (state = 'owed'), cùng khuôn dòng `schedule_states` để tab Kế
    hoạch dùng chung bảng. `days` = hạn đợt nợ đầu tiên − hôm nay (âm); `missed` = số đợt nợ;
    `renewed` = công trình + hệ thống đã có HĐ mới còn hiệu lực; `scheduled` = đợt nợ đã có việc làm bù.
    """
    from app.services.round_waivers import apply_waivers

    by_schedule = defaultdict(list)
    live_pairs = set()
    active = list(_active_batches(apply_waivers(batches)))
    staffed = _staffed_ids_for(active)
    for b in active:
        if _int(b.get('so_thu_tu_dot')) <= 0:
            continue
        end_hd = _d(b.get('end_date_hd'))
        pair = (b.get('building_id'), b.get('system_type_id'))
        if end_hd is None or end_hd >= today:
            live_pairs.add(pair)
            continue
        by_schedule[b.get('schedule_id')].append(b)

    rows = []
    for schedule_id, items in by_schedule.items():
        items = sorted(items, key=lambda x: _int(x.get('so_thu_tu_dot')))
        first = items[0]
        end_hd = _d(first.get('end_date_hd'))
        dots = debt_dots(items, end_hd)
        if not dots:
            continue
        owed = [x for x in items if _int(x.get('so_thu_tu_dot')) in dots]
        in_work = [x for x in owed if _batch_state(x) == 'in_progress']
        rep = in_work[0] if in_work else owed[0]
        deadline = debt_deadline(owed[0], end_hd)
        done = [x for x in items if _batch_state(x) == 'done']
        last_done = max(
            done, key=lambda x: _d(x.get('ngay_thuc_hien')) or _d(x.get('ngay_bat_dau')) or date.min, default=None,
        )
        task_start = (_d(rep.get('ngay_thuc_hien')) or _d(rep.get('ngay_bat_dau'))) if in_work else None
        has_staff = bool(in_work and batch_has_staff(rep, staffed))
        step = work_step(bool(in_work), has_staff, task_start, today)
        cycle = next((_int(x.get('chu_ky_thang')) for x in items if _int(x.get('chu_ky_thang')) > 0), 3)
        rows.append({
            'schedule_id': schedule_id,
            'building_id': first.get('building_id'),
            'building_name': first.get('building_name') or '',
            'zone_id': first.get('zone_id'),
            'zone_name': first.get('zone_name'),
            'system_type_id': first.get('system_type_id'),
            'system_type_name': first.get('system_type_name') or '',
            'cycle_months': cycle,
            'start_date_hd': _iso(first.get('start_date_hd')),
            'end_date_hd': _iso(end_hd),
            'state': 'owed',
            'due_date': _iso(deadline),
            'days': (deadline - today).days if deadline else None,
            'missed': len(owed),
            'owed_dots': sorted(dots),
            'dot': _int(rep.get('so_thu_tu_dot')),
            'dot_start': _iso(rep.get('ngay_bat_dau')),
            'dot_end': _iso(rep.get('ngay_ket_thuc')),
            'dot_status': _batch_state(rep),
            'dot_task_id': rep.get('personnel_task_id') if in_work else None,
            'dot_leader': rep.get('leader_name') if in_work else None,
            'plan_item_id': rep.get('id'),
            'scheduled': bool(in_work),
            'task_start': _iso(task_start),
            'started': step == 'working',
            'has_staff': has_staff,
            'step': step,
            'renewed': (first.get('building_id'), first.get('system_type_id')) in live_pairs,
            'last_done_date': (
                _iso(last_done.get('ngay_thuc_hien')) or _iso(last_done.get('ngay_bat_dau'))
            ) if last_done else None,
            'last_done_dot': _int(last_done.get('so_thu_tu_dot')) if last_done else None,
            'total_dots': len(items),
            'done_dots': len(done),
            'waived_dots': sum(1 for x in items if _batch_state(x) == 'waived'),
        })
    rows.sort(key=lambda r: (r['days'] if r['days'] is not None else 0, r['building_name']))
    return rows


def debt_summary(debts: list) -> dict:
    return {
        'owed_buildings': len({r['building_id'] for r in debts}),
        'owed_systems': len(debts),
        'owed_rounds': sum(r['missed'] for r in debts),
        'owed_unplanned_buildings': len({r['building_id'] for r in debts if not r['scheduled']}),
    }


def _dedupe_pairs(rows: list) -> list:
    """
    Một công trình + hệ thống có thể có HĐ cũ và HĐ gia hạn. Giữ HĐ có vấn đề nặng nhất
    (quá hạn lâu nhất / tới hạn sớm nhất), khớp cách tab Tới hạn / Quá hạn bỏ trùng.
    """
    best = {}
    for r in rows:
        key = (r['building_id'], r['system_type_id'])
        cur = best.get(key)
        if cur is None:
            best[key] = r
            continue
        rank_new, rank_cur = STATE_ORDER[r['state']], STATE_ORDER[cur['state']]
        if rank_new < rank_cur:
            best[key] = r
        elif rank_new == rank_cur and r['days'] is not None and cur['days'] is not None and r['days'] < cur['days']:
            best[key] = r
        elif rank_new == rank_cur and (r['end_date_hd'] or '') > (cur['end_date_hd'] or '') and r['days'] == cur['days']:
            best[key] = r
    return list(best.values())


def group_by_building(states: list) -> dict:
    """building_id → {state, systems: [...], worst row}."""
    out = {}
    for r in states:
        g = out.setdefault(r['building_id'], {'state': 'none', 'systems': [], 'worst': None})
        g['systems'].append(r)
        if STATE_ORDER[r['state']] < STATE_ORDER[g['state']]:
            g['state'] = r['state']
            g['worst'] = r
        elif r['state'] == g['state'] and g['worst'] is not None and r['days'] is not None:
            wd = g['worst']['days']
            if wd is None or r['days'] < wd:
                g['worst'] = r
    return out


def compliance_summary(states: list, by_building: Optional[dict] = None) -> dict:
    """
    Đếm công trình theo trạng thái. `*_buildings` = công trình có ít nhất một hệ thống ở trạng thái đó
    (khớp số dòng công trình của tab Tới hạn / Quá hạn); `by_state` = mỗi công trình một lần theo
    trạng thái nặng nhất (cộng lại bằng tổng, dùng cho biểu đồ phân bố).
    """
    by_building = by_building if by_building is not None else group_by_building(states)
    any_state = defaultdict(set)
    min_days = {}
    for r in states:
        any_state[r['state']].add(r['building_id'])
        # Đang làm = có việc "Đang thực hiện" trên Điều phối (kể cả lịch tới); started = đã tới ngày làm
        # Đang làm = bước cuối của việc (có người trên lưới + đã tới ngày làm) — trước đây mọi đợt có việc
        # trên Điều phối đều tính Đang làm nên việc mới Lên lịch cũng hiện «Đang làm».
        # scheduled = đã có việc nhưng chưa tới bước Đang làm (Lên lịch / Có người làm).
        if r.get('started'):
            any_state['in_progress'].add(r['building_id'])
            any_state['started'].add(r['building_id'])
        elif r.get('scheduled'):
            any_state['scheduled'].add(r['building_id'])
        if r['days'] is not None:
            k = (r['state'], r['building_id'])
            min_days[k] = min(min_days.get(k, r['days']), r['days'])
    due_buckets = {'d7': 0, 'd14': 0, 'd20': 0}
    overdue_buckets = {'d7': 0, 'd30': 0, 'over30': 0}
    for (state, _bid), d in min_days.items():
        if state == 'due':
            due_buckets['d7' if d <= 7 else 'd14' if d <= 14 else 'd20'] += 1
        elif state == 'overdue':
            late = -d
            overdue_buckets['d7' if late <= 7 else 'd30' if late <= 30 else 'over30'] += 1
    by_state = defaultdict(int)
    for g in by_building.values():
        by_state[g['state']] += 1
    unplanned = {
        r['building_id'] for r in states if r['state'] in ('overdue', 'due') and not r.get('scheduled')
    }
    overdue_unplanned = {r['building_id'] for r in states if r['state'] == 'overdue' and not r.get('scheduled')}
    overdue_scheduled = {r['building_id'] for r in states if r['state'] == 'overdue' and r.get('scheduled')}
    return {
        'overdue_buildings': len(any_state['overdue']),
        'overdue_systems': sum(1 for r in states if r['state'] == 'overdue'),
        # Công trình quá hạn có ít nhất một hệ thống chưa điều phối / có hệ thống đã lên lịch (có thể trùng)
        'overdue_unplanned_buildings': len(overdue_unplanned),
        'overdue_scheduled_buildings': len(overdue_scheduled),
        'overdue_scheduled_only_buildings': len(overdue_scheduled - overdue_unplanned),
        'due_buildings': len(any_state['due']),
        'due_systems': sum(1 for r in states if r['state'] == 'due'),
        'in_progress_buildings': len(any_state['in_progress']),
        'in_progress_started_buildings': len(any_state['started']),
        # Đã có việc trên Điều phối, chưa Đang làm (trừ công trình đã Đang làm ở hệ thống khác)
        'scheduled_buildings': len(any_state['scheduled'] - any_state['in_progress']),
        'tracked_buildings': len(by_building),
        'by_state': {k: by_state.get(k, 0) for k in STATE_ORDER if k != 'none'},
        'due_buckets': due_buckets,
        'overdue_buckets': overdue_buckets,
        'unplanned_buildings': len(unplanned),
        'due_days': DUE_DAYS,
    }


# ---------------------------------------------------------------------------
# Biên bản
# ---------------------------------------------------------------------------

def report_keys() -> dict:
    """(building_id, system_type_id, đợt) → ngày tải biên bản gần nhất."""
    from app.models import MaintenanceReport

    keys = {}
    qs = MaintenanceReport.objects.values(
        'plan_item__so_thu_tu_dot',
        'plan_item__plan__schedule__building_id',
        'plan_item__plan__schedule__system_type_id',
        'system_type_ids',
        'uploaded_at',
    )
    for r in qs.iterator(chunk_size=500):
        bid = r['plan_item__plan__schedule__building_id']
        dot = r['plan_item__so_thu_tu_dot']
        if bid is None or dot is None:
            continue
        systems = {r['plan_item__plan__schedule__system_type_id']}
        for sid in r['system_type_ids'] or []:
            systems.add(_int(sid, None))
        up = _d(r['uploaded_at'])
        for sid in systems:
            if sid is None:
                continue
            k = (bid, sid, _int(dot))
            if up and (keys.get(k) is None or up > keys[k]):
                keys[k] = up
    return keys


def batch_has_report(batch: dict, keys: dict) -> bool:
    k = (batch.get('building_id'), batch.get('system_type_id'), _int(batch.get('so_thu_tu_dot')))
    up = keys.get(k)
    if up is None:
        return False
    start = _d(batch.get('ngay_bat_dau'))
    # Biên bản phải tải sau khi đợt bắt đầu (chừa 7 ngày) để không nhận nhầm biên bản HĐ cũ cùng số đợt
    return start is None or up >= start - timedelta(days=7)


# ---------------------------------------------------------------------------
# Tổng quan
# ---------------------------------------------------------------------------

def _in_period(d: Optional[date], year: int, month: Optional[int]) -> bool:
    if not d or d.year != year:
        return False
    return month is None or d.month == month


def _building_row(bid, info, systems, extra=None):
    row = {
        'building_id': bid,
        'building_name': info.get('name') if info else '',
        'zone_id': info.get('zone_id') if info else None,
        'zone_name': info.get('zone_name') if info else None,
        'category_id': info.get('category_id') if info else None,
        'category_name': info.get('category_name') if info else None,
        'systems': sorted({s for s in systems if s}),
    }
    if extra:
        row.update(extra)
    return row


def _merge_by_building(rows: list, tree: dict, pick, sort_key) -> list:
    """Gom các dòng hệ thống thành dòng công trình; `pick(a, b)` giữ dòng đại diện."""
    grouped = {}
    for r in rows:
        bid = r['building_id']
        g = grouped.get(bid)
        if g is None:
            grouped[bid] = {'rep': r, 'systems': [r.get('system_type_name')], 'rows': [r]}
        else:
            g['systems'].append(r.get('system_type_name'))
            g['rows'].append(r)
            g['rep'] = pick(g['rep'], r)
    out = []
    for bid, g in grouped.items():
        rep = g['rep']
        extra = {
            k: rep.get(k) for k in (
                'due_date', 'days', 'dot', 'dot_status', 'dot_task_id', 'dot_leader',
                'last_done_date', 'end_date_hd', 'days_left', 'state', 'done_date', 'plan_item_id',
            ) if k in rep
        }
        # Điều phối gom theo công trình: có việc trên Điều phối ở hệ thống nào thì báo lịch
        # (sớm nhất), kèm số hệ thống còn chưa điều phối — trước đây bỏ mất các khóa này
        # nên dòng luôn hiện «Chưa điều phối».
        members = g['rows']
        if any('scheduled' in r for r in members):
            planned = [r for r in members if r.get('scheduled')]
            starts = [r['task_start'] for r in planned if r.get('task_start')]
            lead = next((r for r in planned if r.get('task_start') == min(starts)), None) if starts else (
                planned[0] if planned else None)
            extra.update({
                'scheduled': bool(planned),
                'started': any(r.get('started') for r in planned),
                'task_start': min(starts) if starts else None,
                'unplanned_systems': sorted({r.get('system_type_name') for r in members
                                             if not r.get('scheduled') and r.get('system_type_name')}),
            })
            if lead and lead.get('dot_leader'):
                extra['dot_leader'] = lead.get('dot_leader')
        out.append(_building_row(bid, tree.get(bid), g['systems'], extra))
    out.sort(key=sort_key)
    return out


def build_maintenance_overview(year: int, month: Optional[int] = None, today: Optional[date] = None,
                               can_view_buildings=True, can_view_plans=True) -> dict:
    today = today or date.today()
    from app.models import Building, BuildingSystemType, Equipment, SystemType

    tree = load_building_tree()
    batches = load_batches() if can_view_plans else []
    active = [b for b in _active_batches(batches) if _int(b.get('so_thu_tu_dot')) > 0]
    states = schedule_states(batches, today) if can_view_plans else []
    contracts = load_contracts(today)
    by_building = group_by_building(states)

    # --- Danh mục công trình ---
    buildings = [b for b in tree.values() if b['type'] == 'building' and b['category_id'] and b['zone_id']]
    active_buildings = [bid for bid, b in tree.items() if b['type'] == 'building' and b['status'] == 'active']
    contract_buildings = {
        c['building_id'] for c in contracts if c['state'] in ('active', 'expiring')
    }
    portfolio = {
        'categories': sum(1 for b in tree.values() if b['type'] == 'category'),
        'zones': sum(1 for b in tree.values() if b['type'] == 'zone'),
        'buildings': len(buildings),
        'active_buildings': sum(1 for b in buildings if b['status'] == 'active'),
        'inactive_buildings': sum(1 for b in buildings if b['status'] != 'active'),
        'buildings_with_contract': len(contract_buildings),
        'equipment': Equipment.objects.filter(building__status='active').count(),
        'system_types': SystemType.objects.count(),
    }

    # --- Tình trạng bảo trì hiện tại (không phụ thuộc kỳ) ---
    compliance = compliance_summary(states, by_building)
    # Nợ đợt của HĐ đã hết hạn: nhóm riêng, không cộng vào quá hạn / tới hạn
    debts = schedule_debts(batches, today) if can_view_plans else []
    compliance.update(debt_summary(debts))
    overdue_rows = [r for r in states if r['state'] == 'overdue']
    due_rows = [r for r in states if r['state'] == 'due']

    # --- Hợp đồng ---
    contract_counts = defaultdict(int)
    expiring_rows, expired_rows = [], []
    for c in contracts:
        contract_counts[c['state']] += 1
        if c['state'] == 'expiring':
            expiring_rows.append(c)
        elif c['state'] == 'expired' and c['end'] and c['end'].year >= today.year - 1:
            expired_rows.append(c)
    for c in expiring_rows + expired_rows:
        c['end_date_hd'] = _iso(c['end'])
    contracts_block = {
        'active': contract_counts['active'] + contract_counts['expiring'],
        'expiring': contract_counts['expiring'],
        'expiring_buildings': len({c['building_id'] for c in expiring_rows}),
        'expired': contract_counts['expired'],
        'expired_buildings': len({c['building_id'] for c in expired_rows}),
        'renewed': contract_counts['renewed'],
        'stopped': contract_counts['stopped'],
        'expiring_days': EXPIRING_DAYS,
    }

    # --- Đợt trong kỳ (theo Ngày bắt đầu đợt, giống tab Đợt bảo trì) ---
    period_batches = [b for b in active if _in_period(_d(b.get('ngay_bat_dau')), year, month)]
    rkeys = report_keys() if can_view_plans else {}
    period = {'total': 0, 'planned': 0, 'in_progress': 0, 'done': 0, 'late_open': 0,
              'on_time': 0, 'late_done': 0, 'with_report': 0, 'missing_report': 0}
    missing_report_rows = []
    for b in period_batches:
        st = _status(b.get('trang_thai'))
        period['total'] += 1
        period[st] += 1
        due_on = _d(b.get('ngay_bat_dau'))
        if st == 'planned' and due_on and due_on < today and not b.get('waived'):
            period['late_open'] += 1
        end = round_bounds(b)[1]
        if st == 'done':
            done_on = _d(b.get('ngay_thuc_hien'))
            if done_on and end and done_on > end:
                period['late_done'] += 1
            else:
                period['on_time'] += 1
            if batch_has_report(b, rkeys):
                period['with_report'] += 1
            else:
                period['missing_report'] += 1
                missing_report_rows.append({
                    'building_id': b.get('building_id'),
                    'system_type_name': b.get('system_type_name'),
                    'dot': _int(b.get('so_thu_tu_dot')),
                    'done_date': _iso(b.get('ngay_thuc_hien')) or _iso(b.get('ngay_ket_thuc')),
                    'plan_item_id': b.get('id'),
                })
    period['completion_rate'] = round(period['done'] * 100 / period['total']) if period['total'] else 0
    period['on_time_rate'] = round(period['on_time'] * 100 / period['done']) if period['done'] else 0
    period['report_rate'] = round(period['with_report'] * 100 / period['done']) if period['done'] else 0
    period['buildings'] = len({b.get('building_id') for b in period_batches})

    # --- Theo tháng (năm đang xem): mỗi công trình một lần / tháng ---
    month_rank = {'planned': 0, 'done': 1, 'in_progress': 2}
    month_maps = [dict() for _ in range(12)]
    month_late = [set() for _ in range(12)]
    for b in active:
        d0 = _d(b.get('ngay_bat_dau'))
        if not d0 or d0.year != year:
            continue
        st = _status(b.get('trang_thai'))
        m = month_maps[d0.month - 1]
        bid = b.get('building_id')
        if bid not in m or month_rank[st] > month_rank[m[bid]]:
            m[bid] = st
        if st == 'planned' and d0 < today and not b.get('waived'):
            month_late[d0.month - 1].add(bid)
    months = []
    for i, m in enumerate(month_maps):
        row = {'month': i + 1, 'total': len(m), 'planned': 0, 'in_progress': 0, 'done': 0,
               'late': len(month_late[i])}
        for st in m.values():
            row[st] += 1
        months.append(row)

    # --- Theo hệ thống ---
    system_rows = {}
    for st in SystemType.objects.values('id', 'name'):
        system_rows[st['id']] = {'id': st['id'], 'name': st['name'], 'contracts': 0, 'buildings': 0,
                                 'overdue': 0, 'due': 0, 'period_total': 0, 'period_done': 0,
                                 'equipment': 0}
    for c in contracts:
        if c['state'] in ('active', 'expiring') and c['system_type_id'] in system_rows:
            system_rows[c['system_type_id']]['contracts'] += 1
    for r in states:
        row = system_rows.get(r['system_type_id'])
        if not row:
            continue
        if r['state'] == 'overdue':
            row['overdue'] += 1
        elif r['state'] == 'due':
            row['due'] += 1
    for b in period_batches:
        row = system_rows.get(b.get('system_type_id'))
        if row:
            row['period_total'] += 1
            if _status(b.get('trang_thai')) == 'done':
                row['period_done'] += 1
    for e in (
        Equipment.objects.filter(building__status='active')
        .values('system_type_id')
        .annotate(n=Count('id'), qty=Sum('quantity'))
    ):
        row = system_rows.get(e['system_type_id'])
        if row:
            row['equipment'] = e['qty'] or e['n'] or 0
    for bst in (
        BuildingSystemType.objects.filter(is_active=True, building__status='active')
        .values('system_type_id')
        .annotate(n=Count('building_id', distinct=True))
    ):
        row = system_rows.get(bst['system_type_id'])
        if row:
            row['buildings'] = bst['n']
    by_system = sorted(
        (r for r in system_rows.values() if r['contracts'] or r['buildings'] or r['period_total']),
        key=lambda r: (-r['overdue'], -r['due'], -r['contracts'], r['name']),
    )

    # --- Theo khu vực ---
    zone_rows = {}
    for bid, info in tree.items():
        if info['type'] != 'building' or not info['zone_id'] or info['status'] != 'active':
            continue
        z = zone_rows.setdefault(info['zone_id'], {
            'id': info['zone_id'], 'name': info['zone_name'],
            'category_id': info['category_id'], 'category_name': info['category_name'],
            'buildings': 0, 'tracked': 0, 'overdue': 0, 'due': 0, 'in_progress': 0,
        })
        z['buildings'] += 1
        g = by_building.get(bid)
        if g:
            z['tracked'] += 1
            if g['state'] in ('overdue', 'due', 'in_progress'):
                z[g['state']] += 1
    by_zone = sorted(zone_rows.values(), key=lambda z: (-z['overdue'], -z['due'], z['name'] or ''))

    # --- Đợt bắt đầu trong UPCOMING_DAYS ngày tới (để chốt lịch với khách) ---
    upcoming_rows = []
    for b in active:
        d0 = _d(b.get('ngay_bat_dau'))
        if not d0 or _status(b.get('trang_thai')) == 'done' or b.get('waived'):
            continue
        days = (d0 - today).days
        if 0 < days <= UPCOMING_DAYS:
            upcoming_rows.append({
                'building_id': b.get('building_id'),
                'system_type_name': b.get('system_type_name'),
                'due_date': _iso(d0),
                'days': days,
                'dot': _int(b.get('so_thu_tu_dot')),
                'dot_task_id': b.get('personnel_task_id'),
                'dot_leader': b.get('leader_name'),
                'plan_item_id': b.get('id'),
            })

    # --- Danh sách cần xử lý (gom theo công trình) ---
    lists = {
        'overdue': _merge_by_building(
            overdue_rows, tree,
            pick=lambda a, b: b if (b['days'] or 0) < (a['days'] or 0) else a,
            sort_key=lambda r: (r['days'] if r['days'] is not None else 0, r['building_name'] or ''),
        )[:LIST_LIMIT],
        'due': _merge_by_building(
            due_rows, tree,
            pick=lambda a, b: b if (b['days'] or 0) < (a['days'] or 0) else a,
            sort_key=lambda r: (r['days'] if r['days'] is not None else 0, r['building_name'] or ''),
        )[:LIST_LIMIT],
        'expiring': _merge_by_building(
            [dict(c, days_left=c['days_left']) for c in expiring_rows], tree,
            pick=lambda a, b: b if (b['days_left'] or 0) < (a['days_left'] or 0) else a,
            sort_key=lambda r: (r.get('days_left') or 0, r['building_name'] or ''),
        )[:LIST_LIMIT],
        'expired': _merge_by_building(
            [dict(c, days_left=c['days_left']) for c in expired_rows], tree,
            pick=lambda a, b: b if (b['days_left'] or 0) > (a['days_left'] or 0) else a,
            sort_key=lambda r: (-(r.get('days_left') or 0), r['building_name'] or ''),
        )[:LIST_LIMIT],
        'upcoming': _merge_by_building(
            upcoming_rows, tree,
            pick=lambda a, b: b if (b['days'] or 0) < (a['days'] or 0) else a,
            sort_key=lambda r: (r['days'] if r['days'] is not None else 0, r['building_name'] or ''),
        )[:LIST_LIMIT],
        'owed': _merge_by_building(
            debts, tree,
            pick=lambda a, b: b if (b['days'] or 0) < (a['days'] or 0) else a,
            sort_key=lambda r: (r['days'] if r['days'] is not None else 0, r['building_name'] or ''),
        )[:LIST_LIMIT],
        'missing_report': _merge_by_building(
            [dict(r, days=None) for r in missing_report_rows], tree,
            pick=lambda a, b: b if (b.get('done_date') or '') < (a.get('done_date') or '') else a,
            sort_key=lambda r: (r.get('done_date') or '', r['building_name'] or ''),
        )[:LIST_LIMIT],
    }

    # --- Hệ thống đang khai báo ở công trình nhưng chưa có HĐ bảo trì còn hiệu lực ---
    contract_pairs = {
        (c['building_id'], c['system_type_id']) for c in contracts if c['state'] in ('active', 'expiring')
    }
    uncovered = [
        p for p in BuildingSystemType.objects.filter(
            is_active=True, building__status='active', building__building_type='building'
        ).values_list('building_id', 'system_type_id')
        if p not in contract_pairs
    ]
    uncovered_buildings = len({bid for bid, _ in uncovered})

    insights = _insights(compliance, contracts_block, period, uncovered, uncovered_buildings, year, month)

    return {
        'year': year,
        'month': month,
        'today': today.isoformat(),
        'portfolio': portfolio,
        'compliance': compliance,
        'contracts': contracts_block,
        'period': period,
        'months': months,
        'by_system': by_system,
        'by_zone': by_zone,
        'lists': lists,
        'insights': insights,
        'uncovered_systems': len(uncovered),
        'uncovered_buildings': uncovered_buildings,
    }


def _insights(compliance, contracts, period, uncovered, uncovered_buildings, year, month) -> list:
    """Gợi ý việc cần làm, nặng trước. `target` + `query` để FE mở đúng trang đã lọc."""
    out = []
    if compliance['overdue_unplanned_buildings']:
        out.append({
            'key': 'overdue_unplanned', 'severity': 'danger', 'count': compliance['overdue_unplanned_buildings'],
            'title': 'Quá hạn chưa điều phối',
            'message': 'Đã qua ngày bắt đầu đợt mà chưa có việc bảo trì trên trang Điều phối — cần lên lịch ngay.',
            'target': 'plans', 'query': {'tab': 'overdue', 'overdue_bucket': 'unplanned'},
        })
    if compliance['overdue_scheduled_buildings']:
        out.append({
            'key': 'overdue_scheduled', 'severity': 'warning', 'count': compliance['overdue_scheduled_buildings'],
            'title': 'Quá hạn đã lên lịch',
            'message': 'Đã có lịch trên Điều phối nhưng ngày làm sau ngày đến hạn — theo dõi để làm đúng lịch.',
            'target': 'plans', 'query': {'tab': 'overdue', 'overdue_bucket': 'scheduled'},
        })
    due_unplanned = compliance['unplanned_buildings'] - compliance['overdue_unplanned_buildings']
    if due_unplanned > 0:
        out.append({
            'key': 'due_unplanned', 'severity': 'warning', 'count': due_unplanned,
            'title': 'Tới hạn chưa điều phối',
            'message': 'Đợt sắp đến hạn chưa có việc bảo trì trên trang Điều phối.',
            'target': 'plans', 'query': {'tab': 'due'},
        })
    if compliance['due_buckets']['d7']:
        out.append({
            'key': 'due_7', 'severity': 'warning', 'count': compliance['due_buckets']['d7'],
            'title': 'Tới hạn trong 7 ngày',
            'message': 'Còn ≤ 7 ngày tới ngày bắt đầu đợt — chốt lịch với khách hàng và phân công kỹ thuật.',
            'target': 'plans', 'query': {'tab': 'due', 'due_bucket': 'in7'},
        })
    if compliance.get('owed_buildings'):
        out.append({
            'key': 'owed', 'severity': 'danger', 'count': compliance['owed_buildings'],
            'title': 'HĐ hết hạn còn nợ đợt',
            'message': (
                f"{compliance['owed_rounds']} đợt thuộc thời hạn HĐ chưa làm — điều phối làm bù hoặc "
                'đề xuất bỏ / gộp đợt.'
            ),
            'target': 'plans', 'query': {'tab': 'owed'},
        })
    if contracts['expired_buildings']:
        out.append({
            'key': 'expired', 'severity': 'warning', 'count': contracts['expired_buildings'],
            'title': 'Hợp đồng hết hạn chưa gia hạn',
            'message': 'Hết hạn từ năm trước đến nay, chưa có HĐ mới cùng hệ thống.',
            'target': 'plans', 'query': {'tab': 'buildings', 'hd_status': 'expired'},
        })
    if contracts['expiring_buildings']:
        out.append({
            'key': 'expiring', 'severity': 'info', 'count': contracts['expiring_buildings'],
            'title': f"Hợp đồng hết hạn trong {contracts['expiring_days']} ngày",
            'message': 'Chuẩn bị báo giá / phụ lục gia hạn.',
            'target': 'plans', 'query': {'tab': 'buildings', 'hd_status': 'expiring'},
        })
    if period['missing_report']:
        scope = f'tháng {month}/{year}' if month else f'năm {year}'
        out.append({
            'key': 'missing_report', 'severity': 'info', 'count': period['missing_report'],
            'title': 'Đợt đã xong chưa có biên bản',
            'message': f'Đợt hoàn thành trong {scope} chưa tải biên bản ký xác nhận.',
            'target': 'reports', 'query': {'missing': '1'},
        })
    if uncovered_buildings:
        out.append({
            'key': 'uncovered', 'severity': 'info', 'count': uncovered_buildings,
            'title': 'Hệ thống chưa có HĐ bảo trì',
            'message': f'{len(uncovered)} hệ thống đang khai báo ở công trình nhưng chưa có HĐ còn hiệu lực.',
            'target': 'buildings', 'query': {'health': 'uncovered'},
        })
    return out


# ---------------------------------------------------------------------------
# Trang Công trình bảo trì: tình trạng từng công trình
# ---------------------------------------------------------------------------

CLOSED_INCIDENT = ('resolved', 'closed')
CONTRACT_ORDER = {'expired': 0, 'expiring': 1, 'active': 2, 'renewed': 3, 'stopped': 4}
SYSTEM_FIELDS = (
    'schedule_id', 'system_type_id', 'system_type_name', 'cycle_months', 'state', 'days',
    'due_date', 'dot', 'dot_status', 'dot_leader', 'dot_task_id', 'missed', 'current_dot',
    'current_status', 'current_end', 'next_start', 'next_dot', 'last_done_date',
    'start_date_hd', 'end_date_hd', 'total_dots', 'done_dots', 'scheduled', 'task_start', 'started',
)


def build_buildings_health(today: Optional[date] = None) -> dict:
    """
    building_id → tình trạng bảo trì, hợp đồng, thiết bị, sự cố mở, biên bản trong năm.
    `summary` đếm công trình hoạt động nằm dưới Danh mục → Khu vực (cùng luật cây bên trái).
    """
    from app.models import BuildingSystemType, Equipment, Incident, MaintenanceReport

    today = today or date.today()
    tree = load_building_tree()
    states = schedule_states(load_batches(), today)
    by_building = group_by_building(states)
    contracts_by_building = defaultdict(list)
    for c in load_contracts(today):
        contracts_by_building[c['building_id']].append(c)

    equipment = {
        r['building_id']: r
        for r in Equipment.objects.values('building_id').annotate(n=Count('id'), qty=Sum('quantity'))
    }
    incidents = {
        r['building_id']: r['n']
        for r in Incident.objects.exclude(status__in=CLOSED_INCIDENT).values('building_id').annotate(n=Count('id'))
    }
    reports = {
        r['plan_item__plan__schedule__building_id']: r['n']
        for r in MaintenanceReport.objects.filter(uploaded_at__year=today.year)
        .values('plan_item__plan__schedule__building_id')
        .annotate(n=Count('id'))
    }
    declared = defaultdict(dict)
    for bid, sid, name in BuildingSystemType.objects.filter(is_active=True).values_list(
        'building_id', 'system_type_id', 'system_type__name'
    ):
        declared[bid][sid] = name

    rows = {}
    summary = defaultdict(int)
    for bid, info in tree.items():
        if info['type'] != 'building':
            continue
        active = info['status'] == 'active'
        cs = contracts_by_building.get(bid, [])
        live = [c for c in cs if c['state'] in ('active', 'expiring')]
        if not active:
            contract_state = 'stopped'
        elif not cs:
            contract_state = 'none'
        else:
            contract_state = min((c['state'] for c in cs), key=lambda s: CONTRACT_ORDER.get(s, 9))
            if contract_state in ('renewed', 'stopped'):
                contract_state = 'active' if live else 'none'
        live_systems = {c['system_type_id'] for c in live}
        uncovered = sorted(name for sid, name in declared.get(bid, {}).items() if sid not in live_systems)
        g = by_building.get(bid)
        systems = sorted(
            (g['systems'] if g else []),
            key=lambda r: (STATE_ORDER[r['state']], r['days'] if r['days'] is not None else 10 ** 6),
        )
        worst = systems[0] if systems else None
        nearest_end = min((c['end'] for c in live if c['end']), default=None)
        if nearest_end is None and contract_state == 'expired':
            nearest_end = max((c['end'] for c in cs if c['state'] == 'expired' and c['end']), default=None)
        eq = equipment.get(bid) or {}
        row = {
            'state': g['state'] if g else 'none',
            'days': worst['days'] if worst else None,
            'due_date': worst['due_date'] if worst else None,
            'dot': worst['dot'] if worst else None,
            'scheduled': bool(worst and worst.get('scheduled')),
            'task_start': worst.get('task_start') if worst else None,
            'contract_state': contract_state,
            'contract_end': _iso(nearest_end),
            'contract_days_left': (nearest_end - today).days if nearest_end else None,
            'contracts': len(live),
            'uncovered_systems': uncovered,
            'last_done_date': max((s['last_done_date'] for s in systems if s['last_done_date']), default=None),
            'next_start': min((s['next_start'] for s in systems if s['next_start']), default=None),
            'in_progress': any(s.get('scheduled') for s in systems),
            'equipment_rows': eq.get('n') or 0,
            'equipment_qty': eq.get('qty') or 0,
            'open_incidents': incidents.get(bid, 0),
            'reports_year': reports.get(bid, 0),
            'systems': [{k: s.get(k) for k in SYSTEM_FIELDS} for s in systems],
        }
        rows[bid] = row
        if not (active and info['zone_id'] and info['category_id']):
            continue
        summary['buildings'] += 1
        summary['with_contract' if live else 'no_contract'] += 1
        if row['state'] in ('overdue', 'due'):
            summary[row['state']] += 1
        if row['in_progress']:
            summary['in_progress'] += 1
        if contract_state in ('expiring', 'expired'):
            summary['expiring'] += 1
        if uncovered and live:
            summary['uncovered'] += 1
        if row['open_incidents']:
            summary['with_incidents'] += 1
    return {
        'today': today.isoformat(),
        'due_days': DUE_DAYS,
        'expiring_days': EXPIRING_DAYS,
        'summary': dict(summary),
        'buildings': rows,
    }


ROUND_DUE_DAYS = DUE_DAYS


def _round_status(batch: dict, today: date, contract_expired: bool, owed: Optional[set] = None,
                  staffed: Optional[set] = None) -> str:
    """
    Trạng thái một đợt để vẽ tiến độ: done | in_progress | scheduled(_late) | overdue | due | planned | waived;
    HĐ đã hết hạn: đợt chưa làm = owed (nợ — `owed` là tập số đợt nợ của `debt_dots`), out_of_term (khung
    bắt đầu sau ngày hết HĐ) hoặc merged (nằm trước một đợt đã làm, coi như đã gộp).
    """
    st = _status(batch.get('trang_thai'))
    if st == 'planned' and batch.get('waived'):
        return 'waived'
    start = _d(batch.get('ngay_bat_dau'))
    if st == 'done':
        return 'done'
    if st == 'in_progress':
        # Đang làm chỉ khi lưới có người (bước Đang làm); `staffed` None = không biết → theo ngày như cũ
        has_staff = staffed is None or batch_has_staff(batch, staffed)
        if contract_expired and owed is not None:
            # Việc làm bù sau hạn HĐ: ngày của việc nằm ở ngay_thuc_hien
            work_on = _d(batch.get('ngay_thuc_hien')) or start
            return 'in_progress' if has_staff and work_on and work_on <= today else 'scheduled'
        return 'in_progress' if has_staff and start and start <= today else 'scheduled'
    if contract_expired and owed is not None:
        if _int(batch.get('so_thu_tu_dot')) in owed:
            return 'owed'
        return 'out_of_term' if not round_in_term(batch, _d(batch.get('end_date_hd'))) else 'merged'
    if start and not contract_expired:
        if start < today:
            return 'overdue'
        if (start - today).days <= ROUND_DUE_DAYS:
            return 'due'
    return 'planned'


def _current_schedule_id(schedules: list, today: date):
    """HĐ đang hiệu lực hôm nay; không có thì HĐ bắt đầu muộn nhất."""
    live = [s for s in schedules if s['start'] and s['start'] <= today and (not s['end'] or s['end'] >= today)]
    if live:
        return max(live, key=lambda s: s['start'])['id']
    dated = [s for s in schedules if s['start']]
    if dated:
        return max(dated, key=lambda s: s['start'])['id']
    return schedules[0]['id'] if schedules else None


def build_building_detail(building_id: int, health_row: Optional[dict], today: Optional[date] = None,
                          system_type_id: Optional[int] = None, schedule_id: Optional[int] = None) -> Optional[dict]:
    """
    Dashboard công trình / Chi tiết hệ thống: mỗi hệ thống kèm hợp đồng, tình trạng (cùng luật với Tổng quan),
    các đợt của HĐ đang xem (trạng thái, ngày làm, người phụ trách, có biên bản chưa), thiết bị; cộng sự cố,
    biên bản, lịch sử gần đây để liên kết về trang gốc. `system_type_id` + `schedule_id`: xem một HĐ cụ thể.
    """
    from app.models import Building, BuildingSystemType, Equipment, Incident, MaintenanceReport, PersonnelTask

    today = today or date.today()
    b = Building.objects.select_related('parent', 'parent__parent').filter(pk=building_id).first()
    if not b or b.building_type != 'building':
        return None
    info = load_building_tree().get(b.id, {})
    batches = [x for x in load_batches() if x.get('building_id') == b.id and _int(x.get('so_thu_tu_dot')) > 0]
    rkeys = report_keys()
    building_debts = schedule_debts(batches, today)
    contracts = [c for c in load_contracts(today) if c['building_id'] == b.id]
    states = {s['system_type_id']: s for s in (health_row or {}).get('systems', [])}

    declared = dict(
        BuildingSystemType.objects.filter(building_id=b.id, is_active=True)
        .values_list('system_type_id', 'system_type__name')
    )
    names = dict(declared)
    for c in contracts:
        names.setdefault(c['system_type_id'], c['system_type_name'])
    eq = {
        r['system_type_id']: r
        for r in Equipment.objects.filter(building_id=b.id).values('system_type_id').annotate(
            rows=Count('id'), qty=Sum('quantity'),
            error=Count('id', filter=Q(status__in=('error', 'maintenance'))),
        )
    }
    for sid, row in eq.items():
        names.setdefault(sid, None)
    reports_by_system = defaultdict(int)
    for r in MaintenanceReport.objects.filter(
        plan_item__plan__schedule__building_id=b.id, uploaded_at__year=today.year
    ).values('plan_item__plan__schedule__system_type_id', 'system_type_ids'):
        for sid in {r['plan_item__plan__schedule__system_type_id'], *[_int(x, None) for x in r['system_type_ids'] or []]}:
            if sid:
                reports_by_system[sid] += 1

    from app.models import SystemType
    missing_names = [sid for sid, n in names.items() if not n]
    if missing_names:
        for sid, n in SystemType.objects.filter(id__in=missing_names).values_list('id', 'name'):
            names[sid] = n

    systems = []
    for sid, name in names.items():
        if system_type_id and sid != system_type_id:
            continue
        sys_contracts = sorted(
            [
                {
                    'id': c['schedule_id'], 'start': c['start'], 'end': c['end'], 'state': c['state'],
                    'cycle_months': c['cycle_months'],
                }
                for c in contracts if c['system_type_id'] == sid
            ],
            key=lambda c: c['start'] or date.min,
            reverse=True,
        )
        chosen_id = schedule_id if schedule_id and any(c['id'] == schedule_id for c in sys_contracts) else \
            _current_schedule_id(sys_contracts, today)
        chosen = next((c for c in sys_contracts if c['id'] == chosen_id), None)
        expired = bool(chosen and chosen['end'] and chosen['end'] < today)
        rounds = []
        prev_start = None
        cycle = (chosen or {}).get('cycle_months') or 3
        chosen_batches = sorted(
            (x for x in batches if x.get('schedule_id') == chosen_id),
            key=lambda x: _int(x.get('so_thu_tu_dot')),
        )
        owed = debt_dots(chosen_batches, chosen['end']) if expired else None
        staffed = _staffed_ids_for(chosen_batches)
        for x in chosen_batches:
            status = _round_status(x, today, expired, owed, staffed)
            start = _d(x.get('ngay_bat_dau'))
            # Ngày đến hạn = Ngày bắt đầu đợt trước + chu kỳ (đợt có việc bị kế hoạch dời theo ngày làm)
            due = prev_start + relativedelta(months=cycle) if prev_start else start
            if status == 'scheduled' and due and start and start > due and due < today:
                status = 'scheduled_late'
            if status == 'owed':
                due = debt_deadline(x, chosen['end'])
            prev_start = start
            makeup = bool(expired and owed and _int(x.get('so_thu_tu_dot')) in owed
                          and status in ('in_progress', 'scheduled'))
            rounds.append({
                'dot': _int(x.get('so_thu_tu_dot')),
                'start': _iso(_d(x.get('ngay_thuc_hien')) if makeup else start),
                'end': _iso(x.get('ngay_ket_thuc')),
                'due_date': _iso(due),
                'status': status,
                'owed': makeup or status == 'owed',
                'days': (due - today).days if due else None,
                'done_date': _iso(x.get('ngay_thuc_hien')) if status == 'done' else None,
                'leader': x.get('leader_name'),
                'task_id': x.get('personnel_task_id'),
                # Lưới đã có người (Lên lịch → Có người làm); chỉ có nghĩa với đợt đang có việc
                'has_staff': batch_has_staff(x, staffed)
                if status in ('scheduled', 'scheduled_late', 'in_progress') else None,
                'plan_item_id': x.get('id'),
                'has_report': batch_has_report(x, rkeys) if status == 'done' else None,
                'waiver': x.get('waived') or None,
            })
        e = eq.get(sid) or {}
        state = states.get(sid) or {}
        systems.append({
            'system_type_id': sid,
            'system_type_name': name or '',
            'declared': sid in declared,
            'contract': {
                'schedule_id': chosen['id'],
                'start': _iso(chosen['start']),
                'end': _iso(chosen['end']),
                'state': chosen['state'],
                'cycle_months': chosen['cycle_months'],
                'days_left': (chosen['end'] - today).days if chosen['end'] else None,
            } if chosen else None,
            'contracts': [
                {'schedule_id': c['id'], 'start': _iso(c['start']), 'end': _iso(c['end']), 'state': c['state']}
                for c in sys_contracts
            ],
            'state': state.get('state') if not schedule_id or chosen_id == state.get('schedule_id') else None,
            'status_row': state or None,
            'rounds': rounds,
            'done_rounds': sum(1 for r in rounds if r['status'] == 'done'),
            'total_rounds': len(rounds),
            'missing_reports': sum(1 for r in rounds if r['status'] == 'done' and r['has_report'] is False),
            'owed_rounds': sum(1 for r in rounds if r['owed']),
            # Mọi HĐ đã hết hạn của hệ thống còn nợ đợt (gồm HĐ cũ khi đang xem HĐ gia hạn)
            'debts': [
                {k: d[k] for k in (
                    'schedule_id', 'start_date_hd', 'end_date_hd', 'owed_dots', 'missed', 'due_date', 'days',
                    'dot', 'scheduled', 'dot_task_id', 'renewed',
                )}
                for d in building_debts if d['system_type_id'] == sid
            ],
            'equipment_qty': e.get('qty') or 0,
            'equipment_rows': e.get('rows') or 0,
            'equipment_attention': e.get('error') or 0,
            'reports_year': reports_by_system.get(sid, 0),
        })
    systems.sort(key=lambda s: (
        STATE_ORDER.get(s['state'] or 'none', 9), not s['contract'], s['system_type_name'],
    ))

    inc_qs = Incident.objects.filter(building_id=b.id)
    if system_type_id:
        inc_qs = inc_qs.filter(system_type_id=system_type_id)
    incidents = [
        {
            'id': r['id'], 'title': r['title'], 'status': r['status'], 'priority': r['priority'],
            'created_at': r['created_at'], 'system_type_name': r['system_type__name'],
            'leader_name': r['leader__full_name'], 'open': r['status'] not in CLOSED_INCIDENT,
        }
        for r in inc_qs.order_by('-created_at').values(
            'id', 'title', 'status', 'priority', 'created_at', 'system_type__name', 'leader__full_name',
        )[:8]
    ]
    rep_qs = MaintenanceReport.objects.filter(plan_item__plan__schedule__building_id=b.id)
    if system_type_id:
        rep_qs = rep_qs.filter(
            Q(plan_item__plan__schedule__system_type_id=system_type_id) | Q(system_type_ids__contains=[system_type_id])
        )
    reports = [
        {
            'id': r['id'], 'name': r['original_name'], 'uploaded_at': r['uploaded_at'],
            'dot': r['plan_item__so_thu_tu_dot'], 'system_type_name': r['plan_item__plan__schedule__system_type__name'],
        }
        for r in rep_qs.order_by('-uploaded_at').values(
            'id', 'original_name', 'uploaded_at', 'plan_item__so_thu_tu_dot',
            'plan_item__plan__schedule__system_type__name',
        )[:8]
    ]
    task_qs = PersonnelTask.objects.filter(building_id=b.id, work_type='maintenance', from_execution_plan=False)
    if system_type_id:
        task_qs = task_qs.filter(system_type_id=system_type_id)
    history = [
        {
            'id': t['id'], 'start': _iso(t['execution_date']), 'end': _iso(t['end_date']), 'status': t['status'],
            'dot': t['so_thu_tu_dot'], 'system_type_name': t['system_type__name'], 'leader_name': t['leader__full_name'],
        }
        for t in task_qs.order_by('-execution_date').values(
            'id', 'execution_date', 'end_date', 'status', 'so_thu_tu_dot', 'system_type__name', 'leader__full_name',
        )[:8]
    ]

    h = health_row or {}
    return {
        'building': {
            'id': b.id, 'name': b.name, 'code': b.code, 'address': b.address, 'status': b.status,
            'responsible_user': getattr(b, 'responsible_user', None),
            'zone_id': info.get('zone_id'), 'zone_name': info.get('zone_name'),
            'category_id': info.get('category_id'), 'category_name': info.get('category_name'),
        },
        'health': {k: h.get(k) for k in (
            'state', 'days', 'due_date', 'dot', 'scheduled', 'task_start', 'contract_state', 'contract_end',
            'contract_days_left', 'uncovered_systems', 'last_done_date', 'next_start', 'in_progress',
            'equipment_qty', 'equipment_rows', 'open_incidents', 'reports_year',
        )},
        'systems': systems,
        'incidents': incidents,
        'open_incidents': inc_qs.exclude(status__in=CLOSED_INCIDENT).count(),
        'reports': reports,
        'history': history,
        'due_days': DUE_DAYS,
        'today': today.isoformat(),
    }


def building_matches_health(row: dict, health: str) -> bool:
    """Bộ lọc nhanh trên trang Công trình — dùng chung FE (mirror) và test."""
    if health in ('overdue', 'due'):
        return row['state'] == health
    if health == 'in_progress':
        return bool(row.get('in_progress'))
    if health == 'expiring':
        return row['contract_state'] in ('expiring', 'expired')
    if health == 'no_contract':
        return row['contract_state'] == 'none'
    if health == 'uncovered':
        return bool(row['uncovered_systems']) and row['contracts'] > 0
    if health == 'incidents':
        return row['open_incidents'] > 0
    return True


# ---------------------------------------------------------------------------
# Tương thích `from_schedules/dashboard-summary` (Dashboard, Tổng quan Bảo trì & Sửa chữa)
# ---------------------------------------------------------------------------

def dashboard_summary_fields(batches: list, today: Optional[date] = None) -> dict:
    """
    Các trường tới hạn / quá hạn của dashboard-summary tính theo luật khung đợt (giữ tên trường cũ).
    Mỗi công trình một dòng; `dueDate` = Ngày kết thúc đợt.
    """
    today = today or date.today()
    states = schedule_states(batches, today)
    summary = compliance_summary(states)

    def items(state, days_key):
        grouped = {}
        for r in states:
            if r['state'] != state:
                continue
            g = grouped.get(r['building_id'])
            if g is None or (r['days'] or 0) < (g['row']['days'] or 0):
                systems = g['systems'] if g else []
                grouped[r['building_id']] = g = {'row': r, 'systems': systems}
            g['systems'].append(r['system_type_name'])
        out = []
        for g in grouped.values():
            r = g['row']
            systems = sorted({s for s in g['systems'] if s})
            out.append({
                'building_id': r['building_id'],
                'building_name': r['building_name'],
                'system_type_id': r['system_type_id'],
                'system_type_name': ' + '.join(systems),
                'system_type_names': systems,
                'dueDate': r['due_date'],
                'ngay_du_kien': r['dot_start'],
                days_key: abs(r['days'] or 0),
                'so_thu_tu_dot': r['dot'],
                'trang_thai': r['dot_status'] or 'planned',
            })
        out.sort(key=lambda x: (-x[days_key], x['building_name'] or '') if days_key == 'daysOverdue'
                 else (x[days_key], x['building_name'] or ''))
        return out

    due_items = items('due', 'daysUntil')
    overdue_items = items('overdue', 'daysOverdue')
    by_month = {}
    for row in overdue_items:
        d = _d(row['dueDate'])
        if not d:
            continue
        bucket = by_month.setdefault((d.year, d.month), {
            'year': d.year, 'month': d.month, 'planned': 0, 'in_progress': 0, 'total': 0,
        })
        bucket['in_progress' if row['trang_thai'] == 'in_progress' else 'planned'] += 1
        bucket['total'] += 1
    return {
        'due_count': summary['due_buildings'],
        'overdue_count': summary['overdue_buildings'],
        'due_items': due_items[:20],
        'overdue_items': overdue_items[:20],
        'overdue_by_month': [by_month[k] for k in sorted(by_month)],
        'in_progress_buildings': summary['in_progress_buildings'],
    }


# ---------------------------------------------------------------------------
# Trang Lịch sử: đúng hạn / trễ / sớm theo khung đợt của hợp đồng
# ---------------------------------------------------------------------------

class ContractIndex(dict):
    """
    (building_id, system_type_id) → [(start, end, cycle)] của mọi hợp đồng (kể cả đã hết),
    kèm `rounds`: (building_id, system_type_id) → {số đợt: [ngày làm, …]} để dời khung khi đợt trước trễ,
    và `makeup`: id việc làm bù đợt nợ → (start, end, cycle) của HĐ cũ mà việc đó làm bù
    (services/round_debts.py — việc làm sau ngày hết HĐ không tính theo ngày làm).
    """

    def __init__(self, *args, rounds=None, makeup=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.rounds = rounds or {}
        self.makeup = makeup or {}


def contract_index() -> ContractIndex:
    from app.models import MaintenanceSchedule, PersonnelTask
    from app.views import _resolve_contract_dates

    from app.services.round_debts import makeup_map

    index = defaultdict(list)
    by_schedule = {}
    for s in MaintenanceSchedule.objects.select_related('plan').defer('building__responsible_user'):
        try:
            plan = s.plan
        except Exception:
            plan = None
        start, end = _resolve_contract_dates(s, plan)
        if start and s.cycle_months and s.cycle_months > 0:
            index[(s.building_id, s.system_type_id)].append((start, end, s.cycle_months))
            by_schedule[s.id] = (_d(start), _d(end), s.cycle_months)
    links = makeup_map()
    makeup = {tid: by_schedule[sid] for tid, (sid, _dot) in links.items() if sid in by_schedule}
    for rows in index.values():
        rows.sort(key=lambda r: r[0])

    rounds = defaultdict(lambda: defaultdict(list))
    done_rows = (
        PersonnelTask.objects.filter(work_type='maintenance', from_execution_plan=False, so_thu_tu_dot__gt=0)
        .exclude(execution_date__isnull=True)
        .exclude(status__in=('cancelled', 'canceled'))
        .values_list('id', 'building_id', 'system_type_id', 'so_thu_tu_dot', 'execution_date')
    )
    for task_id, building_id, system_type_id, dot, exec_at in done_rows.iterator(chunk_size=1000):
        key = (building_id, system_type_id)
        d = _d(exec_at)
        # Việc làm bù không phải đợt của HĐ đang hiệu lực ngày làm → không dùng để dời khung đợt sau
        if key in index and d and task_id not in makeup:
            rounds[key][dot].append(d)
    return ContractIndex(index, rounds=rounds, makeup=makeup)


def task_contract(index: dict, task_id):
    """(start, end) của HĐ cũ mà việc làm bù thuộc về, hoặc None (việc thường: theo ngày làm)."""
    c = (getattr(index, 'makeup', None) or {}).get(task_id)
    return (c[0], c[1]) if c else None


def _first_round_date(dates, start, end, on_date) -> Optional[date]:
    """Ngày làm sớm nhất của một đợt trong kỳ HĐ [start, end] và không sau `on_date`."""
    picked = [d for d in dates or () if d >= start and (end is None or d <= end) and d <= on_date]
    return min(picked) if picked else None


def round_window(index: dict, building_id, system_type_id, dot, on_date, task_id=None) -> Optional[tuple]:
    """
    Khung của đợt theo hợp đồng chứa `on_date`. Chuẩn: [bắt đầu HĐ + (đợt-1)×chu kỳ, + đợt×chu kỳ − 1 ngày].
    Đợt trước làm SAU hạn khung của nó → khung các đợt sau tính lại từ ngày làm đợt trước
    (chốt 2026-11-20: phần trễ chỉ tính một lần ở đợt gây trễ, không dồn sang mọi đợt sau).
    Không dùng ngày đợt trên kế hoạch vì kế hoạch dời ngày đợt theo ngày làm thực tế (luôn khớp → không đo được trễ).
    Việc làm bù đợt nợ (`task_id` có trong `index.makeup`): khung theo HĐ cũ mà việc làm bù → luôn «Trễ».
    """
    dot = _int(dot)
    on_date = _d(on_date)
    key = (building_id, system_type_id)
    contracts = index.get(key) or []
    if dot <= 0 or not on_date or not contracts:
        return None
    chosen = (getattr(index, 'makeup', None) or {}).get(task_id) if task_id else None
    if chosen is None:
        chosen = next((c for c in contracts if c[0] <= on_date and (c[1] is None or on_date <= c[1])), None)
    if chosen is None:
        started = [c for c in contracts if c[0] <= on_date]
        chosen = started[-1] if started else contracts[0]
    start, end, cycle = chosen

    by_dot = (getattr(index, 'rounds', None) or {}).get(key) or {}
    anchor, anchor_dot = start, 1

    def window(k):
        w_start = anchor + relativedelta(months=cycle * (k - anchor_dot))
        w_end = anchor + relativedelta(months=cycle * (k - anchor_dot + 1)) - timedelta(days=1)
        return w_start, w_end

    for k in range(2, dot + 1):
        prev = _first_round_date(by_dot.get(k - 1), start, end, on_date)
        if prev and prev > window(k - 1)[1]:
            anchor, anchor_dot = prev, k

    w_start, w_end = window(dot)
    if end and w_end > end:
        w_end = end
    return w_start, w_end


def round_timing(window: Optional[tuple], on_date) -> tuple:
    """(trang_thai, số ngày) — late: ngày làm sau hạn đợt (+n), early: trước khung (−n), on_time: trong khung."""
    on_date = _d(on_date)
    if not window or not on_date:
        return None, 0
    w_start, w_end = window
    if on_date > w_end:
        return 'late', (on_date - w_end).days
    if on_date < w_start:
        return 'early', (on_date - w_start).days
    return 'on_time', 0


def build_history_stats(tasks) -> dict:
    """
    Thống kê trang Lịch sử từ queryset PersonnelTask bảo trì (đã lọc phạm vi / bộ lọc).
    Đúng hạn tính theo khung đợt chuẩn của hợp đồng (round_window).
    """
    from app.models import Building

    index = contract_index()
    zone_of = {}
    for b in Building.objects.filter(building_type='building').values('id', 'name', 'parent__name'):
        zone_of[b['id']] = (b['name'], b['parent__name'])
    totals = defaultdict(int)
    late_days = []
    by_building = {}
    by_leader = {}
    by_month = defaultdict(lambda: {'rounds': 0, 'late': 0, 'on_time': 0, 'early': 0})
    rows = tasks.values(
        'id', 'building_id', 'system_type_id', 'so_thu_tu_dot', 'execution_date', 'status',
        'leader_id', 'leader__full_name',
    )
    for t in rows.iterator(chunk_size=500):
        totals['total'] += 1
        status = str(t['status'] or '').lower()
        if status in ('completed', 'done'):
            totals['done'] += 1
        elif status == 'in_progress':
            totals['in_progress'] += 1
        exec_d = _d(t['execution_date'])
        timing, days = round_timing(
            round_window(index, t['building_id'], t['system_type_id'], t['so_thu_tu_dot'], exec_d, t['id']), exec_d
        )
        totals[timing or 'no_window'] += 1
        if timing == 'late':
            late_days.append(days)
        if exec_d:
            m = by_month[(exec_d.year, exec_d.month)]
            m['rounds'] += 1
            if timing:
                m[timing] += 1
        name, zone = zone_of.get(t['building_id'], ('', None))
        b = by_building.setdefault(t['building_id'], {
            'building_id': t['building_id'], 'building_name': name, 'zone_name': zone,
            'rounds': 0, 'late': 0, 'early': 0, 'last_date': None, 'systems': set(),
        })
        b['rounds'] += 1
        b['systems'].add(t['system_type_id'])
        if timing in ('late', 'early'):
            b[timing] += 1
        if exec_d and (b['last_date'] is None or exec_d > b['last_date']):
            b['last_date'] = exec_d
        if t['leader_id']:
            ld = by_leader.setdefault(t['leader_id'], {
                'leader_id': t['leader_id'], 'leader_name': t['leader__full_name'] or '',
                'rounds': 0, 'late': 0, 'buildings': set(),
            })
            ld['rounds'] += 1
            ld['buildings'].add(t['building_id'])
            if timing == 'late':
                ld['late'] += 1
    measured = totals['on_time'] + totals['late'] + totals['early']
    buildings = sorted(by_building.values(), key=lambda r: (-r['late'], -(r['rounds']), r['building_name'] or ''))
    for r in buildings:
        r['systems'] = len(r['systems'])
        r['last_date'] = _iso(r['last_date'])
    leaders = sorted(by_leader.values(), key=lambda r: -r['rounds'])
    for r in leaders:
        r['buildings'] = len(r['buildings'])
        r['late_rate'] = round(r['late'] * 100 / r['rounds']) if r['rounds'] else 0
    return {
        'total': totals['total'],
        'done': totals['done'],
        'in_progress': totals['in_progress'],
        'on_time': totals['on_time'],
        'late': totals['late'],
        'early': totals['early'],
        'no_window': totals['no_window'],
        'on_time_rate': round((totals['on_time'] + totals['early']) * 100 / measured) if measured else 0,
        'avg_late_days': round(sum(late_days) / len(late_days), 1) if late_days else 0,
        'max_late_days': max(late_days) if late_days else 0,
        'by_building': buildings[:200],
        'by_leader': leaders[:50],
        'by_month': [
            dict(v, year=k[0], month=k[1]) for k, v in sorted(by_month.items())
        ],
    }


# ---------------------------------------------------------------------------
# Trang Biên bản: đợt đã xong có / thiếu biên bản
# ---------------------------------------------------------------------------

def build_reports_coverage(year: int, month: Optional[int] = None, today: Optional[date] = None) -> dict:
    """
    Đợt đã xong (theo Ngày bắt đầu đợt trong kỳ) có / chưa có biên bản — cùng luật `batch_has_report`
    với thẻ "Đợt xong thiếu biên bản" của Tổng quan.
    """
    from app.models import MaintenanceReport

    today = today or date.today()
    tree = load_building_tree()
    keys = report_keys()
    done = 0
    with_report = 0
    missing = []
    for b in _active_batches(load_batches()):
        if _int(b.get('so_thu_tu_dot')) <= 0 or _status(b.get('trang_thai')) != 'done':
            continue
        if not _in_period(_d(b.get('ngay_bat_dau')), year, month):
            continue
        done += 1
        if batch_has_report(b, keys):
            with_report += 1
            continue
        info = tree.get(b.get('building_id')) or {}
        missing.append({
            'key': f"{b.get('schedule_id')}-{b.get('so_thu_tu_dot')}",
            'plan_item_id': b.get('id'),
            'building_id': b.get('building_id'),
            'building_name': b.get('building_name'),
            'zone_id': info.get('zone_id'),
            'zone_name': info.get('zone_name'),
            'category_id': info.get('category_id'),
            'category_name': info.get('category_name'),
            'system_type_id': b.get('system_type_id'),
            'system_type_name': b.get('system_type_name'),
            'dot': _int(b.get('so_thu_tu_dot')),
            'dot_start': _iso(b.get('ngay_bat_dau')),
            'dot_end': _iso(b.get('ngay_ket_thuc')),
            'done_date': _iso(b.get('ngay_thuc_hien')) or _iso(b.get('ngay_ket_thuc')),
            'leader_name': b.get('leader_name'),
            'days_since_done': (today - (_d(b.get('ngay_thuc_hien')) or _d(b.get('ngay_ket_thuc')) or today)).days,
        })
    missing.sort(key=lambda r: (-(r['days_since_done'] or 0), r['building_name'] or ''))
    qs = MaintenanceReport.objects.all()
    year_qs = qs.filter(uploaded_at__year=year)
    if month:
        year_qs = year_qs.filter(uploaded_at__month=month)
    return {
        'year': year,
        'month': month,
        'summary': {
            'done': done,
            'with_report': with_report,
            'missing': len(missing),
            'missing_buildings': len({r['building_id'] for r in missing}),
            'rate': round(with_report * 100 / done) if done else 0,
            'reports_total': qs.count(),
            'reports_period': year_qs.count(),
            'buildings_period': year_qs.values('plan_item__plan__schedule__building_id').distinct().count(),
        },
        'missing': missing,
    }


# ---------------------------------------------------------------------------
# Trang Kế hoạch: tab Tới hạn / Quá hạn
# ---------------------------------------------------------------------------

def build_round_states(today: Optional[date] = None) -> dict:
    """Các dòng công trình + hệ thống đang Quá hạn / Tới hạn / Đang làm, kèm danh mục / khu vực."""
    today = today or date.today()
    tree = load_building_tree()
    batches = load_batches()
    states = schedule_states(batches, today)
    debts = schedule_debts(batches, today)
    rows = []
    for r in states + debts:
        if r['state'] not in ('overdue', 'due', 'in_progress', 'owed'):
            continue
        info = tree.get(r['building_id']) or {}
        rows.append(dict(
            r,
            zone_id=info.get('zone_id') or r.get('zone_id'),
            zone_name=info.get('zone_name') or r.get('zone_name'),
            category_id=info.get('category_id'),
            category_name=info.get('category_name'),
            address=info.get('address'),
        ))
    rows.sort(key=lambda r: (STATE_ORDER.get(r['state'], -1), r['days'] if r['days'] is not None else 0))
    return {
        'today': today.isoformat(),
        'due_days': DUE_DAYS,
        'summary': {**compliance_summary(states), **debt_summary(debts)},
        'rows': rows,
    }


# ---------------------------------------------------------------------------
# Trang Thiết bị: độ phủ khai báo thiết bị theo công trình × hệ thống
# ---------------------------------------------------------------------------

EQUIPMENT_STATUSES = ('active', 'inactive', 'error', 'maintenance', 'warranty')


def build_equipment_coverage(today: Optional[date] = None) -> dict:
    """
    Ma trận công trình × hệ thống: số thiết bị (theo Số lượng), có HĐ bảo trì còn hiệu lực hay không.
    Ô "thiếu" = hệ thống đang có HĐ bảo trì nhưng chưa khai báo thiết bị nào — biên bản / kế hoạch
    sẽ không có danh mục thiết bị để kiểm tra.
    """
    from app.models import BuildingSystemType, Equipment, SystemType

    today = today or date.today()
    tree = load_building_tree()
    systems = list(SystemType.objects.order_by('name').values('id', 'name'))
    live_pairs = {
        (c['building_id'], c['system_type_id'])
        for c in load_contracts(today)
        if c['state'] in ('active', 'expiring')
    }
    declared_pairs = set(
        BuildingSystemType.objects.filter(is_active=True).values_list('building_id', 'system_type_id')
    )
    cells = defaultdict(dict)
    by_status = {s: 0 for s in EQUIPMENT_STATUSES}
    by_system = defaultdict(lambda: {'qty': 0, 'rows': 0, 'buildings': set()})
    for r in Equipment.objects.values('building_id', 'system_type_id', 'status').annotate(
        n=Count('id'), qty=Sum('quantity')
    ):
        info = tree.get(r['building_id'])
        if not info or info['status'] != 'active':
            continue
        qty = r['qty'] or 0
        cell = cells[r['building_id']].setdefault(r['system_type_id'], {'qty': 0, 'rows': 0, 'attention': 0})
        cell['qty'] += qty
        cell['rows'] += r['n']
        status = r['status'] if r['status'] in by_status else 'active'
        by_status[status] += qty
        if status in ('error', 'maintenance'):
            cell['attention'] += qty
        s = by_system[r['system_type_id']]
        s['qty'] += qty
        s['rows'] += r['n']
        s['buildings'].add(r['building_id'])

    rows = []
    missing_pairs = 0
    for bid, info in tree.items():
        if info['type'] != 'building' or info['status'] != 'active' or not info['zone_id']:
            continue
        row_cells = {}
        missing = []
        for st in systems:
            sid = st['id']
            cell = dict(cells.get(bid, {}).get(sid) or {'qty': 0, 'rows': 0, 'attention': 0})
            cell['contract'] = (bid, sid) in live_pairs
            cell['declared'] = (bid, sid) in declared_pairs
            if cell['contract'] and not cell['qty']:
                missing.append(st['name'])
            if cell['qty'] or cell['contract'] or cell['declared']:
                row_cells[sid] = cell
        if not row_cells:
            continue
        missing_pairs += len(missing)
        rows.append({
            'building_id': bid,
            'building_name': info['name'],
            'zone_id': info['zone_id'],
            'zone_name': info['zone_name'],
            'category_id': info['category_id'],
            'category_name': info['category_name'],
            'cells': row_cells,
            'total_qty': sum(c['qty'] for c in row_cells.values()),
            'attention_qty': sum(c['attention'] for c in row_cells.values()),
            'missing': missing,
        })
    rows.sort(key=lambda r: (-len(r['missing']), r['zone_name'] or '', r['building_name'] or ''))

    tracked = {bid for bid, _ in live_pairs}
    return {
        'systems': [
            dict(st, qty=by_system[st['id']]['qty'], rows=by_system[st['id']]['rows'],
                 buildings=len(by_system[st['id']]['buildings']),
                 contracts=sum(1 for _b, sid in live_pairs if sid == st['id']))
            for st in systems
        ],
        'rows': rows,
        'summary': {
            'qty': sum(by_status.values()),
            'rows': sum(s['rows'] for s in by_system.values()),
            'by_status': by_status,
            'buildings_with_equipment': sum(1 for r in rows if r['total_qty']),
            'buildings_tracked': len(tracked),
            'missing_pairs': missing_pairs,
            'missing_buildings': sum(1 for r in rows if r['missing']),
            'attention_qty': by_status['error'] + by_status['maintenance'],
        },
    }
