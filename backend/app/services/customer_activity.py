"""Trang chi tiết khách hàng (GĐ4b, 2026-11-28, chỉ đọc) — `GET /api/customers/<id>/activity/?year=`.

Việc của khách hàng:
  • Sự cố, Điều phối bảo trì: việc của các CÔNG TRÌNH đã gắn khách hàng (CustomerLink kind building).
  • Sửa chữa, Hạng mục nhỏ, Dự án: liên kết trực tiếp (CustomerLink kind repair / construction / project).
Mỗi loại chỉ có khi người dùng có quyền Xem module đó và lọc phạm vi như danh sách gốc (vai trò giới hạn chỉ
việc của mình) — cùng hàm phạm vi với Tổng hợp công trình (building_activity). Dòng việc / dòng thời gian
dùng chung `building_activity.activity_from_querysets` (mỗi dòng có `site` = tên công trình).
Địa điểm (`sites`, 2026-12-03): mỗi công trình đã gắn + mỗi tên công trình chỉ ghi trên phiếu Sửa chữa / Hạng mục
nhỏ / Dự án (chưa có trong danh mục) — kèm số việc đang mở theo loại + tổng số việc; mỗi dòng việc có `site_key`
để trang lọc theo địa điểm. Thay thẻ «Công trình» + danh sách công trình cũ (trùng số với thẻ theo loại việc).
Thêm: công trình của khách hàng, bảo hành còn hiệu lực (quyền maintenance_warranty), doanh thu sửa chữa
của năm theo đúng luật trang Doanh thu (`_annotate_repair_revenue`, quyền repairs_revenue).
"""
from __future__ import annotations

from django.db.models import Count, Sum
from django.utils import timezone

from app.permissions import user_has_module_action
from app.services import building_activity as ba
from app.services import customer_links as cl
from app.services import customer_sites as cs_sites
from app.services.customers import fold


def _linked_ids(customer, kind):
    from app.models import CustomerLink

    return list(CustomerLink.objects.filter(kind=kind, customer=customer).values_list('object_id', flat=True))


def scoped_querysets(user, customer, building_ids) -> dict:
    from app.models import ConstructionWork, Incident, PersonnelTask, Project, Repair
    from app.services.construction_work_access import filter_construction_works_queryset_for_user
    from app.services.project_access import filter_projects_queryset_for_user
    from app.services.technician_work_access import (
        filter_led_queryset,
        filter_personnel_tasks_for_user,
        filter_repairs_queryset_for_user,
    )

    kinds = ba.allowed_kinds(user)
    out = {}
    if 'incident' in kinds:
        out['incident'] = filter_led_queryset(Incident.objects.filter(building_id__in=building_ids), user, 'leader_id')
    if 'repair' in kinds:
        out['repair'] = filter_repairs_queryset_for_user(
            Repair.objects.filter(pk__in=_linked_ids(customer, 'repair')), user,
        )
    if 'maintenance' in kinds:
        out['maintenance'] = filter_personnel_tasks_for_user(
            # Bỏ việc «Kế hoạch thực hiện» đời cũ — cùng luật trang Điều phối bảo trì
            PersonnelTask.objects.filter(building_id__in=building_ids, work_type='maintenance', from_execution_plan=False),
            user,
        )
    if 'construction' in kinds:
        out['construction'] = filter_construction_works_queryset_for_user(
            ConstructionWork.objects.filter(pk__in=_linked_ids(customer, 'construction')), user,
        )
    if 'project' in kinds:
        out['project'] = filter_projects_queryset_for_user(
            Project.objects.filter(pk__in=_linked_ids(customer, 'project')), user,
        )
    return out


def _warranty(user, customer):
    if not user_has_module_action(user, 'maintenance_warranty', 'view'):
        return None
    from app.models import WarrantyProject

    today = timezone.localdate()
    qs = WarrantyProject.objects.filter(pk__in=_linked_ids(customer, 'warranty'))
    active = qs.filter(end_date__gte=today).order_by('end_date')
    return {
        'total': qs.count(),
        'active': active.count(),
        'items': [
            {'id': w.id, 'code': w.code, 'name': w.name, 'end_date': w.end_date.isoformat() if w.end_date else None,
             'path': f'/maintenance/warranty-projects?search={w.code}'}
            for w in active[:20]
        ],
    }


def _revenue(user, customer, year):
    if not user_has_module_action(user, 'repairs_revenue', 'view'):
        return None
    from app.models import Repair
    from app.views import _annotate_repair_revenue

    base = _annotate_repair_revenue(Repair.objects.filter(pk__in=_linked_ids(customer, 'repair')))

    def total(y):
        agg = base.filter(revenue_date__year=y).aggregate(total=Sum('actual_cost'), count=Count('id'))
        return {'total': float(agg['total'] or 0), 'count': agg['count'] or 0}

    from django.db.models.functions import ExtractMonth

    by_month = {
        month: float(amount or 0)
        for month, amount in base.filter(revenue_date__year=year)
        .annotate(m=ExtractMonth('revenue_date')).values('m').annotate(t=Sum('actual_cost')).values_list('m', 't')
    }
    return {
        'year': year, **total(year), 'previous': total(year - 1),
        'by_month': [by_month.get(m, 0.0) for m in range(1, 13)],
    }


