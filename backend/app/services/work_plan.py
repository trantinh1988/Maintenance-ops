"""
Kế hoạch gốc & kết quả tiến độ của từng việc — người dùng chốt 2026-11-14.

Vì sao: «Hoàn thành» ghi ngày kết thúc của phiếu = ngày xong thật và lưới thu lại theo đó, nên trước đây
(1) xong sớm bị thiệt công (ít ngày trên lưới hơn), (2) không việc nào bị tính trễ (hạn = ngày xong).

1. Kế hoạch gốc (`WorkPlanBaseline`, bảng riêng): chụp TỰ ĐỘNG ở lần lưu đầu tiên sau khi việc bắt đầu
   (ngày bắt đầu kế hoạch ≤ hôm nay, hoặc đang làm, hoặc vừa hoàn thành), lấy giờ kế hoạch TRƯỚC lần sửa đó.
   Chỉ việc có ngày bắt đầu kế hoạch ≥ `WorkPlanSettings.started_on` (ngày triển khai) — việc cũ, việc đang
   dở lúc triển khai giữ luật KPI cũ; không sửa dữ liệu nào trước đó. Đổi hạn về sau KHÔNG đổi mốc, trừ
   «Gia hạn» (`extend`, quyền Sửa module nguồn, bắt buộc lý do, lưu lịch sử).
2. Đo theo SỐ NGÀY THỰC HIỆN (người dùng chốt 2026-11-14, phương án A): dự kiến = số ngày Thứ 2 – Thứ 7
   (bỏ lễ) từ ngày bắt đầu đến ngày kết thúc kế hoạch (form nhập «Số ngày thực hiện» → tự ra ngày kết thúc);
   thực tế = số ngày làm việc từ NGÀY ĐẦU TIÊN CÓ NGƯỜI TRÊN LƯỚI (không có lưới → ngày bắt đầu kế hoạch) đến
   ngày xong («Hoàn thành lúc» / giờ kết thúc khi đã xong; Công việc dự án = `completed_date`). Ngày chờ ở
   giữa vẫn tính (ghi lý do khách quan nếu không do đội). BẮT ĐẦU TRỄ KHÔNG BỊ TRỪ (đo thời lượng, không đo hạn).
   - Tiến độ (phần 20đ của KPI) mỗi việc: thực tế ≤ dự kiến 100% · vượt ≤ 1 ngày hoặc ≤ 10% 80% · ≤ 30% 50% ·
     hơn nữa, hoặc đang làm mà đã quá số ngày dự kiến 0%. Sự cố theo GIỜ so hạn xử lý (SLA / giờ hẹn):
     đúng hạn 100% · trễ ≤ 50% thời lượng SLA 50% · hơn 0%.
   - Hệ số tiến độ (nhân công làm + công phụ trách của việc đã xong, trừ Sự cố): dự kiến ÷ thực tế,
     giới hạn 0,8 – 1,25 (dự kiến 10, xong 7 → 1,43 → 1,25).
   - Kỳ KPI của một việc = ngày xong nếu xong trước hạn, không thì ngày hết số ngày dự kiến (một việc
     chỉ được chấm ở một kỳ).
   - Trễ có lý do khách quan (`delay_reason` ≠ team, người có quyền Sửa đặt) → Tiến độ 100%, hệ số 1,0.
   - ĐẾM NỬA NGÀY (người dùng chốt 2026-11-19): ngày đầu bắt đầu từ giờ nghỉ trưa, ngày cuối kết thúc
     trước khi hết nghỉ trưa, việc gọn trong một buổi = 0,5 (`plan_days`, cùng luật ca của lưới —
     `shift_day_weight.day_portion`, mốc nghỉ trưa theo Cài đặt OT của ngày đó; giờ 00:00 = cả ngày).
     Thực tế: ngày đầu theo ca trên lưới (chỉ S hoặc chỉ C = 0,5), ngày cuối theo giờ «Hoàn thành lúc».
     Hạn (`deadline`) và «quá số ngày» khi đang làm vẫn tính theo số ngày lịch làm việc của kế hoạch.

3. «SỐ NGÀY THỰC HIỆN» LƯU RIÊNG (người dùng chốt 2026-11-19): `WorkPlanTarget` (bảng riêng) giữ số người lập
   phiếu nhập — kể cả khi phiếu chưa có ngày — và số đã CHỐT khi chụp kế hoạch gốc (`baseline_days`).
   KPI: số ngày dự kiến = số đã chốt; không có → tính từ ngày bắt đầu → kết thúc như trước. Ghi qua trường
   `planned_days` của serializer Bảo trì / Sửa chữa / Hạng mục nhỏ (`PlannedDaysMixin`), đọc `days_info`.

Mọi đọc / ghi qua `table_ready()` / `targets_ready()`; lỗi không bao giờ chặn lưu phiếu.
"""
from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta

from django.utils import timezone

logger = logging.getLogger(__name__)

