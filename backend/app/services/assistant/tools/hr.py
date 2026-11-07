"""Nhân viên: chấm công, nghỉ phép, số ngày phép, OT — đọc đúng bảng của trang Chấm công
(`Timesheet`, `LeaveRequest`, `LeaveBalance`, `OvertimeRecord`). Quyền: Chấm công (`hr_attendance`) Xem;
vai trò giới hạn (kỹ thuật, QL dự án) không dùng được.

Ký hiệu bảng công: N (V) = cả ngày = 1 công; S / C = nửa buổi = 0,5 công + 0,5 ngày phép; P = nghỉ phép;
X = vắng không phép; H = ngày lễ. Ô của ngày chưa tới (bảng công khởi tạo sẵn cả tháng) không tính.
"""
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from app.permissions import is_scoped_role
from app.services.assistant import access, periods
from app.services.assistant.text import clip, fold, tokens
from app.services.assistant.tools import Table, ToolError, ToolResult, date_text, register

LEAVE_TYPE_LABELS = {
    'MORNING': 'Nửa buổi sáng',
    'AFTERNOON': 'Nửa buổi chiều',
    'FULL_DAY': 'Cả ngày',
    'MULTI_DAY': 'Nhiều ngày',
}
LEAVE_STATUS_LABELS = {'PENDING': 'Chờ duyệt', 'APPROVED': 'Đã duyệt', 'REJECTED': 'Từ chối', 'CANCELLED': 'Đã hủy'}
LEAVE_CATEGORY_LABELS = {'ANNUAL': 'Phép năm', 'SICK': 'Nghỉ bệnh', 'PERSONAL': 'Phép cá nhân', 'COMP_OFF': 'Nghỉ bù'}
OT_WORK_LABELS = {
    'maintenance': 'Bảo trì', 'incident': 'Sự cố', 'construction': 'Hạng mục nhỏ', 'repair': 'Sửa chữa', 'project': 'Dự án',
    'MAINTENANCE': 'Bảo trì', 'INCIDENT': 'Sự cố', 'CONSTRUCTION': 'Hạng mục nhỏ', 'REPAIR': 'Sửa chữa',
    'PROJECT_TASK': 'Dự án',
}

PERSON_PARAMS = {
    'person_id': {'type': 'integer', 'description': 'Một nhân viên (person_id từ find_people)'},
    'department': {'type': 'string', 'description': 'Lọc phòng ban (khớp một phần, vd. "Kỹ thuật", "Đội ngoài")'},
}


def _allowed(user):
    return not is_scoped_role(user) and access.can(user, 'hr_attendance')


def _employee_filter(qs, args, field='employee'):
    if args.get('person_id'):
        qs = qs.filter(**{f'{field}_id__in': access.person_ids(args['person_id'])})
    return qs


def _dept_ok(department, args):
    words = tokens(args.get('department') or '')
    if not words:
        return True
    parts = fold(department or '').split()
    return all(any(p.startswith(w) for p in parts) for w in words)


def _num(value):
    value = float(value or 0)
    return int(value) if value == int(value) else round(value, 1)


def _holidays(start, end):
    from app.models import PublicHoliday

    return set(PublicHoliday.objects.filter(date__gte=start, date__lte=end).values_list('date', flat=True))


def _working_days(start, end, holidays):
    """Ngày làm việc (Thứ Hai – Thứ Bảy, trừ ngày lễ) — cùng cách tính công chuẩn của trang Chấm công."""
    days, day = 0, start
    while day <= end:
        if day.weekday() != 6 and day not in holidays:
            days += 1
        day += timedelta(days=1)
    return days


def _clip_to_today(period, args):
    date_to = period.date_to
    if not args.get('include_future'):
        date_to = min(date_to, periods.today())
    if date_to < period.date_from:
        raise ToolError('empty_period', 'Khoảng ngày này chưa diễn ra nên chưa có số liệu chấm công.')
    return date_to


# ---------------------------------------------------------------------------
# Chấm công
# ---------------------------------------------------------------------------

