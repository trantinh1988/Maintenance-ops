"""Xác nhận hoàn thành — Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ (người dùng chốt 2026-11-13).

Trước đây «Hoàn thành» ghi giờ kết thúc = lúc bấm: xác nhận trễ (13:00 cùng ngày, hôm sau, quản lý xác nhận thay)
kéo dài khung giờ của việc → lưới phân công, Lịch công tác, KPI lệch theo giờ bấm.

Luật mới (một nguồn cho mọi đường xác nhận — nút trên trang nguồn, Bảng công việc, Telegram, form):
- **Hoàn thành lúc** (giờ thực tế, ghi vào giờ kết thúc của phiếu) tách khỏi **lúc xác nhận** (`WorkCompletion`).
- Không nhập giờ → giờ sớm hơn giữa *bây giờ* và *giờ kết thúc kế hoạch* (không trước giờ bắt đầu):
  xác nhận trễ không đổi lưới; xác nhận sớm (xong sớm) thì lưới thu lại như cũ.
- Nhập giờ → giờ đó (không sau bây giờ, không trước giờ bắt đầu). Muộn hơn kế hoạch thì khung mở rộng;
  người làm của phần kéo dài do người xác nhận chọn (`finalize`, qua các hàm `bulk_set_*` — giữ hook Telegram).
- Người được xác nhận: người phụ trách (việc của mình) hoặc người có quyền Sửa module nguồn / quản lý Bảng
  công việc (xác nhận thay). Người thực hiện không xác nhận; không có bước duyệt hai cấp.

Bảng `work_completions` mới: mọi đọc / ghi qua `table_ready()` để worker chạy code mới trước migrate không lỗi.
"""
from __future__ import annotations

import contextvars
import logging
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from typing import Optional

from django.utils import timezone

logger = logging.getLogger(__name__)

# Xác nhận sau giờ hoàn thành quá chừng này = «xác nhận trễ» (thống kê).
LATE_CONFIRM_MINUTES = 120
# Giờ nhập «hoàn thành lúc» được lệch tối đa chừng này sau bây giờ (đồng hồ máy khác nhau).
FUTURE_TOLERANCE = timedelta(minutes=5)

KINDS = {
    'maintenance': {
        'label': 'Bảo trì',
        'done': ('completed', 'done'),
        'start': 'execution_date',
        'end': 'end_date',
        'planned': 'end_date',
        'modules': ('assignments_maintenance',),
    },
    'incident': {
        'label': 'Sự cố',
        'done': ('resolved', 'closed'),
        'start': 'execution_start',
        'end': 'execution_end',
        'planned': 'execution_end',
        'modules': ('incidents', 'assignments_incidents'),
    },
    'repair': {
        'label': 'Sửa chữa',
        'done': ('completed', 'returned'),
        'start': 'receive_date',
        'end': 'actual_return_date',
        'planned': 'expected_return_date',
        'modules': ('repairs',),
    },
    'construction': {
        'label': 'Hạng mục nhỏ',
        'done': ('completed',),
        'start': 'start_date',
        'end': 'end_date',
        'planned': 'end_date',
        'modules': ('assignments_construction',),
    },
}
# Việc Điều phối của sự cố (PersonnelTask work_type=incident): áp luật giờ, không ghi WorkCompletion riêng.
INCIDENT_TASK = 'incident_task'


class CompletionError(Exception):
    pass


def model_for(kind):
    from app.models import ConstructionWork, Incident, PersonnelTask, Repair

    return {
        'maintenance': PersonnelTask,
        'incident': Incident,
        'repair': Repair,
        'construction': ConstructionWork,
    }[kind]


def get_source(kind, source_id):
    if kind not in KINDS:
        raise CompletionError('Loại việc không hợp lệ.')
    qs = model_for(kind).objects.all()
    if kind == 'maintenance':
        qs = qs.filter(work_type='maintenance')
    obj = qs.filter(pk=source_id).first()
    if obj is None:
        raise CompletionError('Không tìm thấy việc.')
    return obj


# ---------------------------------------------------------------- bảng

_TABLE_READY = None


def table_ready() -> bool:
    global _TABLE_READY
    if _TABLE_READY:
        return True
    try:
        from django.db import connection

        _TABLE_READY = 'work_completions' in connection.introspection.table_names()
    except Exception:
        return False
    return bool(_TABLE_READY)


