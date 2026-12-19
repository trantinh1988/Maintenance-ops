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

**4 bước của một việc bảo trì** (một nguồn cho thẻ bước Điều phối, Kế hoạch, Tổng quan, Dashboard —
FE mirror `maintenanceQueueModel.maintenanceStepFromParts`; tuần tự, không nhảy bước):
   - `step_scheduled` Lên lịch = đã lưu, lưới phân công theo ngày chưa có ai (= `no_staff`, kể cả đã tới ngày);
   - `step_staffed` Có người làm = lưới có người, chưa tới ngày bắt đầu;
   - `step_working` Đang làm = lưới có người + đã tới ngày bắt đầu, chưa xác nhận Hoàn thành;
   - `step_done` Hoàn thành = đã xác nhận, ngày kết thúc trong tháng này (thẻ đếm tháng này).
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Iterable, Optional

from django.db.models import Exists, OuterRef, Q
from django.utils import timezone

ACTIVE_TASK_STATUSES = ('in_progress', 'active')
UPCOMING_DAYS = 7
STEP_ATTENTIONS = ('step_scheduled', 'step_staffed', 'step_working', 'step_done')
TASK_ATTENTIONS = ('active', 'today', 'upcoming', 'late', 'no_staff') + STEP_ATTENTIONS
NEED_LIST_LIMIT = 200


def _no_staff_exists():
    from app.models import PersonnelTaskDailyStaffing

    return Exists(PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=OuterRef('pk')))


def has_staff_exists():
    """Annotation: việc có ít nhất một ô trên lưới phân công theo ngày."""
    return _no_staff_exists()


def staffed_task_ids(task_ids: Iterable) -> set:
    """Id việc (trong `task_ids`) có người trên lưới phân công theo ngày — một truy vấn."""
    from app.models import PersonnelTaskDailyStaffing

    ids = {int(i) for i in task_ids if i}
    if not ids:
        return set()
    return set(
        PersonnelTaskDailyStaffing.objects.filter(personnel_task_id__in=ids)
        .values_list('personnel_task_id', flat=True).distinct()
    )


def _day_start(d: date):
    """Mốc 00:00 giờ địa phương (không dùng __date: MySQL thiếu bảng múi giờ → CONVERT_TZ NULL)."""
    dt = datetime.combine(d, time.min)
    return timezone.make_aware(dt) if timezone.is_aware(timezone.now()) else dt


def _step_qs(qs, attention: str, today: date):
    active = qs.filter(status__in=ACTIVE_TASK_STATUSES)
    tomorrow = _day_start(today + timedelta(days=1))
    if attention == 'step_scheduled':
        return active.filter(~_no_staff_exists())
    if attention == 'step_staffed':
        return active.filter(_no_staff_exists()).filter(
            Q(execution_date__isnull=True) | Q(execution_date__gte=tomorrow)
        )
    if attention == 'step_working':
        return active.filter(_no_staff_exists()).filter(execution_date__lt=tomorrow)
    if attention == 'step_done':
        month_start = _day_start(today.replace(day=1))
        next_month = _day_start((today.replace(day=28) + timedelta(days=4)).replace(day=1))
        return qs.filter(status='completed', end_date__gte=month_start, end_date__lt=next_month)
    return qs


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
    if attention in STEP_ATTENTIONS:
        return _step_qs(qs, attention, today or date.today())
    q = task_attention_q(attention, today)
    return qs.filter(q) if q is not None else qs


def task_attention_counts(qs, today: Optional[date] = None) -> dict:
    today = today or date.today()
    out = {}
    for key in TASK_ATTENTIONS:
        out[key] = filter_tasks_attention(qs, key, today).values('pk').distinct().count()
    return out


def task_attention_building_counts(qs, today: Optional[date] = None) -> dict:
    """Cùng các thẻ của `task_attention_counts` nhưng đếm công trình khác nhau (một công trình nhiều hệ
    thống / đợt = 1) — thẻ Điều phối đếm thống nhất theo công trình như Bảo trì quá hạn / Tới hạn."""
    today = today or date.today()
    out = {}
    for key in TASK_ATTENTIONS:
        out[key] = (
            filter_tasks_attention(qs, key, today).exclude(building_id__isnull=True)
            .values('building_id').distinct().count()
        )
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
    task_qs = maintenance_task_queryset(user)
    tasks = task_attention_counts(task_qs, today)
    payload = {
        'today': today.isoformat(),
        'due_days': DUE_DAYS,
        'upcoming_days': UPCOMING_DAYS,
        'tasks': tasks,
        # Cùng các thẻ, đếm công trình (một công trình nhiều hệ thống = 1)
        'task_buildings': task_attention_building_counts(task_qs, today),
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
        'scheduled_buildings': summary['scheduled_buildings'],
    }
    payload['need'] = need[:NEED_LIST_LIMIT]
    payload['rows'] = rows
    return payload
