"""
Ô tìm nhanh Ctrl+K — `GET /api/quick-search/?q=` (chỉ đọc, không có chỉ mục riêng phải đồng bộ).

Ba nhóm kết quả, mỗi nhóm tối đa LIMIT dòng, chỉ khi có quyền Xem module nguồn và lọc phạm vi như danh sách gốc:
  - tickets   : mã phiếu — sự cố (mã nằm ở `title`), sửa chữa (dòng đầu `description`), hạng mục nhỏ (`name`),
                dự án (`code` / `name`). Khớp đúng mã xếp trước, rồi bắt đầu bằng, rồi chứa → mở thẳng phiếu (`?id=`).
  - buildings : công trình (tên / mã / địa chỉ), mỗi công trình một dòng kèm số việc đang mở theo loại
                (services/building_activity.py) → trang tổng hợp công trình.
  - people    : hồ sơ nhân viên đang làm (họ tên / mã NV) → Lịch công tác của người đó.
So khớp không phân biệt hoa thường / dấu theo collation MySQL.
"""
from __future__ import annotations

from urllib.parse import quote

from django.db.models import Case, IntegerField, Q, Value, When

from app.permissions import user_has_module_action
from app.services.building_activity import (
    CONSTRUCTION_STATUS,
    INCIDENT_STATUS,
    PROJECT_STATUS,
    REPAIR_STATUS,
    allowed_kinds,
    open_counts,
    repair_title,
)

LIMIT = 5
MIN_QUERY = 2
MAX_QUERY = 80


def _rank(field: str, q: str):
    """0 = đúng, 1 = bắt đầu bằng, 2 = chứa."""
    return Case(
        When(**{f'{field}__iexact': q}, then=Value(0)),
        When(**{f'{field}__istartswith': q}, then=Value(1)),
        default=Value(2),
        output_field=IntegerField(),
    )


def _tickets(user, q: str) -> list[dict]:
    from app.models import ConstructionWork, Incident, Project, Repair
    from app.services.construction_work_access import filter_construction_works_queryset_for_user
    from app.services.project_access import filter_projects_queryset_for_user
    from app.services.technician_work_access import filter_led_queryset, filter_repairs_queryset_for_user

    kinds = allowed_kinds(user)
    out: list[dict] = []
    if 'incident' in kinds:
        qs = filter_led_queryset(Incident.objects.filter(title__icontains=q), user, 'leader_id')
        for i in qs.select_related('building').annotate(r=_rank('title', q)).order_by('r', '-reported_at')[:LIMIT]:
            out.append({
                'kind': 'incident', 'id': i.id, 'code': i.title, 'rank': i.r,
                'title': i.title, 'sub': i.building.name if i.building_id else '',
                'status_label': INCIDENT_STATUS.get(i.status, i.status), 'path': f'/incidents?id={i.id}',
            })
    if 'repair' in kinds:
        from app.services.repair_code import codes_for, repair_ids_matching

        code_ids = repair_ids_matching(q)
        qs = filter_repairs_queryset_for_user(
            Repair.objects.filter(
                Q(description__icontains=q) | Q(serial_number__iexact=q) | Q(pk__in=code_ids)
            ), user,
        )
        rows = list(qs.annotate(r=_rank('description', q)).order_by('r', '-receive_date')[:LIMIT])
        codes = codes_for(rows)
        for r in rows:
            title = repair_title(r.description, r.equipment_name or 'Sửa chữa')
            code = codes.get(r.id) or ''
            if code and r.id in code_ids:
                rank = 0 if code.casefold() == q.casefold() else (1 if code.casefold().startswith(q.casefold()) else 2)
            else:
                rank = 0 if title.casefold() == q.casefold() else r.r
            out.append({
                'kind': 'repair', 'id': r.id, 'code': code or title, 'rank': rank,
                'title': f'{code} · {title}' if code and code.casefold() != title.casefold() else title,
                'sub': ' · '.join(x for x in (r.building_name, r.equipment_name) if x),
                'status_label': REPAIR_STATUS.get(r.status, r.status), 'path': f'/repairs?id={r.id}',
            })
    if 'construction' in kinds:
        qs = filter_construction_works_queryset_for_user(ConstructionWork.objects.filter(name__icontains=q), user)
        for w in qs.annotate(r=_rank('name', q)).order_by('r', '-start_date')[:LIMIT]:
            out.append({
                'kind': 'construction', 'id': w.id, 'code': w.name, 'rank': w.r,
                'title': w.name, 'sub': w.building_name or '',
                'status_label': CONSTRUCTION_STATUS.get(w.status, w.status), 'path': f'/assignments/construction?id={w.id}',
            })
    if 'project' in kinds:
        qs = filter_projects_queryset_for_user(
            Project.objects.filter(Q(code__icontains=q) | Q(name__icontains=q)), user,
        )
        for p in qs.annotate(r=_rank('code', q)).order_by('r', '-start_date')[:LIMIT]:
            out.append({
                'kind': 'project', 'id': p.id, 'code': p.code, 'rank': p.r,
                'title': f'{p.code} · {p.name}', 'sub': p.building_name or '',
                'status_label': PROJECT_STATUS.get(p.status, p.status), 'path': f'/projects/{p.id}',
            })
    out.sort(key=lambda t: t['rank'])
    return out[:LIMIT * 2]


def _buildings(user, q: str) -> list[dict]:
    from app.models import Building

    can_buildings = user_has_module_action(user, 'buildings', 'view')
    if not can_buildings and not allowed_kinds(user):
        return []
    qs = (
        Building.objects.filter(Q(name__icontains=q) | Q(code__icontains=q) | Q(address__icontains=q))
        .annotate(r=_rank('name', q))
        .order_by('r', Case(When(status='active', then=Value(0)), default=Value(1)), 'name')[:LIMIT]
    )
    out = []
    for b in qs:
        out.append({
            'id': b.id, 'name': b.name, 'code': b.code, 'address': b.address or '',
            'active': b.status == 'active',
            'counts': open_counts(user, b),
            # Trang tổng hợp công trình thuộc module Công trình bảo trì; không có quyền thì mở danh sách sự cố lọc tên
            'path': f'/buildings/{b.id}/activity' if can_buildings else f'/incidents?search={quote(b.name)}',
        })
    return out


def _people(user, q: str) -> list[dict]:
    from app.models import User

    can_schedule = user_has_module_action(user, 'hr_schedule', 'view')
    can_hr = user_has_module_action(user, 'hr_employees', 'view')
    if not (can_schedule or can_hr):
        return []
    qs = (
        User.objects.filter(status='active', is_terminated=False)
        .exclude(employee_code__isnull=True).exclude(employee_code='')
        .filter(Q(full_name__icontains=q) | Q(employee_code__iexact=q))
        .annotate(r=_rank('full_name', q))
        .order_by('r', 'full_name')
        .only('id', 'full_name', 'employee_code', 'department')[:LIMIT]
    )
    return [{
        'id': u.id, 'name': u.full_name or u.username, 'code': u.employee_code, 'department': u.department or '',
        'path': f'/reports/employee?user_id={u.id}' if can_schedule else f'/hr?tab=employees&id={u.id}',
        'profile_path': f'/hr?tab=employees&id={u.id}' if can_hr else None,
    } for u in qs]


def quick_search(user, query: str) -> dict:
    q = ' '.join(str(query or '').split())[:MAX_QUERY]
    if len(q) < MIN_QUERY:
        return {'q': q, 'tickets': [], 'buildings': [], 'people': []}
    return {
        'q': q,
        'tickets': _tickets(user, q),
        'buildings': _buildings(user, q),
        'people': _people(user, q),
    }
