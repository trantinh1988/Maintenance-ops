"""
Tổng quan «Bảo trì & Sửa chữa» — GET /api/incidents-repairs-overview/?year=&month=

Một màn hình trả lời 4 câu hỏi của người điều hành:
1. Việc gì đang tồn đọng / quá hạn? (thẻ KPI + "Cần xử lý" — không phụ thuộc kỳ, vì việc tồn từ tháng
   trước vẫn phải xử lý);
2. Việc gì đang mở cần theo dõi? (sự cố đang mở theo hạn, sửa chữa đang mở theo ngày hẹn, đợt bảo trì
   cần điều phối);
3. Kỳ này làm được bao nhiêu, nhanh hay chậm? (số nhận / xong trong kỳ, thời gian xử lý, tỷ lệ đúng hạn);
4. Ở đâu phát sinh nhiều, có lặp lại không, doanh thu ra sao? (top công trình, sự cố lặp lại, doanh thu
   theo tháng).

Luật tồn đọng / quá hạn lấy từ `incidents_repairs_kpi` (Sự cố, Sửa chữa) và `maintenance_dispatch`
(Bảo trì) — cùng hàm với `?attention=` của từng danh sách, nên bấm thẻ luôn ra đúng số dòng.
"""
from __future__ import annotations

import statistics
from datetime import timedelta
from typing import Optional

from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce, ExtractMonth
from django.utils import timezone

OPEN_LIST_LIMIT = 8
TOP_LIMIT = 5


def _period_q(field: str, year: int, month: Optional[int]) -> Q:
    q = Q(**{f'{field}__year': year})
    if month:
        q &= Q(**{f'{field}__month': month})
    return q


def _month_series(qs, field: str, year: int, value=None, distinct=None) -> list:
    """[{month, count, value?}] đủ 12 tháng của năm. `distinct` = đếm giá trị khác nhau (vd. building_id)."""
    rows = qs.filter(**{f'{field}__year': year}).annotate(m=ExtractMonth(field)).values('m')
    counter = Count(distinct, distinct=True) if distinct else Count('id')
    rows = rows.annotate(count=counter, **({'value': Sum(value)} if value else {}))
    by_m = {r['m']: r for r in rows}
    out = []
    for m in range(1, 13):
        r = by_m.get(m) or {}
        item = {'month': m, 'count': r.get('count') or 0}
        if value:
            item['value'] = float(r.get('value') or 0)
        out.append(item)
    return out


def _hours(delta) -> float:
    return round(delta.total_seconds() / 3600, 1)


# ---------------------------------------------------------------------------
# Sự cố
# ---------------------------------------------------------------------------

def incident_open_list(base, now, limit: int = OPEN_LIST_LIMIT) -> list:
    """Sự cố đang mở, quá hạn lên đầu rồi theo hạn gần nhất (dùng chung với Dashboard)."""
    from app.services.incidents_repairs_kpi import incident_deadline, incident_open_q

    open_rows = list(
        base.filter(incident_open_q())
        .select_related('building', 'system_type', 'leader')
        .only('id', 'title', 'status', 'priority', 'reported_at', 'execution_start', 'execution_end',
              'building__name', 'system_type__name', 'leader__full_name', 'leader__username')
    )
    open_list = []
    for i in open_rows:
        deadline = incident_deadline(i)
        open_list.append({
            'id': i.id,
            'title': i.title,
            'status': i.status,
            'priority': i.priority,
            'building_name': i.building.name if i.building_id else '',
            'system_type_name': i.system_type.name if i.system_type_id else '',
            'leader_name': (i.leader.full_name or i.leader.username) if i.leader_id else None,
            'reported_at': i.reported_at.isoformat() if i.reported_at else None,
            'deadline': deadline.isoformat() if deadline else None,
            'overdue': bool(deadline and deadline < now),
            'age_hours': _hours(now - i.reported_at) if i.reported_at else None,
        })
    open_list.sort(key=lambda x: (not x['overdue'], x['deadline'] or '9999'))
    return open_list[:limit]