# (tỉ lệ trễ tối đa so thời lượng kế hoạch, điểm) — xét từ trên xuống; trễ ≤ 1 ngày luôn được mức đầu
PROGRESS_TIERS = ((0.10, 0.8), (0.30, 0.5))
LATE_GRACE_DAYS = 1
INCIDENT_TIERS = ((0.5, 0.5),)
FACTOR_MIN = 0.8
FACTOR_MAX = 1.25
NO_FACTOR_KINDS = frozenset({'incident'})
EXCUSE_REASONS = frozenset({'customer', 'material', 'weather', 'other'})
REASON_LABELS = {
    'team': 'Do đội', 'customer': 'Khách hàng / chủ nhà', 'material': 'Thiếu vật tư',
    'weather': 'Thời tiết', 'other': 'Khác',
}
KIND_LABELS = {
    'maintenance': 'Bảo trì', 'incident': 'Sự cố', 'repair': 'Sửa chữa',
    'construction': 'Hạng mục nhỏ', 'project_task': 'Công việc dự án',
}
KIND_MODULES = {
    'maintenance': ('assignments_maintenance',),
    'incident': ('incidents', 'assignments_incidents'),
    'repair': ('repairs',),
    'construction': ('assignments_construction',),
    'project_task': ('projects',),
}
DONE = {
    'maintenance': ('completed', 'done'),
    'incident': ('resolved', 'closed'),
    'repair': ('completed', 'returned'),
    'construction': ('completed',),
    'project_task': ('completed',),
}
ACTIVE = {
    'maintenance': (),
    'incident': ('pending', 'in_progress'),
    'repair': ('in_progress',),
    'construction': ('in_progress',),
    'project_task': ('in_progress',),
}
# Cột cần đọc (bản trước khi lưu) để tính bắt đầu / hạn kế hoạch
FIELDS = {
    'maintenance': ('status', 'execution_date', 'end_date'),
    'incident': ('status', 'execution_start', 'reported_at', 'execution_end', 'priority'),
    'repair': ('status', 'receive_date', 'expected_return_date'),
    'construction': ('status', 'start_date', 'end_date'),
    'project_task': ('status', 'start_date', 'due_date', 'progress_percent'),
}

_READY = None
_TARGETS_READY = None

import contextvars  # noqa: E402

# Số ngày gửi kèm lần TẠO phiếu (chưa có id) → capture_before_save dùng khi việc tạo ra đã bắt đầu
_DAYS_OVERRIDE: contextvars.ContextVar = contextvars.ContextVar('work_plan_days_override', default=None)


class PlanError(Exception):
    pass


def table_ready() -> bool:
    global _READY
    if _READY:
        return True
    try:
        from django.db import connection

        _READY = 'work_plan_baselines' in connection.introspection.table_names()
    except Exception:
        return False
    return bool(_READY)


def cutoff() -> date | None:
    """Ngày bắt đầu áp kế hoạch gốc (None = chưa migrate → tắt)."""
    if not table_ready():
        return None
    from app.models import WorkPlanSettings

    row = WorkPlanSettings.objects.filter(pk=1).values_list('started_on', flat=True).first()
    return row


def model_for(kind):
    from app.models import ConstructionWork, Incident, PersonnelTask, ProjectTask, Repair

    return {
        'maintenance': PersonnelTask, 'incident': Incident, 'repair': Repair,
        'construction': ConstructionWork, 'project_task': ProjectTask,
    }[kind]


def targets_ready() -> bool:
    global _TARGETS_READY
    if _TARGETS_READY:
        return True
    try:
        from django.db import connection

        _TARGETS_READY = 'work_plan_targets' in connection.introspection.table_names()
    except Exception:
        return False
    return bool(_TARGETS_READY)


def parse_days(value):
    """'6,5' / 6.5 / '' → 6.5 / None (bước 0,5, 0,5 – 366). Sai → PlanError."""
    if value is None:
        return None
    text = str(value).strip().replace(',', '.')
    if not text or text.lower() in ('null', 'none', 'undefined'):
        return None
    try:
        days = round(float(text) * 2) / 2
    except (TypeError, ValueError) as exc:
        raise PlanError('Số ngày thực hiện không hợp lệ.') from exc
    if days < 0.5 or days > 366:
        raise PlanError('Số ngày thực hiện từ 0,5 đến 366.')
    return days


class days_override:
    """`with days_override(kind, days):` quanh lần tạo phiếu — để chụp kế hoạch gốc ngay lúc tạo có số ngày."""

    def __init__(self, kind, days):
        self.value = {kind: days}

    def __enter__(self):
        self.token = _DAYS_OVERRIDE.set(self.value)
        return self

    def __exit__(self, *exc):
        _DAYS_OVERRIDE.reset(self.token)
        return False


def _target(kind, source_id):
    if not targets_ready() or not source_id:
        return None
    from app.models import WorkPlanTarget

    return WorkPlanTarget.objects.filter(source_type=kind, source_id=source_id).first()


def save_target(kind, source_id, days, user=None):
    """Lưu «Số ngày thực hiện» của phiếu (None = bỏ). Không đổi số đã chốt (`baseline_days`)."""
    if not kind or not source_id or not targets_ready():
        return
    from app.models import WorkPlanTarget

    by = user if getattr(user, 'pk', None) else None
    try:
        row = WorkPlanTarget.objects.filter(source_type=kind, source_id=source_id).first()
        if row is None:
            if days is not None:
                WorkPlanTarget.objects.create(source_type=kind, source_id=source_id, planned_days=days,
                                              updated_by=by)
            return
        old = float(row.planned_days) if row.planned_days is not None else None
        if old == days:
            return
        row.planned_days = days
        row.updated_by = by
        row.save(update_fields=['planned_days', 'updated_by', 'updated_at'])
    except Exception:
        logger.exception('[work plan] save target failed %s#%s', kind, source_id)


