"""Trang chi tiết khách hàng (GĐ4b, 2026-11-28, chỉ đọc) — `GET /api/customers/<id>/activity/?year=`.

Việc của khách hàng:
  • Sự cố, Điều phối bảo trì: việc của các CÔNG TRÌNH đã gắn khách hàng (CustomerLink kind building).
  • Sửa chữa, Hạng mục nhỏ, Dự án: liên kết trực tiếp (CustomerLink kind repair / construction / project).
Mỗi loại chỉ có khi người dùng có quyền Xem module đó và lọc phạm vi như danh sách gốc (vai trò giới hạn chỉ
việc của mình) — cùng hàm phạm vi với Tổng hợp công trình (building_activity). Dòng việc / dòng thời gian
dùng chung `building_activity.activity_from_querysets` (mỗi dòng có `site` = tên công trình).
Thêm: công trình của khách hàng, bảo hành còn hiệu lực (quyền maintenance_warranty), doanh thu sửa chữa
của năm theo đúng luật trang Doanh thu (`_annotate_repair_revenue`, quyền repairs_revenue).
"""
from __future__ import annotations

from django.db.models import Count, Sum
from django.utils import timezone

from app.permissions import user_has_module_action
from app.services import building_activity as ba
from app.services import customer_links as cl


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


def customer_activity(user, customer, year: int | None = None) -> dict:
    year = year or timezone.localdate().year
    building_ids = _linked_ids(customer, 'building')
    activity = ba.activity_from_querysets(scoped_querysets(user, customer, building_ids), year)
    return {
        'customer': {'id': customer.id, 'code': customer.code, 'name': customer.name},
        'buildings': cl.customer_buildings(customer.id),
        'warranty': _warranty(user, customer),
        'revenue': _revenue(user, customer, year),
        **activity,
    }