def _incident_block(user, year, month, now) -> dict:
    from app.models import Incident
    from app.services.incidents_repairs_kpi import (
        CLOSED_INCIDENT_STATUSES,
        INCIDENT_SLA_HOURS,
        REPEAT_WINDOW_DAYS,
        incident_attention_counts,
        incident_deadline,
        repeat_pairs,
    )
    from app.services.technician_work_access import filter_led_queryset

    base = filter_led_queryset(Incident.objects.all(), user, 'leader_id')
    period = base.filter(_period_q('reported_at', year, month))
    by_status = {r['status']: r['n'] for r in period.values('status').annotate(n=Count('id'))}
    by_priority = {r['priority']: r['n'] for r in period.values('priority').annotate(n=Count('id'))}

    # Xử lý xong trong kỳ: thời gian xử lý, tỷ lệ đúng hạn (so với hạn cùng luật Quá hạn)
    resolved = list(
        base.filter(status__in=CLOSED_INCIDENT_STATUSES, resolved_at__isnull=False)
        .filter(_period_q('resolved_at', year, month))
        .only('id', 'reported_at', 'resolved_at', 'execution_end', 'priority')
    )
    durations = [_hours(i.resolved_at - i.reported_at) for i in resolved if i.reported_at]
    on_time = sum(
        1 for i in resolved if (incident_deadline(i) is None or i.resolved_at <= incident_deadline(i))
    )

    top_buildings = [
        {'building_id': r['building_id'], 'building_name': r['building__name'] or f"#{r['building_id']}",
         'count': r['n']}
        for r in period.values('building_id', 'building__name').annotate(n=Count('id')).order_by('-n')[:TOP_LIMIT]
    ]
    top_systems = [
        {'system_type_id': r['system_type_id'], 'system_type_name': r['system_type__name'] or '—', 'count': r['n']}
        for r in period.values('system_type_id', 'system_type__name').annotate(n=Count('id')).order_by('-n')[:TOP_LIMIT]
    ]

    pairs = repeat_pairs(base, now)[:TOP_LIMIT]
    names = {}
    if pairs:
        pair_q = Q()
        for b, s, _n in pairs:
            pair_q |= Q(building_id=b, system_type_id=s)
        for r in base.filter(pair_q).values('building_id', 'building__name', 'system_type_id',
                                            'system_type__name').distinct():
            names[(r['building_id'], r['system_type_id'])] = (r['building__name'], r['system_type__name'])
    repeat = [
        {
            'building_id': b,
            'building_name': (names.get((b, s)) or ('', ''))[0] or f'#{b}',
            'system_type_id': s,
            'system_type_name': (names.get((b, s)) or ('', ''))[1] or '—',
            'count': n,
        }
        for b, s, n in pairs
    ]


    return {
        'received': period.count(),
        'by_status': by_status,
        'by_priority': by_priority,
        'resolved': len(resolved),
        'resolved_on_time': on_time,
        'on_time_rate': round(on_time * 100 / len(resolved)) if resolved else None,
        'median_hours': round(statistics.median(durations), 1) if durations else None,
        'attention': incident_attention_counts(base, now),
        'top_buildings': top_buildings,
        'top_systems': top_systems,
        'repeat': repeat,
        'repeat_window_days': REPEAT_WINDOW_DAYS,
        'sla_hours': INCIDENT_SLA_HOURS,
        'open_list': incident_open_list(base, now),
        'by_month': _month_series(base, 'reported_at', year),
    }


# ---------------------------------------------------------------------------
# Sửa chữa + doanh thu
# ---------------------------------------------------------------------------

def repair_open_list(base, now, limit: int = OPEN_LIST_LIMIT) -> list:
    """Phiếu sửa chữa đang mở, quá hẹn lên đầu rồi theo ngày hẹn (dùng chung với Dashboard)."""
    from app.services.incidents_repairs_kpi import repair_open_q

    open_list = []
    for r in base.filter(repair_open_q()).only(
        'id', 'description', 'equipment_name', 'model', 'serial_number', 'building_name', 'status',
        'repair_location', 'receive_date', 'expected_return_date', 'leader_id', 'assigned_to_ids',
    ):
        due = r.expected_return_date
        open_list.append({
            'id': r.id,
            'description': r.description,
            'equipment_name': r.equipment_name,
            'model': r.model,
            'serial_number': r.serial_number,
            'building_name': r.building_name,
            'status': r.status,
            'repair_location': r.repair_location,
            'receive_date': r.receive_date.isoformat() if r.receive_date else None,
            'expected_return_date': due.isoformat() if due else None,
            'overdue': bool(due and due < now),
            'unassigned': not r.leader_id and not r.assigned_to_ids,
        })
    open_list.sort(key=lambda x: (not x['overdue'], x['expected_return_date'] or '9999'))
    return open_list[:limit]