@register(
    'attendance_summary',
    'Chấm công theo nhân viên trong kỳ (mặc định tháng này, tính tới hôm nay): số ngày công, nghỉ phép, vắng không '
    'phép, ngày lễ; công chuẩn của kỳ. Dùng cho "tháng này ai nghỉ nhiều nhất", "anh X đi làm bao nhiêu ngày".',
    {**periods.schema('this_month'), **PERSON_PARAMS},
    allowed=_allowed,
)
def attendance_summary(user, args):
    from django.db.models import Q

    from app.models import Timesheet

    period = periods.resolve(args, default='this_month')
    date_to = _clip_to_today(period, args)
    months = set()
    day = period.date_from
    while day <= date_to:
        months.add((day.year, day.month))
        day += timedelta(days=1)
    month_q = Q()
    for year, month in months:
        month_q |= Q(year=year, month=month)
    cells = _employee_filter(Timesheet.objects.filter(month_q), args).select_related('employee').only(
        'year', 'month', 'day', 'status', 'employee__id', 'employee__full_name', 'employee__department',
    )
    by_person = defaultdict(lambda: {'work': 0.0, 'leave': 0.0, 'absent': 0, 'holiday': 0, 'cells': 0})
    people = {}
    for cell in cells.iterator(chunk_size=2000):
        try:
            on = date(cell.year, cell.month, cell.day)
        except ValueError:
            continue
        if not (period.date_from <= on <= date_to):
            continue
        emp = cell.employee
        if not _dept_ok(emp.department, args):
            continue
        people[emp.id] = emp
        slot = by_person[emp.id]
        slot['cells'] += 1
        if cell.status == 'FULL':
            slot['work'] += 1
        elif cell.status in ('MORNING', 'AFTERNOON'):
            slot['work'] += 0.5
            slot['leave'] += 0.5
        elif cell.status == 'LEAVE':
            slot['leave'] += 1
        elif cell.status == 'ABSENT':
            slot['absent'] += 1
        elif cell.status in ('COMP_MORNING', 'COMP_AFTERNOON'):
            slot['work'] += 0.5  # nghỉ bù nửa buổi: nửa còn lại đi làm, không trừ phép
        elif cell.status == 'HOLIDAY':
            slot['holiday'] += 1
    standard = _working_days(period.date_from, date_to, _holidays(period.date_from, date_to))
    if not people:
        raise ToolError('no_data', f'Chưa có bảng công cho {period.label} (bảng công tháng chưa khởi tạo, hoặc không có nhân viên khớp).')
    table_rows = sorted([
        {
            'employee': people[uid].full_name,
            'department': people[uid].department or '',
            'work': _num(slot['work']),
            'leave': _num(slot['leave']),
            'absent': slot['absent'],
            'holiday': slot['holiday'],
            'link': '/hr/attendance?tab=timesheet',
        }
        for uid, slot in by_person.items()
    ], key=lambda r: fold(r['employee']))
    total_work = sum(s['work'] for s in by_person.values())
    total_leave = sum(s['leave'] for s in by_person.values())
    total_absent = sum(s['absent'] for s in by_person.values())
    data = {
        'period': {**period.as_dict(), 'to': date_to.isoformat()},
        'definition': 'N = 1 công; S / C = 0,5 công + 0,5 ngày phép; P = nghỉ phép; X = vắng không phép; H = ngày lễ. '
                      'Công chuẩn = Thứ Hai – Thứ Bảy trừ ngày lễ, tính tới hôm nay.',
        'employees': len(table_rows),
        'standard_days_per_person': standard,
        'total_work_days': _num(total_work),
        'total_leave_days': _num(total_leave),
        'total_absent_days': total_absent,
    }
    headline = [
        {'label': 'Nhân viên', 'value': len(table_rows)},
        {'label': 'Công chuẩn / người', 'value': standard},
        {'label': 'Tổng ngày công', 'value': _num(total_work), 'tone': 'info'},
        {'label': 'Ngày nghỉ phép', 'value': _num(total_leave), 'tone': 'warning' if total_leave else None},
        {'label': 'Vắng không phép', 'value': total_absent, 'tone': 'danger' if total_absent else None},
    ]
    return ToolResult(data, Table(f'Chấm công — {period.label}', [
        {'key': 'employee', 'label': 'Nhân viên'},
        {'key': 'department', 'label': 'Phòng ban', 'hide_if_uniform': True},
        {'key': 'work', 'label': 'Ngày công', 'type': 'number'},
        {'key': 'leave', 'label': 'Nghỉ phép', 'type': 'number'},
        {'key': 'absent', 'label': 'Vắng không phép', 'type': 'number'},
        {'key': 'holiday', 'label': 'Ngày lễ', 'type': 'number'},
    ], table_rows, headline=headline))


