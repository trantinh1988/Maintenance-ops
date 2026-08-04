"""
Live Bot Search — chỉ 6 loại, theo mã / tên nhân viên / công trình.

1. Sự cố          → mã sự cố (Incident.title), VD MLP-26-013
2. Sửa chữa       → mã sửa chữa (dòng đầu description), VD SC26-T7-82
3. Dự án          → Project.code
4. Hạng mục nhỏ   → ConstructionWork.name (mã) + building_name (tên công trình)
5. Lịch công tác  → tên nhân viên → bảo trì + sự cố + thi công + sửa chữa + dự án
6. Lịch sử BT     → tên siêu thị (+ đợt nếu có)
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date
from typing import Any, Optional

from django.db.models import Q
from django.utils import timezone

from app.models import ConstructionWork, Incident, PersonnelTask, Project, ProjectTaskDailyStaffing, Repair, User
from app.services.construction_work_access import filter_construction_works_queryset_for_user
from app.services.project_access import filter_projects_queryset_for_user
from app.services.search_index_service import (
    TYPE_CONSTRUCTION,
    TYPE_INCIDENT,
    TYPE_MAINT_HISTORY,
    TYPE_PROJECT,
    TYPE_REPAIR,
    TYPE_SCHEDULE,
    _item,
    _keywords,
)

MAX_TOTAL = 40
MIN_QUERY_LEN = 2
SCHEDULE_LIMIT = 15
SCHEDULE_PER_SOURCE = 6
HISTORY_LIMIT = 40
CODE_LIMIT = 30

# Không đưa vào kết quả tìm Lịch công tác
_SCHEDULE_EXCLUDE_STATUSES = frozenset({'pending'})  # Chưa bắt đầu

_PLACE_BRANDS = frozenset({
    'coopmart', 'coop', 'opmart', 'melinh', 'point', 'tops', 'market',
    'sieu', 'thi', 'benh', 'vien', 'bv', 'cm', 'cop', 'kho', 'mart',
    'go', 'aeon', 'bigc', 'winmart', 'bach', 'hoa', 'xanh',
})


def _remove_diacritics(text: str) -> str:
    if not text:
        return ''
    t = str(text).replace('đ', 'd').replace('Đ', 'D').replace('Ð', 'D')
    nk = unicodedata.normalize('NFD', t)
    return ''.join(c for c in nk if unicodedata.category(c) != 'Mn').lower()


def _normalize(text: str) -> str:
    t = _remove_diacritics(text)
    t = re.sub(r"[.'ʼ’`]", '', t)
    t = re.sub(r'[^\w\s/\-]+', ' ', t, flags=re.UNICODE)
    return re.sub(r'\s+', ' ', t).strip()


def _tokenize(q: str) -> list[str]:
    return [t for t in _normalize(q).split() if t]


def _repair_code(description: Optional[str]) -> str:
    """Mã sửa chữa = dòng đầu description (VD SC26-T7-82)."""
    if not description:
        return ''
    first = str(description).strip().split('\n')[0].strip()
    if not first:
        return ''
    # Ưu tiên token dạng mã
    m = re.match(r'^([A-Za-z][A-Za-z0-9_.\-/]{2,})', first)
    if m:
        return m.group(1)
    return first[:48]


def _parse_batch(tokens: list[str]) -> tuple[Optional[str], list[str]]:
    """Tách đợt N khỏi token nội dung."""
    used = set()
    batch = None
    for i, t in enumerate(tokens):
        if t in ('dot', 'dotth') and i + 1 < len(tokens) and tokens[i + 1].isdigit():
            batch = tokens[i + 1]
            used.update({i, i + 1})
            break
        m = re.fullmatch(r'dot(\d+)', t)
        if m:
            batch = m.group(1)
            used.add(i)
            break
    content = [t for i, t in enumerate(tokens) if i not in used]
    return batch, content


def _looks_like_code(q: str) -> bool:
    n = _normalize(q)
    if not n:
        return False
    compact = n.replace(' ', '')
    # MLP-26-013 | DH26/0946 | SC26-T7-82 | mlp-26
    if re.search(r'[a-z]+[-_/]\d|\d[-_/][a-z0-9]|[a-z]{2,}\d{2}[-_/]?\d*', compact):
        return True
    # Mã liền không khoảng trắng nhưng phải có chữ + số
    if ' ' not in n and re.search(r'[a-z]', compact) and re.search(r'\d', compact):
        if re.fullmatch(r'[a-z0-9][a-z0-9_./\-]{2,}', compact):
            return True
    return False


def _looks_like_person_name(q: str) -> bool:
    tokens = _tokenize(q)
    if not tokens:
        return False
    if any(t.isdigit() for t in tokens):
        return False
    if any(t in ('dot', 'dotth') for t in tokens):
        return False
    # Chỉ loại "bảo trì" (cả bao + tri) — không loại tên riêng "Bảo" / "Trí"
    if 'bao' in tokens and 'tri' in tokens:
        return False
    if _looks_like_code(q):
        return False
    if any(t in _PLACE_BRANDS or t.startswith('coop') for t in tokens):
        return False
    alpha = [t for t in tokens if re.search(r'[a-z]', t) and len(t) >= 2]
    if not alpha:
        return False
    # 1 token (vd. "Khánh"): chỉ khi khớp nhân viên; ≥2 token: họ tên
    if len(alpha) == 1 and len(alpha[0]) < 3:
        return False
    uq = Q()
    for t in alpha:
        uq &= Q(full_name__icontains=t) | Q(username__icontains=t)
    if User.objects.filter(uq).exists():
        return True
    # Query gốc có dấu (vd. "Chí") — token không dấu có thể miss trên DB
    raw = (q or '').strip()
    if raw and User.objects.filter(
        Q(full_name__icontains=raw) | Q(username__icontains=raw),
    ).exists():
        return True
    return False


def _code_variants(raw: str) -> list[str]:
    """Biến thể mã để icontains (có/không dấu, / vs -)."""
    q = (raw or '').strip()
    if not q:
        return []
    out = []
    seeds = {q, q.upper(), q.lower(), _normalize(q), _normalize(q).upper()}
    for v in seeds:
        if not v:
            continue
        for alt in {
            v,
            v.replace('-', '/'),
            v.replace('/', '-'),
            v.replace(' ', ''),
            v.replace('-', '/').replace(' ', ''),
            v.replace('/', '-').replace(' ', ''),
        }:
            if alt and alt not in out:
                out.append(alt)
    return out[:12]


def live_search(user, raw_q: str, limit: int = MAX_TOTAL) -> dict[str, Any]:
    q = (raw_q or '').strip()
    if len(q) < MIN_QUERY_LEN:
        return {'query': q, 'results': [], 'mode': 'live'}

    tokens = _tokenize(q)
    needle = _normalize(q)
    batch_num, place_tokens = _parse_batch(tokens)
    results: list[dict] = []

    def add(rows: list[dict]):
        for row in rows:
            if len(results) >= limit:
                return
            if any(r.get('id') == row.get('id') for r in results):
                continue
            results.append(row)

    # --- Nhánh 1: tên nhân viên → chỉ Lịch công tác (đủ loại, gần hôm nay) ---
    if _looks_like_person_name(q):
        # Không qua add() — tránh cắt sớm trước khi đủ loại (Sửa chữa bị miss)
        schedule_rows = _search_schedule_by_employee(q, tokens, needle)
        return _payload(q, _diversify_schedule_rows(schedule_rows, min(limit, SCHEDULE_LIMIT)))

    # --- Nhánh 2: mã (sự cố / sửa chữa / dự án / hạng mục) ---
    if _looks_like_code(q) or _has_code_chars(q):
        add(_search_incidents_by_code(q, needle))
        add(_search_repairs_by_code(q, needle))
        add(_search_projects_by_code(user, q, needle))
        add(_search_construction_by_code(user, q, needle))
        exact_only = [r for r in results if _is_exact_code_row(r, needle, q)]
        if exact_only:
            return _payload(q, _sort_by_date_desc(exact_only)[:limit])
        if results:
            return _payload(q, _sort_by_date_desc(results)[:limit])

    # --- Nhánh 3: lịch sử bảo trì theo siêu thị (+ đợt) ---
    if place_tokens or batch_num:
        add(_search_maint_history(place_tokens or tokens, batch_num, needle))
        # Siêu thị / đợt → chỉ lịch sử, không lẫn sự cố/mã
        if results and not _looks_like_code(q):
            return _payload(q, _sort_by_date_desc(results)[:limit])

    # Bổ sung mã nếu chưa có kết quả
    if not results or _looks_like_code(q):
        add(_search_incidents_by_code(q, needle))
        add(_search_repairs_by_code(q, needle))
        add(_search_projects_by_code(user, q, needle))
        add(_search_construction_by_code(user, q, needle))

    if len(results) < 3 and not batch_num:
        add(_search_schedule_by_employee(q, tokens, needle))

    return _payload(q, _sort_by_date_desc(results)[:limit])


def _payload(q: str, results: list[dict]) -> dict[str, Any]:
    return {
        'query': q,
        'results': results,
        'mode': 'live',
        'server_time': timezone.now().isoformat(),
    }


def _has_code_chars(q: str) -> bool:
    return bool(re.search(r'[-_/]', q)) or bool(re.search(r'[A-Za-z]+\d|\d+[A-Za-z]', q))


def _norm_code(text: str) -> str:
    return _normalize(text).replace(' ', '').replace('-', '/')


def _codes_equal(a: str, b: str) -> bool:
    ca, cb = _norm_code(a), _norm_code(b)
    return bool(ca and cb and ca == cb)


def _code_prefix_of(code: str, query: str) -> bool:
    """query là prefix của code (sau khi thống nhất -/)."""
    c, q = _norm_code(code), _norm_code(query)
    return bool(c and q and (c.startswith(q) or q in c))


def _is_exact_code_row(row: dict, needle: str, raw: str) -> bool:
    q = raw or needle
    if not q:
        return False
    if _codes_equal(row.get('search') or '', q):
        return True
    title = row.get('title') or ''
    head = title.split('—')[0].strip() if '—' in title else title.strip()
    return _codes_equal(head, q) or _codes_equal(title, q)


def _personnel_task_ids_by_incident(incident_ids: list[int]) -> dict[int, int]:
    """incident_id → PersonnelTask.id mới nhất (công việc sự cố)."""
    if not incident_ids:
        return {}
    mapping: dict[int, int] = {}
    qs = (
        PersonnelTask.objects.filter(
            incident_id__in=incident_ids,
            work_type='incident',
        )
        .order_by('incident_id', '-updated_at', '-id')
        .values_list('incident_id', 'id')
    )
    for inc_id, task_id in qs:
        if inc_id not in mapping:
            mapping[inc_id] = task_id
    return mapping


def _search_incidents_by_code(raw: str, needle: str) -> list[dict]:
    variants = _code_variants(raw)
    cq = Q()
    for v in variants:
        cq |= Q(title__icontains=v)
    # Prefix không dấu: lấy ứng viên rồi lọc Python
    qs = (
        Incident.objects.filter(cq)
        .select_related('building', 'system_type')
        .order_by('-updated_at')[:120]
    )
    rows = []
    exact = []
    prefix = []
    building_ids = set()

    for inc in qs:
        code = (inc.title or '').strip()
        building = getattr(inc.building, 'name', None)
        system = getattr(inc.system_type, 'name', None)
        row = _item(
            'incident', inc.id, TYPE_INCIDENT, code, inc.status,
            start_date=inc.reported_at,
            end_date=inc.resolved_at or inc.reported_at,
            keywords=_keywords(building, system, code),
            updated_at=inc.updated_at,
            search=code,
        )
        if _codes_equal(inc.title or '', raw) or _codes_equal(inc.title or '', needle):
            exact.append(row)
        elif _code_prefix_of(inc.title or '', raw) or _code_prefix_of(inc.title or '', needle):
            prefix.append(row)
            if inc.building_id:
                building_ids.add(inc.building_id)
        else:
            continue

    # Đúng mã → chỉ trả đúng 1 (hoặc vài exact)
    if exact:
        task_map = _personnel_task_ids_by_incident([r['entity_id'] for r in exact])
        for r in exact:
            tid = task_map.get(r['entity_id'])
            if tid:
                r['task_id'] = tid
        return exact[:CODE_LIMIT]

    # Prefix (MLP-26) → mọi mã cùng prefix; nếu ít thì bổ sung cùng công trình
    out = list(prefix)
    if building_ids and len(out) < CODE_LIMIT:
        extra = (
            Incident.objects.filter(building_id__in=building_ids)
            .exclude(id__in=[r['entity_id'] for r in out])
            .select_related('building', 'system_type')
            .order_by('-updated_at')[:CODE_LIMIT]
        )
        # Chỉ thêm nếu title cùng prefix viết tắt (phần trước năm) hoặc cùng needle
        prefix_key = needle.rstrip('-/')
        for inc in extra:
            title_n = _normalize(inc.title or '')
            if not (title_n.startswith(prefix_key) or prefix_key in title_n):
                # Cùng công trình khi user gõ prefix mã ngắn (MLP-26)
                if len(prefix_key) >= 3 and title_n.split('-')[0] == prefix_key.split('-')[0]:
                    pass
                else:
                    continue
            code = (inc.title or '').strip()
            out.append(_item(
                'incident', inc.id, TYPE_INCIDENT, code, inc.status,
                start_date=inc.reported_at,
                end_date=inc.resolved_at or inc.reported_at,
                keywords=_keywords(getattr(inc.building, 'name', None), code),
                updated_at=inc.updated_at,
                search=code,
            ))
            if len(out) >= CODE_LIMIT:
                break

    # Sắp: khớp prefix dài hơn trước
    out.sort(key=lambda r: (
        0 if _normalize(r['title']).startswith(needle) else 1,
        r['title'] or '',
    ))
    out = out[:CODE_LIMIT]
    task_map = _personnel_task_ids_by_incident([r['entity_id'] for r in out])
    for r in out:
        tid = task_map.get(r['entity_id'])
        if tid:
            r['task_id'] = tid
    return out


def _search_repairs_by_code(raw: str, needle: str) -> list[dict]:
    variants = _code_variants(raw)
    cq = Q()
    for v in variants:
        cq |= Q(description__icontains=v)
    qs = Repair.objects.filter(cq).order_by('-updated_at')[:150]
    exact, prefix = [], []
    for r in qs:
        code = _repair_code(r.description)
        code_n = _normalize(code)
        desc_n = _normalize(r.description or '')
        if not code_n and needle not in desc_n:
            continue
        title = code or (r.equipment_name or f'Sửa chữa #{r.id}')
        row = _item(
            'repair', r.id, TYPE_REPAIR, title, r.status,
            start_date=r.receive_date,
            end_date=r.expected_return_date or r.actual_return_date,
            keywords=_keywords(r.building_name, r.equipment_name, code),
            updated_at=r.updated_at,
            search=code or title,
        )
        if _codes_equal(code, raw) or _codes_equal(code, needle):
            exact.append(row)
        elif (
            _code_prefix_of(code, raw)
            or _code_prefix_of(code, needle)
            or _norm_code(needle) in _norm_code(r.description or '')
        ):
            prefix.append(row)

    if exact:
        return exact[:CODE_LIMIT]
    prefix.sort(key=lambda r: (0 if _normalize(r['title']).startswith(needle) else 1, r['title'] or ''))
    return prefix[:CODE_LIMIT]


def _search_projects_by_code(user, raw: str, needle: str) -> list[dict]:
    variants = _code_variants(raw)
    cq = Q()
    for v in variants:
        cq |= Q(code__icontains=v)
    qs = filter_projects_queryset_for_user(
        Project.objects.filter(cq), user,
    ).order_by('-updated_at')[:80]
    exact, prefix = [], []
    for p in qs:
        row = _item(
            'project', p.id, TYPE_PROJECT,
            f'{p.code} — {p.name}' if p.code and p.name else (p.code or p.name),
            p.status,
            start_date=p.start_date, end_date=p.planned_end_date,
            keywords=_keywords(p.code, p.name),
            updated_at=p.updated_at,
            search=p.code or '',
            progress=getattr(p, 'overall_progress', None),
        )
        if _codes_equal(p.code or '', raw) or _codes_equal(p.code or '', needle):
            exact.append(row)
        elif _code_prefix_of(p.code or '', raw) or _code_prefix_of(p.code or '', needle):
            prefix.append(row)
    if exact:
        return exact[:CODE_LIMIT]
    return prefix[:CODE_LIMIT]


def _construction_title(name: Optional[str], building_name: Optional[str]) -> str:
    """Hiển thị giống Dự án: Mã — Tên công trình."""
    code = (name or '').strip()
    place = (building_name or '').strip()
    if code and place:
        return f'{code} — {place}'
    return code or place or ''


def _search_construction_by_code(user, raw: str, needle: str) -> list[dict]:
    variants = _code_variants(raw)
    cq = Q()
    for v in variants:
        cq |= Q(name__icontains=v)
    qs = filter_construction_works_queryset_for_user(
        ConstructionWork.objects.filter(cq), user,
    ).order_by('-updated_at')[:80]
    exact, prefix = [], []
    for w in qs:
        name_n = _normalize(w.name or '')
        row = _item(
            'construction', w.id, TYPE_CONSTRUCTION,
            _construction_title(w.name, w.building_name),
            w.status,
            start_date=w.start_date, end_date=w.end_date,
            keywords=_keywords(w.building_name, w.system, w.name),
            updated_at=w.updated_at,
            search=w.name or '',
        )
        if _codes_equal(w.name or '', raw) or _codes_equal(w.name or '', needle):
            exact.append(row)
        elif _code_prefix_of(w.name or '', raw) or _code_prefix_of(w.name or '', needle):
            prefix.append(row)
    if exact:
        return exact[:CODE_LIMIT]
    return prefix[:CODE_LIMIT]


def _person_name_matches(full_name: Optional[str], tokens: list[str]) -> bool:
    """Tất cả token phải nằm trong ĐÚNG một họ tên (không ghép nhiều người)."""
    significant = [t for t in tokens if len(t) >= 2]
    if not significant:
        return False
    name_n = _normalize(full_name or '')
    if not name_n:
        return False
    return all(t in name_n for t in significant)


def _find_matching_employee_ids(tokens: list[str], raw: str = '') -> list[int]:
    significant = [t for t in tokens if len(t) >= 2]
    ids: list[int] = []
    seen: set[int] = set()

    def add_user(u):
        if u.id in seen:
            return
        if (
            not significant
            or _person_name_matches(u.full_name, significant)
            or _person_name_matches(u.username, significant)
            or (raw and (
                raw.lower() in (u.full_name or '').lower()
                or raw.lower() in (u.username or '').lower()
            ))
        ):
            seen.add(u.id)
            ids.append(u.id)

    if significant:
        uq = Q()
        for t in significant:
            uq &= Q(full_name__icontains=t) | Q(username__icontains=t)
        for u in User.objects.filter(uq).only('id', 'full_name', 'username')[:30]:
            add_user(u)
    # Fallback query gốc có dấu (vd. "Chí")
    raw = (raw or '').strip()
    if raw and len(ids) < 5:
        for u in User.objects.filter(
            Q(full_name__icontains=raw) | Q(username__icontains=raw),
        ).only('id', 'full_name', 'username')[:20]:
            add_user(u)
    return ids


def _row_date_key(row: dict) -> str:
    """Ngày để sắp xếp (ISO) — mới nhất trước."""
    return (
        row.get('start_date')
        or row.get('end_date')
        or (str(row.get('updated_at') or '')[:10])
        or ''
    )


def _sort_by_date_desc(rows: list[dict]) -> list[dict]:
    return sorted(rows, key=lambda r: _row_date_key(r) or '', reverse=True)


def _emp_display_name(emp_ids: list[int]) -> str:
    u = User.objects.filter(id__in=emp_ids).only('full_name', 'username').first()
    if not u:
        return ''
    return (u.full_name or u.username or '').strip()


def _uid_in_json_list(raw_ids, emp_id_set: set) -> bool:
    if not raw_ids:
        return False
    for x in raw_ids:
        try:
            if isinstance(x, dict):
                x = x.get('id')
            if int(x) in emp_id_set:
                return True
        except (TypeError, ValueError):
            continue
    return False


def _iter_json_user_ids(raw_ids):
    """Yield int user ids from JSON list (int hoặc {id: ...})."""
    if not raw_ids:
        return
    for x in raw_ids:
        try:
            if isinstance(x, dict):
                x = x.get('id')
            yield int(x)
        except (TypeError, ValueError):
            continue


def _parse_iso_day(value: str):
    try:
        parts = (value or '')[:10].split('-')
        if len(parts) != 3:
            return None
        return date(int(parts[0]), int(parts[1]), int(parts[2]))
    except (TypeError, ValueError):
        return None


def _schedule_display_date(row: dict) -> str:
    """Ngày dùng để sắp xếp — trùng với ngày hiển thị trên FAB (start → end → updated)."""
    return (
        (row.get('start_date') or '')[:10]
        or (row.get('end_date') or '')[:10]
        or (str(row.get('updated_at') or '')[:10])
        or ''
    )


def _sort_schedule_near_today(rows: list[dict]) -> list[dict]:
    """Lịch NV: sắp xếp theo đúng ngày hiển thị, mới → cũ (giảm dần)."""
    def sort_key(row: dict):
        dd = _parse_iso_day(_schedule_display_date(row))
        return (
            0 if dd else 1,
            -dd.toordinal() if dd else 0,
            row.get('title') or '',
        )

    return sorted(rows, key=sort_key)


_SCHEDULE_TAB_ORDER = (
    'maintenance', 'incident', 'repair', 'construction', 'project',
)
_SCHEDULE_MIN_PER_TAB = 2


def _diversify_schedule_rows(rows: list[dict], limit: int) -> list[dict]:
    """Giữ đủ loại (Bảo trì / Sự cố / Sửa chữa / …) khi cắt limit."""
    if limit <= 0:
        return []
    ordered = _sort_schedule_near_today(rows)
    if len(ordered) <= limit:
        return ordered
    by_tab: dict[str, list] = {}
    for row in ordered:
        tab = row.get('tab') or 'other'
        by_tab.setdefault(tab, []).append(row)
    out: list[dict] = []
    seen: set = set()

    def take(row: dict) -> bool:
        rid = row.get('id')
        if not rid or rid in seen or len(out) >= limit:
            return False
        out.append(row)
        seen.add(rid)
        return True

    # Vòng 1: tối thiểu N dòng / loại ưu tiên (tránh một loại nuốt hết slot)
    for tab in _SCHEDULE_TAB_ORDER:
        items = by_tab.get(tab) or []
        taken = 0
        for row in items:
            if taken >= _SCHEDULE_MIN_PER_TAB or len(out) >= limit:
                break
            if take(row):
                taken += 1
    for tab, items in by_tab.items():
        if tab in _SCHEDULE_TAB_ORDER:
            continue
        if items:
            take(items[0])
    # Vòng 2: đổ theo độ gần hôm nay
    for row in ordered:
        if len(out) >= limit:
            break
        take(row)
    return _sort_schedule_near_today(out)


def _search_schedule_by_employee(raw: str, tokens: list[str], needle: str) -> list[dict]:
    """
    Lịch công tác theo tên NV — đủ loại:
    Bảo trì, Sự cố, Thi công, Sửa chữa (at_site), Dự án.
    Dự án: 1 kết quả / dự án (không bung từng ngày staffing).
    """
    emp_ids = _find_matching_employee_ids(tokens, raw=raw)
    if not emp_ids and raw:
        significant = [t for t in tokens if len(t) >= 2]
        for u in User.objects.filter(
            Q(full_name__icontains=raw) | Q(username__icontains=raw),
        ).only('id', 'full_name', 'username')[:20]:
            if (
                not significant
                or _person_name_matches(u.full_name, significant)
                or _person_name_matches(u.username, significant)
                or raw.lower() in (u.full_name or '').lower()
            ):
                emp_ids.append(u.id)
    if not emp_ids:
        return []

    emp_id_set = set(emp_ids)
    today = timezone.localdate()
    rows: list[dict] = []

    # Một dòng / NV trong title — dùng đúng NV khớp (không gộp emp_ids[0] cho mọi dòng)
    users_by_id = {
        u.id: u
        for u in User.objects.filter(id__in=emp_ids).only('id', 'full_name', 'username')
    }

    name_tokens = [t for t in tokens if len(t) >= 2]

    def emp_name_for(uid: int) -> str:
        u = users_by_id.get(uid)
        if not u:
            return _emp_display_name([uid])
        return (u.full_name or u.username or '').strip() or f'#{uid}'

    def pick_uid(*candidates) -> int:
        """Ưu tiên NV khớp query nhất (tránh title dùng tên leader khác → FE lọc mất)."""
        best_uid = None
        best_score = -1
        for c in candidates:
            if not c or c not in emp_id_set:
                continue
            name_n = _normalize(emp_name_for(c))
            score = sum(1 for t in name_tokens if t in name_n)
            if score > best_score:
                best_score = score
                best_uid = c
        return best_uid if best_uid is not None else emp_ids[0]

    # --- 1) PersonnelTask: chỉ bảo trì (sự cố lấy từ phiếu Incident) ---
    try:
        base_qs = (
            PersonnelTask.objects.filter(
                from_execution_plan=False,
                work_type='maintenance',
            )
            .exclude(status__in=_SCHEDULE_EXCLUDE_STATUSES)
            .filter(Q(leader_id__in=emp_ids) | Q(assignments__user_id__in=emp_ids))
            .distinct()
            .select_related('building', 'system_type', 'leader')
            .prefetch_related('assignments')
        )
        # So sánh theo __date — tránh lệch timezone (naive date vs aware datetime)
        upcoming = list(
            base_qs.filter(
                Q(end_date__date__gte=today)
                | Q(end_date__isnull=True, execution_date__date__gte=today)
                | Q(execution_date__date__lte=today, end_date__date__gte=today)
            ).order_by('execution_date', '-updated_at')[:SCHEDULE_PER_SOURCE]
        )
        if len(upcoming) < SCHEDULE_PER_SOURCE:
            seen_ids = {t.id for t in upcoming}
            past = list(
                base_qs.exclude(id__in=seen_ids)
                .order_by('-execution_date', '-updated_at')[
                    : SCHEDULE_PER_SOURCE - len(upcoming)
                ]
            )
            upcoming.extend(past)
        for task in upcoming:
            assignee_ids = [a.user_id for a in task.assignments.all() if a.user_id]
            uid = pick_uid(task.leader_id, *assignee_ids)
            building = getattr(task.building, 'name', None)
            parts = ['Bảo trì']
            if task.so_thu_tu_dot:
                parts.append(f'Đợt {task.so_thu_tu_dot}')
            if building:
                parts.append(building)
            title = f"{emp_name_for(uid)}: {' — '.join(parts)}"
            rows.append(_item(
                'schedule', task.id, TYPE_SCHEDULE, title, task.status,
                start_date=task.execution_date,
                end_date=task.end_date or task.execution_date,
                keywords=_keywords(emp_name_for(uid), building, 'Bảo trì'),
                updated_at=task.updated_at,
                task_id=task.id,
                tab='maintenance',
                user_id=uid,
                id_suffix=f'maintenance-u{uid}',
            ))
    except Exception:
        pass

    # --- 1b) Sự cố ← Incident (task_id = incident.id, khớp Lịch công tác) ---
    try:
        person_q = Q(leader_id__in=emp_ids)
        for uid in emp_ids:
            person_q |= Q(assigned_user_ids__contains=uid)
        inc_base = (
            Incident.objects.filter(execution_start__isnull=False)
            .exclude(status__in=_SCHEDULE_EXCLUDE_STATUSES)
            .filter(person_q)
            .distinct()
            .select_related('building', 'system_type', 'leader')
        )
        inc_upcoming = list(
            inc_base.filter(
                Q(execution_end__date__gte=today)
                | Q(execution_end__isnull=True, execution_start__date__gte=today)
                | Q(execution_start__date__lte=today, execution_end__date__gte=today)
            ).order_by('execution_start', '-updated_at')[:SCHEDULE_PER_SOURCE]
        )
        if len(inc_upcoming) < SCHEDULE_PER_SOURCE:
            seen_inc = {i.id for i in inc_upcoming}
            past_inc = list(
                inc_base.exclude(id__in=seen_inc)
                .order_by('-execution_start', '-updated_at')[
                    : SCHEDULE_PER_SOURCE - len(inc_upcoming)
                ]
            )
            inc_upcoming.extend(past_inc)
        for inc in inc_upcoming:
            pool_ids = []
            for raw in (inc.assigned_user_ids or []):
                try:
                    pool_ids.append(int(raw))
                except (TypeError, ValueError):
                    pass
            uid = pick_uid(inc.leader_id, *pool_ids)
            building = getattr(inc.building, 'name', None)
            parts = ['Sự cố']
            if building:
                parts.append(building)
            if inc.title:
                parts.append(inc.title)
            title = f"{emp_name_for(uid)}: {' — '.join(parts)}"
            rows.append(_item(
                'schedule', inc.id, TYPE_SCHEDULE, title, inc.status,
                start_date=inc.execution_start,
                end_date=inc.execution_end or inc.execution_start,
                keywords=_keywords(emp_name_for(uid), building, 'Sự cố', inc.title),
                updated_at=inc.updated_at,
                task_id=inc.id,
                tab='incident',
                user_id=uid,
                id_suffix=f'incident-u{uid}',
            ))
    except Exception:
        pass

    # --- 2) Thi công — ưu tiên đang chạy hôm nay, rồi sắp tới, rồi gần đây ---
    try:
        seen_cw: set[int] = set()
        cw_added = 0
        cw_base = ConstructionWork.objects.filter(
            Q(leader_id__in=emp_ids)
            | Q(employee_id__in=emp_ids)
            | Q(assignments__user_id__in=emp_ids)
            | Q(daily_staffing__user_id__in=emp_ids)
        ).exclude(
            status__in=_SCHEDULE_EXCLUDE_STATUSES,
        ).distinct().prefetch_related('assignments', 'daily_staffing')

        active_today = list(
            cw_base.filter(
                start_date__date__lte=today,
            ).filter(
                Q(end_date__date__gte=today) | Q(end_date__isnull=True)
            ).order_by('-start_date', '-updated_at')[: SCHEDULE_PER_SOURCE * 2]
        )
        seen_ids = {c.id for c in active_today}
        upcoming = list(
            cw_base.exclude(id__in=seen_ids)
            .filter(start_date__date__gt=today)
            .order_by('start_date')[: SCHEDULE_PER_SOURCE]
        )
        seen_ids.update(c.id for c in upcoming)
        past = list(
            cw_base.exclude(id__in=seen_ids)
            .order_by('-start_date', '-updated_at')[: SCHEDULE_PER_SOURCE * 2]
        )
        candidates = active_today + upcoming + past
        for cw in ConstructionWork.objects.exclude(
            status__in=_SCHEDULE_EXCLUDE_STATUSES,
        ).order_by('-start_date')[:250]:
            if any(c.id == cw.id for c in candidates):
                continue
            if not _uid_in_json_list(cw.employee_ids, emp_id_set):
                continue
            start_d = cw.start_date.date() if cw.start_date else None
            end_d = cw.end_date.date() if cw.end_date else start_d
            if start_d and end_d and start_d <= today <= end_d:
                candidates.insert(0, cw)
            else:
                candidates.append(cw)
        for cw in candidates:
            if cw.id in seen_cw:
                continue
            if (cw.status or '') in _SCHEDULE_EXCLUDE_STATUSES:
                continue
            seen_cw.add(cw.id)
            assign_uids = [
                a.user_id for a in cw.assignments.all() if a.user_id
            ] if hasattr(cw, 'assignments') else []
            daily_uids = [
                d.user_id for d in cw.daily_staffing.all() if d.user_id
            ] if hasattr(cw, 'daily_staffing') else []
            json_uids = list(_iter_json_user_ids(cw.employee_ids)) if cw.employee_ids else []
            uid = pick_uid(
                cw.leader_id, cw.employee_id, *assign_uids, *daily_uids, *json_uids,
            )
            place = cw.building_name or cw.name or f'#{cw.id}'
            title = f'{emp_name_for(uid)}: Thi công — {place}'
            rows.append(_item(
                'schedule', cw.id, TYPE_SCHEDULE, title, cw.status or 'in_progress',
                start_date=cw.start_date,
                end_date=cw.end_date or cw.start_date,
                keywords=_keywords(emp_name_for(uid), place, 'Thi công', cw.name),
                updated_at=cw.updated_at,
                task_id=cw.id,
                tab='construction',
                search=cw.name or '',
                user_id=uid,
                id_suffix=f'construction-u{uid}',
            ))
            cw_added += 1
            if cw_added >= SCHEDULE_PER_SOURCE:
                break
    except Exception:
        pass

    # --- 3) Sửa chữa tại công trình — ưu tiên đang mở / gần hôm nay ---
    try:
        repair_added = 0
        repair_seen: set[int] = set()
        repair_qs = Repair.objects.filter(
            repair_location='at_site',
        ).exclude(
            status__in=_SCHEDULE_EXCLUDE_STATUSES,
        )
        open_repairs = list(
            repair_qs.filter(
                Q(actual_return_date__isnull=True) | Q(actual_return_date__date__gte=today)
            ).order_by('-receive_date', '-updated_at')[:200]
        )
        seen_r = {r.id for r in open_repairs}
        closed_recent = list(
            repair_qs.exclude(id__in=seen_r)
            .order_by('-receive_date', '-updated_at')[:100]
        )
        for r in open_repairs + closed_recent:
            if r.id in repair_seen:
                continue
            if not _uid_in_json_list(r.assigned_to_ids, emp_id_set):
                continue
            if (r.status or '') in _SCHEDULE_EXCLUDE_STATUSES:
                continue
            repair_seen.add(r.id)
            assigned = list(_iter_json_user_ids(r.assigned_to_ids))
            uid = pick_uid(*assigned)
            code = _repair_code(r.description) or r.equipment_name or f'#{r.id}'
            place = r.building_name or ''
            title = f'{emp_name_for(uid)}: Sửa chữa — {code}' + (f' — {place}' if place else '')
            rows.append(_item(
                'schedule', r.id, TYPE_SCHEDULE, title, r.status,
                start_date=r.receive_date,
                end_date=r.actual_return_date or r.expected_return_date or r.receive_date,
                keywords=_keywords(emp_name_for(uid), code, place, 'Sửa chữa'),
                updated_at=r.updated_at,
                task_id=r.id,
                tab='repair',
                search=code,
                user_id=uid,
                id_suffix=f'repair-u{uid}',
            ))
            repair_added += 1
            if repair_added >= SCHEDULE_PER_SOURCE:
                break
    except Exception:
        pass

    # --- 4) Dự án — 1 dòng / (NV, dự án), ngày gần nhất ---
    try:
        staffing_upcoming = list(
            ProjectTaskDailyStaffing.objects.filter(
                user_id__in=emp_ids,
                work_date__gte=today,
            )
            .select_related('task', 'task__project', 'user')
            .order_by('work_date')[:80]
        )
        staffing_past = list(
            ProjectTaskDailyStaffing.objects.filter(
                user_id__in=emp_ids,
                work_date__lt=today,
            )
            .select_related('task', 'task__project', 'user')
            .order_by('-work_date')[:40]
        )
        seen_proj: set[tuple] = set()
        proj_added = 0
        for row in staffing_upcoming + staffing_past:
            task = row.task
            if not task:
                continue
            project = task.project
            proj_status = (getattr(project, 'status', None) or task.status or '')
            if proj_status in _SCHEDULE_EXCLUDE_STATUSES:
                continue
            pid = project.id if project else task.id
            uid = row.user_id if row.user_id in emp_id_set else emp_ids[0]
            key = (uid, pid)
            if key in seen_proj:
                continue
            seen_proj.add(key)
            pname = (
                getattr(project, 'name', None)
                or getattr(project, 'code', None)
                or f'#{task.id}'
            )
            tname = task.name or 'Hạng mục'
            title = f'{emp_name_for(uid)}: Dự án — {pname} — {tname}'
            rows.append(_item(
                'schedule', task.id, TYPE_SCHEDULE, title,
                getattr(project, 'status', None) or 'in_progress',
                start_date=row.work_date,
                end_date=row.work_date,
                keywords=_keywords(
                    emp_name_for(uid), pname, tname, 'Dự án',
                    getattr(project, 'code', None),
                ),
                updated_at=getattr(row, 'updated_at', None) or row.work_date,
                task_id=task.id,
                tab='project',
                search=getattr(project, 'code', None) or '',
                user_id=uid,
                project_id=pid,
                id_suffix=f'project-p{pid}-u{uid}',
            ))
            proj_added += 1
            if proj_added >= SCHEDULE_PER_SOURCE:
                break
    except Exception:
        pass

    # Không cắt ở đây — live_search dùng _diversify_schedule_rows để giữ đủ loại
    return _sort_schedule_near_today(rows)


def _search_maint_history(
    place_tokens: list[str],
    batch_num: Optional[str],
    needle: str,
) -> list[dict]:
    """Theo tên siêu thị; có 'đợt N' thì chỉ đợt đó."""
    # Bỏ stopword nhẹ
    stop = {'bao', 'tri', 'lich', 'su', 'cong', 'viec'}
    content = [t for t in place_tokens if t not in stop and not t.isdigit()]
    if not content and not batch_num:
        return []

    qs = PersonnelTask.objects.filter(
        work_type='maintenance',
        from_execution_plan=False,
    ).select_related('building', 'system_type', 'leader')

    if batch_num and batch_num.isdigit():
        qs = qs.filter(so_thu_tu_dot=int(batch_num))

    if content:
        bq = Q()
        first = True
        for tok in content:
            variants = {tok, tok.replace('coopmart', 'co.opmart')}
            if tok == 'coopmart':
                variants.update({'co.opmart', 'coopmart', 'co-opmart'})
            part = Q()
            for v in variants:
                part |= Q(building__name__icontains=v)
            if first:
                bq = part
                first = False
            else:
                bq &= part
        qs = qs.filter(bq)

    qs = qs.order_by('-execution_date', '-updated_at')[:200]

    rows = []
    for task in qs:
        building = getattr(task.building, 'name', None)
        system = getattr(task.system_type, 'name', None) if task.system_type_id else None
        leader = getattr(task.leader, 'full_name', None) if task.leader_id else None
        b_norm = _normalize(building or '')
        if content and not all(t in b_norm for t in content):
            continue
        parts = []
        if task.so_thu_tu_dot:
            parts.append(f'Đợt {task.so_thu_tu_dot}')
        if building:
            parts.append(building)
        if system:
            parts.append(system)
        title = ' — '.join(parts) if parts else (task.description or f'#{task.id}')
        rows.append(_item(
            'maint_history', task.id, TYPE_MAINT_HISTORY, title, task.status,
            start_date=task.execution_date,
            end_date=task.end_date or task.execution_date,
            keywords=_keywords(building, system, leader),
            updated_at=task.updated_at,
            task_id=task.id,
            search=building or '',
            building_id=task.building_id,
            so_thu_tu_dot=task.so_thu_tu_dot,
        ))
        if len(rows) >= HISTORY_LIMIT:
            break
    return _sort_by_date_desc(rows)