_NAME_FIELD = {'repair': 'building_name', 'construction': 'building_name', 'project': 'building_name'}


class _SiteKeys:
    """Khóa địa điểm: `b<id>` = công trình trong danh mục, `n:<tên bỏ dấu>` = tên chỉ ghi trên phiếu."""

    def __init__(self, buildings):
        self.by_name = {fold(b['name']): b['id'] for b in buildings}
        self.ids = {b['id'] for b in buildings}

    def key(self, building_id, name):
        if building_id:
            return f'b{building_id}'
        f = fold(name or '')
        if f in self.by_name:
            return f'b{self.by_name[f]}'
        return f'n:{f}' if f else 'n:'


def _sites(qsets, buildings, keys: _SiteKeys) -> list[dict]:
    """Địa điểm của khách hàng + số việc đang mở theo loại + tổng số việc (mọi thời điểm)."""
    from app.models import Building

    rows = {}
    for b in buildings:
        rows[f'b{b["id"]}'] = {**b, 'key': f'b{b["id"]}', 'building_id': b['id'], 'in_catalog': True,
                               'open': {}, 'open_total': 0, 'total': 0}

    def bump(key, name, kind, is_open, n):
        if key not in rows:
            rows[key] = {'key': key, 'building_id': None, 'name': name or '(Chưa ghi công trình)', 'code': '',
                         'zone': '', 'address': '', 'status': 'active', 'in_catalog': False, 'type': None,
                         'open': {}, 'open_total': 0, 'total': 0}
        r = rows[key]
        r['total'] += n
        if is_open:
            r['open'][kind] = r['open'].get(kind, 0) + n
            r['open_total'] += n

    extra_ids = set()
    for kind, qs in qsets.items():
        open_q = ba._open_q(kind)
        for is_open, sub in ((True, qs.filter(open_q)), (False, qs.exclude(open_q))):
            if kind in cs_sites.WORK_SITE_KINDS:  # Sửa chữa / Hạng mục nhỏ: công trình qua WorkSite, không thì tên
                pairs = list(sub.order_by().values_list('id', 'building_name'))
                site_of = cs_sites.site_ids_for(kind, [i for i, _ in pairs])
                grouped = {}
                for oid, name in pairs:
                    k = (site_of.get(oid), name if not site_of.get(oid) else '')
                    grouped[k] = grouped.get(k, 0) + 1
                items = [(bid, name, n) for (bid, name), n in grouped.items()]
            else:
                fields = ['building_id'] + ([_NAME_FIELD[kind]] if kind in _NAME_FIELD else [])
                items = [(r['building_id'], r.get(_NAME_FIELD.get(kind, ''), '') or '', r['n'])
                         for r in sub.order_by().values(*fields).annotate(n=Count('id'))]
            for bid, name, n in items:
                key = keys.key(bid, name)
                if bid and key not in rows:
                    extra_ids.add(bid)  # phiếu gắn công trình chưa gắn khách hàng này
                bump(key, name, kind, is_open, n)
    if extra_ids:
        for b in Building.objects.filter(pk__in=extra_ids).select_related('parent'):
            r = rows.get(f'b{b.id}')
            if r:
                r.update(building_id=b.id, name=b.name, code=b.code, zone=b.parent.name if b.parent_id else '',
                         address=b.address or '', in_catalog=True, type=b.building_type)
    contacts = cs_sites.contacts_of([r['building_id'] for r in rows.values() if r['building_id']])
    for r in rows.values():
        c = contacts.get(r['building_id']) or []
        r['contacts'] = c
        r['contact_name'] = c[0]['name'] if c else ''
        r['contact_phone'] = c[0]['phone'] if c else ''
    return sorted(rows.values(), key=lambda r: (-r['open_total'], -r['total'], fold(r['name'])))


def customer_activity(user, customer, year: int | None = None) -> dict:
    year = year or timezone.localdate().year
    building_ids = _linked_ids(customer, 'building')
    buildings = cl.customer_buildings(customer.id)
    qsets = scoped_querysets(user, customer, building_ids)
    activity = ba.activity_from_querysets(qsets, year)
    keys = _SiteKeys(buildings)
    all_rows = [r for rows in [*activity['open'].values(), activity['timeline']] for r in rows]
    for kind in cs_sites.WORK_SITE_KINDS:  # Sửa chữa / Hạng mục nhỏ: công trình qua WorkSite
        site_of = cs_sites.site_ids_for(kind, {r['id'] for r in all_rows if r['kind'] == kind})
        for r in all_rows:
            if r['kind'] == kind and site_of.get(r['id']):
                r['building_id'] = site_of[r['id']]
    for r in all_rows:
        r['site_key'] = keys.key(r.get('building_id'), r.get('site'))
    return {
        'customer': {'id': customer.id, 'code': customer.code, 'name': customer.name},
        'buildings': buildings,
        'sites': _sites(qsets, buildings, keys),
        'warranty': _warranty(user, customer),
        'revenue': _revenue(user, customer, year),
        **activity,
    }