# ---------------------------------------------------------------------------
# Nghỉ phép
# ---------------------------------------------------------------------------

def _leave_days_in(leave, start, end, holidays):
    """Số ngày nghỉ của đơn nằm trong [start, end] (bỏ Chủ nhật, ngày lễ; nửa buổi = 0,5)."""
    lo, hi = max(leave.start_date, start), min(leave.end_date, end)
    if hi < lo:
        return 0
    if leave.leave_type in ('MORNING', 'AFTERNOON'):
        return 0.5
    return _working_days(lo, hi, holidays)


@register(
    'leave_requests',
    'Đơn nghỉ phép giao với kỳ (mặc định tháng này): ai nghỉ, từ ngày nào, mấy ngày, đã duyệt / chờ duyệt. '
    '"Hôm nay ai nghỉ" → period=today. Mặc định chỉ đơn Đã duyệt + Chờ duyệt.',
    {
        **periods.schema('this_month'),
        'status': {
            'type': 'string', 'enum': ['active', 'APPROVED', 'PENDING', 'REJECTED', 'CANCELLED', 'all'],
            'description': 'active = Đã duyệt + Chờ duyệt (mặc định)',
        },
        **PERSON_PARAMS,
    },
    allowed=_allowed,
)
def leave_requests(user, args):
    from app.models import LeaveRequest

    period = periods.resolve(args, default='this_month')
    status = args.get('status') or 'active'
    qs = LeaveRequest.objects.filter(start_date__lte=period.date_to, end_date__gte=period.date_from)
    if status == 'active':
        qs = qs.filter(status__in=('APPROVED', 'PENDING'))
    elif status != 'all':
        qs = qs.filter(status=status)
    qs = _employee_filter(qs, args).select_related('employee')
    holidays = _holidays(period.date_from, period.date_to)
    rows, people, pending, total_days = [], set(), 0, 0.0
    for leave in qs.order_by('start_date')[:3000]:
        emp = leave.employee
        if not _dept_ok(emp.department, args):
            continue
        days = _leave_days_in(leave, period.date_from, period.date_to, holidays)
        people.add(emp.id)
        pending += leave.status == 'PENDING'
        if leave.status in ('APPROVED', 'PENDING'):
            total_days += days
        rows.append({
            'employee': emp.full_name,
            'department': emp.department or '',
            'start': date_text(leave.start_date),
            'end': date_text(leave.end_date),
            'type': LEAVE_TYPE_LABELS.get(leave.leave_type, leave.leave_type),
            'days': _num(days),
            'status': LEAVE_STATUS_LABELS.get(leave.status, leave.status),
            'reason': clip(leave.reason, 120),
            'link': '/hr/attendance?tab=leave',
            '_sort': leave.start_date.isoformat(),
        })
    rows.sort(key=lambda r: (fold(r['employee']), r['_sort']))
    data = {
        'period': period.as_dict(),
        'definition': 'Đơn nghỉ giao với kỳ. Số ngày = ngày nghỉ nằm trong kỳ, bỏ Chủ nhật và ngày lễ; nửa buổi = 0,5.',
        'requests': len(rows),
        'people': len(people),
        'leave_days_in_period': _num(total_days),
        'pending': pending,
    }
    headline = [
        {'label': 'Người nghỉ', 'value': len(people), 'tone': 'warning' if people else None},
        {'label': 'Số đơn', 'value': len(rows)},
        {'label': 'Ngày nghỉ trong kỳ', 'value': _num(total_days)},
        {'label': 'Chờ duyệt', 'value': pending, 'tone': 'warning' if pending else None},
    ]
    return ToolResult(data, Table(f'Nghỉ phép — {period.label}', [
        {'key': 'employee', 'label': 'Nhân viên'},
        {'key': 'department', 'label': 'Phòng ban', 'hide_if_uniform': True},
        {'key': 'start', 'label': 'Từ ngày'},
        {'key': 'end', 'label': 'Đến ngày'},
        {'key': 'type', 'label': 'Loại', 'hide_if_uniform': True},
        {'key': 'days', 'label': 'Số ngày (trong kỳ)', 'type': 'number'},
        {'key': 'status', 'label': 'Trạng thái', 'hide_if_uniform': True},
        {'key': 'reason', 'label': 'Lý do'},
    ], rows, headline=headline))


