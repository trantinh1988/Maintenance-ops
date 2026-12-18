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
  chi tiết từng đợt ở `round_rows` (sheet riêng trong Excel). Trạng thái công trình chỉ xét đợt đã đến hạn tới
  hôm nay; đợt chưa tới hạn = «Sắp tới» (2026-12-10).
  Đợt đã có việc trên Điều phối (chủ app chốt 2026-12-17, cùng luật tab Quá hạn của Kế hoạch): hạn thật = Ngày
  bắt đầu đợt trước + chu kỳ (`_maintenance_real_due`); việc chưa tới ngày làm, không trễ hạn = Lên lịch
  (`scheduled`); đã tới ngày làm = Đang làm; việc bắt đầu sau hạn mà chưa xong = Quá hạn «đã xếp lịch»
  (`late_note`, công trình `late_scheduled` / `late_unplanned`).
- Bảng Tóm tắt (2026-12-09, tên cột giống các trang): Tổng trong kỳ · Chờ thực hiện · Đang làm · Hoàn thành ·
  Quá hạn · Đúng hạn — đếm theo trạng thái hiện tại của việc trong kỳ (`_finish_block`, `*_BUCKET`).
- Hạng mục nhỏ: trong kỳ = khoảng thực hiện giao kỳ (`construction_range_q`, như Tổng quan công trình);
  bước = Lên lịch / Có người làm / Đang thi công / Hoàn thành (`constructionStep` FE); % tiến độ từ
  `construction_progress` (chậm > 5 điểm so với kế hoạch tới hôm nay); đúng hạn = «Hoàn thành lúc» ≤ giờ
  kết thúc kế hoạch lúc xác nhận (`WorkCompletion.planned_end`, chỉ hạng mục xác nhận từ 2026-11-13).
- Dự án: trong kỳ = `project_range_q`; % thực tế / kế hoạch tới hôm nay của dự án, kết luận ±5 điểm và
  «Kế hoạch chưa đủ» (`project_overview.project_list_signals`) — cùng cột Tiến độ danh sách Dự án.
  Xong trong kỳ = Ngày nghiệm thu trong kỳ; đúng hạn = nghiệm thu ≤ Ngày kết thúc dự kiến.

GĐ2 (2026-12-09):
- So kỳ trước (`compare=1`, mặc định bật): kỳ trước cùng độ dài (`previous_range`: trọn tháng / quý / năm → lùi
  đúng số tháng, còn lại lùi số ngày), dựng lại các khối bằng cùng hàm → `previous.summary`.
- Tiến độ & đúng hạn theo kế hoạch gốc (`_plan_block`, mục 3.17 CLAUDE.md): việc có kỳ KPI (`due_on`) trong kỳ,
  Xong sớm · Đúng hạn · Trễ (do đội / khách quan) · Đang quá hạn, cùng `work_plan.outcomes` của KPI.
- Nhân lực (`_manpower_block`, quyền Xem Lịch công tác): ngày công theo loại việc + người phụ trách nhiều việc
  nhất, cùng nguồn Thống kê KPI (`StaffAssignmentStatsService`, `staff_kpi.apportion_days`).
- Nhận xét tự động (`_insights`): câu viết theo luật cố định từ đúng các số trên báo cáo, không dùng AI.

Rà soát 2026-12-10: kỳ đang chạy so với CÙNG SỐ NGÀY đầu của kỳ trước (`previous_range(..., today)`, `previous.partial`);
đúng hạn Bảo trì bỏ công trình chỉ có đợt đã duyệt bỏ / gộp khỏi mẫu số; % KH trung bình Hạng mục nhỏ chỉ trên hạng mục
đã nhập %; Việc cần chú ý gom Bảo trì theo công trình + mỗi loại giữ ≥ 2 dòng (`_attention`), `attention_total` = số
theo loại trước khi cắt.

PHẠM VI + TRẠNG THÁI (chủ app chốt 2026-12-10, thay các luật «trong kỳ» ở trên cho danh sách / bảng Tóm tắt):
- Việc của kỳ = MỚI trong kỳ + TỒN từ trước chưa xong lúc đầu kỳ (Sự cố: báo tới hết kỳ; Sửa chữa: nhận phiếu
  (`created_at`) tới hết kỳ; Hạng mục nhỏ / Dự án: bắt đầu (không có thì ngày tạo) tới hết kỳ; Bảo trì: đợt đến hạn
  tới hết kỳ) mà chưa xong trước đầu kỳ; bỏ đã hủy. Dòng có `carried` = tồn từ trước, `status.carried` / `new`.
- Trạng thái tính tại CUỐI KỲ (`_cutoff`: hết ngày cuối kỳ, kỳ đang chạy = bây giờ; `_as_of`): xong sau cuối kỳ
  = lúc đó còn Đang làm / Lên lịch; quá hạn = chưa xong tại mốc mà hạn < mốc.
- Nhóm KHÔNG chồng nhau (`_finish_block`): Tổng = Lên lịch + Đang làm + Đã xong + Quá hạn (Quá hạn tách khỏi
  Lên lịch / Đang làm). Số «hiện tại» (`attention`, `current`) giữ nguyên là tồn đọng lúc xem.

