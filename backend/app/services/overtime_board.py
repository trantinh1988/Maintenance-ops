"""Bảng OT tháng gom theo nhân viên (Chấm công → Ngoài giờ → Bảng OT).

Mỗi dòng OvertimeRecord được chia phút theo loại:
- Dòng từ phiên OT (note bắt đầu RECORD_MARK): lấy đúng số phút đã tính của các phiên (ngày thường / ngày nghỉ /
  ngày lễ / đêm) trên OvertimeSessionMember.
- Dòng từ Lịch công tác / chỉnh tay: cả số giờ thuộc loại ngày của work_date (lễ > nghỉ hằng tuần > ngày làm việc,
  cùng luật Cài đặt OT); phần đêm = phần khoảng giờ rơi vào 22:00–06:00.
Phiên đã kết thúc nhưng chưa duyệt hiện riêng (origin = pending), không cộng vào tổng.
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import datetime, timedelta

from django.db.models.functions import Lower

from app.models import OvertimeRecord, OvertimeSessionMember
from app.services import ot_calc, ot_policy
from app.services import overtime_sessions as ot
from app.services.overtime_settings import KIND_HOLIDAY, KIND_REST_DAY, KIND_WEEKDAY

OT_DEPARTMENT = 'kỹ thuật'
SESSION_IDS = re.compile(r'#(\d+)')
KIND_BUCKET = {KIND_WEEKDAY: 'weekday', KIND_REST_DAY: 'rest_day', KIND_HOLIDAY: 'holiday'}


def _empty():
    return {'ot': 0, 'weekday': 0, 'rest_day': 0, 'holiday': 0, 'night': 0, 'bonus': 0, 'count': 0}


def _add(totals, row):
    totals['ot'] += row['ot_minutes']
    totals['night'] += row['night_minutes']
    totals['bonus'] += row.get('bonus_minutes', 0)
    for key in ('weekday', 'rest_day', 'holiday'):
        totals[key] += row['split'].get(key, 0)
    totals['count'] += 1


def _hhmm(value):
    return value.strftime('%H:%M') if value else ''


def _local_hhmm(moment):
    return ot._local(moment).strftime('%H:%M') if moment else ''


def _night_minutes(record, holidays):
    """Phần khoảng giờ của dòng rơi vào khung đêm của Cài đặt OT (qua đêm: giờ kết thúc < giờ bắt đầu)."""
    if not record.ot_start_time or not record.ot_end_time:
        return 0
    start = datetime.combine(record.work_date, record.ot_start_time)
    end = datetime.combine(record.work_date, record.ot_end_time)
    if end <= start:
        end += timedelta(days=1)
    policy = ot_policy.policy_for(record.work_date)
    return ot_calc.split_minutes(ot._aware(start), ot._aware(end), policy, holidays).night


def build_board(year, month):
    first = datetime(year, month, 1).date()
    last = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    holidays = ot_policy.holidays_between(first, last)

    def day_kind(day):
        return ot_policy.day_kind(day, holidays)

    records = list(
        OvertimeRecord.objects.filter(work_date__gte=first, work_date__lte=last)
        .select_related('employee')
        .annotate(_dept=Lower('employee__department')).filter(_dept=OT_DEPARTMENT)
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
                'pending': {'ot': 0, 'count': 0},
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
            row['night_minutes'] = min(_night_minutes(record, holidays), ot_minutes)
        entry = person(record.employee)
        _add(entry['totals'], row)
        entry['rows'].append(row)

    pending = (
        OvertimeSessionMember.objects.filter(
            session__work_date__gte=first, session__work_date__lte=last,
            session__status__in=ot.CLOSED_STATUSES, review_status=OvertimeSessionMember.REVIEW_PENDING,
        )
        .select_related('user', 'session', 'session__staff_task', 'session__project_task')
        .annotate(_dept=Lower('user__department')).filter(_dept=OT_DEPARTMENT)
    )
    for member in pending:
        session = member.session
        end = member.left_at or session.ended_at
        entry = person(member.user)
        entry['pending']['ot'] += member.ot_minutes
        entry['pending']['count'] += 1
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
            'review_status': 'pending',
            'flagged': bool(member.flags) or member.confirm_status == OvertimeSessionMember.CONFIRM_DISPUTED,
            'session_ids': [session.id],
            'split': {
                'weekday': member.ot_weekday_minutes,
                'rest_day': member.ot_rest_day_minutes,
                'holiday': member.ot_holiday_minutes,
            },
        })

    employees = sorted(people.values(), key=lambda item: item['name'].casefold())
    grand = _empty()
    pending_total = {'ot': 0, 'count': 0}
    for entry in employees:
        entry['rows'].sort(key=lambda row: (row['work_date'], row['start']))
        for key in grand:
            grand[key] += entry['totals'][key]
        pending_total['ot'] += entry['pending']['ot']
        pending_total['count'] += entry['pending']['count']
    return {
        'year': year,
        'month': month,
        'totals': grand,
        'pending': pending_total,
        'employees': employees,
    }