def _lock_days(kind, source_id, days):
    """Chốt số ngày khi chụp kế hoạch gốc (chỉ khi chưa chốt)."""
    if days is None or not targets_ready():
        return
    from app.models import WorkPlanTarget

    row, created = WorkPlanTarget.objects.get_or_create(
        source_type=kind, source_id=source_id, defaults={'planned_days': days, 'baseline_days': days})
    if not created and row.baseline_days is None:
        row.baseline_days = days
        row.save(update_fields=['baseline_days', 'updated_at'])


def _set_locked(kind, source_id, days):
    """Gia hạn: đổi số đã chốt (và số trên phiếu cho khớp)."""
    if days is None or not targets_ready():
        return
    from app.models import WorkPlanTarget

    WorkPlanTarget.objects.update_or_create(
        source_type=kind, source_id=source_id, defaults={'planned_days': days, 'baseline_days': days})


def locked_days(keys) -> dict:
    """{(kind, id): số ngày đã chốt} cho các việc có."""
    keys = list(keys or [])
    if not keys or not targets_ready():
        return {}
    from django.db.models import Q
    from app.models import WorkPlanTarget

    q = Q()
    for k, i in keys:
        q |= Q(source_type=k, source_id=i)
    try:
        return {(r.source_type, r.source_id): float(r.baseline_days)
                for r in WorkPlanTarget.objects.filter(q, baseline_days__isnull=False)}
    except Exception:
        logger.exception('[work plan] locked days failed')
        return {}


def _derived_days(base, holidays=None) -> float:
    if holidays is None:
        from app.services.staff_kpi import holidays_between

        d0 = _day(base.planned_start) or _day(base.planned_end)
        holidays = holidays_between(d0, _day(base.planned_end))
    return max(0.5, plan_days(base.planned_start or _day(base.planned_end), base.planned_end, holidays))


def days_info(kind, source_id) -> dict:
    """Ô «Số ngày thực hiện» khi mở phiếu: số đã nhập, đã chốt chưa (việc đã bắt đầu → đổi qua Gia hạn)."""
    out = {'planned_days': None, 'locked': False, 'locked_days': None}
    if not source_id:
        return out
    row = _target(kind, source_id)
    if row is not None and row.planned_days is not None:
        out['planned_days'] = _num(row.planned_days)
    if table_ready():
        from app.models import WorkPlanBaseline

        base = WorkPlanBaseline.objects.filter(source_type=kind, source_id=source_id).first()
        if base is not None:
            out['locked'] = True
            if row is not None and row.baseline_days is not None:
                out['locked_days'] = _num(row.baseline_days)
            else:
                out['locked_days'] = _num(_derived_days(base))
    return out


def kind_of(instance) -> str | None:
    label = instance._meta.label
    if label == 'app.PersonnelTask':
        return 'maintenance' if getattr(instance, 'work_type', None) == 'maintenance' else None
    return {
        'app.Incident': 'incident', 'app.Repair': 'repair', 'app.ConstructionWork': 'construction',
        'app.ProjectTask': 'project_task',
    }.get(label)


# ---------------------------------------------------------------- giờ

def _aware(value, end_of_day=False):
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if timezone.is_aware(value) else timezone.make_aware(value)
    if isinstance(value, date):
        return timezone.make_aware(datetime.combine(value, time(17, 0) if end_of_day else time(8, 0)))
    return None