Mỗi khối chỉ có khi người xem có quyền Xem module nguồn, dữ liệu lọc theo phạm vi như trang nguồn.
`rows` = danh sách đầy đủ cho Excel (≤ ROW_LIMIT), `attention` = việc cần chú ý (≤ ATTENTION_LIMIT).
"""
from __future__ import annotations

import statistics
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Dict, Iterable, List, Optional

from dateutil.relativedelta import relativedelta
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
MAINT_STATUS = {'planned': 'Chờ thực hiện', 'scheduled': 'Đã xếp lịch', 'in_progress': 'Đang làm', 'done': 'Hoàn thành', 'waived': 'Đã duyệt bỏ / gộp'}


# Nhóm trạng thái chung cho bảng Tóm tắt — tên giống các trang (Chờ thực hiện · Đang làm · Hoàn thành).
BUCKET_LABELS = {'pending': 'Lên lịch', 'doing': 'Đang làm', 'done': 'Đã xong', 'overdue': 'Quá hạn',
                 'cancelled': 'Đã hủy', 'upcoming': 'Sắp tới'}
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


def _dmy(value) -> str:
    """'2026-11-30' → '30/11/2026' (chuỗi trong câu báo cáo)."""
    s = str(value or '')[:10]
    return f'{s[8:10]}/{s[5:7]}/{s[:4]}' if len(s) == 10 else s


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


def _cutoff(d_to: date, now) -> datetime:
    """Mốc «cuối kỳ» (chủ app chốt 2026-12-10): hết ngày cuối kỳ; kỳ đang chạy = bây giờ."""
    return min(_day_start(d_to + timedelta(days=1)), now)


def _date_end(d: Optional[date]) -> Optional[datetime]:
    """Hạn là NGÀY (Dự án, đợt bảo trì) → quá hạn từ đầu ngày hôm sau."""
    return _day_start(d + timedelta(days=1)) if d else None


def _as_of(cutoff: datetime, done_at, open_bucket: str, started: bool = True, deadline=None):
    """(nhóm, quá hạn) của một việc tại mốc cuối kỳ — chủ app chốt 2026-12-10.

    Xong trước mốc = 'done'. Xong SAU mốc (báo cáo kỳ cũ) = lúc đó còn đang làm (đã bắt đầu) / lên lịch.
    Chưa xong = nhóm theo trạng thái hiện tại. Quá hạn = chưa xong tại mốc mà hạn < mốc (tách riêng khỏi
    Lên lịch / Đang làm ở `_finish_block`).
    """
    if done_at is not None and done_at < cutoff:
        return 'done', False
    bucket = ('doing' if started else 'pending') if done_at is not None else open_bucket
    return bucket, bool(deadline is not None and deadline < cutoff)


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
    # Phạm vi (chủ app chốt 2026-12-10) = báo tới hết kỳ mà chưa xong trước kỳ: mới trong kỳ + tồn từ trước
    cutoff = _cutoff(d_to, now)
    start_dt = _day_start(d_from)
    rows_qs = (
        base.filter(reported_at__lt=_day_start(d_to + timedelta(days=1)))
        .filter(~Q(status__in=CLOSED_INCIDENT_STATUSES) | Q(resolved_at__gte=start_dt))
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
        done_at = i.resolved_at if closed else None
        bucket, overdue = _as_of(cutoff, done_at, INCIDENT_BUCKET.get(i.status, 'pending'), True, deadline)
        if bucket == 'done' or done_at is None:
            status_label = INCIDENT_STATUS.get(i.status, i.status or '')
        else:
            status_label = BUCKET_LABELS[bucket]
        rows.append({
            'id': i.id,
            'code': i.title or f'#{i.id}',
            'site': i.building.name if i.building_id else '',
            'system': i.system_type.name if i.system_type_id else '',
            'priority': PRIORITY_LABELS.get(i.priority, i.priority or ''),
            'status': status_label,
            'bucket': bucket,
            'overdue': overdue,
            'carried': bool(i.reported_at and i.reported_at < start_dt),
            'leader': _name(i.leader),
            'reported_at': _iso(i.reported_at),
            'deadline': _iso(deadline),
            'resolved_at': _iso(i.resolved_at) if closed else None,
            'timing': 'Quá hạn' if overdue else ('Đúng hạn' if in_time else ('Trễ' if in_time is False else '')),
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
    # Thời gian sửa (chủ app hỏi 2026-12-10 vì «trung bình 25,7 ngày»): chỉ phiếu có «Hoàn thành lúc» thật —
    # phiếu không nhập thì giờ cập nhật cuối (sửa phiếu sau nhiều tháng) làm số phình ra; dùng TRUNG VỊ
    # («một nửa số phiếu xong trong …», như Sự cố) — vài phiếu chờ linh kiện lâu không kéo cả kỳ.
    turnaround = sorted(
        max(0.0, (r.actual_return_date - r.receive_date).total_seconds() / 86400)
        for r in done_list if r.receive_date and r.actual_return_date
    )

    # Phạm vi (chủ app chốt 2026-12-10) = nhận phiếu tới hết kỳ (Ngày nhận = created_at) mà chưa xong trước kỳ
    cutoff = _cutoff(d_to, now)
    start_dt = _day_start(d_from)
    rows_qs = (
        base.exclude(status='cancelled')
        .filter(created_at__lt=_day_start(d_to + timedelta(days=1)))
        .annotate(done_at=Coalesce('actual_return_date', 'updated_at'))
        .filter(~Q(status__in=DONE_REPAIR_STATUSES) | Q(done_at__gte=start_dt))
        .select_related('leader').order_by('receive_date')
    )
    items = list(rows_qs)
    codes = codes_for(items)
    rows = []
    for r in items:
        is_done = r.status in DONE_REPAIR_STATUSES
        done_at = (r.actual_return_date or r.updated_at) if is_done else None
        started = bool(r.receive_date and r.receive_date < cutoff)
        deadline = r.expected_return_date + timedelta(hours=1) if r.expected_return_date else None
        bucket, overdue = _as_of(cutoff, done_at, REPAIR_BUCKET.get(r.status, 'pending'), started, deadline)
        timing = ''
        if overdue:
            timing = 'Quá hạn'
        elif bucket == 'done' and r.expected_return_date:
            timing = 'Đúng hạn' if done_at <= deadline else 'Trễ'
        title = (r.description or '').strip().split('\n')[0][:120]
        rows.append({
            'id': r.id,
            'code': codes.get(r.id) or f'#{r.id}',
            'title': title or (r.equipment_name or ''),
            'site': r.building_name or '',
            'equipment': r.equipment_name or '',
            'status': (REPAIR_STATUS.get(r.status, r.status or '') if bucket == 'done' or not is_done
                       else BUCKET_LABELS[bucket]),
            'bucket': bucket,
            'overdue': overdue,
            'carried': bool(r.created_at and r.created_at < start_dt),
            'leader': _name(r.leader),
            'receive_date': _iso(r.receive_date),
            'expected_return_date': _iso(r.expected_return_date),
            'done_at': _iso(done_at) if is_done else None,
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
        'median_days': round(statistics.median(turnaround), 1) if turnaround else None,
        'duration_count': len(turnaround),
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

    period = {'total': 0, 'planned': 0, 'scheduled': 0, 'in_progress': 0, 'done': 0, 'waived': 0, 'late_open': 0,
              'late_scheduled': 0, 'on_time': 0, 'late_done': 0, 'missing_report': 0, 'due': 0, 'upcoming': 0}
    real_due = _maintenance_real_due(active)
    buildings = set()
    rows = []
    # Phạm vi (chủ app chốt 2026-12-10) = đợt đến hạn tới hết kỳ mà chưa xong trước kỳ (mới + tồn từ trước);
    # trạng thái tại cuối kỳ (`cut` = ngày cuối kỳ, kỳ đang chạy = hôm nay).
    cut = min(d_to, today)
    for b in sorted(active, key=lambda x: (mo._d(x.get('ngay_bat_dau')) or date.min, x.get('building_name') or '')):
        raw = mo._status(b.get('trang_thai'))
        st = 'waived' if b.get('waived') and raw == 'planned' else raw
        # Đợt đã có việc trên Điều phối: kế hoạch dời Ngày bắt đầu đợt sang ngày của việc → hạn thật tính lại
        # (cùng luật `maintenance_overview.schedule_states`, chủ app chốt 2026-12-17)
        task_start = (mo._d(b.get('ngay_bat_dau')) or mo._d(b.get('ngay_thuc_hien'))) if raw != 'planned' else None
        due_on = real_due.get(id(b)) if raw != 'planned' else mo._d(b.get('ngay_bat_dau'))
        due_on = due_on or mo._d(b.get('ngay_bat_dau'))
        if due_on is None:
            continue
        if due_on > d_to and not (raw != 'planned' and task_start and task_start <= d_to):
            continue
        done_on = mo._d(b.get('ngay_thuc_hien')) if st == 'done' else None
        carried = due_on < d_from
        if carried and (st == 'waived' or (st == 'done' and (done_on is None or done_on < d_from))):
            continue  # đã xử lý trước kỳ
        if st == 'done' and done_on and done_on > cut:
            # làm sau cuối kỳ → tại cuối kỳ: đã xếp lịch (việc chưa tới ngày) / đang làm
            st, done_on = ('in_progress' if task_start and task_start <= cut else 'scheduled'), None
        elif st == 'in_progress' and not (task_start and task_start <= cut):
            st = 'scheduled'  # có việc trên Điều phối nhưng chưa tới ngày làm = Lên lịch
        period['total'] += 1
        period[st] += 1
        buildings.add(b.get('building_id'))
        # Đợt chưa tới ngày đến hạn mà chưa làm = «Sắp tới», không tính vào Chờ / Hoàn thành (chủ app chốt 2026-12-10).
        # Đã xếp lịch trong kỳ thì là «Lên lịch» (chủ app chốt 2026-12-17).
        upcoming = st == 'planned' and due_on > cut
        period['upcoming' if upcoming else 'due'] += 1
        timing = ''
        late_note = ''
        if st in ('planned', 'scheduled', 'in_progress') and due_on < cut and (
                st == 'planned' or (task_start and task_start > due_on)):
            # Quá hạn như tab Quá hạn của Kế hoạch: chưa có việc, hoặc việc bắt đầu sau hạn mà chưa xong
            period['late_open'] += 1
            timing = 'Trễ chưa làm'
            if st == 'scheduled':
                period['late_scheduled'] += 1
                late_note = f'đã xếp lịch {_dmy(task_start)}'
            elif st == 'in_progress':
                period['late_scheduled'] += 1
                late_note = f'đang làm, bắt đầu trễ {_dmy(task_start)}'
            else:
                late_note = 'chưa điều phối'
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
            'upcoming': upcoming,
            'carried': carried,
            'late_done': timing == 'Trễ',
            'site': b.get('building_name') or '',
            'zone': b.get('zone_name') or '',
            'system': b.get('system_type_name') or '',
            'dot': mo._int(b.get('so_thu_tu_dot')),
            'due_date': _iso(due_on),
            'done_date': _iso(done_on),
            'task_start': _iso(task_start) if st != 'done' else None,
            'late_note': late_note,
            'status': 'Sắp tới' if upcoming else MAINT_STATUS.get(st, st),
            'leader': b.get('leader_name') or '',
            'report': None if has_report is None else ('Có' if has_report else 'Thiếu'),
            'timing': timing,
        })
    sites = _maintenance_sites(rows, mo.group_by_building(states))
    done = period['done']
    late_items = []
    seen = set()
    for r in states:
        if r['state'] != 'overdue':
            continue
        # Một công trình + hệ thống + đợt chỉ một dòng (states có thể lặp khi có nhiều hợp đồng / kế hoạch)
        key = (r.get('building_id') or r.get('building_name'), r.get('system_type_id') or r.get('system_type_name'),
               r.get('dot'))
        if key in seen:
            continue
        seen.add(key)
        late_items.append({
            'kind': 'maintenance', 'id': r.get('dot_task_id'), 'building_id': r.get('building_id'),
            'path': None if r.get('dot_task_id') else '/assignments/add?need=overdue',
            'title': f"Đợt {r.get('dot') or '?'} · {r.get('system_type_name') or ''}".strip(' ·'),
            'site': r.get('building_name') or '',
            'reason': f"Bảo trì quá hạn {-(r.get('days') or 0)} ngày"
                      + ('' if r.get('scheduled') else ' · chưa điều phối'),
            'leader': r.get('dot_leader') or '',
            'severity': 1, 'late_days': -(r.get('days') or 0),
        })
    # Nợ đợt: HĐ đã hết hạn còn đợt chưa làm (nhóm riêng, không nằm trong quá hạn — maintenance_overview.schedule_debts)
    debts = mo.schedule_debts(batches, today)
    for r in debts:
        late = -(r.get('days') or 0)
        late_items.append({
            'kind': 'maintenance', 'id': r.get('dot_task_id'), 'building_id': r.get('building_id'),
            'path': None if r.get('dot_task_id') else '/maintenance/projects?tab=owed',
            'title': f"Đợt {', '.join(str(x) for x in r.get('owed_dots') or [])} · {r.get('system_type_name') or ''}".strip(' ·'),
            'site': r.get('building_name') or '',
            'reason': f"Nợ đợt — HĐ hết hạn {_dmy(r.get('end_date_hd'))}, quá {late} ngày"
                      + (' · đang làm bù' if r.get('scheduled') else ' · chưa làm bù'),
            'leader': r.get('dot_leader') or '',
            'severity': 1, 'late_days': late,
        })
    site_done = [x for x in sites if x['bucket'] == 'done']
    site_due = [x for x in sites if x['bucket'] != 'upcoming']
    # Mẫu số đúng hạn = công trình đã xong có ÍT NHẤT một đợt làm thật (chỉ đợt đã duyệt bỏ / gộp thì không so được)
    site_timed = [x for x in site_done if x['timing'] in ('Đúng hạn', 'Trễ')]
    return {
        'summary': _summary(
            len(site_due), len(site_done), sum(1 for x in site_due if x['bucket'] != 'done'),
            sum(1 for x in sites if x['late_open']),
            sum(1 for x in site_timed if x['timing'] == 'Đúng hạn'), len(site_timed), unit='công trình',
            upcoming_sites=len(sites) - len(site_due),
            # Quá hạn tách: còn đợt trễ chưa điều phối / mọi đợt trễ đã có việc (cùng tab Quá hạn của Kế hoạch)
            overdue_unplanned_sites=sum(1 for x in sites if x['overdue'] and x['late_unplanned']),
            overdue_scheduled_sites=sum(1 for x in sites if x['overdue'] and not x['late_unplanned']),
            scheduled_sites=sum(1 for x in sites if x['bucket'] == 'pending' and not x['overdue'] and x['scheduled'])),
        'period': dict(period, buildings=len(buildings), report_rate=_rate(done - period['missing_report'], done)),
        'current': dict({k: compliance.get(k, 0) for k in (
            'overdue_buildings', 'overdue_unplanned_buildings', 'due_buildings', 'in_progress_buildings',
            'tracked_buildings', 'due_days')}, **mo.debt_summary(debts)),
        'rows': sites,
        'round_rows': rows,
        '_late': late_items,
    }


def _maintenance_real_due(active: List[dict]) -> Dict[int, date]:
    """Hạn thật của đợt đã có việc trên Điều phối (id(batch) → ngày), cùng luật `schedule_states`.

    `from_schedules` dời Ngày bắt đầu đợt có việc sang ngày bắt đầu việc, nên hạn thật = Ngày bắt đầu đợt
    trước + chu kỳ; đợt đầu = khung chuẩn theo HĐ.
    """
    from app.services import maintenance_overview as mo

    by_schedule = defaultdict(list)
    for b in active:
        by_schedule[(b.get('schedule_id'), b.get('building_id'), b.get('system_type_id'))].append(b)
    out = {}
    for items in by_schedule.values():
        items = sorted(items, key=lambda x: mo._int(x.get('so_thu_tu_dot')))
        cycle = next((mo._int(x.get('chu_ky_thang')) for x in items if mo._int(x.get('chu_ky_thang')) > 0), 3)
        prev = None
        for b in items:
            if mo._status(b.get('trang_thai')) != 'planned':
                prev_start = mo._d(prev.get('ngay_bat_dau')) if prev else None
                if prev_start:
                    out[id(b)] = prev_start + relativedelta(months=cycle)
                else:
                    out[id(b)] = mo.round_bounds(b)[0] or mo._d(b.get('ngay_bat_dau'))
            prev = b
    return out


def _maintenance_sites(rounds: List[dict], by_building: dict) -> List[dict]:
    """Gom đợt đến hạn trong kỳ theo công trình (người dùng chốt 2026-12-09: báo cáo Bảo trì theo công trình).

    Chỉ đợt ĐÃ đến hạn (ngày đến hạn ≤ hôm nay) hoặc đã làm / đang làm mới quyết định trạng thái (chủ app chốt
    2026-12-10 — trước đó công trình đã làm đợt 1 mà đợt 2 chưa tới hạn bị xếp «Đang làm»):
    Hoàn thành = mọi đợt đã đến hạn đã làm (hoặc đã duyệt bỏ / gộp); Đang làm = có đợt đang làm trên Điều phối;
    Chờ thực hiện = còn đợt đã đến hạn chưa làm (Quá hạn là một phần của nhóm này); công trình chỉ có đợt chưa
    tới hạn = «Sắp tới» (bucket `upcoming`, không tính vào Tổng trong kỳ).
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
                '_systems': [], '_leaders': [], 'rounds': 0, 'upcoming': 0, 'done': 0, 'in_progress': 0, 'pending': 0,
                'scheduled': 0, 'late_scheduled': 0, 'next_start': None, 'carried': False,
                'waived': 0, 'late_open': 0, 'late_done': 0, 'missing_report': 0,
                'first_due': r['due_date'], 'last_done': None,
                'current': MAINT_STATE_LABELS.get(state, ''),
            }
        if r.get('carried'):
            g['carried'] = True
        if r.get('upcoming'):
            g['upcoming'] += 1
        else:
            g['rounds'] += 1
            st = r['state']
            g['pending' if st == 'planned' else st] += 1
        if r['timing'] == 'Trễ chưa làm':
            g['late_open'] += 1
            if r['state'] != 'planned':
                g['late_scheduled'] += 1
        if r['state'] == 'scheduled' and r.get('task_start') and (
                g['next_start'] is None or r['task_start'] < g['next_start']):
            g['next_start'] = r['task_start']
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
        if not g['rounds']:
            bucket = 'upcoming'
        elif closed == g['rounds']:
            bucket = 'done'
        elif g['in_progress']:
            bucket = 'doing'
        else:
            bucket = 'pending'  # Lên lịch: đã xếp lịch trên Điều phối / đến hạn chờ điều phối
        if g['late_open']:
            timing = 'Quá hạn'
        elif bucket == 'done' and g['done']:
            timing = 'Trễ' if g['late_done'] else 'Đúng hạn'
        else:
            timing = ''
        g['bucket'] = bucket
        g['overdue'] = bool(g['late_open']) and bucket not in ('done', 'upcoming')
        g['status'] = BUCKET_LABELS['overdue' if g['overdue'] else bucket]
        g['timing'] = timing
        g['systems'] = ', '.join(g.pop('_systems'))
        g['leader'] = ', '.join(g.pop('_leaders'))
        g['progress'] = f"{closed}/{g['rounds']}" if g['rounds'] else '—'
        g['late_unplanned'] = g['late_open'] - g['late_scheduled']
        notes = []
        if g['late_unplanned']:
            notes.append(f"{g['late_unplanned']} đợt trễ chưa điều phối")
        when = f" {_dmy(g['next_start'])}" if g['next_start'] else ''
        if g['late_scheduled']:
            notes.append(f"{g['late_scheduled']} đợt trễ đã xếp lịch{when}")
        elif when and bucket != 'done':
            notes.append(f'đã xếp lịch{when}')
        g['note'] = ' · '.join(notes)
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
    from app.services.construction_overview_kpi import filter_construction_due
    from app.services.construction_work_access import filter_construction_works_queryset_for_user

    base = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), user)
    # Phạm vi (chủ app chốt 2026-12-10) = bắt đầu (không có ngày thì ngày tạo) tới hết kỳ mà chưa xong trước kỳ:
    # mới trong kỳ + tồn từ trước (kể cả hạng mục lẽ ra xong tháng trước mà chưa bắt đầu). Bỏ đã hủy.
    end_dt = _day_start(d_to + timedelta(days=1))
    start_dt = _day_start(d_from)
    cutoff = _cutoff(d_to, timezone.now())
    period = (
        base.exclude(status='cancelled')
        .filter(Q(start_date__lt=end_dt) | Q(start_date__isnull=True, created_at__lt=end_dt))
        .filter(~Q(status='completed') | Q(end_date__gte=start_dt) | Q(end_date__isnull=True))
    )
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
        comp = completions.get(w.id)
        done_at = ((comp.completed_at if comp else None) or w.end_date) if status == 'completed' else None
        begin = w.start_date or w.created_at
        bucket, overdue = _as_of(cutoff, done_at, CW_BUCKET.get(status, 'pending'),
                                 bool(begin and begin < cutoff), w.end_date)
        if bucket == 'done':
            step = 3
        elif bucket == 'doing':
            step = 2
        else:
            step = 1 if w.id in staffed else 0
        if step >= 0:
            steps[step] += 1
        if _in(start_d or _local_date(w.created_at), d_from, d_to):
            received += 1
        timing = ''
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
                # KH trung bình trên CÙNG tập hạng mục đã nhập % — hai số mới so được với nhau
                if prog['planned'] is not None:
                    planned_sum += prog['planned']
                    planned_n += 1
            if prog['behind']:
                progress['behind'] += 1
        open_ = status in ('pending', 'in_progress')
        if overdue:
            timing = 'Quá hạn'
        if open_ and end_d and end_d < today:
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
            'bucket': bucket,
            'overdue': overdue,
            'carried': bool(begin and begin < start_dt),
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


