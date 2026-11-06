"""Bảng OT tháng gom theo nhân viên (Chấm công → Ngoài giờ → Bảng OT).

Mỗi dòng OvertimeRecord được chia phút theo loại:
- Dòng từ phiên OT (note bắt đầu RECORD_MARK): lấy đúng số phút đã tính của các phiên (ngày thường / ngày nghỉ /
  ngày lễ / đêm) trên OvertimeSessionMember.
- Dòng từ Lịch công tác / chỉnh tay: số giờ đã ghi chia theo loại ngày của khoảng giờ bằng chính bộ tính của phiếu
  (ot_calc — lễ > nghỉ hằng tuần > thường, qua đêm cắt theo ngày); phần đêm cùng tỉ lệ. Không có giờ → theo work_date.
  Sửa tay (PATCH hr/overtime/<id>/) cũng tính giờ bằng ot_calc (counted_minutes): ngày thường chỉ phần ngoài giờ HC.
Phiên đã kết thúc nhưng chưa duyệt hiện riêng (origin = pending), không cộng vào tổng.

Bất biến của các cột (test_overtime_api.py): Tổng giờ OT = Ngày thường + Ngày nghỉ + Ngày lễ + Giờ bù tối thiểu;
Tổng giờ OT = giờ đổi ra công bù (comp_used) + còn lại thường / nghỉ / lễ (left_*);
Trong đó đêm ⊂ (Thường + Nghỉ + Lễ); Lượt = số lần OT (dòng gộp nhiều phiếu tính đủ số phiếu);
Chờ duyệt = phiếu đã kết thúc, người còn chờ duyệt / chờ xác nhận — không cộng vào Tổng.
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, datetime, timedelta

from django.db.models import Q
from django.db.models.functions import Lower

from app.models import OvertimeRecord, OvertimeSessionMember
from app.services import ot_calc, ot_convert, ot_policy
from app.services import overtime_sessions as ot
from app.services.overtime_settings import KIND_HOLIDAY, KIND_REST_DAY, KIND_WEEKDAY

OT_DEPARTMENT = 'kỹ thuật'
SESSION_IDS = re.compile(r'#(\d+)')
KIND_BUCKET = {KIND_WEEKDAY: 'weekday', KIND_REST_DAY: 'rest_day', KIND_HOLIDAY: 'holiday'}


def _empty():
    # Quy đổi (services/ot_convert.py): comp_days = công bù, comp_used = phút thực làm ngày thường đã đổi ra công,
    # left_* = phút OT còn lại theo loại ngày (giữ hệ số của loại đó) — kế toán tính tiền theo các cột left_*.
    return {'ot': 0, 'weekday': 0, 'rest_day': 0, 'holiday': 0, 'night': 0, 'bonus': 0, 'count': 0,
            'comp_days': 0, 'comp_used': 0, 'left_weekday': 0, 'left_rest_day': 0, 'left_holiday': 0}


def _add(totals, row):
    totals['ot'] += row['ot_minutes']
    totals['night'] += row['night_minutes']
    totals['bonus'] += row.get('bonus_minutes', 0)
    conversion = row['conversion']
    totals['comp_days'] += conversion['comp_days']
    totals['comp_used'] += conversion['comp_used']
    for key in ('weekday', 'rest_day', 'holiday'):
        totals[f'left_{key}'] += conversion['left'][key]
    for key in ('weekday', 'rest_day', 'holiday'):
        totals[key] += row['split'].get(key, 0)
    # Lượt = số lần OT: một dòng gộp nhiều phiếu cùng việc / ngày (vd. gọi ra 2 lần) tính đủ số phiếu
    totals['count'] += max(1, len(row.get('session_ids') or []))


def _hhmm(value):
    return value.strftime('%H:%M') if value else ''


def _local_hhmm(moment):
    return ot._local(moment).strftime('%H:%M') if moment else ''


def _interval_split(work_date, start_time, end_time, holidays=None):
    """Khoảng giờ của một dòng (qua đêm: giờ kết thúc ≤ giờ bắt đầu) chia theo bộ tính của phiếu OT."""
    if not start_time or not end_time:
        return None
    start = datetime.combine(work_date, start_time)
    end = datetime.combine(work_date, end_time)
    if end <= start:
        end += timedelta(days=1)
    if holidays is None:
        holidays = ot_policy.holidays_between(start.date(), end.date())
    return ot_calc.split_minutes(ot._aware(start), ot._aware(end), ot_policy.policy_for(work_date), holidays)


def counted_minutes(work_date, start_time, end_time):
    """Phút OT của khoảng giờ nhập tay = phần ngoài giờ hành chính / nghỉ trưa (ngày thường), cả khoảng (nghỉ / lễ)."""
    split = _interval_split(work_date, start_time, end_time)
    return split.total if split else 0


def _spread(split, ot_minutes):
    """Chia số phút đã ghi của dòng theo tỉ lệ loại ngày của khoảng giờ (dòng qua đêm sang Chủ nhật / lễ…).
    Tổng các phần luôn = ot_minutes; phần đêm theo cùng tỉ lệ."""
    parts = {'weekday': split.normal, 'rest_day': split.rest, 'holiday': split.holiday}
    total = split.total
    out = {key: ot_minutes * value // total for key, value in parts.items()}
    rest = ot_minutes - sum(out.values())
    for key in sorted(parts, key=lambda k: -(ot_minutes * parts[k] % total)):
        if rest <= 0:
            break
        if parts[key]:
            out[key] += 1
            rest -= 1
    night = min(ot_minutes, round(split.night * ot_minutes / total))
    return out, night


def _conversion(row, work_date):
    return ot_convert.convert(row['split'], row.get('bonus_minutes', 0), ot_policy.pay_rate_for(work_date),
                              day_kind=KIND_BUCKET.get(row['day_kind'], 'weekday'))


def _pay_versions(first, last):
    """Hệ số / quy đổi áp dụng trong tháng (bản của ngày 1 + bản bắt đầu giữa tháng) — ghi ở đầu phiếu xuất."""
    days = [first]
    if ot_policy._tables_ready():
        try:
            from app.models import OvertimePayRate
            days += list(OvertimePayRate.objects.filter(effective_from__gt=first, effective_from__lte=last)
                         .values_list('effective_from', flat=True))
        except Exception:
            pass
    out = []
    for day in days:
        pay = ot_policy.pay_rate_for(day)
        rates, holiday_fallback = ot_convert.rates_of(pay)
        out.append({
            'from': day.isoformat(),
            'weekday_rate': float(rates['weekday']),
            'rest_day_rate': float(rates['rest_day']),
            'holiday_rate': None if holiday_fallback else float(rates['holiday']),
            'convert_enabled': bool(pay.convert_enabled),
            'convert_threshold_minutes': int(pay.convert_threshold_minutes or ot_convert.DEFAULT_THRESHOLD),
        })
    return out


def build_board(year, month):
    first = datetime(year, month, 1).date()
    last = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    holidays = ot_policy.holidays_between(first, last + timedelta(days=1))  # +1: dòng qua đêm ngày cuối tháng

    def day_kind(day):
        return ot_policy.day_kind(day, holidays)

    # Dòng từ phiếu OT đã duyệt luôn hiện (người đã được kiểm phòng ban lúc lập phiếu) — đổi phòng ban sau đó
    # không được làm mất giờ đã duyệt khỏi bảng tính lương. Dòng tự tính từ Lịch công tác: chỉ phòng Kỹ thuật.
    records = list(
        OvertimeRecord.objects.filter(work_date__gte=first, work_date__lte=last)
        .select_related('employee')
        .annotate(_dept=Lower('employee__department'))
        .filter(Q(_dept=OT_DEPARTMENT) | Q(note__startswith=ot.RECORD_MARK))
        .order_by('employee__full_name', 'work_date', 'ot_start_time')
    )
    session_ids = {int(pk) for r in records if (r.note or '').startswith(ot.RECORD_MARK) for pk in SESSION_IDS.findall(r.note)}
    members = defaultdict(list)
    for member in OvertimeSessionMember.objects.filter(session_id__in=session_ids).select_related('session'):
        members[(member.session_id, member.user_id)].append(member)

    people = {}

    def person(user):
        if user.id not in people:
            people[user.id] = {
                'employee_id': user.id,
                'name': (user.full_name or user.username or '').strip(),
                'employee_code': user.employee_code or '',
                'totals': _empty(),
                'pending': {'ot': 0, 'count': 0, 'confirm': 0},
                'rows': [],
            }
        return people[user.id]

    for record in records:
        kind = day_kind(record.work_date)
        ot_minutes = int(round(float(record.ot_hours or 0) * 60))
        row = {
            'id': record.id,
            'work_date': record.work_date.isoformat(),
            'day_kind': kind,
            'work_type': record.work_type or '',
            'work_type_display': record.get_source_type_display(),
            'building_name': record.building_name or '',
            'start': _hhmm(record.ot_start_time),
            'end': _hhmm(record.ot_end_time),
            'break_minutes': record.break_minutes or 0,
            'ot_minutes': ot_minutes,
            'night_minutes': 0,
            'bonus_minutes': 0,
            'note': record.note or '',
            'manual_override': record.manual_override,
            'origin': 'schedule',
            'review_status': '',
            'session_ids': [],
            'split': {KIND_BUCKET[kind]: ot_minutes},
        }
        if (record.note or '').startswith(ot.RECORD_MARK):
            ids = [int(pk) for pk in SESSION_IDS.findall(record.note)]
            rows = [m for pk in ids for m in members.get((pk, record.employee_id), [])]
            row.update(origin='session', session_ids=ids, review_status='approved')
            row['split'] = {
                'weekday': sum(m.ot_weekday_minutes for m in rows),
                'rest_day': sum(m.ot_rest_day_minutes for m in rows),
                'holiday': sum(m.ot_holiday_minutes for m in rows),
            }
            row['night_minutes'] = sum(m.night_minutes for m in rows)
            row['bonus_minutes'] = sum(m.bonus_minutes for m in rows)
        else:
            if record.manual_override:
                row['origin'] = 'manual'
            split = _interval_split(record.work_date, record.ot_start_time, record.ot_end_time, holidays)
            if split and split.total and ot_minutes:
                row['split'], row['night_minutes'] = _spread(split, ot_minutes)
        row['conversion'] = _conversion(row, record.work_date)
        entry = person(record.employee)
        _add(entry['totals'], row)
        entry['rows'].append(row)

    pending = (
        OvertimeSessionMember.objects.filter(
            session__work_date__gte=first, session__work_date__lte=last,
            session__status__in=ot.CLOSED_STATUSES, review_status=OvertimeSessionMember.REVIEW_PENDING,
        )
        .select_related('user', 'session', 'session__staff_task', 'session__project_task')
    )
    for member in pending:
        session = member.session
        end = member.left_at or session.ended_at
        entry = person(member.user)
        entry['pending']['ot'] += member.ot_minutes
        entry['pending']['count'] += 1
        if ot.summary_status(session, member) == 'awaiting_confirm':
            entry['pending']['confirm'] += 1
        entry['rows'].append({
            'id': f'p{member.id}',
            'member_id': member.id,
            'work_date': session.work_date.isoformat(),
            'day_kind': day_kind(session.work_date),
            'work_type': ot.RECORD_SOURCE[session.source_type][2],
            'work_type_display': '',
            'building_name': ot.source_label(session),
            'start': _local_hhmm(member.started_at),
            'end': _local_hhmm(end),
            'break_minutes': member.break_minutes,
            'ot_minutes': member.ot_minutes,
            'night_minutes': member.night_minutes,
            'bonus_minutes': member.bonus_minutes,
            'note': ', '.join(ot.FLAG_LABELS.get(flag, flag) for flag in member.flags or []),
            'manual_override': False,
            'origin': 'pending',
            # Chờ nhân viên xác nhận (chưa tới lượt quản lý) khác Chờ quản lý duyệt
            'review_status': 'awaiting_confirm' if ot.summary_status(session, member) == 'awaiting_confirm' else 'pending',
            'flagged': bool(member.flags) or member.confirm_status == OvertimeSessionMember.CONFIRM_DISPUTED,
            'session_ids': [session.id],
            'split': {
                'weekday': member.ot_weekday_minutes,
                'rest_day': member.ot_rest_day_minutes,
                'holiday': member.ot_holiday_minutes,
            },
        })

    for entry in people.values():
        for row in entry['rows']:
            if 'conversion' not in row:  # dòng chờ duyệt: xem trước quy đổi, chưa cộng vào tổng
                row['conversion'] = _conversion(row, date.fromisoformat(row['work_date']))
    employees = sorted(people.values(), key=lambda item: item['name'].casefold())
    grand = _empty()
    pending_total = {'ot': 0, 'count': 0, 'confirm': 0}
    for entry in employees:
        entry['rows'].sort(key=lambda row: (row['work_date'], row['start']))
        for key in grand:
            grand[key] += entry['totals'][key]
        pending_total['ot'] += entry['pending']['ot']
        pending_total['count'] += entry['pending']['count']
        pending_total['confirm'] += entry['pending']['confirm']
    return {
        'year': year,
        'month': month,
        'totals': grand,
        'pending': pending_total,
        'pay_rates': _pay_versions(first, last),
        'employees': employees,
    }