@register(
    'leave_balances',
    'Số ngày phép của nhân viên trong năm: được cấp, điều chỉnh, đã dùng, còn lại (mặc định Phép năm, năm nay). '
    'Dùng cho "anh X còn bao nhiêu ngày phép", "ai sắp hết phép".',
    {
        'year': {'type': 'integer', 'description': 'Năm (mặc định năm nay)'},
        'category': {'type': 'string', 'enum': list(LEAVE_CATEGORY_LABELS), 'description': 'Loại phép (mặc định ANNUAL)'},
        **PERSON_PARAMS,
    },
    allowed=_allowed,
)
def leave_balances(user, args):
    from app.models import LeaveBalance

    year = args.get('year') or periods.today().year
    if not 2000 <= year <= 2100:
        raise ToolError('bad_args', 'Năm không hợp lệ.')
    category = args.get('category') or 'ANNUAL'
    qs = _employee_filter(LeaveBalance.objects.filter(year=year, leave_category=category), args)
    qs = qs.select_related('employee').filter(employee__is_terminated=False)
    rows = []
    for bal in qs[:2000]:
        emp = bal.employee
        if not _dept_ok(emp.department, args):
            continue
        rows.append({
            'employee': emp.full_name,
            'department': emp.department or '',
            'total': _num(bal.total_days),
            'adjusted': _num(bal.adjusted_days),
            'used': _num(bal.used_days),
            'remaining': _num(bal.remaining_days),
            'link': '/hr/attendance?tab=leave',
        })
    rows.sort(key=lambda r: fold(r['employee']))
    if not rows:
        raise ToolError('no_data', f'Chưa có dữ liệu «{LEAVE_CATEGORY_LABELS[category]}» của năm {year} cho nhân viên khớp (trang Chấm công chưa khai báo số ngày phép).')
    low = sum(1 for r in rows if r['remaining'] <= 2)
    data = {
        'year': year,
        'category': LEAVE_CATEGORY_LABELS[category],
        'definition': 'Còn lại = được cấp + điều chỉnh − đã dùng.',
        'employees': len(rows),
        'remaining_total': _num(sum(Decimal(str(r['remaining'])) for r in rows)),
        'low_balance_employees': low,
    }
    headline = [
        {'label': 'Nhân viên', 'value': len(rows)},
        {'label': 'Đã dùng (tổng)', 'value': _num(sum(Decimal(str(r['used'])) for r in rows))},
        {'label': 'Còn ≤ 2 ngày', 'value': low, 'tone': 'warning' if low else None},
    ]
    return ToolResult(data, Table(f'{LEAVE_CATEGORY_LABELS[category]} {year}', [
        {'key': 'employee', 'label': 'Nhân viên'},
        {'key': 'department', 'label': 'Phòng ban', 'hide_if_uniform': True},
        {'key': 'total', 'label': 'Được cấp', 'type': 'number'},
        {'key': 'adjusted', 'label': 'Điều chỉnh', 'type': 'number', 'hide_if_uniform': True},
        {'key': 'used', 'label': 'Đã dùng', 'type': 'number'},
        {'key': 'remaining', 'label': 'Còn lại', 'type': 'number'},
    ], rows, headline=headline))


# ---------------------------------------------------------------------------
# OT
# ---------------------------------------------------------------------------