# ---------------------------------------------------------------- giờ hoàn thành

_OVERRIDE = contextvars.ContextVar('work_completion_override', default=None)


@contextmanager
def completion_override(kind, source_id, completed_at=None, *, note=''):
    """Giờ «hoàn thành lúc» người xác nhận đã nhập, cho đường lưu không nhận tham số giờ (Bảng công việc)."""
    token = _OVERRIDE.set({'kind': kind, 'id': int(source_id), 'at': completed_at, 'note': note or ''})
    try:
        yield
    finally:
        _OVERRIDE.reset(token)


def current_override(kind, source_id):
    value = _OVERRIDE.get()
    if not value or value['kind'] != kind or value['id'] != int(source_id or 0):
        return None
    return value


def _aware(value) -> Optional[datetime]:
    if value is None or value == '':
        return None
    if isinstance(value, str):
        from django.utils.dateparse import parse_date, parse_datetime

        parsed = parse_datetime(value.strip().replace(' ', 'T'))
        if parsed is None:
            day = parse_date(value.strip())
            if day is None:
                raise CompletionError('Giờ hoàn thành không hợp lệ.')
            parsed = datetime.combine(day, datetime.min.time())
        value = parsed
    elif isinstance(value, date) and not isinstance(value, datetime):
        value = datetime.combine(value, datetime.min.time())
    if timezone.is_naive(value):
        value = timezone.make_aware(value, timezone.get_current_timezone())
    return value


def parse_completed_at(value) -> Optional[datetime]:
    return _aware(value)


def default_completed_at(start, planned_end, now=None) -> datetime:
    """Không nhập giờ: giờ sớm hơn giữa bây giờ và giờ kết thúc kế hoạch, không trước giờ bắt đầu."""
    now = now or timezone.now()
    start, planned_end = _aware(start), _aware(planned_end)
    at = now if planned_end is None else min(now, planned_end)
    if start is not None and at < start:
        at = start
    return at


def resolve_completed_at(start, planned_end, requested=None, now=None, *, strict=False) -> datetime:
    """Giờ hoàn thành thực tế. strict=True (hộp xác nhận) → báo lỗi thay vì kẹp giờ."""
    now = now or timezone.now()
    requested = _aware(requested)
    if requested is None:
        return default_completed_at(start, planned_end, now)
    start = _aware(start)
    if requested > now + FUTURE_TOLERANCE:
        if strict:
            raise CompletionError('Giờ hoàn thành không được sau thời điểm hiện tại.')
        requested = now
    if start is not None and requested < start:
        if strict:
            raise CompletionError('Giờ hoàn thành phải sau giờ bắt đầu của việc.')
        requested = start
    return requested


# ---------------------------------------------------------------- phiếu

def leader_id_of(obj):
    return getattr(obj, 'leader_id', None)


def start_of(kind, obj):
    if kind == 'incident':
        task = _incident_task(obj)
        return obj.execution_start or (task.execution_date if task else None)
    return getattr(obj, KINDS[kind]['start'])


def planned_end_of(kind, obj):
    """Giờ kết thúc kế hoạch. Phiếu đã xong → bản đã chụp lúc xác nhận (giờ kết thúc đã thành giờ thực tế)."""
    if is_done(kind, obj):
        record = get_record(kind, obj.pk)
        if record is not None:
            return record.planned_end
    if kind == 'incident':
        task = _incident_task(obj)
        return obj.execution_end or (task.end_date if task else None)
    return getattr(obj, KINDS[kind]['planned'])


def is_done(kind, obj):
    return (getattr(obj, 'status', '') or '') in KINDS[kind]['done']


def _incident_task(incident):
    from app.services.incident_workflow import get_linked_personnel_task

    return get_linked_personnel_task(incident)


def is_self(user, obj) -> bool:
    from app.services.people import same_person_ids

    leader_id = leader_id_of(obj)
    return bool(leader_id) and leader_id in same_person_ids(user)


def can_confirm(user, kind, obj) -> bool:
    """Người phụ trách (việc của mình) hoặc người xác nhận thay: quyền Sửa module nguồn / quản lý Bảng công việc."""
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if is_self(user, obj):
        return True
    from app.permissions import is_scoped_role, user_has_module_action

    if is_scoped_role(user):
        return False
    if any(user_has_module_action(user, module, 'edit') for module in KINDS[kind]['modules']):
        return True
    from app.services.staff_task_service import user_manages_tasks

    return bool(user_manages_tasks(user))