def project_work_done_dates(projects) -> Dict[int, date]:
    """Ngày THI CÔNG XONG của dự án (chủ app chốt 2026-12-10 — Dự án «xong» theo ngày này, nghiệm thu là thủ tục
    sau). Chỉ dự án đã 100% hoặc đã nghiệm thu / đóng:
    1. mọi Công việc lá có «Ngày hoàn thành» (`ProjectTask.completed_date`, tự ghi khi đạt 100% —
       signals_project_log) → ngày lớn nhất;
    2. không đủ (dữ liệu cũ) → ngày làm cuối cùng có dấu hiện trường / sửa Công việc, KHÔNG SAU ngày nghiệm thu
       (ảnh + ghi chú / Đã làm theo `work_date`, ActivityLog sửa Công việc theo giờ ghi);
    3. không có → Ngày nghiệm thu / Ngày kết thúc thực tế.
    """
    from app.models import ActivityLog, ProjectTask, WorkDailyNote, WorkPhoto

    done = [p for p in projects if p.status in ('accepted', 'closed') or int(p.overall_progress or 0) >= 100]
    if not done:
        return {}
    ids = [p.id for p in done]
    rows = list(ProjectTask.objects.filter(project_id__in=ids).values(
        'id', 'project_id', 'parent_task_id', 'completed_date'))
    parents = {r['parent_task_id'] for r in rows if r['parent_task_id']}
    leaves = defaultdict(list)
    task_project = {}
    for r in rows:
        task_project[r['id']] = r['project_id']
        if r['id'] not in parents:
            leaves[r['project_id']].append(r['completed_date'])
    out: Dict[int, date] = {}
    need = {}
    for p in done:
        dates = leaves.get(p.id) or []
        if dates and all(dates):
            out[p.id] = max(dates)
            continue
        limit = p.acceptance_date or p.actual_end_date or timezone.localdate()
        need[p.id] = limit
    if need:
        last: Dict[int, date] = {}

        def push(pid, at):
            d = _local_date(at)
            if d is None or pid not in need or d > need[pid]:
                return
            if last.get(pid) is None or d > last[pid]:
                last[pid] = d

        # Ảnh / nhật ký ngày tính theo NGÀY LÀM (work_date) — đội hay ghi bù «Đã làm» mấy ngày sau
        for ph in WorkPhoto.objects.filter(source_type='project', source_id__in=list(need),
                                           deleted_at__isnull=True).values('source_id', 'work_date', 'created_at'):
            push(ph['source_id'], ph['work_date'] or ph['created_at'])
        for n in WorkDailyNote.objects.filter(source_type='project', source_id__in=list(need)).values(
                'source_id', 'body', 'work_date', 'done_at'):
            if (n['body'] or '').strip() or n['done_at']:
                push(n['source_id'], n['work_date'])
        task_ids = [t for t, pid in task_project.items() if pid in need]
        if task_ids:
            for log in ActivityLog.objects.filter(
                module='projects', object_id__in=[str(i) for i in task_ids], user__isnull=False,
                action__in=('create', 'update'), description__startswith='Cập nhật công việc',
            ).values('object_id', 'timestamp'):
                try:
                    push(task_project.get(int(log['object_id'])), log['timestamp'])
                except (TypeError, ValueError):
                    continue
        for pid, limit in need.items():
            out[pid] = last.get(pid) or limit
    return out