@register(
    'overtime',
    'Làm thêm giờ (OT) trong kỳ (mặc định tháng này), theo bảng OT của Chấm công: tổng giờ, số buổi, giờ Chủ nhật '
    'theo từng nhân viên (detail=person, mặc định) hoặc từng buổi OT (detail=record).',
    {
        **periods.schema('this_month'),
        'detail': {'type': 'string', 'enum': ['person', 'record'], 'description': 'person = gộp theo người; record = từng buổi'},
        **PERSON_PARAMS,
    },
    allowed=_allowed,
)
def overtime(user, args):
    from app.models import OvertimeRecord

    period = periods.resolve(args, default='this_month')
    qs = OvertimeRecord.objects.filter(work_date__gte=period.date_from, work_date__lte=period.date_to)
    qs = _employee_filter(qs, args).select_related('employee').order_by('work_date')
    records = [r for r in qs[:5000] if _dept_ok(r.employee.department, args)]
    total = sum(float(r.ot_hours or 0) for r in records)
    sunday = sum(float(r.ot_hours or 0) for r in records if r.is_sunday)
    people = {r.employee_id for r in records}
    data = {
        'period': period.as_dict(),
        'definition': 'Giờ OT = giờ làm ngoài giờ hành chính đã trừ nghỉ, theo bảng OT của trang Chấm công.',
        'total_hours': round(total, 1),
        'sunday_hours': round(sunday, 1),
        'sessions': len(records),
        'people': len(people),
    }
    headline = [
        {'label': 'Tổng giờ OT', 'value': round(total, 1), 'tone': 'info'},
        {'label': 'Số người', 'value': len(people)},
        {'label': 'Số buổi', 'value': len(records)},
        {'label': 'Giờ OT Chủ nhật', 'value': round(sunday, 1)},
    ]
    if (args.get('detail') or 'person') == 'record':
        rows = sorted([
            {
                'employee': r.employee.full_name,
                'date': date_text(r.work_date),
                'work': OT_WORK_LABELS.get(r.work_type or r.source_type, r.work_type or r.source_type),
                'time': (
                    f"{r.ot_start_time:%H:%M}–{r.ot_end_time:%H:%M}" if r.ot_start_time and r.ot_end_time else ''
                ),
                'hours': _num(r.ot_hours),
                'sunday': 'Chủ nhật' if r.is_sunday else '',
                'note': clip(r.note or '', 100),
                'link': '/hr/ot-board',
                '_sort': r.work_date.isoformat(),
            }
            for r in records
        ], key=lambda r: (fold(r['employee']), r['_sort']))
        return ToolResult(data, Table(f'OT từng buổi — {period.label}', [
            {'key': 'employee', 'label': 'Nhân viên'},
            {'key': 'date', 'label': 'Ngày'},
            {'key': 'work', 'label': 'Loại việc'},
            {'key': 'time', 'label': 'Giờ'},
            {'key': 'hours', 'label': 'Giờ OT', 'type': 'number'},
            {'key': 'sunday', 'label': 'Chủ nhật'},
            {'key': 'note', 'label': 'Ghi chú'},
        ], rows, headline=headline))

    by_person = defaultdict(lambda: {'hours': 0.0, 'sunday': 0.0, 'sessions': 0, 'last': None, 'emp': None})
    for r in records:
        slot = by_person[r.employee_id]
        slot['emp'] = r.employee
        slot['hours'] += float(r.ot_hours or 0)
        slot['sunday'] += float(r.ot_hours or 0) if r.is_sunday else 0
        slot['sessions'] += 1
        slot['last'] = max(filter(None, [slot['last'], r.work_date]))
    rows = sorted([
        {
            'employee': slot['emp'].full_name,
            'department': slot['emp'].department or '',
            'sessions': slot['sessions'],
            'hours': _num(slot['hours']),
            'sunday': _num(slot['sunday']),
            'last': date_text(slot['last']),
            'link': '/hr/ot-board',
        }
        for slot in by_person.values()
    ], key=lambda r: (-r['hours'], fold(r['employee'])))  # xếp hạng: nhiều giờ OT trước
    return ToolResult(data, Table(f'OT theo nhân viên — {period.label}', [
        {'key': 'employee', 'label': 'Nhân viên'},
        {'key': 'department', 'label': 'Phòng ban', 'hide_if_uniform': True},
        {'key': 'sessions', 'label': 'Số buổi', 'type': 'number'},
        {'key': 'hours', 'label': 'Giờ OT', 'type': 'number'},
        {'key': 'sunday', 'label': 'Giờ Chủ nhật', 'type': 'number'},
        {'key': 'last', 'label': 'OT gần nhất'},
    ], rows, headline=headline))
