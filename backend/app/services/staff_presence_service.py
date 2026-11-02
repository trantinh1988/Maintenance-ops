"""
Staff work presence / equipment live location.

Bảng ưu tiên đã chốt:
  1. Ngữ cảnh phiếu mượn còn hiệu lực
  2. ProjectTaskDailyStaffing (ngày D)
  3. PersonnelTask overlapping ngày D
  4. ConstructionWork overlapping ngày D
  5. Snapshot phiếu mượn
  6. unknown

Xung đột cùng hạng: A trùng movement snapshot → B cùng region → C ambiguous.

Ngoại lệ — Xuất tới Công trình bảo trì (destination_type=maintenance):
thiết bị không đi theo người giữ sang công trình thi công / phân công dự án.
Chỉ giữ công trình trên phiếu, hoặc task bảo trì khác của chính người đó.

Ngoại lệ — Xuất tới Công trình thi công (destination_type=construction):
thiết bị không đi theo người giữ sang bảo trì / sự cố / phân công dự án.
Chỉ giữ hạng mục trên phiếu, hoặc hạng mục thi công khác của chính người đó.

Ngoại lệ — Phiếu đánh dấu cố định (location_locked):
thiết bị ở đúng công trình ghi trên phiếu cho đến khi trả.
Không lấy công trình khác của người giữ, kể cả cùng loại xuất.
"""
from datetime import date, datetime

from django.db.models import Q
from django.utils import timezone

from app.models import (
    EquipmentAsset,
    EquipmentMovement,
    PersonnelTask,
    ProjectTaskDailyStaffing,
    ConstructionWork,
)


ALLOCATED_LIFECYCLES = {
    EquipmentAsset.LIFECYCLE_ALLOCATED_PROJECT,
    EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE,
    EquipmentAsset.LIFECYCLE_ALLOCATED_INCIDENT,
    EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
    EquipmentAsset.LIFECYCLE_ALLOCATED_REPAIR,
    EquipmentAsset.LIFECYCLE_UNDER_REPAIR,
}

ACTIVE_TASK_STATUSES = ('active', 'in_progress')
ACTIVE_CONSTRUCTION_STATUSES = ('pending', 'in_progress', 'active')


def _as_date(value):
    if value is None:
        return timezone.localdate()
    if isinstance(value, datetime):
        return timezone.localtime(value).date() if timezone.is_aware(value) else value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        return timezone.localdate()


def _loc(building_id=None, building_name=None, project_id=None, project_name=None,
         region=None, source_label=None, extra=None):
    display = building_name or project_name or None
    return {
        'building_id': building_id,
        'building_name': building_name,
        'project_id': project_id,
        'project_name': project_name,
        'region': region,
        'display_name': display,
        'source_label': source_label,
        'extra': extra or {},
    }


def _date_in_excluded(excluded, d):
    if not excluded:
        return False
    key = d.isoformat()
    return key in {str(x) for x in excluded}


def _personnel_overlaps(task, d):
    if task.status not in ACTIVE_TASK_STATUSES:
        return False
    start = task.execution_date
    end = task.end_date or task.execution_date
    if not start:
        return False
    start_d = timezone.localtime(start).date() if timezone.is_aware(start) else start.date()
    end_d = timezone.localtime(end).date() if end and timezone.is_aware(end) else (end.date() if end else start_d)
    if not (start_d <= d <= end_d):
        return False
    return not _date_in_excluded(task.excluded_dates, d)


def _construction_overlaps(work, d):
    if work.status not in ACTIVE_CONSTRUCTION_STATUSES:
        return False
    start = work.start_date
    end = work.end_date or work.start_date
    if not start:
        return False
    start_d = timezone.localtime(start).date() if timezone.is_aware(start) else start.date()
    end_d = timezone.localtime(end).date() if end and timezone.is_aware(end) else (end.date() if end else start_d)
    if not (start_d <= d <= end_d):
        return False
    return not _date_in_excluded(work.excluded_dates, d)


