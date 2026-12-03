"""
Luật «cần xử lý» của Sự cố và Sửa chữa — một nguồn cho danh sách (`?attention=`), thẻ KPI của từng
trang và Tổng quan Bảo trì & Sửa chữa, để số trên thẻ luôn bằng số dòng khi bấm vào.

Sự cố
- Đang mở: chưa Hoàn thành / Đã đóng.
- Quá hạn: đang mở và đã qua hạn xử lý. Hạn = Thời gian kết thúc thực hiện nếu đã phân công có giờ
  kết thúc, nếu không thì thời gian báo + SLA theo mức độ (`INCIDENT_SLA_HOURS`). Dữ liệu thật 2026:
  trung vị xử lý ~6 giờ, 80% xong trong 24 giờ → mức Trung bình = 24 giờ.
- Chưa phân công: đang mở mà chưa có người phụ trách.
- Ưu tiên cao: đang mở, mức Cao / Khẩn cấp.
- Lặp lại: cùng công trình + hệ thống có ≥ 2 sự cố trong `REPEAT_WINDOW_DAYS` ngày gần nhất
  (gợi ý kiểm tra gốc / đề xuất sửa chữa).

Sửa chữa
- Đang mở: Chờ thực hiện / Đang làm (`received`, `in_progress` lọc riêng từng trạng thái, không theo kỳ).
- Quá hạn: đang mở và đã qua Ngày dự kiến kết thúc.
- Chưa hẹn ngày: đang mở mà chưa có Ngày dự kiến kết thúc.
- Chưa giao người: đang mở, chưa có người phụ trách lẫn người xử lý.
- Chờ trả khách: Hoàn thành, sửa tại công ty (thiết bị còn ở công ty).
- Thu phí chưa nhập giá: có thu phí, đã Hoàn thành / Đã trả mà chưa có chi phí thực tế.
"""
from __future__ import annotations

from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone

OPEN_INCIDENT_STATUSES = ('open', 'pending', 'in_progress', 'transferred')
CLOSED_INCIDENT_STATUSES = ('resolved', 'closed')
INCIDENT_SLA_HOURS = {'urgent': 4, 'high': 8, 'medium': 24, 'low': 72}
DEFAULT_SLA_HOURS = INCIDENT_SLA_HOURS['medium']
REPEAT_WINDOW_DAYS = 90

OPEN_REPAIR_STATUSES = ('received', 'in_progress')
DONE_REPAIR_STATUSES = ('completed', 'returned')

INCIDENT_ATTENTIONS = ('open', 'overdue', 'unassigned', 'urgent', 'repeat')
REPAIR_ATTENTIONS = ('open', 'received', 'in_progress', 'overdue', 'no_due', 'unassigned', 'not_returned', 'no_cost')


# ---------------------------------------------------------------------------
# Sự cố
# ---------------------------------------------------------------------------

def incident_open_q() -> Q:
    return Q(status__in=OPEN_INCIDENT_STATUSES)


def incident_overdue_q(now=None) -> Q:
    """Đang mở và đã qua hạn xử lý (giờ kết thúc đã phân công, hoặc thời gian báo + SLA)."""
    now = now or timezone.now()
    by_sla = Q()
    for priority, hours in INCIDENT_SLA_HOURS.items():
        by_sla |= Q(priority=priority, reported_at__lt=now - timedelta(hours=hours))
    by_sla |= (
        ~Q(priority__in=list(INCIDENT_SLA_HOURS))
        & Q(reported_at__lt=now - timedelta(hours=DEFAULT_SLA_HOURS))
    )
    return incident_open_q() & (
        Q(execution_end__isnull=False, execution_end__lt=now)
        | (Q(execution_end__isnull=True) & by_sla)
    )


def incident_unassigned_q() -> Q:
    return incident_open_q() & Q(leader__isnull=True)


def incident_urgent_q() -> Q:
    return incident_open_q() & Q(priority__in=('high', 'urgent'))