def _project_block(user, d_from, d_to, today) -> dict:
    from app.models import Project
    from app.services.construction_overview_kpi import filter_projects_due
    from app.services.project_access import filter_projects_queryset_for_user
    from app.services.project_overview import project_list_signals

    base = filter_projects_queryset_for_user(Project.objects.all(), user)
    # Phạm vi (chủ app chốt 2026-12-10) = bắt đầu (không có thì ngày tạo) tới hết kỳ mà chưa nghiệm thu / đóng
    # trước kỳ: mới + tồn từ trước (cả dự án «Lập kế hoạch» đã trễ). Trạng thái tại cuối kỳ. Bỏ đã hủy.
    cutoff = _cutoff(d_to, timezone.now())
    done_statuses = ('accepted', 'closed')
    period = (
        base.exclude(status='cancelled')
        .filter(Q(start_date__lte=d_to) | Q(start_date__isnull=True, created_at__lt=_day_start(d_to + timedelta(days=1))))
        .filter(~Q(status__in=done_statuses) | Q(acceptance_date__gte=d_from)
                | Q(acceptance_date__isnull=True, actual_end_date__gte=d_from))
    )
    items = list(period.select_related('project_manager').order_by('start_date', 'code'))
    done_on = project_work_done_dates(items)
    # Thi công xong trước kỳ (nghiệm thu muộn hơn) → không thuộc kỳ
    items = [p for p in items if not (done_on.get(p.id) and done_on[p.id] < d_from)]
    signals = project_list_signals([p.id for p in items], today=today)
    groups = {'planning': 0, 'in_progress': 0, 'pending_acceptance': 0, 'done': 0, 'cancelled': 0}
    verdicts = defaultdict(int)
    received = done = on_time = on_time_base = 0
    rows, late_items = [], []
    for p in items:
        sig = signals.get(p.id) or {}
        is_done = p.id in done_on
        acc = done_on.get(p.id)
        begin = p.start_date or _local_date(p.created_at)
        bucket, overdue = _as_of(cutoff, _day_start(acc) if acc else None, PROJECT_BUCKET.get(p.status, 'pending'),
                                 bool(begin and _day_start(begin) < cutoff), _date_end(p.planned_end_date))
        group = 'done' if bucket == 'done' else (p.status if p.status not in done_statuses else 'in_progress')
        if group in groups:
            groups[group] += 1
        if _in(p.start_date or _local_date(p.created_at), d_from, d_to):
            received += 1
        accepted_on = acc  # ngày thi công xong (không phải ngày nghiệm thu)
        timing = ''
        if acc and _in(accepted_on, d_from, d_to):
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
        if overdue:
            timing = 'Quá hạn'
        if active and int(p.overall_progress or 0) < 100 and p.planned_end_date and p.planned_end_date < today:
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
            'status': (PROJECT_STATUS.get(p.status, p.status) if bucket == 'done' or not is_done
                       else BUCKET_LABELS[bucket]),
            'bucket': bucket,
            'overdue': overdue,
            'carried': bool(begin and begin < d_from),
            'manager': _name(p.project_manager),
            'start_date': _iso(p.start_date),
            'planned_end_date': _iso(p.planned_end_date),
            'acceptance_date': _iso(p.acceptance_date),
            'work_done_date': _iso(done_on.get(p.id)),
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