def _movement_context_valid(movement, d):
    """Hạng 1: ngữ cảnh phiếu còn hiệu lực ngày D."""
    if not movement or movement.status != EquipmentMovement.STATUS_OPEN:
        return False, None

    ctx = movement.work_context_type
    if ctx == EquipmentMovement.WORK_CONTEXT_AD_HOC:
        # Xuất kho dự án (không gắn CV cụ thể): luôn dùng công trình/dự án trên phiếu,
        # không lấy "Nhiều điểm" từ Tab Phân công của người giữ.
        if movement.project_id or movement.building_id:
            b = movement.building
            p = movement.project
            return True, _loc(
                building_id=b.id if b else None,
                building_name=b.name if b else None,
                project_id=p.id if p else None,
                project_name=p.name if p else None,
                region=movement.region_snapshot or (getattr(b, 'region', None) if b else None),
                source_label='Phiếu mượn – dự án',
            )
        return False, None

    if ctx == EquipmentMovement.WORK_CONTEXT_PERSONNEL_TASK and movement.personnel_task_id:
        task = movement.personnel_task
        if task and _personnel_overlaps(task, d):
            b = task.building
            return True, _loc(
                building_id=b.id if b else movement.building_id,
                building_name=b.name if b else (movement.building.name if movement.building_id else None),
                region=getattr(b, 'region', None) or movement.region_snapshot,
                source_label='Phiếu mượn – công việc Điều phối',
                extra={'personnel_task_id': task.id, 'dot': task.so_thu_tu_dot},
            )
        return False, None

    if ctx == EquipmentMovement.WORK_CONTEXT_PROJECT_TASK and movement.project_task_id:
        task = movement.project_task
        if not task or task.status in ('cancelled', 'canceled'):
            return False, None
        project = task.project
        # Prefer daily staffing; else date range on task
        has_daily = ProjectTaskDailyStaffing.objects.filter(
            task=task, user_id=movement.borrower_id, work_date=d,
        ).exists()
        in_range = True
        if task.start_date and task.due_date:
            in_range = task.start_date <= d <= task.due_date
        elif task.due_date:
            in_range = d <= task.due_date
        if has_daily or in_range:
            b = project.building if project else None
            return True, _loc(
                building_id=b.id if b else None,
                building_name=b.name if b else None,
                project_id=project.id if project else movement.project_id,
                project_name=project.name if project else None,
                region=getattr(b, 'region', None) or movement.region_snapshot,
                source_label='Phiếu mượn – công việc dự án',
                extra={'project_task_id': task.id},
            )
        return False, None

    if ctx == EquipmentMovement.WORK_CONTEXT_CONSTRUCTION and movement.construction_work_id:
        cw = movement.construction_work
        if cw and _construction_overlaps(cw, d):
            return True, _loc(
                building_name=cw.building_name,
                region=movement.region_snapshot,
                source_label='Phiếu mượn – thi công',
                extra={'construction_work_id': cw.id},
            )
        return False, None

    if ctx == EquipmentMovement.WORK_CONTEXT_REPAIR and movement.target_repair_id:
        repair = movement.target_repair
        if repair and repair.status in ('received', 'in_progress'):
            return True, _loc(
                building_name=repair.building_name or f'Sửa chữa #{repair.id}',
                region=movement.region_snapshot,
                source_label='Phiếu mượn – sửa chữa',
                extra={'repair_id': repair.id},
            )
        return False, None

    # Fallback: movement still has building/project snapshot and is open
    if movement.building_id or movement.project_id:
        b = movement.building
        p = movement.project
        return True, _loc(
            building_id=b.id if b else None,
            building_name=b.name if b else None,
            project_id=p.id if p else None,
            project_name=p.name if p else None,
            region=movement.region_snapshot or (getattr(b, 'region', None) if b else None),
            source_label='Phiếu mượn – snapshot',
        )
    return False, None


def _pick_with_conflict_rules(candidates, movement):
    """
    candidates: list of loc dicts
    A: match movement.building/project
    B: same region as region_snapshot
    C: ambiguous
    """
    if not candidates:
        return None, []
    # Nhiều việc cùng một nơi (vd. 3 task Điều phối cùng công trình) là một điểm, không phải "Nhiều điểm"
    unique = {}
    for c in candidates:
        key = (c.get('building_id'), c.get('project_id'), c.get('building_name') or c.get('project_name'))
        unique.setdefault(key, c)
    candidates = list(unique.values())
    if len(candidates) == 1:
        return candidates[0], []

    filtered = candidates
    if movement:
        matched = [
            c for c in filtered
            if (movement.building_id and c.get('building_id') == movement.building_id)
            or (movement.project_id and c.get('project_id') == movement.project_id)
        ]
        if matched:
            filtered = matched
        if len(filtered) == 1:
            return filtered[0], []

        region = movement.region_snapshot
        if region:
            region_matched = [c for c in filtered if c.get('region') == region]
            if region_matched:
                filtered = region_matched
            if len(filtered) == 1:
                return filtered[0], []

    return None, filtered