def repeat_pairs(qs, now=None) -> list:
    """[(building_id, system_type_id, số lần)] có ≥ 2 sự cố trong cửa sổ lặp lại."""
    now = now or timezone.now()
    rows = (
        qs.filter(reported_at__gte=now - timedelta(days=REPEAT_WINDOW_DAYS))
        .values('building_id', 'system_type_id')
        .annotate(n=Count('id'))
        .filter(n__gte=2)
        .order_by('-n')
    )
    return [(r['building_id'], r['system_type_id'], r['n']) for r in rows]


def incident_repeat_q(qs, now=None) -> Q:
    now = now or timezone.now()
    pairs = repeat_pairs(qs, now)
    if not pairs:
        return Q(pk__in=[])
    pair_q = Q()
    for building_id, system_type_id, _n in pairs:
        pair_q |= Q(building_id=building_id, system_type_id=system_type_id)
    return pair_q & Q(reported_at__gte=now - timedelta(days=REPEAT_WINDOW_DAYS))


# Lộ trình E11 (2026-12-03): việc xử lý gốc cho sự cố lặp lại = một Sự cố thường, nhận biết bằng tiền tố của
# «Mô tả lỗi» (tiêu đề Sự cố là mã tự cấp nên không dùng) — không thêm loại phiếu / bảng mới.
ROOT_CAUSE_PREFIX = 'Xử lý gốc:'


def repeat_groups(qs, now=None) -> list:
    """Nhóm lặp lại theo công trình + hệ thống (cùng `repeat_pairs` → tổng `count` = `attention.repeat`):
    số lần, lần gần nhất, người xử lý gần nhất, mã các sự cố, việc xử lý gốc đang mở (nếu có)."""
    now = now or timezone.now()
    pairs = repeat_pairs(qs, now)
    if not pairs:
        return []
    since = now - timedelta(days=REPEAT_WINDOW_DAYS)
    rows = list(
        qs.filter(incident_repeat_q(qs, now))
        .select_related('building', 'system_type', 'leader')
        .order_by('-reported_at')
    )
    roots = {}
    for inc in qs.filter(incident_open_q(), error_description__startswith=ROOT_CAUSE_PREFIX).order_by('-reported_at'):
        roots.setdefault((inc.building_id, inc.system_type_id), {
            'id': inc.id, 'title': inc.title, 'status': inc.status,
        })
    groups = []
    for building_id, system_type_id, n in pairs:
        items = [r for r in rows if r.building_id == building_id and r.system_type_id == system_type_id
                 and r.reported_at and r.reported_at >= since]
        if not items:
            continue
        last = items[0]
        groups.append({
            'key': f'{building_id}:{system_type_id}',
            'building_id': building_id,
            'building_name': last.building.name if last.building_id else '',
            'system_type_id': system_type_id,
            'system_type_name': last.system_type.name if last.system_type_id else '',
            'count': n,
            'last_reported_at': last.reported_at,
            'last_leader_name': next(
                (r.leader.full_name for r in items if r.leader_id and r.leader), None),
            'incidents': [{'id': r.id, 'title': r.title, 'status': r.status} for r in items],
            'root_task': roots.get((building_id, system_type_id)),
        })
    groups.sort(key=lambda g: (-g['count'], g['building_name']))
    return groups


def filter_incidents_attention(qs, attention, now=None):
    now = now or timezone.now()
    if attention == 'open':
        return qs.filter(incident_open_q())
    if attention == 'overdue':
        return qs.filter(incident_overdue_q(now))
    if attention == 'unassigned':
        return qs.filter(incident_unassigned_q())
    if attention == 'urgent':
        return qs.filter(incident_urgent_q())
    if attention == 'repeat':
        return qs.filter(incident_repeat_q(qs, now))
    return qs


def incident_attention_counts(qs, now=None) -> dict:
    """Việc tồn đọng (không theo kỳ) — mọi số ứng với một `?attention=` của danh sách."""
    now = now or timezone.now()
    agg = qs.aggregate(
        open=Count('id', filter=incident_open_q()),
        overdue=Count('id', filter=incident_overdue_q(now)),
        unassigned=Count('id', filter=incident_unassigned_q()),
        urgent=Count('id', filter=incident_urgent_q()),
        pending=Count('id', filter=Q(status__in=('pending', 'transferred'))),
        in_progress=Count('id', filter=Q(status='in_progress')),
    )
    pairs = repeat_pairs(qs, now)
    agg['repeat'] = sum(n for _b, _s, n in pairs)
    agg['repeat_pairs'] = len(pairs)
    return {k: agg[k] or 0 for k in agg}