ATTENTION_PER_KIND = 2  # mỗi loại việc có vấn đề được giữ ít nhất 2 dòng trong danh sách


def _attention_key(it: dict):
    return (-it['severity'], -(it.get('late_days') or 0))


def _group_maintenance_late(items: List[dict]) -> List[dict]:
    """Bảo trì: một công trình nhiều hệ thống / đợt quá hạn = một dòng (trước đó chiếm hết 10 dòng)."""
    groups: Dict[str, List[dict]] = {}
    order = []
    for it in sorted(items, key=_attention_key):
        key = it.get('site') or it.get('title') or ''
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(it)
    out = []
    for key in order:
        group = groups[key]
        first = dict(group[0])
        if len(group) > 1:
            first['title'] = f'{len(group)} hệ thống / đợt'
            first['reason'] = f"{first['reason']} (lâu nhất) · {len(group)} mục"
            first['count'] = len(group)
            # Nhiều mục → mở Tổng hợp công trình (mọi việc bảo trì của công trình)
            first['id'] = None
            first['path'] = (f"/buildings/{first['building_id']}/activity?kind=maintenance"
                             if first.get('building_id') else '/assignments/add?need=overdue')
        out.append(first)
    return out


def _attention(blocks: Dict[str, dict]):
    """Việc cần chú ý (≤ ATTENTION_LIMIT): nặng nhất trước, nhưng mỗi loại có vấn đề giữ ≥ ATTENTION_PER_KIND dòng
    để Bảo trì (hàng trăm ngày quá hạn) không đẩy mất Sự cố / Dự án. Trả (danh sách, tổng theo loại)."""
    by_kind: Dict[str, List[dict]] = {}
    for kind, block in blocks.items():
        if not block:
            continue
        items = block.pop('_late', []) or []
        if kind == 'maintenance':
            items = _group_maintenance_late(items)
        if items:
            by_kind[kind] = sorted(items, key=_attention_key)
    totals = {k: len(v) for k, v in by_kind.items()}
    picked = []
    for items in by_kind.values():
        picked.extend(items[:ATTENTION_PER_KIND])
    rest = sorted((it for items in by_kind.values() for it in items[ATTENTION_PER_KIND:]), key=_attention_key)
    picked = sorted(picked, key=_attention_key)[:ATTENTION_LIMIT]
    picked.extend(rest[:max(0, ATTENTION_LIMIT - len(picked))])
    out = []
    for it in sorted(picked, key=_attention_key):
        it = dict(it)
        it.pop('late_days', None)
        it['kind_label'] = KIND_LABELS[it['kind']]
        out.append(it)
    return out, totals


def _finish_block(block: dict) -> None:
    """Đếm trạng thái của việc trong kỳ cho bảng Tóm tắt, rồi cắt danh sách còn ≤ ROW_LIMIT dòng.

    Việc trong kỳ = đúng các dòng của danh sách (Sự cố / Sửa chữa: phát sinh hoặc hoàn thành trong kỳ;
    Bảo trì: công trình có đợt đến hạn trong kỳ; Hạng mục nhỏ / Dự án: thực hiện giao kỳ). Đã hủy không tính.
    """
    rows = block.get('rows') or []
    counts = {'pending': 0, 'doing': 0, 'done': 0, 'overdue': 0, 'cancelled': 0, 'upcoming': 0}
    carried = 0
    for r in rows:
        bucket = r.get('bucket') or 'pending'
        # Quá hạn tách riêng (chủ app chốt 2026-12-10): Tổng = Lên lịch + Đang làm + Đã xong + Quá hạn
        if bucket in ('pending', 'doing') and r.get('overdue'):
            bucket = 'overdue'
        counts[bucket] += 1
        if r.get('carried') and bucket not in ('cancelled', 'upcoming'):
            carried += 1
    total = len(rows) - counts['cancelled'] - counts['upcoming']
    block['summary']['status'] = dict(counts, total=total, carried=carried, new=total - carried)
    for key in ('rows', 'round_rows'):
        if key in block and len(block[key]) > ROW_LIMIT:
            block[key] = block[key][:ROW_LIMIT]
            block[f'{key}_truncated'] = True


# ---------------------------------------------------------------------------
# GĐ2 — So kỳ trước, tiến độ theo kế hoạch gốc, nhân lực, nhận xét tự động
# ---------------------------------------------------------------------------

