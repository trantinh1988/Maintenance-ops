"""
Phiếu mượn đang mở cần thủ kho chú ý.

Nguyên tắc: phiếu mượn là nguồn sự thật về ai giữ, ở đâu, hạn khi nào. Lịch phân công
không tự sửa phiếu; nó chỉ cho biết việc trên phiếu đã xong chưa và người giữ hôm nay
đang làm ở đâu (gợi ý "Theo lịch"), để thủ kho quyết định thu hồi, chuyển hay gia hạn.
"""
from __future__ import annotations

from django.utils import timezone

from app.models import EquipmentMovement, Incident

ATTENTION_OVERDUE = 'overdue'
ATTENTION_WORK_DONE = 'work_done'
ATTENTION_HOLDER_INACTIVE = 'holder_inactive'
ATTENTION_LABELS = {
    ATTENTION_OVERDUE: 'Quá hạn trả',
    ATTENTION_WORK_DONE: 'Việc đã xong, chưa trả',
    ATTENTION_HOLDER_INACTIVE: 'Người giữ đã nghỉ / ngừng',
}

DONE_PERSONNEL = {'completed', 'done', 'cancelled', 'inactive'}
DONE_CONSTRUCTION = {'completed', 'cancelled'}
DONE_REPAIR = {'completed', 'returned', 'cancelled'}
DONE_PROJECT = {'accepted', 'closed', 'cancelled'}
DONE_INCIDENT = {'resolved', 'closed'}

# Nguồn vị trí "theo lịch" trong resolve_asset_live_location (2 = lưới ngày, 3 = Điều phối, 4 = thi công)
SCHEDULE_PRIORITIES = (2, 3, 4)


def work_done(movement, incident_status=None):
    """Việc mà phiếu xuất cho đã kết thúc (hoàn thành / hủy)."""
    if movement.personnel_task_id and movement.personnel_task:
        return movement.personnel_task.status in DONE_PERSONNEL
    if movement.construction_work_id and movement.construction_work:
        return movement.construction_work.status in DONE_CONSTRUCTION
    if movement.target_repair_id and movement.target_repair:
        return movement.target_repair.status in DONE_REPAIR
    if movement.destination_type == EquipmentMovement.DEST_PROJECT and movement.project_id and movement.project:
        return movement.project.status in DONE_PROJECT
    if movement.destination_type == EquipmentMovement.DEST_INCIDENT and incident_status:
        return incident_status in DONE_INCIDENT
    return False


def holder_inactive(movement):
    user = movement.borrower
    return bool(user) and ((user.status or '') != 'active' or bool(getattr(user, 'is_terminated', False)))


def incident_statuses(movements):
    """{incident_id: status} cho phiếu xuất sự cố chọn trực tiếp (work_context_id = id sự cố)."""
    ids = {
        m.work_context_id for m in movements
        if m.destination_type == EquipmentMovement.DEST_INCIDENT
        and m.work_context_type == EquipmentMovement.WORK_CONTEXT_AD_HOC
        and m.work_context_id
    }
    if not ids:
        return {}
    return dict(Incident.objects.filter(pk__in=ids).values_list('id', 'status'))


def attention_codes(movement, *, now=None, incident_status=None):
    if movement.status != EquipmentMovement.STATUS_OPEN:
        return []
    now = now or timezone.now()
    codes = []
    if movement.expected_return_at and movement.expected_return_at < now:
        codes.append(ATTENTION_OVERDUE)
    if work_done(movement, incident_status):
        codes.append(ATTENTION_WORK_DONE)
    if holder_inactive(movement):
        codes.append(ATTENTION_HOLDER_INACTIVE)
    return codes


def open_movements_qs():
    return (
        EquipmentMovement.objects
        .filter(status=EquipmentMovement.STATUS_OPEN, asset__status='active')
        .select_related(
            'asset', 'borrower', 'personnel_task', 'construction_work', 'target_repair',
            'project', 'building',
        )
    )


def attention_summary():
    """Số phiếu đang mở theo từng loại cần chú ý (cho thẻ số liệu)."""
    rows = list(open_movements_qs())
    incidents = incident_statuses(rows)
    now = timezone.now()
    summary = {ATTENTION_OVERDUE: 0, ATTENTION_WORK_DONE: 0, ATTENTION_HOLDER_INACTIVE: 0, 'any': 0}
    for m in rows:
        codes = attention_codes(m, now=now, incident_status=incidents.get(m.work_context_id))
        for code in codes:
            summary[code] += 1
        if codes:
            summary['any'] += 1
    return summary


def slip_place(movement):
    from app.services.warehouse_service import resolve_movement_building_name

    place = resolve_movement_building_name(movement)
    if not place and movement.project_id and movement.project:
        place = movement.project.name
    return place or ''


def schedule_hint(asset, movement):
    """Nơi người giữ đang làm hôm nay theo lịch, khi khác nơi ghi trên phiếu. Không có thì None."""
    from app.services.staff_presence_service import resolve_asset_live_location

    if movement.location_locked or movement.destination_type == EquipmentMovement.DEST_PERSONAL:
        return None
    live = resolve_asset_live_location(asset)
    if live.get('priority_used') not in SCHEDULE_PRIORITIES or live.get('location_status') != 'resolved':
        return None
    name = (live.get('display_name') or '').strip()
    if not name or name == slip_place(movement):
        return None
    return name