def incident_deadline(incident):
    """Hạn xử lý của một sự cố (datetime) — cùng luật với `incident_overdue_q`."""
    if incident.execution_end:
        return incident.execution_end
    if not incident.reported_at:
        return None
    hours = INCIDENT_SLA_HOURS.get(incident.priority, DEFAULT_SLA_HOURS)
    return incident.reported_at + timedelta(hours=hours)


# ---------------------------------------------------------------------------
# Sửa chữa
# ---------------------------------------------------------------------------

def repair_open_q() -> Q:
    return Q(status__in=OPEN_REPAIR_STATUSES)


def repair_overdue_q(now=None) -> Q:
    now = now or timezone.now()
    return repair_open_q() & Q(expected_return_date__isnull=False, expected_return_date__lt=now)


def repair_no_due_q() -> Q:
    return repair_open_q() & Q(expected_return_date__isnull=True)


def repair_not_returned_q() -> Q:
    return Q(status='completed', repair_location='at_company')


# Lộ trình E3 (2026-12-03): chờ trả khách quá RETURN_WAIT_DAYS ngày (tính từ «Hoàn thành lúc» = actual_return_date)
RETURN_WAIT_DAYS = 3


def repair_return_overdue_q(now=None) -> Q:
    now = now or timezone.now()
    return repair_not_returned_q() & Q(
        actual_return_date__isnull=False, actual_return_date__lt=now - timedelta(days=RETURN_WAIT_DAYS),
    )


def return_wait(repair, now=None) -> dict:
    """{'days': số ngày đã chờ trả (None khi không chờ), 'overdue': quá RETURN_WAIT_DAYS} — cùng luật not_returned."""
    if repair.status != 'completed' or repair.repair_location != 'at_company' or not repair.actual_return_date:
        return {'days': None, 'overdue': False}
    now = now or timezone.now()
    waited = now - repair.actual_return_date
    return {'days': max(0, waited.days), 'overdue': waited > timedelta(days=RETURN_WAIT_DAYS)}


def repair_no_cost_q() -> Q:
    return Q(is_chargeable=True, status__in=DONE_REPAIR_STATUSES) & (
        Q(actual_cost__isnull=True) | Q(actual_cost__lte=0)
    )


def _unassigned_repair_ids(qs) -> list:
    """Không có người phụ trách lẫn người xử lý (JSON rỗng) — lọc bằng Python vì JSON rỗng khó so trên MySQL."""
    rows = qs.filter(repair_open_q(), leader__isnull=True).values_list('id', 'assigned_to_ids')
    return [pk for pk, ids in rows if not ids]


def filter_repairs_attention(qs, attention, now=None):
    now = now or timezone.now()
    if attention == 'open':
        return qs.filter(repair_open_q())
    if attention in ('received', 'in_progress'):
        return qs.filter(status=attention)
    if attention == 'overdue':
        return qs.filter(repair_overdue_q(now))
    if attention == 'no_due':
        return qs.filter(repair_no_due_q())
    if attention == 'unassigned':
        return qs.filter(pk__in=_unassigned_repair_ids(qs))
    if attention == 'not_returned':
        return qs.filter(repair_not_returned_q())
    if attention == 'no_cost':
        return qs.filter(repair_no_cost_q())
    return qs


def repair_attention_counts(qs, now=None) -> dict:
    now = now or timezone.now()
    agg = qs.aggregate(
        open=Count('id', filter=repair_open_q()),
        received=Count('id', filter=Q(status='received')),
        in_progress=Count('id', filter=Q(status='in_progress')),
        overdue=Count('id', filter=repair_overdue_q(now)),
        no_due=Count('id', filter=repair_no_due_q()),
        not_returned=Count('id', filter=repair_not_returned_q()),
        not_returned_overdue=Count('id', filter=repair_return_overdue_q(now)),
        no_cost=Count('id', filter=repair_no_cost_q()),
    )
    out = {k: agg[k] or 0 for k in agg}
    out['unassigned'] = len(_unassigned_repair_ids(qs))
    return out