def _add_months(d: date, months: int) -> date:
    idx = d.year * 12 + (d.month - 1) + months
    return date(idx // 12, idx % 12 + 1, 1)


def previous_range(d_from: date, d_to: date, today: Optional[date] = None):
    """Kỳ trước cùng độ dài: trọn tháng (tháng / quý / năm) → lùi đúng số tháng; còn lại → lùi số ngày.

    Kỳ đang chạy (`today` nằm trong kỳ, chưa tới ngày cuối) → kỳ trước cắt còn CÙNG SỐ NGÀY đã qua
    (01–10/12 so với 01–10/11), không thì 10 ngày bị so với cả tháng và mọi ↑ / ↓ đều sai (2026-12-10).
    """
    if d_from.day == 1 and (d_to + timedelta(days=1)).day == 1:
        months = (d_to.year - d_from.year) * 12 + d_to.month - d_from.month + 1
        start, end = _add_months(d_from, -months), d_from - timedelta(days=1)
    else:
        length = (d_to - d_from).days + 1
        end = d_from - timedelta(days=1)
        start = end - timedelta(days=length - 1)
    if today is not None and d_from <= today < d_to:
        end = min(end, start + (today - d_from))
    return start, end


def is_partial_period(d_from: date, d_to: date, today: date) -> bool:
    """Kỳ chưa kết thúc (hôm nay nằm trong kỳ, trước ngày cuối)."""
    return d_from <= today < d_to


def _build_blocks(user, kinds, allowed, can_revenue, d_from, d_to, today, now) -> Dict[str, Optional[dict]]:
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
    return blocks


def _compare_summary(block: Optional[dict]) -> Optional[dict]:
    """Phần số của một khối dùng để so kỳ (bảng Tóm tắt + phát sinh + doanh thu)."""
    if not block:
        return None
    s = block['summary']
    out = {
        'total': s['status']['total'], 'pending': s['status']['pending'], 'doing': s['status']['doing'],
        'done': s['status']['done'], 'overdue': s['status']['overdue'], 'received': s['received'],
        'on_time_rate': s['on_time_rate'], 'unit': s['unit'],
    }
    if block.get('revenue'):
        out['revenue'] = block['revenue']['total']
    return out


def _previous_report(user, kinds, allowed, can_revenue, d_from, d_to, today, now) -> dict:
    p_from, p_to = previous_range(d_from, d_to, today)
    blocks = _build_blocks(user, kinds, allowed, can_revenue, p_from, p_to, today, now)
    return {
        'from': p_from.isoformat(),
        'to': p_to.isoformat(),
        # Kỳ đang chạy → so cùng số ngày đã qua (FE ghi «cùng N ngày đầu»)
        'partial': is_partial_period(d_from, d_to, today),
        'days': (p_to - p_from).days + 1,
        'summary': {k: _compare_summary(b) for k, b in blocks.items()},
        '_blocks': blocks,
    }


# Loại việc của báo cáo → loại của kế hoạch gốc (`work_plan`, Dự án đo theo Công việc lá)
PLAN_KIND = {'incident': 'incident', 'repair': 'repair', 'maintenance': 'maintenance',
             'construction': 'construction', 'project': 'project_task'}
PLAN_STATUS_LABELS = {'early': 'Xong sớm', 'on_time': 'Đúng hạn', 'late': 'Trễ', 'overdue': 'Đang quá hạn'}
PLAN_LIST_LIMIT = 30


def _plan_visible(user, plan_kind: str, ids: set) -> Dict[int, dict]:
    """{id: {title, site}} của việc người xem được thấy (cùng phạm vi trang nguồn); phiếu đã xóa bị bỏ."""
    if not ids:
        return {}
    out: Dict[int, dict] = {}
    if plan_kind == 'incident':
        from app.models import Incident
        from app.services.technician_work_access import filter_led_queryset

        for r in filter_led_queryset(Incident.objects.filter(id__in=ids), user, 'leader_id').values(
                'id', 'title', 'building__name'):
            out[r['id']] = {'title': r['title'] or f"#{r['id']}", 'site': r['building__name'] or ''}
    elif plan_kind == 'repair':
        from app.models import Repair
        from app.services.repair_code import codes_for
        from app.services.technician_work_access import filter_repairs_queryset_for_user

        items = list(filter_repairs_queryset_for_user(Repair.objects.filter(id__in=ids), user).only(
            'id', 'building_name', 'description', 'equipment_name'))
        codes = codes_for(items)
        for r in items:
            out[r.id] = {'title': codes.get(r.id) or f'#{r.id}', 'site': r.building_name or ''}
    elif plan_kind == 'construction':
        from app.models import ConstructionWork
        from app.services.construction_work_access import filter_construction_works_queryset_for_user

        for r in filter_construction_works_queryset_for_user(
                ConstructionWork.objects.filter(id__in=ids), user).values('id', 'name', 'building_name'):
            out[r['id']] = {'title': r['name'] or f"#{r['id']}", 'site': r['building_name'] or ''}
    elif plan_kind == 'maintenance':
        from app.models import PersonnelTask

        for r in PersonnelTask.objects.filter(id__in=ids).values('id', 'building__name', 'system_type__name'):
            out[r['id']] = {'title': r['system_type__name'] or 'Bảo trì', 'site': r['building__name'] or ''}
    elif plan_kind == 'project_task':
        from app.models import Project, ProjectTask
        from app.services.project_access import filter_projects_queryset_for_user

        visible = filter_projects_queryset_for_user(Project.objects.all(), user).values('id')
        for r in ProjectTask.objects.filter(id__in=ids, project_id__in=visible).values(
                'id', 'name', 'project_id', 'project__code'):
            out[r['id']] = {'title': r['name'] or f"#{r['id']}", 'site': r['project__code'] or '',
                            'project_id': r['project_id']}
    return out


def _plan_block(user, kinds: List[str], d_from: date, d_to: date, today: date) -> Optional[dict]:
    """Tiến độ & đúng hạn theo kế hoạch gốc (mục 3.17): việc có kỳ KPI (`due_on`) trong kỳ báo cáo.

    Mỗi việc chỉ được tính ở một kỳ — cùng luật KPI: ngày xong nếu xong trước hạn, không thì ngày hết số ngày
    dự kiến. Trễ tách «do đội» (lý do Do đội hoặc chưa ghi) và «khách quan» (khách hàng, vật tư, thời tiết, khác).
    Việc không có kế hoạch gốc (trước ngày triển khai, chưa bắt đầu) không có trong mục này.
    """
    from app.services import work_plan as wp

    if not kinds or not wp.table_ready():
        return None
    until = min(d_to, today)
    by_kind = {k: {'total': 0, 'early': 0, 'on_time': 0, 'late_team': 0, 'late_excused': 0, 'overdue': 0,
                   'finished': 0, 'met': 0, 'met_rate': None} for k in kinds}
    result = {'until': until.isoformat(), 'cutoff': None, 'by_kind': by_kind, 'rows': [],
              'status_labels': PLAN_STATUS_LABELS}
    cutoff = wp.cutoff()
    result['cutoff'] = cutoff.isoformat() if cutoff else None
    if until < d_from:
        return result
    from app.models import WorkPlanBaseline

    plan_kinds = {PLAN_KIND[k]: k for k in kinds}
    candidates = list(
        WorkPlanBaseline.objects.filter(source_type__in=list(plan_kinds))
        .filter(Q(planned_start__lt=_day_start(until + timedelta(days=1)))
                | Q(planned_start__isnull=True, planned_end__lt=_day_start(until + timedelta(days=1))))
        .filter(planned_end__gte=_day_start(d_from - timedelta(days=MAX_DAYS)))
        .values_list('source_type', 'source_id', 'delay_reason')
    )
    ids_by_kind: Dict[str, set] = defaultdict(set)
    reasons = {}
    for st, sid, reason in candidates:
        ids_by_kind[st].add(sid)
        reasons[(st, sid)] = reason or ''
    visible = {st: _plan_visible(user, st, ids) for st, ids in ids_by_kind.items()}
    keys = [(st, sid) for st, ids in visible.items() for sid in ids]
    res = wp.outcomes(keys, until) if keys else {}
    rows = []
    for (st, sid), out in res.items():
        due_on = out.get('due_on')
        if not due_on or not (d_from.isoformat() <= due_on <= until.isoformat()):
            continue
        kind = plan_kinds[st]
        c = by_kind[kind]
        status = out['status']
        c['total'] += 1
        if status == 'late':
            c['late_excused' if out.get('excused') else 'late_team'] += 1
        elif status in c:
            c[status] += 1
        if status in ('early', 'on_time', 'late'):
            c['finished'] += 1
        if status in ('early', 'on_time'):
            c['met'] += 1
        if status in ('late', 'overdue'):
            info = visible[st].get(sid) or {}
            rows.append({
                'kind': kind, 'kind_label': KIND_LABELS[kind],
                'id': info.get('project_id') if st == 'project_task' else sid,
                'task_id': sid if st == 'project_task' else None,
                'title': info.get('title') or f'#{sid}', 'site': info.get('site') or '',
                'status': PLAN_STATUS_LABELS[status],
                'planned_days': out.get('planned_days'), 'actual_days': out.get('actual_days'),
                'late_days': out.get('late_days') or 0, 'late_hours': out.get('late_hours'),
                'deadline': out.get('deadline'),
                'reason': wp.REASON_LABELS.get(reasons.get((st, sid)) or '', '') or 'Chưa ghi lý do',
                'excused': bool(out.get('excused')),
            })
    for c in by_kind.values():
        c['met_rate'] = _rate(c['met'], c['finished'])
    rows.sort(key=lambda r: (r['excused'], 0 if r['status'] == 'Đang quá hạn' else 1, -(r['late_days'] or 0)))
    result['rows'] = rows[:PLAN_LIST_LIMIT]
    result['late_total'] = len(rows)
    return result


MANPOWER_TOP = 5


def can_view_manpower(user) -> bool:
    from app.permissions import is_scoped_role, user_has_module_action

    return not is_scoped_role(user) and user_has_module_action(user, 'hr_schedule', 'view')


def _manpower_block(kinds: List[str], d_from: date, d_to: date, today: date) -> Optional[dict]:
    """Nhân lực trong kỳ — cùng nguồn Lịch công tác / Thống kê KPI (`StaffAssignmentStatsService`).

    Ngày công = phần ngày có tên trên lưới (cả ngày 1, S / C 0,5) tới hôm nay; một người một ngày tối đa
    1 công, làm nhiều việc cùng ngày thì chia theo tỉ lệ ca (`staff_kpi.apportion_days`, như KPI).
    «Việc» = định nghĩa chung của Thống kê (dự án = 1 việc / dự án). Chỉ loại việc đang chọn.
    """
    from app.services import staff_kpi
    from app.services.staff_assignment_stats_service import StaffAssignmentStatsService as SAS

    until = min(d_to, today)
    sources = set(kinds)
    rows = SAS.collect_rows(date_from=d_from, date_to=d_to)
    uids = sorted({r['user_id'] for r in rows if r.get('user_id')})
    user_map, id_to_canonical, _ = SAS._canonical_user_map(uids)
    jobs_by_user = SAS._jobs_by_user(rows, d_from, d_to, id_to_canonical)
    days_by_kind = {k: 0.0 for k in kinds}
    people_by_kind = {k: set() for k in kinds}
    jobs_by_kind = {k: 0 for k in kinds}
    people = []
    for uid, jobs in jobs_by_user.items():
        staff_kpi.apportion_days(jobs)
        worked = 0.0
        lead_jobs = work_jobs = 0
        by_kind = defaultdict(float)
        for job in jobs:
            src = job['source']
            if src not in sources:
                continue
            jobs_by_kind[src] += 1
            if 'lead' in job['roles']:
                lead_jobs += 1
            if 'worker' in job['roles']:
                work_jobs += 1
            share = job.get('worker_share') or {}
            d = 0.0
            for day, w in share.items():
                try:
                    if date.fromisoformat(str(day)[:10]) > until:
                        continue
                except ValueError:
                    continue
                d += float(w or 0)
            if d > 0:
                people_by_kind[src].add(uid)
                by_kind[src] += d
                days_by_kind[src] += d
                worked += d
        if not (lead_jobs or work_jobs):
            continue
        user = user_map.get(uid)
        people.append({
            'user_id': uid,
            'name': (getattr(user, 'full_name', '') or getattr(user, 'username', '') or f'#{uid}') if user else f'#{uid}',
            'lead_jobs': lead_jobs,
            'work_jobs': work_jobs,
            'days': round(worked, 1),
            'by_kind': {k: round(v, 1) for k, v in by_kind.items()},
        })
    total_days = sum(days_by_kind.values())
    by_kind_rows = [
        {'kind': k, 'label': KIND_LABELS[k], 'days': round(days_by_kind[k], 1),
         'people': len(people_by_kind[k]), 'jobs': jobs_by_kind[k],
         'share': round(days_by_kind[k] * 100 / total_days) if total_days else None}
        for k in kinds
    ]
    top_leads = sorted((p for p in people if p['lead_jobs']),
                       key=lambda p: (-p['lead_jobs'], -p['days'], p['name'].casefold()))[:MANPOWER_TOP]
    top_days = sorted((p for p in people if p['days'] > 0),
                      key=lambda p: (-p['days'], p['name'].casefold()))[:MANPOWER_TOP]
    return {
        'until': until.isoformat() if until >= d_from else None,
        'total_days': round(total_days, 1),
        'people': sum(1 for p in people if p['days'] > 0),
        'by_kind': by_kind_rows,
        'top_leads': top_leads,
        'top_days': top_days,
        'staff': _manpower_staff(rows, sources, d_from, d_to),
    }


def _manpower_staff(rows, sources, d_from, d_to) -> dict:
    """Bảng cá nhân tách Kỹ thuật / Đội ngoài (chủ app chốt 2026-12-18) — số lấy THẲNG từ bộ tính trang KPI
    (`StaffAssignmentStatsService._aggregate`, cùng đầu vào `build_summary`: đếm theo loại việc đang chọn,
    điểm theo toàn bộ phân công) nên Phụ trách · Thực hiện · Chuyên cần · Công làm · KPI khớp đúng trang KPI
    cùng kỳ. Trước đó bảng cá nhân ghi «ngày công» thô (không hệ số loại việc) nên lệch «Công làm» của KPI.
    Đội = phòng ban «Đội ngoài» (`work_schedule_board.team_of`), còn lại Kỹ thuật."""
    from types import SimpleNamespace

    from app.services.staff_assignment_stats_service import StaffAssignmentStatsService as SAS
    from app.services.work_schedule_board import TEAM_EXTERNAL, team_of

    shown = [r for r in rows if r.get('source') in sources]
    partial = set(sources) != set(KINDS)
    summary = SAS._aggregate(shown, date_from=d_from, date_to=d_to, kpi_rows=rows, kpi_partial=partial)
    teams = {'tech': [], 'external': []}
    for e in summary['employees']:
        d = e.get('kpi_detail') or {}
        team = 'external' if team_of(SimpleNamespace(department=e.get('department'))) == TEAM_EXTERNAL else 'tech'
        teams[team].append({
            'user_id': e['user_id'],
            'name': e['full_name'],
            'code': e.get('employee_code') or '',
            'lead_jobs': e['lead_count'],
            'work_jobs': e['worker_count'],
            'present_days': d.get('attendance_present'),
            'need_days': d.get('attendance_need'),
            'worker_points': d.get('worker_points'),
            'output_target': d.get('output_target'),
            'lead_points': d.get('lead_points'),
            'score': e.get('kpi_score'),
            'grade': e.get('kpi_grade'),
            'manager': e.get('kpi_group') == 'manager',
        })
    return {**teams, 'kpi_until': summary['metrics'].get('kpi_until')}


INSIGHT_LIMIT = 6
CHANGE_MIN_PCT = 20
CHANGE_MIN_ABS = 3
RATE_DROP_POINTS = 10
TOP_SHARE_PCT = 30


def _pct_change(cur: int, prev: int) -> Optional[int]:
    return round((cur - prev) * 100 / prev) if prev else None


def _insights(blocks: Dict[str, Optional[dict]], previous: Optional[dict], plan: Optional[dict],
              manpower: Optional[dict]) -> List[dict]:
    """3–6 câu nhận xét viết theo luật cố định (không dùng AI). tone: bad (đỏ) · warn (cam) · good · info.

    Thứ tự ưu tiên: bad → warn → good → info. Mỗi câu chỉ dùng số đã có trên báo cáo.
    """
    out: List[dict] = []
    prev_sum = (previous or {}).get('summary') or {}
    for kind, block in blocks.items():
        if not block:
            continue
        label = KIND_LABELS[kind]
        s = block['summary']
        st = s['status']
        unit = s['unit']
        prev = prev_sum.get(kind)
        if prev is not None:
            change = _pct_change(st['total'], prev['total'])
            if change is not None and abs(change) >= CHANGE_MIN_PCT and abs(st['total'] - prev['total']) >= CHANGE_MIN_ABS:
                text = (f"{label} {'tăng' if change > 0 else 'giảm'} {abs(change)}% so với kỳ trước "
                        f"({prev['total']} → {st['total']} {unit})")
                tops = block.get('top_sites') or []
                if kind in ('incident', 'repair') and change > 0 and tops and st['total']:
                    share = round(tops[0]['count'] * 100 / max(1, s['received']))
                    if share >= TOP_SHARE_PCT and tops[0]['count'] >= CHANGE_MIN_ABS and tops[0]['name'] != '—':
                        text += f", {share}% nằm ở {tops[0]['name']}"
                tone = 'warn' if (change > 0 and kind == 'incident') else 'info'
                out.append({'tone': tone, 'kind': kind, 'text': text + '.'})
            if (s['on_time_rate'] is not None and prev['on_time_rate'] is not None
                    and prev['on_time_rate'] - s['on_time_rate'] >= RATE_DROP_POINTS):
                out.append({'tone': 'warn', 'kind': kind, 'text': (
                    f"Tỉ lệ đúng hạn {label} giảm từ {prev['on_time_rate']}% xuống {s['on_time_rate']}%.")})
            elif (s['on_time_rate'] is not None and prev['on_time_rate'] is not None
                    and s['on_time_rate'] - prev['on_time_rate'] >= RATE_DROP_POINTS):
                out.append({'tone': 'good', 'kind': kind, 'text': (
                    f"Tỉ lệ đúng hạn {label} tăng từ {prev['on_time_rate']}% lên {s['on_time_rate']}%.")})
        if st['overdue']:
            out.append({'tone': 'bad', 'kind': kind, 'text': f"{label}: {st['overdue']} {unit} quá hạn chưa xong"
                        + (' (gồm việc tồn từ trước kỳ).' if st.get('carried') else '.')})
        if kind == 'construction' and (block.get('progress') or {}).get('behind'):
            out.append({'tone': 'warn', 'kind': kind, 'text': (
                f"{block['progress']['behind']} hạng mục đang thi công chậm hơn kế hoạch quá "
                f"{block['behind_points']}%.")})
        if kind == 'construction' and (block.get('progress') or {}).get('not_updated'):
            out.append({'tone': 'info', 'kind': kind, 'text': (
                f"{block['progress']['not_updated']} hạng mục đang thi công chưa ai nhập % tiến độ.")})
        if kind == 'project' and (block.get('verdicts') or {}).get('Chậm'):
            out.append({'tone': 'warn', 'kind': kind, 'text': (
                f"{block['verdicts']['Chậm']} dự án đang thực hiện chậm tiến độ.")})
        if kind == 'maintenance' and (block.get('period') or {}).get('missing_report'):
            out.append({'tone': 'info', 'kind': kind, 'text': (
                f"{block['period']['missing_report']} đợt bảo trì đã làm còn thiếu biên bản.")})
        if kind == 'repair' and block.get('revenue') and prev and prev.get('revenue'):
            change = _pct_change(round(block['revenue']['total']), round(prev['revenue']))
            if change is not None and abs(change) >= CHANGE_MIN_PCT:
                out.append({'tone': 'good' if change > 0 else 'info', 'kind': kind, 'text': (
                    f"Doanh thu sửa chữa {'tăng' if change > 0 else 'giảm'} {abs(change)}% so với kỳ trước.")})
    if plan:
        team = sum(c['late_team'] for c in plan['by_kind'].values())
        overdue = sum(c['overdue'] for c in plan['by_kind'].values())
        finished = sum(c['finished'] for c in plan['by_kind'].values())
        met = sum(c['met'] for c in plan['by_kind'].values())
        if team:
            out.append({'tone': 'warn', 'kind': None, 'text': (
                f"{team} việc xong trễ so với kế hoạch gốc do đội hoặc chưa ghi lý do.")})
        if finished >= CHANGE_MIN_ABS and not team and not overdue:
            out.append({'tone': 'good', 'kind': None, 'text': (
                f"Mọi việc đến hạn trong kỳ theo kế hoạch gốc đều xong đúng hạn ({met}/{finished}).")})
    if manpower and manpower.get('top_leads'):
        top = manpower['top_leads'][0]
        if top['lead_jobs'] >= CHANGE_MIN_ABS:
            out.append({'tone': 'info', 'kind': None, 'text': (
                f"{top['name']} phụ trách nhiều việc nhất trong kỳ ({top['lead_jobs']} việc).")})
    order = {'bad': 0, 'warn': 1, 'good': 2, 'info': 3}
    out.sort(key=lambda x: order[x['tone']])
    return out[:INSIGHT_LIMIT]


def build_work_report(user, *, d_from: date, d_to: date, kinds: Iterable[str],
                      today: Optional[date] = None, now=None, compare: bool = True) -> dict:
    from app.permissions import user_has_module_action

    now = now or timezone.now()
    today = today or timezone.localdate()
    kinds = [k for k in KINDS if k in set(kinds)]
    allowed = {k: can_view_kind(user, k) for k in KINDS}
    can_revenue = user_has_module_action(user, 'repairs_revenue', 'view')
    blocks = _build_blocks(user, kinds, allowed, can_revenue, d_from, d_to, today, now)
    attention, attention_total = _attention(blocks)
    previous = None
    if compare:
        previous = _previous_report(user, kinds, allowed, can_revenue, d_from, d_to, today, now)
        for block in previous.pop('_blocks').values():
            if block:
                block.pop('_late', None)
    visible = [k for k in kinds if blocks.get(k)]
    plan = _plan_block(user, visible, d_from, d_to, today)
    can_manpower = can_view_manpower(user)
    manpower = _manpower_block(visible, d_from, d_to, today) if (can_manpower and visible) else None
    return {
        'from': d_from.isoformat(),
        'to': d_to.isoformat(),
        'today': today.isoformat(),
        'generated_at': _iso(now),
        'kinds': kinds,
        'allowed': allowed,
        'can_revenue': can_revenue,
        'can_manpower': can_manpower,
        'labels': KIND_LABELS,
        'blocks': blocks,
        'attention': attention,
        'attention_total': attention_total,
        'previous': previous,
        'plan': plan,
        'manpower': manpower,
        'insights': _insights(blocks, previous, plan, manpower),
    }