# ---------------------------------------------------------------- ghi nhận

def get_record(kind, source_id):
    if not table_ready():
        return None
    from app.models import WorkCompletion

    return WorkCompletion.objects.filter(source_type=kind, source_id=source_id).select_related(
        'confirmed_by', 'leader',
    ).first()


def record_completion(kind, obj, *, completed_at, planned_end, actor=None, time_entered=False, note=''):
    if not table_ready():
        return None
    from app.models import WorkCompletion

    actor = actor if getattr(actor, 'is_authenticated', False) else None
    on_behalf = bool(actor) and bool(leader_id_of(obj)) and not is_self(actor, obj)
    try:
        row, _ = WorkCompletion.objects.update_or_create(
            source_type=kind,
            source_id=obj.pk,
            defaults={
                'completed_at': completed_at,
                'planned_end': planned_end,
                'confirmed_at': timezone.now(),
                'confirmed_by': actor,
                'leader_id': leader_id_of(obj),
                'on_behalf': on_behalf,
                'time_entered': bool(time_entered),
                'note': (note or '')[:2000],
            },
        )
        return row
    except Exception:
        logger.exception('[work completion] record failed %s#%s', kind, obj.pk)
        return None


def clear_completion(kind, source_id):
    if not table_ready():
        return
    from app.models import WorkCompletion

    WorkCompletion.objects.filter(source_type=kind, source_id=source_id).delete()


def _name(user):
    if user is None:
        return ''
    return user.full_name or user.username or ''


def _local(value):
    return timezone.localtime(value) if value else None


def _iso(value):
    return _local(value).isoformat() if value else None