def _movement_project_snapshot_loc(movement, asset=None):
    """
    Snapshot công trình/dự án trên phiếu (hoặc trên thiết bị) — dùng khi Tab Phân công
    bị ambiguous để không hiện "Nhiều điểm".
    """
    if movement and (movement.building_id or movement.project_id):
        b, p = movement.building, movement.project
        return _loc(
            building_id=b.id if b else None,
            building_name=b.name if b else None,
            project_id=p.id if p else None,
            project_name=p.name if p else None,
            region=movement.region_snapshot or (getattr(b, 'region', None) if b else None),
            source_label='Phiếu mượn – dự án',
        )
    if asset and (asset.current_building_id or asset.current_project_id):
        b, p = asset.current_building, asset.current_project
        return _loc(
            building_id=b.id if b else None,
            building_name=b.name if b else None,
            project_id=p.id if p else None,
            project_name=p.name if p else None,
            region=getattr(b, 'region', None) if b else None,
            source_label='Trạng thái lưu trên thiết bị',
        )
    return None


def _daily_staffing_locs(holder_id, d):
    rows = (
        ProjectTaskDailyStaffing.objects
        .filter(user_id=holder_id, work_date=d)
        .select_related('task', 'task__project', 'task__project__building')
    )
    locs = []
    for row in rows:
        project = row.task.project if row.task_id else None
        b = project.building if project else None
        locs.append(_loc(
            building_id=b.id if b else None,
            building_name=b.name if b else None,
            project_id=project.id if project else None,
            project_name=project.name if project else None,
            region=getattr(b, 'region', None) if b else None,
            source_label='Tab Phân công dự án',
            extra={'project_task_id': row.task_id, 'work_date': d.isoformat()},
        ))
    return locs


def _personnel_locs(holder_id, d, work_types=None):
    from app.models import PersonnelTaskDailyStaffing

    qs = PersonnelTask.objects.filter(status__in=ACTIVE_TASK_STATUSES)
    if work_types:
        qs = qs.filter(work_type__in=work_types)
    tasks = (
        qs
        .filter(Q(leader_id=holder_id) | Q(assignments__user_id=holder_id))
        .select_related('building')
        .distinct()
    )
    locs = []
    for task in tasks:
        if not _personnel_overlaps(task, d):
            continue
        # Leader luôn hiện trong khoảng ngày; NV chỉ khi được tick ngày đó (nếu có daily).
        is_leader = task.leader_id == holder_id
        has_daily = PersonnelTaskDailyStaffing.objects.filter(
            personnel_task_id=task.id
        ).exists()
        if has_daily and not is_leader:
            on_day = PersonnelTaskDailyStaffing.objects.filter(
                personnel_task_id=task.id,
                user_id=holder_id,
                work_date=d,
            ).exists()
            if not on_day:
                continue
        b = task.building
        locs.append(_loc(
            building_id=b.id if b else None,
            building_name=b.name if b else None,
            region=getattr(b, 'region', None) if b else None,
            source_label=f'Điều phối – {task.get_work_type_display()}',
            extra={'personnel_task_id': task.id, 'work_type': task.work_type},
        ))
    return locs


def _construction_locs(holder_id, d):
    holder_id = int(holder_id)
    works = list(
        ConstructionWork.objects
        .filter(status__in=ACTIVE_CONSTRUCTION_STATUSES)
        .filter(
            Q(leader_id=holder_id)
            | Q(employee_id=holder_id)
            | Q(assignments__user_id=holder_id)
        )
        .distinct()
    )
    # Bổ sung qua employee_ids JSON
    seen = {w.id for w in works}
    for work in ConstructionWork.objects.filter(status__in=ACTIVE_CONSTRUCTION_STATUSES).exclude(pk__in=seen):
        ids = work.employee_ids or []
        normalized = []
        for x in ids:
            if isinstance(x, dict):
                try:
                    normalized.append(int(x.get('id')))
                except (TypeError, ValueError):
                    pass
            else:
                try:
                    normalized.append(int(x))
                except (TypeError, ValueError):
                    pass
        if holder_id in normalized:
            works.append(work)

    locs = []
    for work in works:
        if not _construction_overlaps(work, d):
            continue
        from app.models import ConstructionWorkDailyStaffing
        is_leader = work.leader_id == holder_id
        has_daily = ConstructionWorkDailyStaffing.objects.filter(
            construction_work_id=work.id
        ).exists()
        if has_daily and not is_leader:
            on_day = ConstructionWorkDailyStaffing.objects.filter(
                construction_work_id=work.id,
                user_id=holder_id,
                work_date=d,
            ).exists()
            if not on_day:
                continue
        locs.append(_loc(
            building_name=work.building_name,
            source_label='Công việc thi công',
            extra={'construction_work_id': work.id},
        ))
    return locs