def _day(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        return timezone.localtime(value).date() if timezone.is_aware(value) else value.date()
    return value


def plan_window(kind, values: dict):
    """(bắt đầu, hạn) kế hoạch từ một bản giá trị cột (dict)."""
    if kind == 'maintenance':
        return _aware(values.get('execution_date')), _aware(values.get('end_date'), True)
    if kind == 'incident':
        from app.services.incidents_repairs_kpi import DEFAULT_SLA_HOURS, INCIDENT_SLA_HOURS

        start = values.get('execution_start') or values.get('reported_at')
        end = values.get('execution_end')
        if not end and values.get('reported_at'):
            hours = INCIDENT_SLA_HOURS.get(values.get('priority'), DEFAULT_SLA_HOURS)
            end = values['reported_at'] + timedelta(hours=hours)
        return _aware(start), _aware(end, True)
    if kind == 'repair':
        return _aware(values.get('receive_date')), _aware(values.get('expected_return_date'), True)
    if kind == 'construction':
        return _aware(values.get('start_date')), _aware(values.get('end_date'), True)
    if kind == 'project_task':
        return _aware(values.get('start_date')), _aware(values.get('due_date'), True)
    return None, None


# ---------------------------------------------------------------- chụp kế hoạch gốc

def capture_before_save(sender, instance, **kwargs):
    """pre_save của 5 loại việc: lần lưu đầu tiên sau khi việc bắt đầu → chụp kế hoạch (bản trước khi sửa)."""
    if kwargs.get('raw'):
        return
    try:
        kind = kind_of(instance)
        if not kind:
            return
        start_on = cutoff()
        if start_on is None:
            return
        fields = FIELDS[kind]
        if instance.pk:
            values = sender.objects.filter(pk=instance.pk).values(*fields).first()
            if values is None:
                return
        else:
            values = {f: getattr(instance, f, None) for f in fields}
        new_status = getattr(instance, 'status', '') or ''
        old_status = values.get('status') or ''
        today = timezone.localdate()
        if kind == 'incident':
            # Sự cố: bắt đầu = lúc giao việc (rời trạng thái Mới); hạn = giờ hẹn vừa nhập lúc giao, không thì SLA
            if new_status not in ACTIVE[kind] and new_status not in DONE[kind]:
                return
            if old_status not in ACTIVE[kind] and old_status not in DONE[kind]:
                values = {f: getattr(instance, f, None) for f in fields}
        start, end = plan_window(kind, values)
        start_day = _day(start)
        if start_day is None or end is None or start_day < start_on:
            return
        started = (
            kind == 'incident' or start_day <= today
            or new_status in DONE[kind] or new_status in ACTIVE[kind] or old_status in ACTIVE[kind]
        )
        if not started:
            return
        if kind == 'project_task' and instance.pk and sender.objects.filter(parent_task_id=instance.pk).exists():
            return  # chỉ Công việc lá
        from app.models import WorkPlanBaseline

        source_id = instance.pk
        if source_id is None:
            days = (_DAYS_OVERRIDE.get() or {}).get(kind)
            instance._plan_capture = (kind, start, end, days)  # tạo mới đã bắt đầu → ghi sau khi có id
            return
        _, created = WorkPlanBaseline.objects.get_or_create(
            source_type=kind, source_id=source_id,
            defaults={'planned_start': start, 'planned_end': end, 'original_end': end},
        )
        if created:
            # Số ngày của phiếu TRƯỚC lần lưu này (cùng nguyên tắc với giờ kế hoạch)
            row = _target(kind, source_id)
            if row is not None and row.planned_days is not None:
                _lock_days(kind, source_id, float(row.planned_days))
    except Exception:
        logger.exception('[work plan] capture failed %s#%s', sender._meta.label, getattr(instance, 'pk', None))


def capture_after_create(sender, instance, created, **kwargs):
    pending = instance.__dict__.pop('_plan_capture', None)
    if not pending or kwargs.get('raw'):
        return
    try:
        from app.models import WorkPlanBaseline

        kind, start, end, days = pending
        WorkPlanBaseline.objects.get_or_create(
            source_type=kind, source_id=instance.pk,
            defaults={'planned_start': start, 'planned_end': end, 'original_end': end},
        )
        _lock_days(kind, instance.pk, days)
    except Exception:
        logger.exception('[work plan] capture after create failed %s#%s', sender._meta.label, instance.pk)


# ---------------------------------------------------------------- quyền, gia hạn, lý do trễ

def can_edit(user, kind) -> bool:
    from app.permissions import is_scoped_role, user_has_module_action

    if not user or not getattr(user, 'is_authenticated', False) or is_scoped_role(user):
        return False
    return any(user_has_module_action(user, m, 'edit') for m in KIND_MODULES.get(kind, ()))


def can_view(user, kind) -> bool:
    from app.permissions import user_has_module_action

    if not user or not getattr(user, 'is_authenticated', False):
        return False
    return any(user_has_module_action(user, m, 'view') for m in KIND_MODULES.get(kind, ())) or can_edit(user, kind)


def _get(kind, source_id):
    if kind not in KIND_MODULES:
        raise PlanError('Loại việc không hợp lệ.')
    if not table_ready():
        raise PlanError('Máy chủ chưa cập nhật dữ liệu (cần chạy migrate).')
    from app.models import WorkPlanBaseline

    row = WorkPlanBaseline.objects.filter(source_type=kind, source_id=source_id).first()
    if row is None:
        raise PlanError('Việc này chưa có kế hoạch gốc (bắt đầu trước ngày áp dụng hoặc chưa bắt đầu).')
    return row


def _parse_end(value):
    if isinstance(value, (datetime, date)):
        return _aware(value, True)
    text = str(value or '').strip()
    if not text:
        raise PlanError('Chọn hạn mới.')
    try:
        if len(text) <= 10:
            return _aware(date.fromisoformat(text), True)
        return _aware(datetime.fromisoformat(text.replace('Z', '+00:00')), True)
    except ValueError as exc:
        raise PlanError('Hạn mới không hợp lệ.') from exc


def _is_workday(day: date, holidays) -> bool:
    return day.weekday() != 6 and day not in holidays


def _num(value: float):
    value = round(float(value) * 2) / 2
    return int(value) if value == int(value) else value


def plan_days(start, end, holidays) -> float:
    """Số ngày thực hiện (bước 0,5) từ giờ bắt đầu tới giờ kết thúc: mỗi ngày Thứ 2 – Thứ 7 không lễ được 1,
    ngày đầu / cuối chỉ một buổi được 0,5 (luật ca của lưới, mốc nghỉ trưa theo Cài đặt OT)."""
    from app.services.shift_day_weight import day_portion, to_local_datetime

    s, e = to_local_datetime(start), to_local_datetime(end)
    if s is None and e is None:
        return 0.0
    d0 = (s or e).date()
    d1 = (e or s).date()
    if d1 < d0:
        return 0.0
    total, cur = 0.0, d0
    while cur <= d1:
        if _is_workday(cur, holidays):
            total += day_portion(cur, s, e)
        cur += timedelta(days=1)
    return total


def day_end_minutes(day: date) -> tuple[int, int]:
    """(phút hết ca sáng, phút hết giờ hành chính) của ngày theo Cài đặt OT (T7 khung riêng)."""
    from app.services.shift_day_weight import day_shift_bounds

    lunch_start, _ = day_shift_bounds(day)
    try:
        from app.services import ot_calc, ot_policy

        try:
            policy = ot_policy.policy_for(day)
        except Exception:
            policy = ot_policy.default_policy()
        windows = ot_calc.business_windows(day, policy) or sorted(
            (ot_calc.hm(a), ot_calc.hm(b)) for a, b in (policy.weekday_hours or []))
        if windows:
            return lunch_start, windows[-1][1]
    except Exception:
        pass
    return lunch_start, 17 * 60


def end_for_days(start, days, holidays) -> datetime | None:
    """Giờ kết thúc (local naive) khi làm `days` ngày (bước 0,5) kể từ giờ bắt đầu — chiều ngược của plan_days.
    Hết số ngày giữa ngày → hết ca sáng; tròn ngày → hết giờ hành chính của ngày đó."""
    from app.services.shift_day_weight import day_portion, to_local_datetime

    s = to_local_datetime(start)
    if s is None:
        return None
    remaining = max(0.5, round(float(days) * 2) / 2)
    cur = s.date()
    for _ in range(1000):
        if _is_workday(cur, holidays):
            portion = day_portion(cur, s if cur == s.date() else None, None)
            if remaining <= portion:
                morning_end, day_end = day_end_minutes(cur)
                if portion == 1 and remaining == 0.5:
                    minutes = morning_end
                else:
                    minutes = day_end
                return datetime.combine(cur, time(minutes // 60, minutes % 60))
            remaining -= portion
        cur += timedelta(days=1)
    return datetime.combine(cur, time(17))


def add_workdays(start: date, days: int, holidays) -> date:
    """Ngày làm việc thứ `days` tính từ `start` (Thứ 2 – Thứ 7, bỏ lễ; ngày bắt đầu là ngày 1)."""
    cur, count = start, 0
    while True:
        if cur.weekday() != 6 and cur not in holidays:
            count += 1
            if count >= max(1, int(days)):
                return cur
        cur += timedelta(days=1)


def extend(kind, source_id, user, new_end, reason, planned_days=None):
    """Gia hạn (thêm số ngày thực hiện hoặc dời ngày kết thúc ra sau), bắt buộc lý do, lưu lịch sử."""
    reason = (reason or '').strip()
    if not reason:
        raise PlanError('Ghi lý do gia hạn.')
    row = _get(kind, source_id)
    if planned_days not in (None, ''):
        days = parse_days(planned_days)
        if days is None:
            raise PlanError('Nhập số ngày.')
        current = days_info(kind, source_id).get('locked_days')
        if current is not None and days <= float(current):
            raise PlanError('Số ngày mới phải lớn hơn số ngày hiện tại.')
        from app.services.staff_kpi import holidays_between

        start_day = _day(row.planned_start) or _day(row.planned_end)
        holidays = holidays_between(start_day, start_day + timedelta(days=int(days) * 2 + 60))
        if row.planned_start:
            new_end = end_for_days(row.planned_start, days, holidays)
        else:
            new_end = add_workdays(start_day, int(days + 0.5), holidays)
    end = _parse_end(new_end)
    if end <= row.planned_end and planned_days in (None, ''):
        raise PlanError('Hạn mới phải sau hạn hiện tại.')
    if end < row.planned_end:
        end = row.planned_end
    history = list(row.extensions or [])
    history.append({
        'at': timezone.now().isoformat(),
        'by': getattr(user, 'id', None),
        'by_name': getattr(user, 'full_name', '') or getattr(user, 'username', ''),
        'from': row.planned_end.isoformat(),
        'to': end.isoformat(),
        'reason': reason[:255],
        'days': days if planned_days not in (None, '') else None,
    })
    row.planned_end = end
    row.extensions = history
    row.save(update_fields=['planned_end', 'extensions'])
    if planned_days not in (None, ''):
        _set_locked(kind, source_id, days)
    else:
        locked = locked_days([(kind, source_id)])
        if locked:
            _set_locked(kind, source_id, _num(_derived_days(row)))
    return row


def set_delay(kind, source_id, user, reason, note=''):
    """Lý do trễ: 'team' = do đội (vẫn trừ); khác = khách quan (không trừ). '' = bỏ."""
    reason = (reason or '').strip()
    if reason and reason not in REASON_LABELS:
        raise PlanError('Lý do không hợp lệ.')
    row = _get(kind, source_id)
    row.delay_reason = reason
    row.delay_note = (note or '').strip()[:255]
    row.delay_by = user if reason else None
    row.delay_at = timezone.now() if reason else None
    row.save(update_fields=['delay_reason', 'delay_note', 'delay_by', 'delay_at'])
    return row


# ---------------------------------------------------------------- kết quả

def _workdays(d0, d1, holidays) -> int:
    if d0 is None or d1 is None or d1 < d0:
        return 0
    n, cur = 0, d0
    while cur <= d1:
        if cur.weekday() != 6 and cur not in holidays:
            n += 1
        cur += timedelta(days=1)
    return n


def _actual_ends(keys_by_kind: dict) -> dict:
    """{(kind, id): (đã xong, giờ xong thật hoặc None)}."""
    from app.services import work_completion as wc

    out = {}
    for kind, ids in keys_by_kind.items():
        if not ids:
            continue
        model = model_for(kind)
        if kind == 'project_task':
            for pk, status, done_on, progress in model.objects.filter(pk__in=ids).values_list(
                'id', 'status', 'completed_date', 'progress_percent',
            ):
                done = status in DONE[kind] or (progress or 0) >= 100
                out[(kind, pk)] = (done, _aware(done_on, True) if done and done_on else None)
            continue
        end_field = {'maintenance': 'end_date', 'incident': 'execution_end', 'repair': 'actual_return_date',
                     'construction': 'end_date'}[kind]
        records = {}
        if wc.table_ready():
            from app.models import WorkCompletion

            records = dict(WorkCompletion.objects.filter(source_type=kind, source_id__in=ids).values_list(
                'source_id', 'completed_at',
            ))
        for pk, status, end in model.objects.filter(pk__in=ids).values_list('id', 'status', end_field):
            done = status in DONE[kind]
            out[(kind, pk)] = (done, (records.get(pk) or _aware(end, True)) if done else None)
    return out


def first_grid_days(keys_by_kind: dict) -> dict:
    """{(kind, id): ngày đầu tiên có người trên lưới phân công} — ngày bắt đầu thực tế."""
    from django.db.models import Min
    from app.models import (
        ConstructionWorkDailyStaffing, PersonnelTaskDailyStaffing, ProjectTaskDailyStaffing, RepairDailyStaffing,
    )

    grids = {
        'maintenance': (PersonnelTaskDailyStaffing, 'personnel_task_id'),
        'repair': (RepairDailyStaffing, 'repair_id'),
        'construction': (ConstructionWorkDailyStaffing, 'construction_work_id'),
        'project_task': (ProjectTaskDailyStaffing, 'task_id'),
    }
    out = {}
    for kind, ids in keys_by_kind.items():
        if kind not in grids or not ids:
            continue
        model, fk = grids[kind]
        try:
            rows = (model.objects.filter(**{f'{fk}__in': ids}, user_id__isnull=False)
                    .values(fk).annotate(first=Min('work_date')))
            for r in rows:
                out[(kind, r[fk])] = r['first']
        except Exception:
            logger.exception('[work plan] first grid day failed %s', kind)
    return out


def first_grid_half(first_days: dict) -> set:
    """Các việc mà NGÀY ĐẦU có người trên lưới chỉ có một buổi (mọi ô cùng S, hoặc cùng C) → ngày đầu = 0,5."""
    from app.models import (
        ConstructionWorkDailyStaffing, PersonnelTaskDailyStaffing, ProjectTaskDailyStaffing, RepairDailyStaffing,
    )

    grids = {
        'maintenance': (PersonnelTaskDailyStaffing, 'personnel_task_id'),
        'repair': (RepairDailyStaffing, 'repair_id'),
        'construction': (ConstructionWorkDailyStaffing, 'construction_work_id'),
        'project_task': (ProjectTaskDailyStaffing, 'task_id'),
    }
    by_kind: dict[str, dict] = {}
    for (kind, sid), day in first_days.items():
        if kind in grids and day:
            by_kind.setdefault(kind, {})[sid] = day
    out = set()
    for kind, days in by_kind.items():
        model, fk = grids[kind]
        if not any(f.name == 'shift' for f in model._meta.get_fields()):
            continue
        shifts: dict[int, set] = {}
        try:
            rows = model.objects.filter(**{f'{fk}__in': list(days)}, user_id__isnull=False,
                                        work_date__in=set(days.values())).values_list(fk, 'work_date', 'shift')
            for sid, work_date, shift in rows:
                if days.get(sid) == work_date:
                    shifts.setdefault(sid, set()).add(str(shift or 'full').lower())
        except Exception:
            logger.exception('[work plan] first grid shifts failed %s', kind)
            continue
        for sid, values in shifts.items():
            if values in ({'am'}, {'pm'}):
                out.add((kind, sid))
    return out


def outcomes(keys, until: date, holidays: set | None = None) -> dict:
    """
    {(kind, id): kết quả tiến độ} cho các việc CÓ kế hoạch gốc. Việc không có → không có trong kết quả
    (KPI dùng luật cũ). `until` = mốc xem (xong sau mốc này coi như chưa xong).
    """
    keys = {(k, int(i)) for k, i in keys if k in KIND_MODULES and i is not None and int(i) > 0}
    if not keys or not table_ready():
        return {}
    from django.db.models import Q
    from app.models import WorkPlanBaseline

    by_kind: dict[str, set] = {}
    for k, i in keys:
        by_kind.setdefault(k, set()).add(i)
    q = Q()
    for k, ids in by_kind.items():
        q |= Q(source_type=k, source_id__in=ids)
    rows = list(WorkPlanBaseline.objects.filter(q))
    if not rows:
        return {}
    ids_by_kind = {k: {r.source_id for r in rows if r.source_type == k} for k in by_kind}
    ends = _actual_ends(ids_by_kind)
    starts = first_grid_days(ids_by_kind)
    halves = first_grid_half(starts)
    fixed = locked_days((r.source_type, r.source_id) for r in rows)
    if holidays is None:
        from app.services.staff_kpi import holidays_between

        lo = min((_day(r.planned_start) or _day(r.planned_end)) for r in rows)
        holidays = holidays_between(lo, max(until, max(_day(r.planned_end) for r in rows)) + timedelta(days=400))
    out = {}
    for row in rows:
        key = (row.source_type, row.source_id)
        done, actual = ends.get(key, (False, None))
        out[key] = evaluate(row, done, actual, until, holidays, starts.get(key), key in halves, fixed.get(key))
    return out


def evaluate(row, done, actual, until: date, holidays, actual_start: date | None = None,
             first_day_half: bool = False, fixed_days: float | None = None) -> dict:
    kind = row.source_type
    start_day = _day(row.planned_start) or _day(row.planned_end)
    end_day = _day(row.planned_end)
    actual_day = _day(actual) if actual else None
    done_by_until = bool(done and actual_day and actual_day <= until)
    excused = (row.delay_reason or '') in EXCUSE_REASONS
    planned_span = max(1, _workdays(start_day, end_day, holidays))   # số ngày lịch làm việc (hạn, quá hạn)
    planned_days = _num(max(0.5, plan_days(row.planned_start or end_day, row.planned_end, holidays)))
    if fixed_days and kind != 'incident':
        # «Số ngày thực hiện» đã chốt khi việc bắt đầu là thước đo (không theo ngày trên phiếu)
        planned_days = _num(fixed_days)
        fixed_end = end_for_days(row.planned_start, fixed_days, holidays) if row.planned_start else None
        planned_span = (max(1, _workdays(start_day, fixed_end.date(), holidays)) if fixed_end
                        else max(1, int(fixed_days + 0.5)))
    res = {
        'kind': kind,
        'planned_start': start_day.isoformat() if start_day else None,
        'planned_end': end_day.isoformat() if end_day else None,
        'original_end': _day(row.original_end).isoformat() if row.original_end else None,
        'extended': len(row.extensions or []),
        'planned_days': planned_days,
        'actual_start': None,
        'deadline': None,
        'done': done_by_until,
        'actual_end': actual_day.isoformat() if done_by_until else None,
        'actual_days': None,
        'late_days': 0,
        'early_days': 0,
        'late_hours': None,
        'excused': excused,
        'delay_reason': row.delay_reason or '',
        'factor': 1.0,
        'score': None,
        'status': 'open',
        'due_on': None,
    }
    if kind == 'incident':
        # Sự cố: theo giờ, so hạn xử lý (SLA / giờ hẹn)
        res['deadline'] = end_day.isoformat() if end_day else None
        if not done_by_until:
            if end_day and end_day <= until and timezone.now() > row.planned_end:
                res['status'], res['due_on'] = 'overdue', end_day.isoformat()
                res['score'] = 1.0 if excused else 0.0
            return res
        late = (actual - row.planned_end).total_seconds()
        span = (row.planned_end - row.planned_start).total_seconds() if row.planned_start else 0
        res['late_hours'] = round(max(0.0, late) / 3600, 1)
        res['due_on'] = min(actual_day, end_day).isoformat()
        if late <= 0:
            res['score'], res['status'] = 1.0, 'on_time'
        else:
            res['status'] = 'late'
            score = 0.0
            for ratio, value in INCIDENT_TIERS:
                if span > 0 and late <= ratio * span:
                    score = value
                    break
            res['score'] = 1.0 if excused else score
        return res

    # Còn lại: đo SỐ NGÀY THỰC HIỆN từ ngày bắt đầu thực tế (ngày đầu có người trên lưới)
    began = actual_start or start_day
    if done_by_until and actual_day < began:
        began = actual_day
    deadline = add_workdays(began, planned_span, holidays)
    res['actual_start'] = began.isoformat()
    res['deadline'] = deadline.isoformat()
    if not done_by_until:
        elapsed = _workdays(began, until, holidays) if began <= until else 0
        if elapsed > planned_span:
            res['status'], res['due_on'] = 'overdue', deadline.isoformat()
            res['late_days'] = elapsed - planned_span
            res['score'] = 1.0 if excused else 0.0
        return res
    actual_days = _num(max(0.5, _actual_days(row, began, actual, holidays, first_day_half, start_day)))
    res['actual_days'] = actual_days
    res['due_on'] = min(actual_day, deadline).isoformat()
    if actual_days > planned_days:
        late_days = _num(actual_days - planned_days)
        res['late_days'] = late_days
        res['status'] = 'late'
        score = 0.0
        if late_days <= LATE_GRACE_DAYS:
            score = PROGRESS_TIERS[0][1]
        else:
            for ratio, value in PROGRESS_TIERS:
                if late_days <= ratio * planned_days:
                    score = value
                    break
        res['score'] = 1.0 if excused else score
    else:
        res['early_days'] = _num(planned_days - actual_days)
        res['status'] = 'early' if res['early_days'] > 0 else 'on_time'
        res['score'] = 1.0
    factor = planned_days / actual_days
    if excused and factor < 1:
        factor = 1.0
    res['factor'] = round(min(FACTOR_MAX, max(FACTOR_MIN, factor)), 3)
    return res


def _actual_days(row, began: date, actual, holidays, first_day_half: bool, start_day: date) -> float:
    """Số ngày thực tế (bước 0,5): ngày đầu theo ca trên lưới (chỉ S / chỉ C = 0,5; không có lưới mà bắt đầu
    đúng ngày kế hoạch → theo giờ bắt đầu kế hoạch), ngày cuối theo giờ xong, giữa = 1."""
    from app.services.shift_day_weight import day_portion, to_local_datetime

    end = to_local_datetime(actual)
    plan_start = to_local_datetime(row.planned_start) if began == start_day else None
    total, cur = 0.0, began
    while cur <= end.date():
        if _is_workday(cur, holidays):
            portion = day_portion(cur, None, end)
            if cur == began:
                if first_day_half:
                    portion = min(portion, 0.5)
                elif plan_start is not None:
                    portion = min(portion, day_portion(cur, plan_start, end))
            total += portion
        cur += timedelta(days=1)
    return total


def holidays_list(date_from: date, date_to: date) -> list[str]:
    from app.services.staff_kpi import holidays_between

    return sorted(d.isoformat() for d in holidays_between(date_from, date_to))


def work_calendar(date_from: date, date_to: date) -> dict:
    """Lịch làm việc cho giao diện (ô «Số ngày thực hiện», ràng buộc ca của lưới): ngày lễ kèm tên + các bản
    Cài đặt OT hiệu lực trong khoảng (giờ HC T2–T6 / T7, nghỉ trưa) — FE đếm nửa ngày giống plan_days."""
    from app.models import PublicHoliday
    from app.services import ot_calc, ot_policy

    names = dict(PublicHoliday.objects.filter(date__gte=date_from, date__lte=date_to).values_list('date', 'name'))
    versions = []
    try:
        if ot_policy._tables_ready():
            qs = ot_policy._policy_qs().order_by('effective_from')
            first = qs.filter(effective_from__lte=date_from).order_by('-effective_from').first()
            versions = ([first] if first else []) + list(qs.filter(effective_from__gt=date_from,
                                                                       effective_from__lte=date_to))
    except Exception:
        logger.exception('[work plan] calendar policies failed')
    if not versions:
        versions = [ot_policy.default_policy()]

    def windows(raw):
        return [[ot_calc.hm(a), ot_calc.hm(b)] for a, b in sorted(raw or [])]

    return {
        'holidays': sorted(d.isoformat() for d in names),
        'holiday_names': {d.isoformat(): n or 'Ngày lễ' for d, n in names.items()},
        'policies': [{
            'from': p.effective_from.isoformat() if p.effective_from else None,
            'weekday': windows(p.weekday_hours),
            'saturday': windows(p.saturday_hours),
            'lunch': [ot_calc.hm(p.lunch_start), ot_calc.hm(p.lunch_end)],
        } for p in versions],
    }


# ---------------------------------------------------------------- hiển thị

def serialize(row, outcome=None) -> dict:
    data = {
        'kind': row.source_type,
        'source_id': row.source_id,
        'planned_start': row.planned_start.isoformat() if row.planned_start else None,
        'planned_end': row.planned_end.isoformat() if row.planned_end else None,
        'original_end': row.original_end.isoformat() if row.original_end else None,
        'captured_at': row.captured_at.isoformat() if row.captured_at else None,
        'extensions': row.extensions or [],
        'delay_reason': row.delay_reason or '',
        'delay_reason_label': REASON_LABELS.get(row.delay_reason or '', ''),
        'delay_note': row.delay_note or '',
        'delay_by_name': (getattr(row.delay_by, 'full_name', '') or '') if row.delay_by_id else '',
        'delay_at': row.delay_at.isoformat() if row.delay_at else None,
    }
    if outcome:
        data['outcome'] = outcome
    return data


def info(kind, ids, until: date | None = None) -> dict:
    """{id: serialize + outcome} cho chi tiết việc."""
    if kind not in KIND_MODULES or not table_ready():
        return {}
    from app.models import WorkPlanBaseline

    ids = [int(i) for i in ids if str(i).isdigit()]
    rows = list(WorkPlanBaseline.objects.filter(source_type=kind, source_id__in=ids).select_related('delay_by'))
    if not rows:
        return {}
    until = until or timezone.localdate()
    res = outcomes([(kind, r.source_id) for r in rows], until)
    return {r.source_id: serialize(r, res.get((kind, r.source_id))) for r in rows}