def _repair_block(user, year, month, now) -> dict:
    from app.models import Repair
    from app.services.incidents_repairs_kpi import (
        DONE_REPAIR_STATUSES,
        repair_attention_counts,
    )
    from app.services.technician_work_access import filter_repairs_queryset_for_user

    base = filter_repairs_queryset_for_user(Repair.objects.all(), user)
    period = base.filter(_period_q('receive_date', year, month))
    by_status = {r['status']: r['n'] for r in period.values('status').annotate(n=Count('id'))}
    by_location = {
        (r['repair_location'] or 'unknown'): r['n']
        for r in period.values('repair_location').annotate(n=Count('id'))
    }

    done = list(
        base.filter(status__in=DONE_REPAIR_STATUSES)
        .annotate(done_at=Coalesce('actual_return_date', 'updated_at'))
        .filter(_period_q('done_at', year, month))
        .only('id', 'receive_date', 'expected_return_date', 'actual_return_date', 'updated_at')
    )
    turnaround = [
        max(0.0, (r.done_at - r.receive_date).total_seconds() / 86400) for r in done if r.receive_date
    ]
    with_due = [r for r in done if r.expected_return_date]
    on_time = sum(1 for r in with_due if r.done_at <= r.expected_return_date + timedelta(hours=1))


    return {
        'received': period.count(),
        'by_status': by_status,
        'by_location': by_location,
        'done': len(done),
        'avg_days': round(sum(turnaround) / len(turnaround), 1) if turnaround else None,
        'on_time_rate': round(on_time * 100 / len(with_due)) if with_due else None,
        'attention': repair_attention_counts(base, now),
        'open_list': repair_open_list(base, now),
        'by_month': _month_series(base, 'receive_date', year),
    }


def _revenue_block(user, year, month) -> dict:
    from app.models import Repair
    from app.services.incidents_repairs_kpi import repair_no_cost_q, repair_open_q
    from app.services.technician_work_access import filter_repairs_queryset_for_user
    from app.views import _annotate_repair_revenue

    base = filter_repairs_queryset_for_user(Repair.objects.all(), user)
    revenue = _annotate_repair_revenue(base)
    cur = revenue.filter(_period_q('revenue_date', year, month)).aggregate(
        total=Sum('actual_cost'), count=Count('id'))
    prev = revenue.filter(_period_q('revenue_date', year - 1, month)).aggregate(
        total=Sum('actual_cost'), count=Count('id'))
    top = [
        {'building_name': r['building_name'], 'count': r['n'], 'total_cost': float(r['total'] or 0)}
        for r in revenue.filter(_period_q('revenue_date', year, month))
        .exclude(building_name__isnull=True).exclude(building_name='')
        .values('building_name').annotate(n=Count('id'), total=Sum('actual_cost')).order_by('-total')[:TOP_LIMIT]
    ]
    pipeline = base.filter(repair_open_q(), is_chargeable=True).aggregate(
        count=Count('id'), estimated=Sum('estimated_cost'))
    return {
        'total': float(cur['total'] or 0),
        'count': cur['count'] or 0,
        'previous_total': float(prev['total'] or 0),
        'previous_count': prev['count'] or 0,
        'top_buildings': top,
        'pipeline_count': pipeline['count'] or 0,
        'pipeline_estimated': float(pipeline['estimated'] or 0),
        'missing_cost': base.filter(repair_no_cost_q()).count(),
        'by_month': _month_series(revenue, 'revenue_date', year, value='actual_cost'),
    }


# ---------------------------------------------------------------------------
# Bảo trì
# ---------------------------------------------------------------------------

def _maintenance_block(user, year, month, today) -> dict:
    from app.services.maintenance_dispatch import build_dispatch_summary, maintenance_task_queryset

    # Đếm theo công trình (người dùng chốt 2026-10-24): nhiều hệ thống / đợt cùng công trình trong
    # cùng tháng = 1; tổng năm = số công trình khác nhau đã bảo trì xong trong năm.
    summary = build_dispatch_summary(user, today=today)
    tasks = maintenance_task_queryset(user)
    done = tasks.filter(status='completed').annotate(done_on=Coalesce('end_date', 'execution_date'))

    def buildings(qs):
        return qs.values('building_id').distinct().count()

    return {
        'rounds': summary['rounds'],
        'tasks': summary['tasks'],
        'need': summary['need'][:OPEN_LIST_LIMIT],
        'due_days': summary['due_days'],
        'started_buildings': buildings(tasks.filter(_period_q('execution_date', year, month))),
        'completed_buildings': buildings(done.filter(_period_q('done_on', year, month))),
        'year_buildings': buildings(done.filter(done_on__year=year)),
        'by_month': _month_series(done, 'done_on', year, distinct='building_id'),
    }


# ---------------------------------------------------------------------------
# Gợi ý cần xử lý
# ---------------------------------------------------------------------------