def _locked_slip_loc(movement, asset):
    """Công trình ghi trên phiếu khi quản lý chọn cố định."""
    if movement.construction_work_id:
        cw = movement.construction_work
        label = (cw.building_name or cw.name) if cw else None
        if label:
            return _loc(
                building_name=label,
                region=movement.region_snapshot,
                source_label='Cố định tại công trình',
                extra={'construction_work_id': movement.construction_work_id},
            )
    building = movement.building
    project = movement.project
    if not building and asset and asset.current_building_id:
        building = asset.current_building
    if not project and asset and asset.current_project_id:
        project = asset.current_project
    if building or project:
        return _loc(
            building_id=building.id if building else None,
            building_name=building.name if building else None,
            project_id=project.id if project else None,
            project_name=project.name if project else None,
            region=movement.region_snapshot or (getattr(building, 'region', None) if building else None),
            source_label='Cố định tại công trình',
        )
    return None


def resolve_asset_live_location(asset, on_date=None):
    """
    Resolve vị trí thiết bị đang allocated theo bảng ưu tiên.
    Returns dict with location_status, priority_used, fields, sources, as_of.
    """
    d = _as_date(on_date)
    as_of = timezone.now().isoformat()

    base = {
        'asset_id': asset.id if asset else None,
        'as_of': as_of,
        'as_of_date': d.isoformat(),
        'location_status': 'unknown',
        'priority_used': 6,
        'context_stale': False,
        'building_id': None,
        'building_name': None,
        'project_id': None,
        'project_name': None,
        'region': None,
        'display_name': None,
        'source_label': None,
        'sources': [],
    }

    if not asset or asset.lifecycle_status not in ALLOCATED_LIFECYCLES:
        if asset and asset.lifecycle_status == EquipmentAsset.LIFECYCLE_IN_STOCK:
            base.update({
                'location_status': 'resolved',
                'priority_used': 0,
                'display_name': 'Trong kho',
                'source_label': 'Kho',
            })
        return base

    movement = None
    if asset.current_movement_id:
        movement = (
            EquipmentMovement.objects
            .select_related(
                'building', 'project', 'personnel_task', 'personnel_task__building',
                'project_task', 'project_task__project', 'project_task__project__building',
                'construction_work', 'target_repair', 'borrower',
            )
            .filter(pk=asset.current_movement_id)
            .first()
        )

    holder_id = asset.current_holder_id or (movement.borrower_id if movement else None)
    location_locked = bool(
        movement
        and movement.status == EquipmentMovement.STATUS_OPEN
        and movement.location_locked
    )
    base['location_locked'] = location_locked

    # --- Priority 1 ---
    if movement:
        ok, loc = _movement_context_valid(movement, d)
        if ok and loc:
            base.update(loc)
            base.update({
                'location_status': 'resolved',
                'priority_used': 1,
                'context_stale': False,
            })
            return base
        if movement.status == EquipmentMovement.STATUS_OPEN:
            base['context_stale'] = True

    if location_locked and movement:
        locked = _locked_slip_loc(movement, asset)
        if locked:
            base.update(locked)
            status = 'stale_context' if base.get('context_stale') else 'resolved'
            base.update({
                'location_status': status,
                'priority_used': 5,
                'location_locked': True,
            })
            return base

    # Bảo trì và thi công không kéo thiết bị sang loại công trình còn lại.
    pinned_maintenance = bool(
        movement
        and movement.status == EquipmentMovement.STATUS_OPEN
        and movement.destination_type == EquipmentMovement.DEST_MAINTENANCE
    )
    pinned_construction = bool(
        movement
        and movement.status == EquipmentMovement.STATUS_OPEN
        and movement.destination_type == EquipmentMovement.DEST_CONSTRUCTION
    )
    pinned_project = bool(
        movement
        and movement.status == EquipmentMovement.STATUS_OPEN
        and movement.destination_type == EquipmentMovement.DEST_PROJECT
    )

    if not holder_id:
        # Priority 5 snapshot only
        if movement and (movement.building_id or movement.project_id):
            b, p = movement.building, movement.project
            base.update(_loc(
                building_id=b.id if b else None,
                building_name=b.name if b else None,
                project_id=p.id if p else None,
                project_name=p.name if p else None,
                region=movement.region_snapshot,
                source_label='Snapshot phiếu mượn',
            ))
            base.update({'location_status': 'resolved', 'priority_used': 5})
            return base
        return base

    # --- Priority 2 (bỏ qua khi xuất bảo trì hoặc thi công hạng mục) ---
    if not pinned_maintenance and not pinned_construction:
        daily = _daily_staffing_locs(holder_id, d)
        picked, amb = _pick_with_conflict_rules(daily, movement)
        if picked:
            base.update(picked)
            base.update({'location_status': 'resolved', 'priority_used': 2})
            return base
        if amb:
            # Xuất dự án đã có công trình/dự án trên phiếu → ưu tiên snapshot, không "Nhiều điểm"
            snapshot = _movement_project_snapshot_loc(movement, asset)
            if snapshot:
                base.update(snapshot)
                base.update({'location_status': 'resolved', 'priority_used': 2, 'sources': amb})
                return base
            base.update({
                'location_status': 'ambiguous',
                'priority_used': 2,
                'sources': amb,
                'display_name': 'Nhiều điểm (Tab Phân công)',
            })
            return base

    # --- Priority 3: bảo trì chỉ theo task bảo trì; thi công không lấy vị trí bảo trì/sự cố ---
    if not pinned_construction and not pinned_project:
        personnel = _personnel_locs(
            holder_id,
            d,
            work_types=('maintenance',) if pinned_maintenance else None,
        )
        picked, amb = _pick_with_conflict_rules(personnel, movement)
        if picked:
            base.update(picked)
            base.update({'location_status': 'resolved', 'priority_used': 3})
            return base
        if amb:
            base.update({
                'location_status': 'ambiguous',
                'priority_used': 3,
                'sources': amb,
                'display_name': 'Nhiều điểm (Điều phối)',
            })
            return base

    # --- Priority 4 (bỏ qua khi xuất bảo trì hoặc dự án) ---
    if not pinned_maintenance and not pinned_project:
        construction = _construction_locs(holder_id, d)
        picked, amb = _pick_with_conflict_rules(construction, movement)
        if picked:
            base.update(picked)
            base.update({'location_status': 'resolved', 'priority_used': 4})
            return base
        if amb:
            base.update({
                'location_status': 'ambiguous',
                'priority_used': 4,
                'sources': amb,
                'display_name': 'Nhiều điểm (Thi công)',
            })
            return base

    # Phiếu thi công: không còn hạng mục khác thì dừng ở hạng mục cuối trên phiếu.
    if pinned_construction and movement and movement.construction_work_id:
        cw = movement.construction_work
        label = (cw.building_name or cw.name) if cw else None
        if label:
            base.update(_loc(
                building_name=label,
                region=movement.region_snapshot,
                source_label='Phiếu mượn – thi công',
                extra={'construction_work_id': movement.construction_work_id},
            ))
            status = 'stale_context' if base.get('context_stale') else 'resolved'
            base.update({'location_status': status, 'priority_used': 5})
            return base

    # --- Priority 5 snapshot ---
    if movement and (movement.building_id or movement.project_id or movement.region_snapshot):
        b, p = movement.building, movement.project
        base.update(_loc(
            building_id=b.id if b else asset.current_building_id,
            building_name=b.name if b else (asset.current_building.name if asset.current_building_id else None),
            project_id=p.id if p else asset.current_project_id,
            project_name=p.name if p else (asset.current_project.name if asset.current_project_id else None),
            region=movement.region_snapshot,
            source_label='Snapshot phiếu mượn',
        ))
        status = 'stale_context' if base.get('context_stale') else 'resolved'
        base.update({'location_status': status, 'priority_used': 5})
        return base

    # Stored current_building as last resort before unknown
    if asset.current_building_id or asset.current_project_id:
        b = asset.current_building
        p = asset.current_project
        base.update(_loc(
            building_id=b.id if b else None,
            building_name=b.name if b else None,
            project_id=p.id if p else None,
            project_name=p.name if p else None,
            region=getattr(b, 'region', None) if b else None,
            source_label='Trạng thái lưu trên thiết bị',
        ))
        base.update({'location_status': 'stale_context' if base['context_stale'] else 'resolved', 'priority_used': 5})
        return base

    base['location_status'] = 'unknown'
    base['priority_used'] = 6
    if base['context_stale']:
        base['location_status'] = 'stale_context'
    return base


def enrich_assets_with_live_location(assets, on_date=None):
    """Return {asset_id: location_dict} for a list/queryset of assets."""
    result = {}
    for asset in assets:
        result[asset.id] = resolve_asset_live_location(asset, on_date=on_date)
    return result
