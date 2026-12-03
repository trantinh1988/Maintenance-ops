"""Công trình «Chưa xếp khu vực» + gộp công trình trùng (2026-11-28, người dùng chốt).

Công trình loại «Công trình» không có cấp cha (`parent` trống) không hiện trên cây Danh mục → Khu vực của trang
Công trình bảo trì. Chủ yếu do Sự cố tự tạo (`incident_site_resolve`, mã `SITE-…`) khi ghi nhận sự cố từ nguồn
Hạng mục nhỏ / Dự án mà tên công trình chưa có trong danh mục.

`unplaced()` liệt kê kèm số việc + gợi ý công trình đã xếp khu vực trùng tên / cùng khách hàng.
`merge_building(source, target)` chuyển MỌI dữ liệu trỏ tới công trình nguồn sang đích rồi xóa nguồn — nhiều khóa
ngoại là CASCADE (Sự cố, Thiết bị, phiếu Bảo trì…) nên KHÔNG được xóa trước khi chuyển. Duyệt
`Building._meta.related_objects` (bảng mới trỏ tới Building tự được chuyển), cập nhật bằng `update()` từng dòng trong
savepoint (không chạy signal, không gửi Telegram); trùng khóa duy nhất ở BuildingSystemType = đích đã có hệ thống đó
→ bỏ dòng nguồn. Chặn khi công trình nguồn có hợp đồng bảo trì (đợt / kế hoạch phải gộp tay).
"""
from __future__ import annotations

from collections import Counter

from django.db import IntegrityError, transaction

from app.services.incident_site_resolve import _norm


class MergeError(ValueError):
    pass


def unplaced_queryset():
    from app.models import Building

    return Building.objects.filter(building_type='building', parent__isnull=True)


def _count_by_building(model, field, ids, **extra):
    from django.db.models import Count

    rows = model.objects.filter(**{f'{field}__in': ids}, **extra).values(field).annotate(n=Count('id'))
    return {r[field]: r['n'] for r in rows}


def unplaced():
    from app.models import Building, CustomerLink, Equipment, Incident, MaintenanceSchedule, PersonnelTask
    from app.services import customer_links as cl

    rows = list(unplaced_queryset().order_by('-created_at'))
    ids = [b.id for b in rows]
    incidents = _count_by_building(Incident, 'building', ids)
    tasks = _count_by_building(PersonnelTask, 'building', ids, from_execution_plan=False, work_type='maintenance')
    equipment = _count_by_building(Equipment, 'building', ids)
    schedules = _count_by_building(MaintenanceSchedule, 'building', ids)
    customers = cl.customers_for('building', ids)

    placed = list(Building.objects.filter(building_type='building', parent__isnull=False)
                  .select_related('parent').only('id', 'name', 'code', 'parent__name'))
    by_name = {}
    for b in placed:
        by_name.setdefault(_norm(b.name), []).append(b)
    links = {}
    for bid, cid in CustomerLink.objects.filter(kind='building', customer__isnull=False,
                                                object_id__in=[b.id for b in placed]).values_list('object_id', 'customer_id'):
        links.setdefault(cid, []).append(bid)
    placed_by_id = {b.id: b for b in placed}

    out = []
    for b in rows:
        sugg = {}
        for x in by_name.get(_norm(b.name), []):
            sugg[x.id] = 'Trùng tên'
        cust = customers.get(b.id)
        if cust:
            for bid in links.get(cust['id'], []):
                sugg.setdefault(bid, f'Cùng khách hàng {cust["name"]}')
        out.append({
            'id': b.id, 'name': b.name, 'code': b.code, 'address': b.address or '',
            'created_at': b.created_at.isoformat() if b.created_at else None,
            'customer': cust,
            'counts': {
                'incident': incidents.get(b.id, 0), 'maintenance': tasks.get(b.id, 0),
                'equipment': equipment.get(b.id, 0), 'schedule': schedules.get(b.id, 0),
            },
            'suggestions': [
                {'id': x.id, 'name': x.name, 'code': x.code, 'zone': x.parent.name if x.parent_id else '', 'reason': why}
                for x, why in ((placed_by_id[i], r) for i, r in list(sugg.items())[:5])
            ],
        })
    return out


def merge_building(source, target) -> dict:
    from app.models import Building, BuildingSystemType, CustomerLink, MaintenanceSchedule

    if source.pk == target.pk:
        raise MergeError('Chọn công trình khác để gộp vào.')
    if source.building_type not in ('building', 'site') or target.building_type not in ('building', 'site'):
        raise MergeError('Chỉ gộp được công trình (không gộp danh mục / khu vực).')
    if MaintenanceSchedule.objects.filter(building=source).exists():
        raise MergeError('Công trình này có hợp đồng bảo trì — gộp tay ở trang Kế hoạch bảo trì trước.')

    moved, dropped = Counter(), Counter()
    with transaction.atomic():
        for rel in Building._meta.related_objects:
            if rel.many_to_many or not rel.field.concrete:
                continue
            model, field = rel.related_model, rel.field.name
            for pk in list(model.objects.filter(**{field: source}).values_list('pk', flat=True)):
                try:
                    with transaction.atomic():
                        model.objects.filter(pk=pk).update(**{field: target})
                    moved[model.__name__] += 1
                except IntegrityError:
                    if model is BuildingSystemType:  # đích đã có hệ thống này
                        model.objects.filter(pk=pk).delete()
                        dropped[model.__name__] += 1
                    else:
                        raise MergeError(f'Không chuyển được dữ liệu {model.__name__} #{pk} (trùng ở công trình đích).')
        # Khách hàng của công trình: đích chưa gắn thì nhận của nguồn
        src_link = CustomerLink.objects.filter(kind='building', object_id=source.pk).first()
        if src_link:
            if not CustomerLink.objects.filter(kind='building', object_id=target.pk).exists():
                src_link.object_id = target.pk
                src_link.save(update_fields=['object_id'])
            else:
                src_link.delete()
        from app.models import ConstructionWork, Project, Repair, WorkSite

        for kind, model in (('repair', Repair), ('construction', ConstructionWork)):  # tên trên phiếu = công trình đích
            ids = WorkSite.objects.filter(kind=kind, building=target).values_list('object_id', flat=True)
            model.objects.filter(pk__in=list(ids)).update(building_name=target.name)
        Project.objects.filter(building=target).update(building_name=target.name)
        if not target.address and source.address:
            Building.objects.filter(pk=target.pk).update(address=source.address)
        source.delete()

    from app.services.dashboard_schedule_cache import mark_dashboard_changed

    transaction.on_commit(mark_dashboard_changed)
    return {'moved': dict(moved), 'dropped': dict(dropped)}
