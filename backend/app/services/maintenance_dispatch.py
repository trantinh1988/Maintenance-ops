"""
Số liệu cho trang Bảo trì (Điều phối) và khối Bảo trì của Tổng quan Bảo trì & Sửa chữa.

Hai câu hỏi người điều phối cần trả lời mỗi sáng:
1. **Đợt nào cần điều phối?** — đợt Quá hạn / Tới hạn chưa có việc trên Điều phối. Lấy từ
   `maintenance_overview.schedule_states` (cùng luật tới hạn / quá hạn với Kế hoạch, Tổng quan bảo trì),
   nên số "cần điều phối" ở đây luôn khớp tab Tới hạn / Quá hạn của Kế hoạch.
2. **Việc đã điều phối đang thế nào?** — đếm trên PersonnelTask bảo trì (cùng `?attention=` của danh sách):
   - `active`: Đang thực hiện (gồm `active` đời cũ);
   - `today`: đang thực hiện và hôm nay nằm trong khoảng ngày làm;
   - `upcoming`: đang thực hiện, bắt đầu trong 7 ngày tới;
   - `late`: đã qua ngày kết thúc mà chưa xác nhận Hoàn thành;
   - `no_staff`: đang thực hiện mà chưa có ai trên lưới phân công theo ngày.
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Optional

from django.db.models import Exists, OuterRef, Q

ACTIVE_TASK_STATUSES = ('in_progress', 'active')
UPCOMING_DAYS = 7
TASK_ATTENTIONS = ('active', 'today', 'upcoming', 'late', 'no_staff')
NEED_LIST_LIMIT = 200


def _no_staff_exists():
    from app.models import PersonnelTaskDailyStaffing

    return Exists(PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=OuterRef('pk')))


def task_attention_q(attention: str, today: Optional[date] = None) -> Optional[Q]:
    today = today or date.today()
    active = Q(status__in=ACTIVE_TASK_STATUSES)
    if attention == 'active':
        return active
    if attention == 'today':
        return active & Q(execution_date__date__lte=today) & (
            Q(end_date__isnull=True, execution_date__date__gte=today) | Q(end_date__date__gte=today)
        )
    if attention == 'upcoming':
        return active & Q(
            execution_date__date__gt=today,
            execution_date__date__lte=today + timedelta(days=UPCOMING_DAYS),
        )
    if attention == 'late':
        return active & (
            Q(end_date__isnull=False, end_date__date__lt=today)
            | Q(end_date__isnull=True, execution_date__date__lt=today)
        )
    return None


def filter_tasks_attention(qs, attention: str, today: Optional[date] = None):
    if attention == 'no_staff':
        return qs.filter(status__in=ACTIVE_TASK_STATUSES).filter(~_no_staff_exists())
    q = task_attention_q(attention, today)
    return qs.filter(q) if q is not None else qs


def task_attention_counts(qs, today: Optional[date] = None) -> dict:
    today = today or date.today()
    out = {}
    for key in TASK_ATTENTIONS:
        out[key] = filter_tasks_attention(qs, key, today).values('pk').distinct().count()
    return out


def maintenance_task_queryset(user):
    from app.models import PersonnelTask
    from app.services.technician_work_access import filter_maintenance_queryset_for_user

    return filter_maintenance_queryset_for_user(
        PersonnelTask.objects.filter(work_type='maintenance', from_execution_plan=False),
        user,
    )


def need_dispatch_rows(states: list, tree: dict) -> list:
    """
    Mọi đợt Quá hạn / Tới hạn (cùng tập với tab Quá hạn / Tới hạn của Kế hoạch), kể cả đợt đã có việc
    trên Điều phối (`scheduled`, ngày làm `task_start`, việc `task_id`) — FE đánh dấu "Đã lên lịch".
    Quá hạn lâu nhất lên đầu.
    """
    rows = []
    for r in states:
        if r['state'] not in ('overdue', 'due'):
            continue
        info = tree.get(r['building_id']) or {}
        rows.append({
            'building_id': r['building_id'],
            'building_name': r['building_name'],
            'zone_name': info.get('zone_name') or r.get('zone_name'),
            'category_name': info.get('category_name'),
            'system_type_id': r['system_type_id'],
            'system_type_name': r['system_type_name'],
            'state': r['state'],
            'dot': r['dot'],
            'total_dots': r['total_dots'],
            'due_date': r['due_date'],
            'days': r['days'],
            'missed': r['missed'],
            'cycle_months': r['cycle_months'],
            'last_done_date': r['last_done_date'],
            'schedule_id': r['schedule_id'],
            'scheduled': bool(r.get('scheduled')),
            'task_start': r.get('task_start'),
            'task_id': r.get('dot_task_id'),
            'leader_name': r.get('dot_leader'),
        })
    rows.sort(key=lambda x: (0 if x['state'] == 'overdue' else 1, x['scheduled'],
                             x['days'] if x['days'] is not None else 0, x['building_name'] or ''))
    return rows


def build_dispatch_summary(user, today: Optional[date] = None, can_view_rounds: bool = True) -> dict:
    from app.services.maintenance_overview import (
        DUE_DAYS,
        compliance_summary,
        load_batches,
        load_building_tree,
        schedule_states,
    )

    today = today or date.today()
    tasks = task_attention_counts(maintenance_task_queryset(user), today)
    payload = {
        'today': today.isoformat(),
        'due_days': DUE_DAYS,
        'upcoming_days': UPCOMING_DAYS,
        'tasks': tasks,
        'rounds': None,
        'need': [],
    }
    if not can_view_rounds:
        return payload

    states = schedule_states(load_batches(), today)
    rows = need_dispatch_rows(states, load_building_tree())
    need = [r for r in rows if not r['scheduled']]
    summary = compliance_summary(states)
    # need_* = chưa có việc trên Điều phối; overdue_* / due_* = toàn bộ (đúng số trang Kế hoạch)
    payload['rounds'] = {
        'need_total': len(need),
        'need_buildings': len({r['building_id'] for r in need}),
        'need_overdue': sum(1 for r in need if r['state'] == 'overdue'),
        'need_due': sum(1 for r in need if r['state'] == 'due'),
        'need_overdue_buildings': len({r['building_id'] for r in need if r['state'] == 'overdue'}),
        'need_due_buildings': len({r['building_id'] for r in need if r['state'] == 'due'}),
        'overdue_buildings': summary['overdue_buildings'],
        'overdue_systems': summary['overdue_systems'],
        'due_systems': summary['due_systems'],
        'overdue_unplanned_buildings': summary['overdue_unplanned_buildings'],
        'overdue_scheduled_buildings': summary['overdue_scheduled_buildings'],
        'due_buildings': summary['due_buildings'],
        'in_progress_buildings': summary['in_progress_buildings'],
        'in_progress_started_buildings': summary['in_progress_started_buildings'],
    }
    payload['need'] = need[:NEED_LIST_LIMIT]
    payload['rows'] = rows
    return payload
