"""
Live Bot Search — query toàn bộ DB nhưng load nhẹ.

Không dump 5–10 năm: mỗi loại chỉ quét ứng viên có LIMIT,
lọc không dấu trong Python, trả tối đa vài kết quả / loại.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date, datetime, timedelta
from typing import Any, Optional

from django.db.models import Q
from django.utils import timezone

from app.models import (
    Building,
    ConstructionWork,
    Equipment,
    EquipmentAsset,
    Incident,
    LeaveRequest,
    MaintenanceReport,
    PersonnelTask,
    Project,
    Repair,
    User,
    WarrantyProject,
)
from app.services.construction_work_access import filter_construction_works_queryset_for_user
from app.services.project_access import filter_projects_queryset_for_user
from app.services.search_index_service import (
    TYPE_CONSTRUCTION,
    TYPE_EMPLOYEE,
    TYPE_EQUIPMENT,
    TYPE_INCIDENT,
    TYPE_INCIDENT_TASK,
    TYPE_LEAVE,
    TYPE_MAINT_BUILDING,
    TYPE_MAINT_HISTORY,
    TYPE_MAINT_REPORT,
    TYPE_MAINTENANCE,
    TYPE_MATERIAL,
    TYPE_PROJECT,
    TYPE_REPAIR,
    TYPE_SCHEDULE,
    TYPE_WARRANTY,
    _item,
    _keywords,
    _warranty_status,
)

# Ứng viên DB tối đa / loại trước khi lọc không dấu
CANDIDATE_CAP = 120
# Kết quả tối đa / loại sau lọc
RESULT_PER_TYPE = 8
# Tổng kết quả trả về
MAX_TOTAL = 30
MIN_QUERY_LEN = 2

# Từ loại nghiệp vụ — dùng xếp hạng, không dùng làm điều kiện DB chính
_TYPE_STOPWORDS = frozenset({
    'bao', 'tri', 'baotri', 'maintenance',
    'su', 'co', 'suco', 'incident',
    'sua', 'chua', 'suachua', 'repair',
    'du', 'an', 'duan', 'project',
    'nhan', 'vien', 'nhanvien',
    'vat', 'tu', 'vattu',
    'thiet', 'bi', 'thietbi',
    'cong', 'viec', 'lich', 'su', 'tac',
    'hang', 'muc', 'nho',
    'quan', 'ly', 'bien', 'ban',
})

# Biến thể tên hay gặp (coopmart ↔ Co.opmart)
_TOKEN_VARIANTS = {
    'coopmart': ['coopmart', 'co.opmart', 'co-opmart', 'co opmart'],
    'coop': ['coop', 'co.op', 'co-op'],
}


def _remove_diacritics(text: str) -> str:
    if not text:
        return ''
    # đ/Đ không phải tổ hợp NFD — map thủ công
    t = str(text).replace('đ', 'd').replace('Đ', 'D').replace('Ð', 'D')
    nk = unicodedata.normalize('NFD', t)
    return ''.join(c for c in nk if unicodedata.category(c) != 'Mn').lower()


def _normalize_for_match(text: str) -> str:
    """Không dấu, thường, bỏ dấu câu (. ' -) để Co.opmart ≈ coopmart."""
    t = _remove_diacritics(text)
    t = re.sub(r"[.'ʼ’`]", '', t)
    t = re.sub(r'[^\w\s]+', ' ', t, flags=re.UNICODE)
    return re.sub(r'\s+', ' ', t).strip()


def _matches(haystack: str, needle_norm: str) -> bool:
    return needle_norm in _normalize_for_match(haystack)


def _tokenize(q: str) -> list[str]:
    return [t for t in _normalize_for_match(q).split() if t]


def _parse_query(raw_q: str) -> dict[str, Any]:
    """
    Tách query thông minh:
    - đợt/dot + số → batch_num
    - số còn lại (thường cuối tên công trình) → place_num (Bình Tân 1 vs 2)
    - bỏ stopword loại nghiệp vụ khỏi content_tokens
    """
    tokens = _tokenize(raw_q)
    batch_num: Optional[str] = None
    used = set()

    for i, t in enumerate(tokens):
        if t in ('dot', 'dotth') and i + 1 < len(tokens) and tokens[i + 1].isdigit():
            batch_num = tokens[i + 1]
            used.add(i)
            used.add(i + 1)
            break
        # "dot2" dính liền
        m = re.fullmatch(r'dot(\d+)', t)
        if m:
            batch_num = m.group(1)
            used.add(i)
            break

    place_num: Optional[str] = None
    # Số còn lại — ưu tiên token số cuối (vd. "... binh tan 1")
    for i in range(len(tokens) - 1, -1, -1):
        if i in used:
            continue
        if tokens[i].isdigit():
            place_num = tokens[i]
            used.add(i)
            break

    content = [t for i, t in enumerate(tokens) if i not in used]
    content_sig = [t for t in content if t not in _TYPE_STOPWORDS and not t.isdigit()]
    # Token DB: ưu tiên nội dung có nghĩa; vẫn giữ số đợt/place để filter
    db_tokens = list(content_sig)
    if batch_num:
        db_tokens.append(batch_num)
    if place_num:
        db_tokens.append(place_num)
    if not db_tokens:
        db_tokens = [t for t in tokens if t not in _TYPE_STOPWORDS] or tokens[:6]

    return {
        'tokens': tokens,
        'needle': _normalize_for_match(raw_q),
        'batch_num': batch_num,
        'place_num': place_num,
        'content_tokens': content_sig,
        'db_tokens': db_tokens[:10],
        'rank_tokens': [t for t in tokens if t not in _TYPE_STOPWORDS] or tokens,
    }


def _db_token_variants(token: str) -> list[str]:
    """Sinh biến thể để icontains bắt Co.opmart khi user gõ coopmart."""
    t = (token or '').strip()
    if not t:
        return []
    out = [t]
    # Bản có dấu chấm xen giữa nếu token dài (coopmart → co.opmart đã map sẵn)
    for v in _TOKEN_VARIANTS.get(t, []):
        if v not in out:
            out.append(v)
    # Token đã normalize (không dấu chấm) — thử chèn lại dấu chấm phổ biến
    if t.startswith('co') and 'opmart' in t and 'co.opmart' not in out:
        out.append('co.opmart')
    return out


def _or_icontains(fields: list[str], tokens: list[str]) -> Q:
    q = Q()
    for tok in tokens:
        for variant in _db_token_variants(tok):
            if len(variant) < 1:
                continue
            part = Q()
            for f in fields:
                part |= Q(**{f'{f}__icontains': variant})
            q |= part
    return q


def _and_icontains(fields: list[str], tokens: list[str]) -> Q:
    """Mỗi token phải khớp ≥1 field (AND giữa các token) — dùng khi có tên công trình cụ thể."""
    if not tokens:
        return Q()
    q = Q()
    first = True
    for tok in tokens:
        part = Q()
        for variant in _db_token_variants(tok):
            if len(variant) < 1:
                continue
            for f in fields:
                part |= Q(**{f'{f}__icontains': variant})
        if not part:
            continue
        if first:
            q = part
            first = False
        else:
            q &= part
    return q


def _relevance(row: dict, parsed: dict[str, Any]) -> int:
    """Điểm xếp hạng — ưu tiên đợt đúng + công trình đúng + phủ token."""
    title = _normalize_for_match(row.get('title') or '')
    blob = _normalize_for_match(' '.join(filter(None, [
        row.get('title'), row.get('keywords'), row.get('status_label'), row.get('type'),
    ])))
    needle = parsed['needle']
    tokens = parsed['rank_tokens']
    content = parsed['content_tokens']
    batch_num = parsed.get('batch_num')
    place_num = parsed.get('place_num')

    score = 0
    if title == needle:
        score += 100
    elif title.startswith(needle):
        score += 85
    elif f' {title} '.find(f' {needle} ') >= 0:
        score += 75
    elif needle in title:
        score += 50

    # Đợt N khớp chính xác trong title ("dot 2 — ...")
    if batch_num:
        if re.search(rf'(?:^|\s)dot\s*{re.escape(batch_num)}(?:\s|$)', title):
            score += 55
        elif batch_num in title:
            score += 15
        else:
            score -= 25  # sai đợt → hạ mạnh

    # Công trình: cụm từ content phải có trong title/blob
    if content:
        hit = sum(1 for t in content if t in blob)
        ratio = hit / len(content)
        score += int(ratio * 50)
        if hit == len(content) and all(t in title for t in content):
            score += 30
        elif ratio < 0.6:
            score -= 20

    # Bình Tân 1 vs Bình Tân 2
    if place_num and content:
        place_phrase = ' '.join(content)
        exact_place = f'{place_phrase} {place_num}'
        if exact_place in title or exact_place in blob:
            score += 40
        elif place_num == '1':
            # "Bình Tân" (không có số) ≈ Bình Tân 1
            if place_phrase in title and not re.search(
                rf'{re.escape(place_phrase)}\s+[2-9]\d*', title,
            ):
                score += 35
            elif re.search(rf'{re.escape(place_phrase)}\s+[2-9]\d*', title):
                score -= 30
        else:
            if re.search(rf'{re.escape(place_phrase)}\s*{re.escape(place_num)}', title):
                score += 40
            else:
                score -= 20

    if len(tokens) > 1:
        if all(t in title for t in tokens):
            score += 25
        elif all(t in blob for t in tokens):
            score += 12
    elif tokens and tokens[0] in blob:
        score += 15

    typ = _normalize_for_match(row.get('type') or '')
    raw_tokens = parsed['tokens']
    # User gõ "bảo trì …" → ưu tiên đúng loại Bảo trì / Lịch sử bảo trì
    if 'bao' in raw_tokens and 'tri' in raw_tokens:
        if typ == _normalize_for_match(TYPE_MAINTENANCE):
            score += 45
        elif typ == _normalize_for_match(TYPE_MAINT_HISTORY):
            score += 28
        elif 'bao' in typ and 'tri' in typ:
            score += 12
    elif typ and any(t in typ for t in raw_tokens if t in _TYPE_STOPWORDS):
        score += 10
    elif typ and any(t in typ for t in tokens):
        score += 6

    return score


def _pick(rows: list[dict], parsed: dict[str, Any], limit: int = RESULT_PER_TYPE) -> list[dict]:
    content = parsed['content_tokens']
    rank_tokens = parsed['rank_tokens']
    scored = []
    for row in rows:
        blob = _normalize_for_match(' '.join(filter(None, [
            row.get('title'),
            row.get('keywords'),
            row.get('status_label'),
            row.get('type'),
        ])))
        # Query có tên công trình (≥2 token): bắt buộc AND đủ token nội dung
        if len(content) >= 2:
            if not all(t in blob for t in content):
                continue
        elif content:
            if content[0] not in blob:
                continue
        elif rank_tokens:
            hit = sum(1 for t in rank_tokens if t in blob)
            if hit < max(1, (len(rank_tokens) + 1) // 2):
                continue
        elif not _matches(blob, parsed['needle']):
            continue
        scored.append((_relevance(row, parsed), row))
    scored.sort(key=lambda x: (-x[0], x[1].get('title') or ''))
    return [r for _, r in scored[:limit]]


def live_search(user, raw_q: str, limit: int = MAX_TOTAL) -> dict[str, Any]:
    q = (raw_q or '').strip()
    if len(q) < MIN_QUERY_LEN:
        return {'query': q, 'results': [], 'mode': 'live'}

    parsed = _parse_query(q)
    needle = parsed['needle']
    tokens = parsed['db_tokens']
    if not tokens:
        tokens = [q[:32]]

    results: list[dict] = []

    def add(chunk: list[dict]):
        nonlocal results
        for row in chunk:
            if len(results) >= limit * 2:  # gom dư rồi rank lại
                return
            if any(r.get('id') == row.get('id') for r in results):
                continue
            results.append(row)

    # --- Dự án ---
    pq = _or_icontains(['name', 'code', 'description'], tokens)
    projects = filter_projects_queryset_for_user(Project.objects.filter(pq), user).order_by('-updated_at')[:CANDIDATE_CAP]
    add(_pick([
        _item('project', p.id, TYPE_PROJECT, p.name, p.status,
              start_date=p.start_date, end_date=p.planned_end_date,
              keywords=_keywords(p.code), updated_at=p.updated_at)
        for p in projects
    ], parsed))

    # --- Hạng mục nhỏ ---
    cq = _or_icontains(['name', 'building_name', 'system', 'description'], tokens)
    works = filter_construction_works_queryset_for_user(
        ConstructionWork.objects.filter(cq), user,
    ).order_by('-updated_at')[:CANDIDATE_CAP]
    add(_pick([
        _item('construction', w.id, TYPE_CONSTRUCTION, w.name, w.status,
              start_date=w.start_date, end_date=w.end_date,
              keywords=_keywords(w.building_name, w.system), updated_at=w.updated_at)
        for w in works
    ], parsed))

    # --- Công việc bảo trì + Lịch sử + Lịch công tác (PersonnelTask) ---
    tq = Q(work_type='maintenance')
    content_tokens = parsed.get('content_tokens') or []
    # Có tên công trình cụ thể → AND trên building (tránh trượt khỏi CANDIDATE_CAP)
    if len(content_tokens) >= 2:
        name_q = _and_icontains(['building__name'], content_tokens)
        # fallback nhẹ: token cũng có thể nằm ở mô tả/hệ thống
        name_q |= _and_icontains(
            ['description', 'building__name', 'system_type__name'],
            content_tokens,
        )
    else:
        name_q = _or_icontains(
            ['description', 'building__name', 'system_type__name', 'leader__full_name'],
            tokens,
        )
    batch_num = parsed.get('batch_num')
    task_qs = PersonnelTask.objects.filter(tq).filter(name_q)
    if batch_num and batch_num.isdigit():
        task_qs = task_qs.filter(so_thu_tu_dot=int(batch_num))
    tasks = (
        task_qs
        .select_related('building', 'system_type', 'leader')
        .order_by('-updated_at')[:CANDIDATE_CAP]
    )
    maint_rows = []
    hist_rows = []
    sched_rows = []
    for task in tasks:
        building = getattr(task.building, 'name', None)
        system = getattr(task.system_type, 'name', None) if task.system_type_id else None
        leader = getattr(task.leader, 'full_name', None) if task.leader_id else None
        parts = []
        if task.so_thu_tu_dot:
            parts.append(f'Đợt {task.so_thu_tu_dot}')
        if building:
            parts.append(building)
        if system:
            parts.append(system)
        title = ' — '.join(parts) if parts else (task.description or f'#{task.id}')
        base_kw = _keywords(building, system, leader, task.description)
        maint_rows.append(_item(
            'maintenance', task.id, TYPE_MAINTENANCE, title, task.status,
            start_date=task.execution_date, end_date=task.end_date or task.execution_date,
            keywords=base_kw, updated_at=task.updated_at, task_id=task.id,
        ))
        if not task.from_execution_plan:
            hist_rows.append(_item(
                'maint_history', task.id, TYPE_MAINT_HISTORY, title, task.status,
                start_date=task.execution_date, end_date=task.end_date or task.execution_date,
                keywords=base_kw, updated_at=task.updated_at, task_id=task.id,
            ))
            sched_title = f'{leader}: {title}' if leader else title
            sched_rows.append(_item(
                'schedule', task.id, TYPE_SCHEDULE, sched_title, task.status,
                start_date=task.execution_date, end_date=task.end_date or task.execution_date,
                keywords=base_kw, updated_at=task.updated_at, task_id=task.id, tab='maintenance',
            ))
    add(_pick(maint_rows, parsed))
    add(_pick(hist_rows, parsed))
    add(_pick(sched_rows, parsed))

    # --- Sự cố ---
    iq = _or_icontains(['title', 'description', 'building__name'], tokens)
    incidents = Incident.objects.filter(iq).select_related('building', 'system_type').order_by('-updated_at')[:CANDIDATE_CAP]
    add(_pick([
        _item('incident', i.id, TYPE_INCIDENT, i.title, i.status,
              start_date=i.reported_at, end_date=i.resolved_at or i.reported_at,
              keywords=_keywords(getattr(i.building, 'name', None), getattr(i.system_type, 'name', None)),
              updated_at=i.updated_at)
        for i in incidents
    ], parsed))

    # --- Incident tasks on schedule ---
    iname = _or_icontains(['description', 'building__name', 'leader__full_name'], tokens)
    for task in PersonnelTask.objects.filter(
        work_type='incident', from_execution_plan=False,
    ).filter(iname).select_related('building', 'leader').order_by('-updated_at')[:CANDIDATE_CAP]:
        building = getattr(task.building, 'name', None)
        leader = getattr(task.leader, 'full_name', None) if task.leader_id else None
        title = f"{leader + ': ' if leader else ''}Sự cố — {building or task.id}"
        add(_pick([_item(
            'schedule', task.id, TYPE_SCHEDULE, title, task.status,
            start_date=task.execution_date, end_date=task.end_date or task.execution_date,
            keywords=_keywords(leader, building, task.description),
            updated_at=task.updated_at, task_id=task.id, tab='incident',
        )], parsed, limit=2))

    # --- Sửa chữa ---
    rq = _or_icontains(['equipment_name', 'model', 'serial_number', 'building_name'], tokens)
    repairs = Repair.objects.filter(rq).order_by('-updated_at')[:CANDIDATE_CAP]
    add(_pick([
        _item('repair', r.id, TYPE_REPAIR,
              r.equipment_name or r.model or r.serial_number or f'#{r.id}', r.status,
              start_date=r.receive_date, end_date=r.expected_return_date or r.actual_return_date,
              keywords=_keywords(r.building_name, r.model, r.serial_number), updated_at=r.updated_at)
        for r in repairs
    ], parsed))

    # --- Nhân viên ---
    uq = _or_icontains(['full_name', 'username', 'employee_code', 'department', 'phone'], tokens)
    employees = User.objects.filter(uq).order_by('full_name')[:CANDIDATE_CAP]
    add(_pick([
        _item('employee', e.id, TYPE_EMPLOYEE, e.full_name or e.username,
              'terminated' if e.is_terminated else (e.status or 'active'),
              start_date=e.contract_start_date,
              end_date=e.termination_date if e.is_terminated else e.contract_end_date,
              keywords=_keywords(e.employee_code, e.username, e.department, e.phone),
              updated_at=e.updated_at)
        for e in employees
    ], parsed))

    # --- Nghỉ phép ---
    lq = _or_icontains(['reason', 'employee__full_name', 'employee__employee_code'], tokens)
    leaves = LeaveRequest.objects.filter(lq).select_related('employee').order_by('-updated_at')[:CANDIDATE_CAP]
    add(_pick([
        _item('leave', lr.id, TYPE_LEAVE,
              f"{getattr(lr.employee, 'full_name', '')} — {lr.get_leave_type_display()}",
              lr.status, start_date=lr.start_date, end_date=lr.end_date,
              keywords=_keywords(getattr(lr.employee, 'full_name', None), lr.reason),
              updated_at=lr.updated_at)
        for lr in leaves
    ], parsed))

    # --- Biên bản ---
    mq = _or_icontains(['original_name', 'plan_item__plan__schedule__building__name'], tokens)
    reports = MaintenanceReport.objects.filter(mq).select_related(
        'plan_item__plan__schedule__building',
    ).order_by('-uploaded_at')[:CANDIDATE_CAP]
    add(_pick([
        _item(
            'maint_report', rep.id, TYPE_MAINT_REPORT,
            (rep.original_name or f'#{rep.id}') + (
                f" — {rep.plan_item.plan.schedule.building.name}"
                if getattr(getattr(getattr(rep.plan_item, 'plan', None), 'schedule', None), 'building', None)
                else ''
            ),
            rep.file_type or 'pdf',
            start_date=rep.uploaded_at, end_date=rep.uploaded_at,
            keywords=_keywords(rep.original_name), updated_at=rep.uploaded_at,
        )
        for rep in reports
    ], parsed))

    # --- Công trình bảo trì ---
    bq = Q(building_type='building')
    name_b = _or_icontains(['name', 'code', 'address', 'region'], tokens)
    buildings = Building.objects.filter(bq).filter(name_b).select_related('parent', 'parent__parent').order_by('name')[:CANDIDATE_CAP]
    b_rows = []
    for b in buildings:
        zone = b.parent
        cat_id = zone_id = None
        if zone and zone.building_type == 'zone':
            zone_id = zone.id
            cat_id = getattr(zone.parent, 'id', None)
        elif zone and zone.building_type == 'category':
            cat_id = zone.id
        b_rows.append(_item(
            'maint_building', b.id, TYPE_MAINT_BUILDING, b.name, b.status or 'active',
            keywords=_keywords(b.code, b.address, b.region, b.responsible_user),
            updated_at=b.updated_at, category_id=cat_id, zone_id=zone_id,
        ))
    add(_pick(b_rows, parsed))

    # --- Thiết bị ---
    eq = _or_icontains(
        ['name', 'model', 'serial_number', 'building__name', 'system_type__name'], tokens,
    )
    equipment = Equipment.objects.filter(eq).select_related('building', 'system_type').order_by('-updated_at')[:CANDIDATE_CAP]
    add(_pick([
        _item(
            'equipment', e.id, TYPE_EQUIPMENT,
            e.name + (f" — {e.building.name}" if e.building_id else ''),
            e.status or 'active',
            keywords=_keywords(e.model, e.serial_number, getattr(e.building, 'name', None),
                               getattr(e.system_type, 'name', None)),
            updated_at=e.updated_at,
        )
        for e in equipment
    ], parsed))

    # --- Công trình bảo hành ---
    wq = _or_icontains(['name', 'code', 'address', 'content', 'system'], tokens)
    today = date.today()
    warranties = WarrantyProject.objects.filter(wq).order_by('-start_date')[:CANDIDATE_CAP]
    add(_pick([
        _item(
            'warranty', wp.id, TYPE_WARRANTY, wp.name or wp.code,
            _warranty_status(wp, today),
            start_date=wp.start_date, end_date=wp.end_date,
            keywords=_keywords(wp.code, wp.address, wp.system, wp.content),
            updated_at=wp.updated_at,
        )
        for wp in warranties
    ], parsed))

    # --- Công việc sự cố ---
    itq = Q(work_type='incident')
    iname2 = _or_icontains(
        ['description', 'building__name', 'leader__full_name', 'incident__title'], tokens,
    )
    for task in PersonnelTask.objects.filter(itq).filter(iname2).select_related(
        'building', 'leader', 'incident',
    ).order_by('-updated_at')[:CANDIDATE_CAP]:
        building = getattr(task.building, 'name', None)
        leader = getattr(task.leader, 'full_name', None) if task.leader_id else None
        inc_title = getattr(task.incident, 'title', None) if task.incident_id else None
        title = inc_title or task.description or f'Sự cố — {building or task.id}'
        if building and inc_title:
            title = f'{inc_title} — {building}'
        add(_pick([_item(
            'incident_task', task.id, TYPE_INCIDENT_TASK, title, task.status,
            start_date=task.execution_date, end_date=task.end_date or task.execution_date,
            keywords=_keywords(building, leader, task.description, inc_title),
            updated_at=task.updated_at, task_id=task.id,
        )], parsed, limit=3))

    # --- Vật tư ---
    aq = _or_icontains(
        ['name', 'asset_code', 'model', 'serial_number', 'category__name'], tokens,
    )
    assets = EquipmentAsset.objects.filter(aq).select_related(
        'category', 'current_building', 'current_holder',
    ).order_by('-updated_at')[:CANDIDATE_CAP]
    add(_pick([
        _item(
            'material', a.id, TYPE_MATERIAL,
            f'{a.asset_code} — {a.name}' if a.asset_code and a.name else (a.name or a.asset_code),
            a.lifecycle_status or a.status or 'active',
            start_date=a.purchase_date, end_date=a.warranty_expiry,
            keywords=_keywords(
                a.asset_code, a.model, a.serial_number,
                getattr(a.category, 'name', None),
                getattr(a.current_building, 'name', None) if a.current_building_id else None,
            ),
            updated_at=a.updated_at,
        )
        for a in assets
    ], parsed))

    ranked = sorted(
        results,
        key=lambda row: (-_relevance(row, parsed), row.get('title') or ''),
    )

    return {
        'query': q,
        'results': ranked[:limit],
        'mode': 'live',
        'server_time': timezone.now().isoformat(),
    }