def _insights(maint, inc, rep, rev) -> list:
    out = []

    def add(key, severity, count, title, message, target, query):
        if count:
            out.append({'key': key, 'severity': severity, 'count': count, 'title': title,
                        'message': message, 'target': target, 'query': query})

    if maint and maint.get('rounds'):
        r = maint['rounds']
        add('m_need_overdue', 'danger', r['need_overdue_buildings'], 'Công trình quá hạn bảo trì chưa điều phối',
            f"{r['need_overdue']} hệ thống đã qua ngày đến hạn mà chưa có việc trên Điều phối",
            'maintenance', {'need': 'overdue'})
        add('m_need_due', 'warning', r['need_due_buildings'], 'Công trình tới hạn bảo trì chưa điều phối',
            f"{r['need_due']} hệ thống đến hạn trong {maint['due_days']} ngày tới, nên lên lịch",
            'maintenance', {'need': 'due'})
    if maint:
        t = maint['tasks']
        add('m_late', 'warning', t['late'], 'Việc bảo trì quá ngày kết thúc',
            'Hết ngày làm mà chưa xác nhận Hoàn thành', 'maintenance', {'attention': 'late'})
        add('m_no_staff', 'warning', t['no_staff'], 'Việc bảo trì chưa có nhân sự',
            'Đang thực hiện nhưng lưới phân công theo ngày còn trống', 'maintenance', {'attention': 'no_staff'})
    if inc:
        a = inc['attention']
        add('i_overdue', 'danger', a['overdue'], 'Sự cố quá hạn xử lý',
            'Quá giờ kết thúc đã hẹn, hoặc quá thời hạn theo mức độ', 'incidents', {'attention': 'overdue'})
        add('i_unassigned', 'danger', a['unassigned'], 'Sự cố chưa phân công',
            'Đã ghi nhận nhưng chưa có người phụ trách', 'incidents', {'attention': 'unassigned'})
        add('i_repeat', 'warning', a['repeat_pairs'], 'Hệ thống lặp lại sự cố',
            f"Cùng công trình + hệ thống ≥ 2 lần trong {inc['repeat_window_days']} ngày — nên kiểm tra gốc",
            'incidents', {'attention': 'repeat'})
    if rep:
        a = rep['attention']
        add('r_overdue', 'danger', a['overdue'], 'Sửa chữa quá ngày hẹn',
            'Đang mở mà đã qua ngày dự kiến kết thúc', 'repairs', {'attention': 'overdue'})
        add('r_unassigned', 'warning', a['unassigned'], 'Sửa chữa chưa giao người',
            'Chưa có người phụ trách hoặc người xử lý', 'repairs', {'attention': 'unassigned'})
        add('r_not_returned', 'warning', a['not_returned'], 'Thiết bị sửa xong chờ trả khách',
            'Sửa tại công ty đã Hoàn thành, chưa ghi nhận Đã trả', 'repairs', {'attention': 'not_returned'})
        add('r_no_due', 'info', a['no_due'], 'Sửa chữa chưa hẹn ngày xong',
            'Thiếu ngày dự kiến kết thúc nên không theo dõi được trễ hạn', 'repairs', {'attention': 'no_due'})
    if rev:
        add('r_no_cost', 'warning', rev['missing_cost'], 'Phiếu thu phí chưa nhập giá',
            'Đã xong nhưng chưa có chi phí thực tế — chưa tính vào doanh thu', 'repairs', {'attention': 'no_cost'})
    order = {'danger': 0, 'warning': 1, 'info': 2}
    out.sort(key=lambda x: (order[x['severity']], -x['count']))
    return out


def build_incidents_repairs_overview(user, year: int, month: Optional[int], *, can_maintenance: bool,
                                     can_incidents: bool, can_repairs: bool, can_revenue: bool) -> dict:
    now = timezone.now()
    today = timezone.localdate()
    maint = _maintenance_block(user, year, month, today) if can_maintenance else None
    inc = _incident_block(user, year, month, now) if can_incidents else None
    rep = _repair_block(user, year, month, now) if can_repairs else None
    rev = _revenue_block(user, year, month) if can_revenue else None
    return {
        'year': year,
        'month': month,
        'today': today.isoformat(),
        'maintenance': maint,
        'incidents': inc,
        'repairs': rep,
        'revenue': rev,
        'insights': _insights(maint, inc, rep, rev),
        'can_view': {
            'maintenance': can_maintenance,
            'incidents': can_incidents,
            'repairs': can_repairs,
            'revenue': can_revenue,
        },
    }