def delay_minutes(record) -> int:
    if record is None or not record.confirmed_at or not record.completed_at:
        return 0
    return max(0, int((record.confirmed_at - record.completed_at).total_seconds() // 60))


def serialize_record(record):
    if record is None:
        return None
    delay = delay_minutes(record)
    return {
        'completed_at': _iso(record.completed_at),
        'planned_end': _iso(record.planned_end),
        'confirmed_at': _iso(record.confirmed_at),
        'confirmed_by_id': record.confirmed_by_id,
        'confirmed_by_name': _name(record.confirmed_by),
        'leader_id': record.leader_id,
        'leader_name': _name(record.leader),
        'on_behalf': record.on_behalf,
        'time_entered': record.time_entered,
        'note': record.note,
        'delay_minutes': delay,
        'late': delay > LATE_CONFIRM_MINUTES,
    }


def records_for(kind, ids) -> dict:
    """{source_id: serialize_record} — cho danh sách (một truy vấn)."""
    ids = [int(i) for i in ids if i]
    if not ids or not table_ready():
        return {}
    from app.models import WorkCompletion

    rows = WorkCompletion.objects.filter(source_type=kind, source_id__in=ids).select_related(
        'confirmed_by', 'leader',
    )
    return {row.source_id: serialize_record(row) for row in rows}


# ---------------------------------------------------------------- lưới phân công

def _grid(kind, obj):
    """(queryset hàng lưới, phiếu chủ lưới, (exclude_kind, exclude_id) cho kiểm tra bận)."""
    from app.models import ConstructionWorkDailyStaffing, PersonnelTaskDailyStaffing, RepairDailyStaffing

    if kind == 'maintenance':
        return PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=obj.pk), obj, ('maintenance', obj.pk)
    if kind == 'incident':
        task = _incident_task(obj)
        qs = PersonnelTaskDailyStaffing.objects.filter(personnel_task_id=task.pk if task else 0)
        return qs, task, ('incident', obj.pk)
    if kind == 'repair':
        return RepairDailyStaffing.objects.filter(repair_id=obj.pk), obj, ('repair', obj.pk)
    return ConstructionWorkDailyStaffing.objects.filter(construction_work_id=obj.pk), obj, ('construction', obj.pk)


def _local_date(value):
    value = _aware(value)
    return timezone.localtime(value).date() if value else None


def _grid_rows(kind, obj):
    qs, owner, busy_key = _grid(kind, obj)
    rows = list(qs.select_related('user').order_by('work_date', 'user_id'))
    return rows, owner, busy_key


SHIFT_LABEL = {'full': 'N', 'am': 'S', 'pm': 'C'}


def _shifts_overlap(a, b):
    return a == 'full' or b == 'full' or a == b


def _business_end_minutes(day):
    try:
        from app.services import ot_calc, ot_policy

        if ot_policy.day_kind(day) != 'weekday':
            return 0
        windows = ot_calc.business_windows(day, ot_policy.policy_for(day))
    except Exception:
        return None
    if not windows:
        return 0
    return windows[-1][1]


def _ot_warning(extended_from, completed_at):
    """Phần kéo dài có nằm ngoài giờ hành chính không — chỉ nhắc, giờ OT vẫn đi qua phiếu OT."""
    start, end = timezone.localtime(extended_from), timezone.localtime(completed_at)
    day = start.date()
    while day <= end.date():
        bend = _business_end_minutes(day)
        if bend is not None:
            last = end if day == end.date() else datetime.combine(day, datetime.max.time())
            minutes = last.hour * 60 + last.minute
            if bend == 0 or minutes > bend:
                return (
                    'Phần làm thêm có giờ ngoài giờ hành chính. Giờ đó chỉ được tính OT khi có phiếu OT '
                    '(Bảng công việc → Tăng ca), xác nhận hoàn thành không tự tạo OT.'
                )
        day += timedelta(days=1)
    return None


def preview(kind, obj, user, completed_at=None, now=None):
    """Hộp xác nhận: giờ mặc định, ai xác nhận, lưới sẽ đổi ra sao với giờ đang chọn."""
    from app.services.shift_day_weight import allowed_shifts_for_work_date, fit_shift, normalize_shift

    now = now or timezone.now()
    start = _aware(start_of(kind, obj))
    planned = _aware(planned_end_of(kind, obj))
    default = default_completed_at(start, planned, now)
    error = None
    try:
        actual = resolve_completed_at(start, planned, completed_at, now, strict=True) if completed_at else default
    except CompletionError as exc:
        error = str(exc)
        actual = default

    rows, _owner, (busy_kind, busy_id) = _grid_rows(kind, obj)
    plan_end_day = _local_date(planned) or _local_date(start)
    actual_day = _local_date(actual)

    extend, widen, removed, narrowed = [], [], [], []
    if planned is not None and actual > planned and plan_end_day:
        last_day = max((r.work_date for r in rows if r.work_date <= plan_end_day), default=None)
        last_rows = [r for r in rows if r.work_date == last_day] if last_day else []
        day = plan_end_day + timedelta(days=1)
        while day <= actual_day:
            allowed = allowed_shifts_for_work_date(day, start, actual)
            for r in last_rows:
                extend.append({
                    'date': day.isoformat(),
                    'user_id': r.user_id,
                    'name': _name(r.user),
                    'shift': fit_shift('full', allowed),
                    'checked': day.weekday() != 6,
                })
            day += timedelta(days=1)
        old_allowed = allowed_shifts_for_work_date(plan_end_day, start, planned)
        new_allowed = allowed_shifts_for_work_date(plan_end_day, start, actual)
        for r in rows:
            shift = normalize_shift(r.shift)
            if r.work_date == plan_end_day and 'full' in new_allowed and 'full' not in old_allowed and shift != 'full':
                widen.append({
                    'date': r.work_date.isoformat(),
                    'user_id': r.user_id,
                    'name': _name(r.user),
                    'from': shift,
                    'shift': 'full',
                    'checked': True,
                })
    elif actual_day is not None:
        allowed = allowed_shifts_for_work_date(actual_day, start, actual)
        for r in rows:
            if r.work_date > actual_day:
                removed.append({'date': r.work_date.isoformat(), 'user_id': r.user_id, 'name': _name(r.user)})
            elif r.work_date == actual_day:
                shift = normalize_shift(r.shift)
                fitted = fit_shift(shift, allowed)
                if fitted != shift:
                    narrowed.append({
                        'date': r.work_date.isoformat(), 'user_id': r.user_id, 'name': _name(r.user),
                        'from': shift, 'to': fitted,
                    })

    suggestions = extend + widen
    if suggestions:
        try:
            from app.services.project_staffing_conflicts import busy_for_users

            dates = sorted({s['date'] for s in suggestions})
            busy = busy_for_users(
                sorted({s['user_id'] for s in suggestions}),
                date.fromisoformat(dates[0]), date.fromisoformat(dates[-1]),
                exclude_kind=busy_kind, exclude_id=busy_id,
            )
            for s in suggestions:
                jobs = [
                    j for j in busy.get(f"{s['user_id']}|{s['date']}", [])
                    if _shifts_overlap(j.get('shift') or 'full', s['shift'])
                ]
                s['busy'] = [f"{j.get('kind_label', '')}: {j.get('title', '')}".strip(': ') for j in jobs]
        except Exception:
            logger.debug('[work completion] busy check failed', exc_info=True)

    leader = None
    if leader_id_of(obj):
        from app.models import User

        leader = User.objects.filter(pk=leader_id_of(obj)).only('id', 'full_name', 'username').first()
    return {
        'kind': kind,
        'id': obj.pk,
        'status': obj.status,
        'done': is_done(kind, obj),
        'start': _iso(start),
        'planned_end': _iso(planned),
        'default_completed_at': _iso(default),
        'completed_at': _iso(actual),
        'now': _iso(now),
        'error': error,
        'leader_id': leader_id_of(obj),
        'leader_name': _name(leader),
        'can_confirm': can_confirm(user, kind, obj),
        'is_self': is_self(user, obj),
        'late_vs_plan': bool(planned and actual > planned),
        'extend': extend,
        'widen': widen,
        'removed': removed,
        'narrowed': narrowed,
        'ot_warning': _ot_warning(planned, actual) if (planned and actual > planned) else None,
        'record': serialize_record(get_record(kind, obj.pk)),
    }


def finalize(kind, obj, user, *, note=None, rows=None):
    """Sau khi phiếu đã xong: ghi chú xác nhận + người làm của phần kéo dài (chỉ ngày trong khung mới)."""
    from app.services.shift_day_weight import normalize_shift

    if not is_done(kind, obj):
        raise CompletionError('Việc chưa ở trạng thái hoàn thành.')
    if not can_confirm(user, kind, obj):
        raise CompletionError('Bạn không có quyền xác nhận hoàn thành việc này.')
    added = 0
    if rows:
        added = _apply_rows(kind, obj, user, rows, normalize_shift)
    if note is not None and table_ready():
        from app.models import WorkCompletion

        WorkCompletion.objects.filter(source_type=kind, source_id=obj.pk).update(note=str(note)[:2000])
    return {'rows_applied': added, 'record': serialize_record(get_record(kind, obj.pk))}


def _apply_rows(kind, obj, user, rows, normalize_shift):
    """Ghi / đổi ô (ngày, người, ca) qua hàm bulk_set_* của loại việc, giữ các ô khác của ngày đó."""
    from collections import defaultdict

    current, owner, _busy = _grid_rows(kind, obj)
    if owner is None:
        raise CompletionError('Việc chưa có lưới phân công.')
    wanted = defaultdict(dict)
    for item in rows:
        try:
            day = date.fromisoformat(str(item.get('date'))[:10])
            uid = int(item.get('user_id'))
        except (TypeError, ValueError, AttributeError):
            raise CompletionError('Dòng người làm không hợp lệ.')
        wanted[day][uid] = normalize_shift(item.get('shift'))
    if not wanted:
        return 0
    days = []
    for day, people in sorted(wanted.items()):
        merged = {r.user_id: normalize_shift(r.shift) for r in current if r.work_date == day}
        merged.update(people)
        days.append({
            'work_date': day.isoformat(),
            'assignments': [{'user_id': uid, 'shift': shift} for uid, shift in merged.items()],
        })
    new_ids = {uid for people in wanted.values() for uid in people}
    actor = user if getattr(user, 'is_authenticated', False) else None
    if kind in ('maintenance', 'incident'):
        from app.models import UserBuildingAssignment
        from app.services.personnel_task_daily_staffing import bulk_set_task_daily_staffing

        pool = set(UserBuildingAssignment.objects.filter(personnel_task_id=owner.pk).values_list('user_id', flat=True))
        bulk_set_task_daily_staffing(
            owner, days=days, replace_range=False, personnel_ids=sorted(pool | new_ids), created_by=actor,
        )
    elif kind == 'repair':
        from app.services.repair_daily_staffing import bulk_set_repair_daily_staffing

        assigned = {int(i) for i in (owner.assigned_to_ids or []) if str(i).isdigit()}
        bulk_set_repair_daily_staffing(
            owner, days=days, replace_range=False, assigned_ids=sorted(assigned | new_ids), created_by=actor,
        )
    else:
        from app.services.construction_work_daily_staffing import bulk_set_work_daily_staffing

        pool = {int(i) for i in (owner.employee_ids or []) if str(i).isdigit()}
        bulk_set_work_daily_staffing(
            owner, days=days, replace_range=False, personnel_ids=sorted(pool | new_ids), created_by=actor,
        )
    return sum(len(p) for p in wanted.values())


# ---------------------------------------------------------------- thống kê

def stats(user, date_from: date, date_to: date, kind: Optional[str] = None):
    """Xác nhận trễ / xác nhận thay theo người phụ trách, trong khoảng ngày xác nhận."""
    if not table_ready():
        return {'rows': [], 'items': [], 'late_minutes': LATE_CONFIRM_MINUTES}
    from app.models import WorkCompletion
    from app.permissions import user_has_module_action

    tz = timezone.get_current_timezone()
    qs = WorkCompletion.objects.filter(
        confirmed_at__gte=datetime.combine(date_from, datetime.min.time(), tzinfo=tz),
        confirmed_at__lt=datetime.combine(date_to + timedelta(days=1), datetime.min.time(), tzinfo=tz),
    ).select_related('confirmed_by', 'leader')
    kinds = [kind] if kind in KINDS else list(KINDS)
    kinds = [
        k for k in kinds
        if any(user_has_module_action(user, module, 'view') for module in KINDS[k]['modules'])
    ]
    qs = qs.filter(source_type__in=kinds)

    by_leader = {}
    items = []
    for rec in qs.order_by('-confirmed_at'):
        data = serialize_record(rec)
        key = rec.leader_id or 0
        row = by_leader.setdefault(key, {
            'leader_id': rec.leader_id,
            'leader_name': data['leader_name'] or '(Chưa có người phụ trách)',
            'total': 0, 'self': 0, 'on_behalf': 0, 'late': 0, 'delay_total': 0, 'delay_max': 0,
        })
        row['total'] += 1
        row['on_behalf' if rec.on_behalf else 'self'] += 1
        if data['late']:
            row['late'] += 1
        row['delay_total'] += data['delay_minutes']
        row['delay_max'] = max(row['delay_max'], data['delay_minutes'])
        if data['late'] or rec.on_behalf:
            items.append({**data, 'kind': rec.source_type, 'kind_label': KINDS[rec.source_type]['label'],
                          'source_id': rec.source_id})
    rows = []
    for row in by_leader.values():
        row['delay_avg'] = int(row.pop('delay_total') / row['total']) if row['total'] else 0
        rows.append(row)
    rows.sort(key=lambda r: (-(r['late'] + r['on_behalf']), -r['total'], r['leader_name']))
    _attach_titles(items[:300])
    return {'rows': rows, 'items': items[:300], 'late_minutes': LATE_CONFIRM_MINUTES, 'kinds': kinds}


def _attach_titles(items):
    """Tên việc + đường dẫn mở phiếu cho danh sách thống kê."""
    from collections import defaultdict

    ids = defaultdict(list)
    for item in items:
        ids[item['kind']].append(item['source_id'])
    titles = {}
    for kind, pks in ids.items():
        for obj in model_for(kind).objects.filter(pk__in=pks):
            titles[(kind, obj.pk)] = source_title(kind, obj)
    for item in items:
        item['title'] = titles.get((item['kind'], item['source_id']), f"#{item['source_id']}")
        item['link'] = source_link(item['kind'], item['source_id'])


def source_title(kind, obj):
    if kind == 'maintenance':
        building = getattr(getattr(obj, 'building', None), 'name', '') or ''
        system = getattr(getattr(obj, 'system_type', None), 'name', '') or ''
        return ' · '.join(p for p in (building, system) if p) or f'Bảo trì #{obj.pk}'
    if kind == 'incident':
        return obj.title or f'Sự cố #{obj.pk}'
    if kind == 'repair':
        first = (obj.description or '').strip().splitlines()
        return (first[0][:80] if first else '') or f'Sửa chữa #{obj.pk}'
    return obj.name or f'Hạng mục #{obj.pk}'


def source_link(kind, source_id):
    return {
        'maintenance': f'/assignments/add?id={source_id}',
        'incident': f'/incidents?id={source_id}',
        'repair': f'/repairs?id={source_id}',
        'construction': f'/assignments/construction?id={source_id}',
    }[kind]
