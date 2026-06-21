"""
Đồng bộ MaintenanceSchedule từ BuildingSystemType (hệ thống đã gán trên công trình).
Tab "Danh sách công trình bảo trì" chỉ hiển thị schedule — nếu thiếu bản ghi thì hệ (vd. PCCC) không xuất hiện.
"""
from __future__ import annotations

from datetime import date

from dateutil.relativedelta import relativedelta
from django.db.models import Q

from .models import Building, BuildingSystemType, MaintenanceSchedule, SystemType


def collect_building_ids_under_category(category_id: int) -> list[int]:
    """Thu thập mọi building_id thuộc danh mục (đệ quy qua zone)."""
    category = Building.objects.filter(id=category_id, building_type='category').first()
    if not category:
        return []

    building_ids: list[int] = []
    queue = list(Building.objects.filter(parent_id=category.id).values_list('id', 'building_type'))
    while queue:
        node_id, node_type = queue.pop()
        if node_type == 'building':
            building_ids.append(node_id)
            continue
        queue.extend(
            Building.objects.filter(parent_id=node_id).values_list('id', 'building_type')
        )
    return building_ids


def _default_schedule_fields(building_id: int) -> dict:
    """Sao chép chu kỳ / ngày HĐ từ schedule khác của cùng công trình, hoặc mặc định 6 tháng."""
    sibling = (
        MaintenanceSchedule.objects.filter(building_id=building_id)
        .order_by('-id')
        .first()
    )
    today = date.today()
    if sibling:
        return {
            'cycle_months': sibling.cycle_months,
            'last_maintenance_date': sibling.last_maintenance_date,
            'next_maintenance_date': sibling.next_maintenance_date,
        }
    return {
        'cycle_months': 6,
        'last_maintenance_date': today - relativedelta(months=6),
        'next_maintenance_date': today + relativedelta(months=6),
    }


def ensure_maintenance_schedule(building_id: int, system_type_id: int) -> MaintenanceSchedule | None:
    """Tạo schedule nếu chưa có (building + system_type). Trả None nếu đã tồn tại."""
    building = Building.objects.filter(id=building_id, building_type='building').first()
    if not building:
        return None
    if not SystemType.objects.filter(id=system_type_id).exists():
        return None
    if MaintenanceSchedule.objects.filter(
        building_id=building_id,
        system_type_id=system_type_id,
    ).exists():
        return None

    defaults = _default_schedule_fields(building_id)
    return MaintenanceSchedule.objects.create(
        building=building,
        system_type_id=system_type_id,
        warning_days=15,
        status='active',
        **defaults,
    )


def sync_missing_schedules_from_building_systems(
    *,
    category_id: int | None = None,
    system_type_id: int | None = None,
    system_type_code: str | None = None,
    dry_run: bool = False,
) -> dict:
    """
  Quét BuildingSystemType (is_active) chưa có MaintenanceSchedule tương ứng.
  Trả về thống kê: scanned, missing, created (+ mẫu preview).
    """
    bst_qs = BuildingSystemType.objects.filter(
        is_active=True,
        building__building_type='building',
    ).select_related('building', 'system_type')

    if category_id:
        building_ids = collect_building_ids_under_category(int(category_id))
        if not building_ids:
            return {
                'scanned': 0,
                'missing': 0,
                'created': 0,
                'preview': [],
                'message': f'Không tìm thấy công trình trong danh mục id={category_id}',
            }
        bst_qs = bst_qs.filter(building_id__in=building_ids)

    if system_type_id:
        bst_qs = bst_qs.filter(system_type_id=int(system_type_id))
    elif system_type_code:
        bst_qs = bst_qs.filter(system_type__code=str(system_type_code).strip())

    scanned = 0
    missing_pairs: list[tuple[int, int, str, str]] = []
    for bst in bst_qs.iterator():
        scanned += 1
        exists = MaintenanceSchedule.objects.filter(
            building_id=bst.building_id,
            system_type_id=bst.system_type_id,
        ).exists()
        if exists:
            continue
        missing_pairs.append(
            (
                bst.building_id,
                bst.system_type_id,
                bst.building.name,
                bst.system_type.name,
            )
        )

    created = 0
    if not dry_run:
        for building_id, system_type_id, _, _ in missing_pairs:
            if ensure_maintenance_schedule(building_id, system_type_id):
                created += 1

    preview = [
        {
            'building_id': bid,
            'building_name': bname,
            'system_type_id': stid,
            'system_type_name': stname,
        }
        for bid, stid, bname, stname in missing_pairs[:30]
    ]

    return {
        'scanned': scanned,
        'missing': len(missing_pairs),
        'created': created if not dry_run else 0,
        'would_create': len(missing_pairs) if dry_run else None,
        'preview': preview,
    }


def find_category_by_name(name: str) -> Building | None:
    if not name or not str(name).strip():
        return None
    norm = str(name).strip()
    return (
        Building.objects.filter(building_type='category')
        .filter(Q(name__iexact=norm) | Q(name__icontains=norm))
        .first()
    )
