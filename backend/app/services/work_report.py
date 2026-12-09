"""
Báo cáo tổng hợp cho lãnh đạo — GET /api/work-report/?from=&to=&kinds= (người dùng chốt 2026-12-09, GĐ1).

Một trang chỉ đọc: người lập chọn khoảng ngày + loại việc (Sự cố, Sửa chữa, Bảo trì, Hạng mục nhỏ, Dự án),
xem tóm tắt + từng khối rồi xuất PDF / Excel. Mọi luật dùng lại hàm của trang nguồn để số khớp nhau:

- Sự cố: phát sinh = báo trong kỳ (`reported_at`); xong = Hoàn thành / Đã đóng có `resolved_at` trong kỳ;
  đúng hạn = xong trước hạn xử lý (`incidents_repairs_kpi.incident_deadline`: giờ kết thúc hẹn, không thì SLA).
  Đang mở / quá hạn / chưa phân công / lặp lại = tồn đọng HIỆN TẠI (`incident_attention_counts`).
- Sửa chữa: phát sinh = Bắt đầu (`receive_date`) trong kỳ; xong = Hoàn thành / Đã trả, «Hoàn thành lúc»
  (không có thì giờ cập nhật) trong kỳ; đúng hạn ≤ Kết thúc dự kiến + 1 giờ (cùng Tổng quan Sự cố & Sửa chữa).
  Doanh thu (quyền `repairs_revenue`) theo ngày ghi nhận `_annotate_repair_revenue`.
- Bảo trì: đợt có Ngày bắt đầu đợt (= ngày đến hạn) trong kỳ, từ `maintenance_overview.load_batches`;
  đúng hạn = làm trong khung đợt chuẩn theo HĐ (`round_bounds`); «trễ chưa làm» = chưa làm mà đã qua ngày đến
  hạn (bỏ đợt đã duyệt bỏ / gộp). Tình trạng hiện tại (công trình quá hạn / tới hạn / đang làm) =
  `compliance_summary(schedule_states(...))` — cùng số thẻ trang Điều phối / Kế hoạch.
  Báo cáo theo CÔNG TRÌNH (2026-12-09): mỗi dòng = một công trình có đợt đến hạn trong kỳ (`_maintenance_sites`),
  chi tiết từng đợt ở `round_rows` (sheet riêng trong Excel).
- Bảng Tóm tắt (2026-12-09, tên cột giống các trang): Tổng trong kỳ · Chờ thực hiện · Đang làm · Hoàn thành ·
  Quá hạn · Đúng hạn — đếm theo trạng thái hiện tại của việc trong kỳ (`_finish_block`, `*_BUCKET`).
- Hạng mục nhỏ: trong kỳ = khoảng thực hiện giao kỳ (`construction_range_q`, như Tổng quan công trình);
  bước = Lên lịch / Có người làm / Đang thi công / Hoàn thành (`constructionStep` FE); % tiến độ từ
  `construction_progress` (chậm > 5 điểm so với kế hoạch tới hôm nay); đúng hạn = «Hoàn thành lúc» ≤ giờ
  kết thúc kế hoạch lúc xác nhận (`WorkCompletion.planned_end`, chỉ hạng mục xác nhận từ 2026-11-13).
- Dự án: trong kỳ = `project_range_q`; % thực tế / kế hoạch tới hôm nay của dự án, kết luận ±5 điểm và
  «Kế hoạch chưa đủ» (`project_overview.project_list_signals`) — cùng cột Tiến độ danh sách Dự án.
  Xong trong kỳ = Ngày nghiệm thu trong kỳ; đúng hạn = nghiệm thu ≤ Ngày kết thúc dự kiến.

Mỗi khối chỉ có khi người xem có quyền Xem module nguồn, dữ liệu lọc theo phạm vi như trang nguồn.
`rows` = danh sách đầy đủ cho Excel (≤ ROW_LIMIT), `attention` = việc cần lãnh đạo chú ý (≤ ATTENTION_LIMIT).
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Dict, Iterable, List, Optional

from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

KINDS = ('incident', 'repair', 'maintenance', 'construction', 'project')
KIND_LABELS = {
    'incident': 'Sự cố', 'repair': 'Sửa chữa', 'maintenance': 'Bảo trì',
    'construction': 'Hạng mục nhỏ', 'project': 'Dự án',
}
KIND_MODULES = {
    'incident': ('incidents', 'assignments_incidents'),
    'repair': ('repairs',),
    'maintenance': ('assignments_maintenance', 'maintenance_plans', 'maintenance_overview'),
    'construction': ('assignments_construction',),
    'project': ('projects',),
}
MAX_DAYS = 366
ROW_LIMIT = 2000
TOP_LIMIT = 5
ATTENTION_LIMIT = 10
BEHIND_POINTS = 5  # cùng ngưỡng ±5 điểm của Dự án / Hạng mục nhỏ

PRIORITY_LABELS = {'urgent': 'Khẩn cấp', 'high': 'Cao', 'medium': 'Trung bình', 'low': 'Thấp'}
REPAIR_STATUS = {'received': 'Chờ thực hiện', 'in_progress': 'Đang làm', 'completed': 'Hoàn thành',
                 'returned': 'Đã trả khách', 'cancelled': 'Đã hủy'}
INCIDENT_STATUS = {'open': 'Ghi nhận', 'pending': 'Chờ thực hiện', 'transferred': 'Chờ thực hiện',
                   'in_progress': 'Đang làm', 'resolved': 'Hoàn thành', 'closed': 'Đã đóng'}
CW_STEPS = ('Lên lịch', 'Có người làm', 'Đang thi công', 'Hoàn thành')
PROJECT_STATUS = {'planning': 'Lập kế hoạch', 'in_progress': 'Đang thực hiện',
                  'pending_acceptance': 'Chờ nghiệm thu', 'accepted': 'Đã nghiệm thu', 'closed': 'Đã đóng',
                  'cancelled': 'Đã hủy'}
MAINT_STATUS = {'planned': 'Chờ thực hiện', 'in_progress': 'Đang làm', 'done': 'Hoàn thành', 'waived': 'Đã duyệt bỏ / gộp'}


# Nhóm trạng thái chung cho bảng Tóm tắt — tên giống các trang (Chờ thực hiện · Đang làm · Hoàn thành).
BUCKET_LABELS = {'pending': 'Chờ thực hiện', 'doing': 'Đang làm', 'done': 'Hoàn thành', 'cancelled': 'Đã hủy'}
INCIDENT_BUCKET = {'open': 'pending', 'pending': 'pending', 'transferred': 'pending', 'in_progress': 'doing',
                   'resolved': 'done', 'closed': 'done'}
REPAIR_BUCKET = {'received': 'pending', 'in_progress': 'doing', 'completed': 'done', 'returned': 'done',
                 'cancelled': 'cancelled'}
CW_BUCKET = {'pending': 'pending', 'in_progress': 'doing', 'completed': 'done', 'cancelled': 'cancelled'}
PROJECT_BUCKET = {'planning': 'pending', 'in_progress': 'doing', 'pending_acceptance': 'doing',
                  'accepted': 'done', 'closed': 'done', 'cancelled': 'cancelled'}
MAINT_STATE_LABELS = {'overdue': 'Quá hạn', 'due': 'Tới hạn', 'in_progress': 'Đang làm',
                      'ok': 'Chưa tới hạn', 'complete': 'Xong các đợt HĐ', 'none': ''}


class ReportError(ValueError):
    pass


# ---------------------------------------------------------------------------
# Tiện ích
# ---------------------------------------------------------------------------

def parse_range(params, today: Optional[date] = None):
    """?from=&to= (YYYY-MM-DD). Thiếu = tháng hiện tại. Sai / quá MAX_DAYS → ReportError."""
    today = today or timezone.localdate()

    def _p(key):
        raw = (params.get(key) or '').strip()
        if not raw:
            return None
        try:
            return date.fromisoformat(raw[:10])
        except ValueError as exc:
            raise ReportError(f'Ngày không hợp lệ: {raw}') from exc

    d_from, d_to = _p('from'), _p('to')
    if d_from is None and d_to is None:
        d_from = today.replace(day=1)
        d_to = (d_from + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    d_from = d_from or d_to
    d_to = d_to or d_from
    if d_to < d_from:
        d_from, d_to = d_to, d_from
    if (d_to - d_from).days + 1 > MAX_DAYS:
        raise ReportError(f'Khoảng ngày tối đa {MAX_DAYS} ngày.')
    return d_from, d_to


def parse_kinds(raw) -> List[str]:
    items = [k.strip() for k in str(raw or '').split(',') if k.strip()]
    kinds = [k for k in KINDS if k in items]
    return kinds or list(KINDS)


def _local_date(value) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            return timezone.localtime(value).date()
        return value.date()
    return value


def _iso(value) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            value = timezone.localtime(value)
        return value.isoformat(timespec='minutes')
    return value.isoformat()


def _in(d: Optional[date], d_from: date, d_to: date) -> bool:
    return d is not None and d_from <= d <= d_to


def _rate(part: int, total: int) -> Optional[int]:
    return round(part * 100 / total) if total else None


def _name(user) -> str:
    if not user:
        return ''
    return getattr(user, 'full_name', '') or getattr(user, 'username', '') or ''


def _day_start(d: date) -> datetime:
    return timezone.make_aware(datetime.combine(d, datetime.min.time()))


def _dt_range_q(field: str, d_from: date, d_to: date) -> Q:
    """Giờ (DateTimeField) trong [d_from, d_to] theo giờ địa phương — so mốc giờ, không dùng `__date`."""
    return Q(**{f'{field}__gte': _day_start(d_from), f'{field}__lt': _day_start(d_to + timedelta(days=1))})


def can_view_kind(user, kind: str) -> bool:
    from app.permissions import is_scoped_role, user_has_module_action

    # Đợt bảo trì không lọc theo người → vai trò giới hạn (chỉ việc của mình) không xem khối Bảo trì
    if kind == 'maintenance' and is_scoped_role(user):
        return False
    return any(user_has_module_action(user, m, 'view') for m in KIND_MODULES[kind])


def _summary(received, done, open_now, overdue, on_time, on_time_base, unit='việc', **extra) -> dict:
    return {
        'received': received, 'done': done, 'open': open_now, 'overdue': overdue,
        'on_time': on_time, 'on_time_base': on_time_base, 'on_time_rate': _rate(on_time, on_time_base),
        'unit': unit, **extra,
    }


# ---------------------------------------------------------------------------
# Sự cố
# ---------------------------------------------------------------------------

def _incident_block(user, d_from, d_to, now) -> dict:
    import statistics

    from app.models import Incident
    from app.services.incidents_repairs_kpi import (
        CLOSED_INCIDENT_STATUSES,
        incident_attention_counts,
        incident_deadline,
        incident_open_q,
    )
    from app.services.technician_work_access import filter_led_queryset

    base = filter_led_queryset(Incident.objects.all(), user, 'leader_id')
    period = base.filter(_dt_range_q('reported_at', d_from, d_to))
    resolved_q = Q(status__in=CLOSED_INCIDENT_STATUSES, resolved_at__isnull=False) & _dt_range_q(
        'resolved_at', d_from, d_to)
    rows_qs = (
        base.filter(_dt_range_q('reported_at', d_from, d_to) | resolved_q)
        .select_related('building', 'system_type', 'leader')
        .order_by('reported_at')
    )
    rows, resolved, durations, on_time = [], 0, [], 0
    for i in rows_qs:
        deadline = incident_deadline(i)
        closed = i.status in CLOSED_INCIDENT_STATUSES and i.resolved_at is not None
        in_time = None
        if closed:
            in_time = deadline is None or i.resolved_at <= deadline
        if closed and _in(_local_date(i.resolved_at), d_from, d_to):
            resolved += 1
            on_time += 1 if in_time else 0
            if i.reported_at:
                durations.append((i.resolved_at - i.reported_at).total_seconds() / 3600)
        overdue = (not closed) and deadline is not None and deadline < now
        rows.append({
            'id': i.id,
            'code': i.title or f'#{i.id}',
            'site': i.building.name if i.building_id else '',
            'system': i.system_type.name if i.system_type_id else '',
            'priority': PRIORITY_LABELS.get(i.priority, i.priority or ''),
            'status': INCIDENT_STATUS.get(i.status, i.status or ''),
            'bucket': INCIDENT_BUCKET.get(i.status, 'pending'),
            'leader': _name(i.leader),
            'reported_at': _iso(i.reported_at),
            'deadline': _iso(deadline),
            'resolved_at': _iso(i.resolved_at) if closed else None,
            'timing': 'Đúng hạn' if in_time else ('Trễ' if in_time is False else ('Quá hạn' if overdue else '')),
        })
    attention = incident_attention_counts(base, now)
    by_priority = {r['priority']: r['n'] for r in period.values('priority').annotate(n=Count('id'))}
    top_sites = [
        {'name': r['building__name'] or '—', 'count': r['n']}
        for r in period.values('building__name').annotate(n=Count('id')).order_by('-n')[:TOP_LIMIT]
    ]
    top_systems = [
        {'name': r['system_type__name'] or '—', 'count': r['n']}
        for r in period.values('system_type__name').annotate(n=Count('id')).order_by('-n')[:TOP_LIMIT]
    ]
    received = period.count()
    late_items = []
    for i in (
        base.filter(incident_open_q()).select_related('building', 'system_type', 'leader')
        .only('id', 'title', 'priority', 'reported_at', 'execution_end', 'status',
              'building__name', 'system_type__name', 'leader__full_name', 'leader__username')
    ):
        deadline = incident_deadline(i)
        if deadline and deadline < now:
            hours = (now - deadline).total_seconds() / 3600
            late_items.append({
                'kind': 'incident', 'id': i.id, 'title': i.title or f'#{i.id}',
                'site': i.building.name if i.building_id else '',
                'reason': f'Quá hạn xử lý {_late_text(hours)}' + (
                    f' · {PRIORITY_LABELS.get(i.priority)}' if i.priority in ('urgent', 'high') else ''),
                'leader': _name(i.leader),
                'severity': 2 if i.priority in ('urgent', 'high') else 1,
                'late_days': hours / 24,
            })
    return {
        'summary': _summary(received, resolved, attention['open'], attention['overdue'], on_time, resolved),
        'by_priority': [
            {'key': k, 'label': PRIORITY_LABELS[k], 'count': by_priority.get(k, 0)}
            for k in ('urgent', 'high', 'medium', 'low')
        ],
        'median_hours': round(statistics.median(durations), 1) if durations else None,
        'attention': {k: attention.get(k, 0) for k in ('open', 'overdue', 'unassigned', 'urgent', 'repeat',
                                                         'repeat_pairs')},
        'top_sites': top_sites,
        'top_systems': top_systems,
        'rows': rows,
        '_late': late_items,
    }


def _late_text(hours: float) -> str:
    if hours < 24:
        return f'{max(1, round(hours))} giờ'
    return f'{round(hours / 24)} ngày'


# ---------------------------------------------------------------------------
# Sửa chữa + doanh thu
# ---------------------------------------------------------------------------

def _repair_block(user, d_from, d_to, now, can_revenue) -> dict:
    from app.models import Repair
    from app.services.incidents_repairs_kpi import (
        DONE_REPAIR_STATUSES,
        repair_attention_counts,
        repair_open_q,
        repair_overdue_q,
    )
    from app.services.repair_code import codes_for
    from app.services.technician_work_access import filter_repairs_queryset_for_user

    base = filter_repairs_queryset_for_user(Repair.objects.all(), user)
    received_qs = base.filter(_dt_range_q('receive_date', d_from, d_to))
    done_qs = (
        base.filter(status__in=DONE_REPAIR_STATUSES)
        .annotate(done_at=Coalesce('actual_return_date', 'updated_at'))
        .filter(_dt_range_q('done_at', d_from, d_to))
    )
    done_list = list(done_qs.only('id', 'expected_return_date', 'actual_return_date', 'updated_at',
                                  'receive_date'))
    with_due = [r for r in done_list if r.expected_return_date]
    on_time = sum(1 for r in with_due if r.done_at <= r.expected_return_date + timedelta(hours=1))
    turnaround = [
        max(0.0, (r.done_at - r.receive_date).total_seconds() / 86400) for r in done_list if r.receive_date
    ]
    done_ids = {r.id for r in done_list}

    rows_qs = (
        base.filter(Q(id__in=received_qs.values('id')) | Q(id__in=list(done_ids)))
        .select_related('leader').order_by('receive_date')
    )
    items = list(rows_qs)
    codes = codes_for(items)
    rows = []
    for r in items:
        done_at = r.actual_return_date or (r.updated_at if r.status in DONE_REPAIR_STATUSES else None)
        timing = ''
        if r.status in DONE_REPAIR_STATUSES and r.expected_return_date and done_at:
            timing = 'Đúng hạn' if done_at <= r.expected_return_date + timedelta(hours=1) else 'Trễ'
        elif r.status in ('received', 'in_progress') and r.expected_return_date and r.expected_return_date < now:
            timing = 'Quá hạn'
        title = (r.description or '').strip().split('\n')[0][:120]
        rows.append({
            'id': r.id,
            'code': codes.get(r.id) or f'#{r.id}',
            'title': title or (r.equipment_name or ''),
            'site': r.building_name or '',
            'equipment': r.equipment_name or '',
            'status': REPAIR_STATUS.get(r.status, r.status or ''),
            'bucket': REPAIR_BUCKET.get(r.status, 'pending'),
            'leader': _name(r.leader),
            'receive_date': _iso(r.receive_date),
            'expected_return_date': _iso(r.expected_return_date),
            'done_at': _iso(done_at) if r.status in DONE_REPAIR_STATUSES else None,
            'chargeable': bool(r.is_chargeable),
            'actual_cost': float(r.actual_cost) if r.actual_cost is not None else None,
            'timing': timing,
        })
    attention = repair_attention_counts(base, now)
    top_sites = [
        {'name': r['building_name'] or '—', 'count': r['n']}
        for r in received_qs.exclude(building_name__isnull=True).exclude(building_name='')
        .values('building_name').annotate(n=Count('id')).order_by('-n')[:TOP_LIMIT]
    ]
    late_items = []
    late_qs = base.filter(repair_overdue_q(now)).select_related('leader').only(
        'id', 'description', 'building_name', 'expected_return_date', 'equipment_name',
        'leader__full_name', 'leader__username')
    late_list = list(late_qs)
    late_codes = codes_for(late_list)
    for r in late_list:
        days = (now - r.expected_return_date).total_seconds() / 86400
        late_items.append({
            'kind': 'repair', 'id': r.id, 'title': late_codes.get(r.id) or f'#{r.id}',
            'site': r.building_name or '',
            'reason': f'Quá hẹn trả {_late_text(days * 24)}', 'leader': _name(r.leader),
            'severity': 1, 'late_days': days,
        })
    block = {
        'summary': _summary(received_qs.count(), len(done_list), attention['open'], attention['overdue'],
                            on_time, len(with_due)),
        'avg_days': round(sum(turnaround) / len(turnaround), 1) if turnaround else None,
        'attention': {k: attention.get(k, 0) for k in ('open', 'overdue', 'unassigned', 'not_returned',
                                                         'not_returned_overdue', 'no_due', 'no_cost')},
        'top_sites': top_sites,
        'rows': rows,
        'revenue': None,
        '_late': late_items,
    }
    if can_revenue:
        from app.views import _annotate_repair_revenue

        revenue = _annotate_repair_revenue(base).filter(_dt_range_q('revenue_date', d_from, d_to))
        agg = revenue.aggregate(total=Sum('actual_cost'), estimated=Sum('estimated_cost'), count=Count('id'))
        pipeline = base.filter(repair_open_q(), is_chargeable=True).aggregate(
            count=Count('id'), estimated=Sum('estimated_cost'))
        block['revenue'] = {
            'total': float(agg['total'] or 0),
            'estimated': float(agg['estimated'] or 0),
            'count': agg['count'] or 0,
            'pipeline_count': pipeline['count'] or 0,
            'pipeline_estimated': float(pipeline['estimated'] or 0),
            'missing_cost': attention.get('no_cost', 0),
        }
    else:
        for row in rows:
            row.pop('actual_cost', None)
    return block


# ---------------------------------------------------------------------------
# Bảo trì
# ---------------------------------------------------------------------------

def _maintenance_block(d_from, d_to, today) -> dict:
    from app.services import maintenance_overview as mo

    batches = mo.load_batches()
    active = [b for b in mo._active_batches(batches) if mo._int(b.get('so_thu_tu_dot')) > 0]
    states = mo.schedule_states(batches, today)
    compliance = mo.compliance_summary(states)
    rkeys = mo.report_keys()

    period = {'total': 0, 'planned': 0, 'in_progress': 0, 'done': 0, 'waived': 0, 'late_open': 0,
              'on_time': 0, 'late_done': 0, 'missing_report': 0}
    buildings = set()
    rows = []
    for b in sorted(active, key=lambda x: (mo._d(x.get('ngay_bat_dau')) or date.min, x.get('building_name') or '')):
        due_on = mo._d(b.get('ngay_bat_dau'))
        if not _in(due_on, d_from, d_to):
            continue
        st = 'waived' if b.get('waived') and mo._status(b.get('trang_thai')) == 'planned' else mo._status(b.get('trang_thai'))
        period['total'] += 1
        period[st] += 1
        buildings.add(b.get('building_id'))
        timing = ''
        if st == 'planned' and due_on < today:
            period['late_open'] += 1
            timing = 'Trễ chưa làm'
        done_on = mo._d(b.get('ngay_thuc_hien')) if st == 'done' else None
        has_report = None
        if st == 'done':
            end = mo.round_bounds(b)[1]
            if done_on and end and done_on > end:
                period['late_done'] += 1
                timing = 'Trễ'
            else:
                period['on_time'] += 1
                timing = 'Đúng hạn'
            has_report = mo.batch_has_report(b, rkeys)
            if not has_report:
                period['missing_report'] += 1
        rows.append({
            'id': b.get('personnel_task_id'),
            'building_id': b.get('building_id'),
            'state': st,
            'late_done': timing == 'Trễ',
            'site': b.get('building_name') or '',
            'zone': b.get('zone_name') or '',
            'system': b.get('system_type_name') or '',
            'dot': mo._int(b.get('so_thu_tu_dot')),
            'due_date': _iso(due_on),
            'done_date': _iso(done_on),
            'status': MAINT_STATUS.get(st, st),
            'leader': b.get('leader_name') or '',
            'report': None if has_report is None else ('Có' if has_report else 'Thiếu'),
            'timing': timing,
        })
    sites = _maintenance_sites(rows, mo.group_by_building(states))
    done = period['done']
    late_items = []
    for r in states:
        if r['state'] != 'overdue':
            continue
        late_items.append({
            'kind': 'maintenance', 'id': r.get('dot_task_id'),
            'path': None if r.get('dot_task_id') else '/assignments/add?need=overdue',
            'title': f"Đợt {r.get('dot') or '?'} · {r.get('system_type_name') or ''}".strip(' ·'),
            'site': r.get('building_name') or '',
            'reason': f"Bảo trì quá hạn {-(r.get('days') or 0)} ngày"
                      + ('' if r.get('scheduled') else ' · chưa điều phối'),
            'leader': r.get('dot_leader') or '',
            'severity': 1, 'late_days': -(r.get('days') or 0),
        })
    site_done = [x for x in sites if x['bucket'] == 'done']
    return {
        'summary': _summary(
            len(sites), len(site_done), sum(1 for x in sites if x['bucket'] != 'done'),
            sum(1 for x in sites if x['late_open']),
            sum(1 for x in site_done if x['timing'] == 'Đúng hạn'), len(site_done), unit='công trình'),
        'period': dict(period, buildings=len(buildings), report_rate=_rate(done - period['missing_report'], done)),
        'current': {k: compliance.get(k, 0) for k in (
            'overdue_buildings', 'overdue_unplanned_buildings', 'due_buildings', 'in_progress_buildings',
            'tracked_buildings', 'due_days')},
        'rows': sites,
        'round_rows': rows,
        '_late': late_items,
    }


def _maintenance_sites(rounds: List[dict], by_building: dict) -> List[dict]:
    """Gom đợt đến hạn trong kỳ theo công trình (người dùng chốt 2026-12-09: báo cáo Bảo trì theo công trình).

    Hoàn thành = mọi đợt của công trình trong kỳ đã làm (hoặc đã duyệt bỏ / gộp); Đang làm = có đợt đang làm
    hoặc đã làm một phần; còn lại Chờ thực hiện. Quá hạn = còn đợt đã qua ngày đến hạn mà chưa làm.
    Đúng hạn (công trình đã xong) = không đợt nào làm trễ khung đợt chuẩn theo HĐ.
    """
    groups: Dict[object, dict] = {}
    for r in rounds:
        key = r.get('building_id') or r['site']
        g = groups.get(key)
        if g is None:
            state = (by_building.get(r.get('building_id')) or {}).get('state') or 'none'
            g = groups[key] = {
                'id': None, 'building_id': r.get('building_id'), 'site': r['site'], 'zone': r['zone'],
                '_systems': [], '_leaders': [], 'rounds': 0, 'done': 0, 'in_progress': 0, 'pending': 0,
                'waived': 0, 'late_open': 0, 'late_done': 0, 'missing_report': 0,
                'first_due': r['due_date'], 'last_done': None,
                'current': MAINT_STATE_LABELS.get(state, ''),
            }
        g['rounds'] += 1
        st = r['state']
        g['pending' if st == 'planned' else st] += 1
        if r['timing'] == 'Trễ chưa làm':
            g['late_open'] += 1
        if r.get('late_done'):
            g['late_done'] += 1
        if r['report'] == 'Thiếu':
            g['missing_report'] += 1
        if r['system'] and r['system'] not in g['_systems']:
            g['_systems'].append(r['system'])
        if r['leader'] and r['leader'] not in g['_leaders']:
            g['_leaders'].append(r['leader'])
        if r['done_date'] and (g['last_done'] is None or r['done_date'] > g['last_done']):
            g['last_done'] = r['done_date']
    out = []
    for g in groups.values():
        closed = g['done'] + g['waived']
        if closed == g['rounds']:
            bucket = 'done'
        elif g['in_progress'] or closed:
            bucket = 'doing'
        else:
            bucket = 'pending'
        if g['late_open']:
            timing = 'Quá hạn'
        elif bucket == 'done' and g['done']:
            timing = 'Trễ' if g['late_done'] else 'Đúng hạn'
        else:
            timing = ''
        g['bucket'] = bucket
        g['status'] = BUCKET_LABELS[bucket]
        g['timing'] = timing
        g['systems'] = ', '.join(g.pop('_systems'))
        g['leader'] = ', '.join(g.pop('_leaders'))
        g['progress'] = f"{closed}/{g['rounds']}"
        out.append(g)
    out.sort(key=lambda x: (0 if x['timing'] == 'Quá hạn' else 1, x['site'].lower()))
    return out


# ---------------------------------------------------------------------------
# Hạng mục nhỏ (+ % tiến độ)
# ---------------------------------------------------------------------------

def _construction_block(user, d_from, d_to, today) -> dict:
    from app.models import ConstructionWork, ConstructionWorkDailyStaffing, WorkCompletion
    from app.services import construction_progress as cp
    from app.services import work_completion as wc
    from app.services.construction_overview_kpi import construction_range_q, filter_construction_due
    from app.services.construction_work_access import filter_construction_works_queryset_for_user

    base = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), user)
    period = base.filter(construction_range_q(d_from, d_to))
    items = list(period.select_related('leader').order_by('start_date', 'id'))
    ids = [w.id for w in items]
    staffed = set(
        ConstructionWorkDailyStaffing.objects.filter(construction_work_id__in=ids)
        .values_list('construction_work_id', flat=True).distinct()
    ) if ids else set()
    latest = cp.progress_map(ids)
    completions = {}
    if ids and wc.table_ready():
        for c in WorkCompletion.objects.filter(source_type='construction', source_id__in=ids).only(
                'source_id', 'completed_at', 'planned_end'):
            completions[c.source_id] = c

    steps = [0, 0, 0, 0]
    cancelled = 0
    received = done = on_time = on_time_base = 0
    progress = {'tracked': 0, 'updated': 0, 'behind': 0, 'not_updated': 0, 'avg_percent': None,
                'avg_planned': None}
    pct_sum = planned_sum = pct_n = planned_n = 0
    rows, late_items = [], []
    for w in items:
        status = w.status or 'pending'
        start_d, end_d = _local_date(w.start_date), _local_date(w.end_date)
        if status == 'cancelled':
            step = -1
            cancelled += 1
        elif status == 'completed':
            step = 3
        elif status == 'in_progress':
            step = 2
        else:
            step = 1 if w.id in staffed else 0
        if step >= 0:
            steps[step] += 1
        if _in(start_d or _local_date(w.created_at), d_from, d_to):
            received += 1
        timing = ''
        comp = completions.get(w.id)
        if status == 'completed' and _in(end_d, d_from, d_to):
            done += 1
            if comp and comp.planned_end:
                on_time_base += 1
                ok = comp.completed_at <= comp.planned_end
                on_time += 1 if ok else 0
                timing = 'Đúng hạn' if ok else 'Trễ'
        prog = cp.summary(w, latest.get(w.id), today=today)
        if step == 2:
            progress['tracked'] += 1
            if prog['percent'] is None:
                progress['not_updated'] += 1
            else:
                progress['updated'] += 1
                pct_sum += prog['percent']
                pct_n += 1
            if prog['planned'] is not None:
                planned_sum += prog['planned']
                planned_n += 1
            if prog['behind']:
                progress['behind'] += 1
        open_ = status in ('pending', 'in_progress')
        if open_ and end_d and end_d < today:
            timing = 'Quá hạn'
            late_items.append({
                'kind': 'construction', 'id': w.id, 'title': w.name, 'site': w.building_name or '',
                'reason': f'Quá hạn {(today - end_d).days} ngày'
                          + (f" · {prog['percent']}% / KH {prog['planned']}%" if prog['percent'] is not None
                             and prog['planned'] is not None else ''),
                'leader': _name(w.leader), 'severity': 1, 'late_days': (today - end_d).days,
            })
        elif step == 2 and prog['behind']:
            late_items.append({
                'kind': 'construction', 'id': w.id, 'title': w.name, 'site': w.building_name or '',
                'reason': f"Chậm {prog['behind']} điểm ({prog['percent']}% / KH {prog['planned']}%)",
                'leader': _name(w.leader), 'severity': 0, 'late_days': prog['behind'] / 10,
            })
        rows.append({
            'id': w.id,
            'name': w.name,
            'site': w.building_name or '',
            'leader': _name(w.leader),
            'start_date': _iso(w.start_date),
            'end_date': _iso(w.end_date),
            'step': step,
            'step_label': CW_STEPS[step] if step >= 0 else 'Đã hủy',
            'bucket': CW_BUCKET.get(status, 'pending'),
            'percent': prog['percent'],
            'planned': prog['planned'],
            'behind': prog['behind'],
            'progress_updated_at': prog['updated_at'],
            'warranty': bool(w.converted_to_warranty),
            'timing': timing,
        })
    if pct_n:
        progress['avg_percent'] = round(pct_sum / pct_n)
    if planned_n:
        progress['avg_planned'] = round(planned_sum / planned_n)
    open_now = base.filter(status__in=('pending', 'in_progress')).count()
    return {
        'summary': _summary(received, done, open_now, filter_construction_due(base, 'overdue', today).count(),
                            on_time, on_time_base),
        'steps': [{'label': CW_STEPS[i], 'count': steps[i]} for i in range(4)],
        'cancelled': cancelled,
        'progress': progress,
        'attention': {
            'overdue': filter_construction_due(base, 'overdue', today).count(),
            'late_start': filter_construction_due(base, 'late_start', today).count(),
            'unstaffed': filter_construction_due(base, 'unstaffed', today).count(),
            'no_warranty': filter_construction_due(base, 'no_warranty', today).count(),
        },
        'warranty': period.filter(converted_to_warranty=True).count(),
        'behind_points': BEHIND_POINTS,
        'rows': rows,
        '_late': late_items,
    }


# ---------------------------------------------------------------------------
# Dự án
# ---------------------------------------------------------------------------

def _project_verdict(p, plan_incomplete: bool) -> str:
    if p.status in ('accepted', 'closed'):
        return 'Đã xong'
    if p.status == 'cancelled':
        return 'Đã hủy'
    if p.status == 'planning':
        return 'Chưa bắt đầu'
    if plan_incomplete:
        return 'Kế hoạch chưa đủ'
    diff = int(p.overall_progress or 0) - int(p.planned_progress or 0)
    if diff < -BEHIND_POINTS:
        return 'Chậm'
    if diff > BEHIND_POINTS:
        return 'Vượt'
    return 'Đúng tiến độ'


def _project_block(user, d_from, d_to, today) -> dict:
    from app.models import Project
    from app.services.construction_overview_kpi import filter_projects_due, project_range_q
    from app.services.project_access import filter_projects_queryset_for_user
    from app.services.project_overview import project_list_signals

    base = filter_projects_queryset_for_user(Project.objects.all(), user)
    period = base.filter(project_range_q(d_from, d_to))
    items = list(period.select_related('project_manager').order_by('start_date', 'code'))
    signals = project_list_signals([p.id for p in items], today=today)
    groups = {'planning': 0, 'in_progress': 0, 'pending_acceptance': 0, 'done': 0, 'cancelled': 0}
    verdicts = defaultdict(int)
    received = done = on_time = on_time_base = 0
    rows, late_items = [], []
    for p in items:
        sig = signals.get(p.id) or {}
        group = 'done' if p.status in ('accepted', 'closed') else p.status
        if group in groups:
            groups[group] += 1
        if _in(p.start_date or _local_date(p.created_at), d_from, d_to):
            received += 1
        accepted_on = p.acceptance_date or p.actual_end_date
        timing = ''
        if p.status in ('accepted', 'closed') and _in(accepted_on, d_from, d_to):
            done += 1
            if p.planned_end_date:
                on_time_base += 1
                ok = accepted_on <= p.planned_end_date
                on_time += 1 if ok else 0
                timing = 'Đúng hạn' if ok else 'Trễ'
        verdict = _project_verdict(p, bool(sig.get('plan_incomplete')))
        if p.status in ('in_progress', 'pending_acceptance'):
            verdicts[verdict] += 1
        active = p.status in ('planning', 'in_progress', 'pending_acceptance')
        days_left = (p.planned_end_date - today).days if p.planned_end_date else None
        if active and int(p.overall_progress or 0) < 100 and p.planned_end_date and p.planned_end_date < today:
            timing = 'Quá hạn'
            late_items.append({
                'kind': 'project', 'id': p.id, 'title': p.code, 'site': p.name,
                'reason': f'Quá hạn kết thúc {-days_left} ngày · {int(p.overall_progress or 0)}%',
                'leader': _name(p.project_manager), 'severity': 2, 'late_days': -days_left,
            })
        elif verdict == 'Chậm':
            gap = int(p.planned_progress or 0) - int(p.overall_progress or 0)
            late_items.append({
                'kind': 'project', 'id': p.id, 'title': p.code, 'site': p.name,
                'reason': f'Chậm {gap} điểm ({int(p.overall_progress or 0)}% / KH {int(p.planned_progress or 0)}%)',
                'leader': _name(p.project_manager), 'severity': 1, 'late_days': gap / 10,
            })
        rows.append({
            'id': p.id,
            'code': p.code,
            'name': p.name,
            'site': p.building_name or '',
            'status': PROJECT_STATUS.get(p.status, p.status),
            'bucket': PROJECT_BUCKET.get(p.status, 'pending'),
            'manager': _name(p.project_manager),
            'start_date': _iso(p.start_date),
            'planned_end_date': _iso(p.planned_end_date),
            'acceptance_date': _iso(p.acceptance_date),
            'days_left': days_left if active else None,
            'percent': int(p.overall_progress or 0),
            'planned': int(p.planned_progress or 0) if p.status in ('in_progress', 'pending_acceptance') else None,
            'verdict': verdict,
            'plan_label': sig.get('plan_label') or '',
            'overdue_tasks': sig.get('overdue_tasks', 0),
            'open_tasks': sig.get('open_tasks', 0),
            'timing': timing,
        })
    running = [p for p in items if p.status == 'in_progress']
    return {
        'summary': _summary(
            received, done, base.filter(status__in=('planning', 'in_progress', 'pending_acceptance')).count(),
            filter_projects_due(base, 'overdue', today).count(), on_time, on_time_base, unit='dự án'),
        'groups': groups,
        'verdicts': dict(verdicts),
        'avg_percent': round(sum(int(p.overall_progress or 0) for p in running) / len(running)) if running else None,
        'avg_planned': round(sum(int(p.planned_progress or 0) for p in running) / len(running)) if running else None,
        'attention': {
            'overdue': filter_projects_due(base, 'overdue', today).count(),
            'ending_soon': filter_projects_due(base, 'ending_soon', today).count(),
            'late_start': filter_projects_due(base, 'late_start', today).count(),
            'overdue_tasks': filter_projects_due(base, 'overdue_tasks', today).count(),
            'ready_for_acceptance': filter_projects_due(base, 'ready_for_acceptance', today).count(),
        },
        'behind_points': BEHIND_POINTS,
        'rows': rows,
        '_late': late_items,
    }


# ---------------------------------------------------------------------------
# Tổng hợp
# ---------------------------------------------------------------------------

def _attention(blocks: Dict[str, dict]) -> List[dict]:
    items = []
    for block in blocks.values():
        if block:
            items.extend(block.pop('_late', []) or [])
    items.sort(key=lambda x: (-x['severity'], -(x.get('late_days') or 0)))
    out = []
    for it in items[:ATTENTION_LIMIT]:
        it = dict(it)
        it.pop('late_days', None)
        it['kind_label'] = KIND_LABELS[it['kind']]
        out.append(it)
    return out


def _finish_block(block: dict) -> None:
    """Đếm trạng thái của việc trong kỳ cho bảng Tóm tắt, rồi cắt danh sách còn ≤ ROW_LIMIT dòng.

    Việc trong kỳ = đúng các dòng của danh sách (Sự cố / Sửa chữa: phát sinh hoặc hoàn thành trong kỳ;
    Bảo trì: công trình có đợt đến hạn trong kỳ; Hạng mục nhỏ / Dự án: thực hiện giao kỳ). Đã hủy không tính.
    """
    rows = block.get('rows') or []
    counts = {'pending': 0, 'doing': 0, 'done': 0, 'cancelled': 0}
    overdue = 0
    for r in rows:
        counts[r.get('bucket') or 'pending'] += 1
        if r.get('timing') == 'Quá hạn':
            overdue += 1
    block['summary']['status'] = dict(
        counts, total=len(rows) - counts['cancelled'], overdue=overdue)
    for key in ('rows', 'round_rows'):
        if key in block and len(block[key]) > ROW_LIMIT:
            block[key] = block[key][:ROW_LIMIT]
            block[f'{key}_truncated'] = True


def build_work_report(user, *, d_from: date, d_to: date, kinds: Iterable[str],
                      today: Optional[date] = None, now=None) -> dict:
    from app.permissions import user_has_module_action

    now = now or timezone.now()
    today = today or timezone.localdate()
    kinds = [k for k in KINDS if k in set(kinds)]
    allowed = {k: can_view_kind(user, k) for k in KINDS}
    can_revenue = user_has_module_action(user, 'repairs_revenue', 'view')
    blocks: Dict[str, Optional[dict]] = {}
    for kind in kinds:
        if not allowed[kind]:
            blocks[kind] = None
            continue
        if kind == 'incident':
            blocks[kind] = _incident_block(user, d_from, d_to, now)
        elif kind == 'repair':
            blocks[kind] = _repair_block(user, d_from, d_to, now, can_revenue)
        elif kind == 'maintenance':
            blocks[kind] = _maintenance_block(d_from, d_to, today)
        elif kind == 'construction':
            blocks[kind] = _construction_block(user, d_from, d_to, today)
        elif kind == 'project':
            blocks[kind] = _project_block(user, d_from, d_to, today)
    for block in blocks.values():
        if block:
            _finish_block(block)
    attention = _attention(blocks)
    return {
        'from': d_from.isoformat(),
        'to': d_to.isoformat(),
        'today': today.isoformat(),
        'generated_at': _iso(now),
        'kinds': kinds,
        'allowed': allowed,
        'can_revenue': can_revenue,
        'labels': KIND_LABELS,
        'blocks': blocks,
        'attention': attention,
    }
