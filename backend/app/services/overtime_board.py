"""Bảng OT tháng gom theo nhân viên (trang Nhân sự → Bảng OT, /hr/ot-board).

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
Giờ di chuyển (phiếu T1 / T2, services/ot_travel.py) = cột riêng travel (hệ số 1), KHÔNG nằm trong Tổng giờ OT,
không quy đổi nghỉ bù; dòng origin = travel đọc thẳng từ phiếu đã duyệt (phiếu di chuyển không ghi OvertimeRecord).
Quy đổi di chuyển về hệ số ngày thường (người dùng chốt 2026-11-19): travel_equiv = travel × TRAVEL_RATE ÷ hệ số ngày
thường của bản Cài đặt OT ngày đi (6h × 1 ÷ 1,5 = 4h); Tổng tính lương (×hệ số thường) paid_weekday = OT còn lại
ngày thường + travel_equiv — giờ ngày nghỉ / lễ vẫn ở cột riêng (không trộn hệ số).
Cột Trong đó đêm chỉ hiện khi tháng có bản đặt Phụ cấp giờ đêm (show_night); Giờ bù tối thiểu chỉ khi > 0 (show_bonus).
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, datetime, timedelta

from django.db.models import Q
from django.utils import timezone
from django.db.models.functions import Lower

from app.models import OvertimeRecord, OvertimeSessionMember
from app.services import ot_calc, ot_convert, ot_policy, ot_travel
from app.services import overtime_sessions as ot
from app.services.overtime_settings import KIND_HOLIDAY, KIND_REST_DAY, KIND_WEEKDAY

OT_DEPARTMENT = 'kỹ thuật'
SESSION_IDS = re.compile(r'#(\d+)')
KIND_BUCKET = {KIND_WEEKDAY: 'weekday', KIND_REST_DAY: 'rest_day', KIND_HOLIDAY: 'holiday'}


def _empty():
    # Quy đổi (services/ot_convert.py): comp_days = công bù, comp_used = phút thực làm ngày thường đã đổi ra công,
    # left_* = phút OT còn lại theo loại ngày (giữ hệ số của loại đó) — kế toán tính tiền theo các cột left_*.
    return {'ot': 0, 'weekday': 0, 'rest_day': 0, 'holiday': 0, 'night': 0, 'bonus': 0, 'count': 0,
            'comp_days': 0, 'comp_used': 0, 'left_weekday': 0, 'left_rest_day': 0, 'left_holiday': 0,
            'travel': 0, 'travel_count': 0, 'travel_equiv': 0, 'paid_weekday': 0}


def _add(totals, row):
    totals['ot'] += row['ot_minutes']
    totals['night'] += row['night_minutes']
    totals['bonus'] += row.get('bonus_minutes', 0)
    conversion = row['conversion']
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


def _conversion(row, work_date, comp_minutes=0):
    return ot_convert.convert(row['split'], row.get('bonus_minutes', 0), ot_policy.pay_rate_for(work_date),
                              day_kind=KIND_BUCKET.get(row['day_kind'], 'weekday'),
                              night_minutes=row.get('night_minutes', 0), comp_minutes=comp_minutes)


COMP_CODE = {'COMP': 'B', 'COMP_MORNING': 'BS', 'COMP_AFTERNOON': 'BC'}


def _comp_cells(first, last):
    """Ô nghỉ bù (B = 1, BS / BC = 0,5) trên bảng chấm công từ first tới last (có thể sang tháng sau):
    {nhân viên: [(ngày, mã, công)]} theo ngày."""
    from app.models import Timesheet

    query = Q()
    month = first.replace(day=1)
    while month <= last:
        query |= Q(year=month.year, month=month.month)
        month = (month.replace(day=28) + timedelta(days=4)).replace(day=1)
    out = defaultdict(list)
    for emp_id, year, month_no, day, status in Timesheet.objects.filter(
        query, status__in=list(Timesheet.COMP_WEIGHT),
    ).order_by('year', 'month', 'day').values_list('employee_id', 'year', 'month', 'day', 'status'):
        cell_day = date(year, month_no, day)
        if first <= cell_day <= last:
            out[emp_id].append((cell_day, COMP_CODE[status], Timesheet.COMP_WEIGHT[status]))
    return out


SCAN_DAYS = 2  # ngày lễ quanh tháng (ô nghỉ bù đầu tháng sau, ngày nguồn cuối tháng trước)


def _working_day(day, holidays):
    return ot_calc.day_type(day, ot_policy.policy_for(day), holidays) == ot_calc.NORMAL


def comp_holidays(first, last):
    """Ngày lễ đủ rộng để tìm ngày liền trước / liền sau của mọi ngày trong [first, last]."""
    return ot_policy.holidays_between(first - timedelta(days=SCAN_DAYS), last + timedelta(days=SCAN_DAYS))


def comp_source_day(day, holidays=None):
    """Nghỉ bù ngày `day` chỉ lấy giờ OT của NGÀY LỊCH LIỀN TRƯỚC (người dùng chốt 2026-11-11: OT hôm nay → nghỉ bù
    hôm sau, không khấu trừ dồn sang các ngày sau). Ngày sau là Chủ nhật / lễ (không có giờ hành chính) thì OT đó không
    quy đổi được — vd. OT tối Thứ Bảy luôn tính OT; nghỉ bù Thứ Hai không có nguồn (Chủ nhật không có OT ngày thường)."""
    return day - timedelta(days=1)


def comp_target_day(day, holidays=None):
    """Ngày nghỉ bù dùng được giờ OT của ngày `day` = ngày lịch liền sau (ngược của comp_source_day)."""
    return day + timedelta(days=1)


def _month_pay_for_row(row, month_pay):
    """Hệ số theo ngày của dòng, nhưng công tắc + tỉ lệ nghỉ bù theo bản đang hiệu lực trong tháng (bật giữa tháng thì
    OT từ đầu tháng vẫn dùng được — cùng cài đặt với quỹ, tránh tổng có công bù mà dòng không bị trừ)."""
    from types import SimpleNamespace

    pay = ot_policy.pay_rate_for(date.fromisoformat(row['work_date']))
    return SimpleNamespace(
        weekday_rate=pay.weekday_rate, rest_day_rate=pay.rest_day_rate, holiday_rate=pay.holiday_rate,
        night_allowance_percent=pay.night_allowance_percent,
        convert_enabled=bool(month_pay.convert_enabled),
        convert_threshold_minutes=month_pay.convert_threshold_minutes,
    )


def _convert_row(row, month_pay, comp_minutes=0, comp_parts=None):
    return ot_convert.convert(row['split'], row.get('bonus_minutes', 0), _month_pay_for_row(row, month_pay),
                              day_kind=KIND_BUCKET.get(row['day_kind'], 'weekday'),
                              night_minutes=row.get('night_minutes', 0), comp_minutes=comp_minutes,
                              comp_parts=comp_parts)


def _allocate_comp(rows, cells, pay, holidays=()):
    """Nghỉ bù theo CA NGHỈ THỰC TẾ (2026-11-07, lần 4) và CHỈ TỪ OT NGÀY LÀM VIỆC LIỀN TRƯỚC (2026-11-11): ô B / BS
    / BC ngày X cần giờ ca nghỉ (giờ hành chính của ca đó vào ngày X) ÷ hệ số ngày thường phút OT, lấy từ giờ OT
    ngày thường đã duyệt của ngày comp_source_day(X). Không đủ → ô đó không được đổi (covered=False); phần OT thừa
    của ngày nguồn giữ nguyên là OT (không dồn sang ngày nghỉ bù sau).
    cells = các ô có ngày nguồn nằm trong tháng của rows (ô đầu tháng sau lấy OT cuối tháng này).
    Mỗi dòng OT ghi rõ phần giờ đã dùng cho ô nào (row['comp_off']), phần còn lại giữ hệ số. Tắt → không trừ.
    Trả dict comp: pool (phút OT ngày thường đã duyệt), left (phút chưa đổi), taken (công đã ghi), granted (công
    được đổi), by_source (ngày OT → phút dùng được cho nghỉ bù hôm sau), cells (từng ô: ca, giờ ca, phút OT cần /
    đã dùng, ngày OT nguồn)."""
    approved = sorted((row for row in rows if row['origin'] != 'pending'),
                      key=lambda row: (row['work_date'], row['start'] or ''))
    enabled = bool(getattr(pay, 'convert_enabled', False))
    weekday_rate = ot_convert.rates_of(pay)[0]['weekday']
    free = [_convert_row(row, pay)['done']['weekday'] for row in approved] if enabled else [0] * len(approved)
    pool = sum(free)
    by_source = defaultdict(int)
    for index, row in enumerate(approved):
        row['comp_off'] = []
        if free[index]:
            by_source[row['work_date']] += free[index]
    used_by_row = [0] * len(approved)
    out_cells = []
    granted = 0.0
    for day, code, weight in cells:
        shift = ot_convert.comp_shift(day, code, ot_policy.policy_for(day), holidays)
        need = ot_convert.comp_need(shift['minutes'], weekday_rate) if shift else 0
        source = comp_source_day(day, holidays)
        source_iso = source.isoformat() if source else ''
        cell = {'day': day.isoformat(), 'code': code, 'days': weight, 'minutes': 0, 'sources': [], 'covered': False,
                'source_day': source_iso,
                'shift_label': shift['label'] if shift else '', 'shift_minutes': shift['minutes'] if shift else 0,
                'need': need}
        candidates = [index for index, row in enumerate(approved) if row['work_date'] == source_iso]
        if enabled and need and sum(free[index] for index in candidates) >= need:
            rest = need
            for index in candidates:
                if not rest:
                    break
                take = min(rest, free[index])
                if not take:
                    continue
                row = approved[index]
                free[index] -= take
                used_by_row[index] += take
                rest -= take
                cell['minutes'] += take
                cell['sources'].append(row['work_date'])
                row['comp_off'].append({
                    'day': day.isoformat(), 'code': code, 'cell_days': weight, 'need': need, 'minutes': take,
                    'days': round(take / need * weight, 2),
                    'shift_label': shift['label'], 'shift_minutes': shift['minutes'],
                })
            cell['covered'] = True
            granted += weight
        out_cells.append(cell)
    for index, row in enumerate(approved):
        parts = [{**item, 'label': f"{item['code']} {date.fromisoformat(item['day']):%d/%m}"} for item in row['comp_off']]
        row['conversion'] = _convert_row(row, pay, comp_minutes=used_by_row[index], comp_parts=parts)
    taken = sum(weight for _day, _code, weight in cells)
    return {'pool': pool, 'left': sum(free), 'taken': taken, 'granted': granted, 'by_source': dict(by_source),
            'cells': out_cells}


def _month_pay(first, last):
    """Cài đặt nghỉ bù / hệ số của tháng = bản đang hiệu lực trong tháng (tới hôm nay; tháng đã qua = ngày cuối tháng).
    Không lấy ngày 1: bật giữa tháng (Áp dụng từ hôm nay) thì vẫn nghỉ bù được bằng OT của cả tháng đó."""
    return ot_policy.pay_rate_for(max(first, min(last, timezone.localdate())))


def _month_range(year, month):
    first = date(year, month, 1)
    last = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    return first, last


def comp_needs(year, month):
    """Phút OT ngày thường cần cho mỗi ô nghỉ bù theo ngày của tháng: {ngày: {COMP, COMP_MORNING, COMP_AFTERNOON}}.
    Chỉ ngày làm việc; ca không có giờ hành chính thì không có khóa đó (không ghi được nghỉ bù)."""
    first, last = _month_range(year, month)
    holidays = ot_policy.holidays_between(first, last + timedelta(days=1))
    weekday_rate = ot_convert.rates_of(_month_pay(first, last))[0]['weekday']
    out = {}
    day = first
    while day <= last:
        policy = ot_policy.policy_for(day)
        needs = {}
        for status, code in COMP_CODE.items():
            shift = ot_convert.comp_shift(day, code, policy, holidays)
            if shift:
                needs[status] = ot_convert.comp_need(shift['minutes'], weekday_rate)
        if needs:
            out[day.day] = needs
        day += timedelta(days=1)
    return out


def _comp_shift_minutes(policy):
    """Giờ ca nghỉ bù theo giờ hành chính (cho chú thích cách tính): {weekday: {BS, BC, B}, saturday: {…} | None}."""
    lunch = (ot_calc.hm(policy.lunch_start), ot_calc.hm(policy.lunch_end))

    def of(raw):
        windows = sorted((ot_calc.hm(a), ot_calc.hm(b)) for a, b in (raw or []))
        if not windows:
            return None
        return {code: sum(b - a for a, b in ot_convert.shift_windows(windows, *lunch, code)) for code in ('BS', 'BC', 'B')}

    return {'weekday': of(policy.weekday_hours), 'saturday': of(policy.saturday_hours)}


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
            'comp_shifts': _comp_shift_minutes(ot_policy.policy_for(day)),
            'night_allowance_percent': float(pay.night_allowance_percent) if pay.night_allowance_percent is not None else None,
        })
    return out


def comp_available(year, month):
    """Phút OT dùng được cho ô nghỉ bù từng ngày của tháng: {nhân viên: {ngày (int): phút}} = giờ OT ngày thường đã
    duyệt của ngày liền trước (comp_source_day, có thể thuộc tháng trước). Mỗi ngày nguồn chỉ nuôi đúng một
    ngày nghỉ bù nên không cần trừ các ô khác. Chỉ ngày có > 0 phút."""
    first, last = _month_range(year, month)
    holidays = comp_holidays(first, last)
    sources = {}
    day = first
    while day <= last:
        source = comp_source_day(day, holidays) if _working_day(day, holidays) else None
        if source:
            sources[day.day] = source.isoformat()
        day += timedelta(days=1)
    by_source = defaultdict(dict)
    for board_year, board_month in sorted({(int(iso[:4]), int(iso[5:7])) for iso in sources.values()}):
        for item in build_board(board_year, board_month)['employees']:
            by_source[item['employee_id']].update(item['comp'].get('by_source') or {})
    out = {}
    for emp_id, minutes_by_day in by_source.items():
        days = {d: minutes_by_day[iso] for d, iso in sources.items() if minutes_by_day.get(iso)}
        if days:
            out[emp_id] = days
    return out


def _lock_status(year, month):
    from app.services import ot_lock

    try:
        return ot_lock.status(year, month)
    except Exception:
        return {'ready': False, 'locked': False}


def _ot_scope(year, month):
    """Phiếu OT quản lý từ ngày nào; cả tháng do phiếu quản lý thì đồng bộ Lịch công tác không còn tác dụng
    (FE ẩn nút Đồng bộ). Lỗi đọc cài đặt → coi như chưa bật (vẫn hiện nút)."""
    from app.services.ot_sync_rules import managed_scope, month_fully_managed

    try:
        scope = managed_scope()
    except Exception:
        return {'start': None, 'all': False, 'month_managed': False}
    return {
        'start': scope.start.isoformat() if scope.start else None,
        'all': scope.all,
        'month_managed': month_fully_managed(scope, year, month),
    }


def travel_equivalent(minutes, day):
    """Giờ di chuyển (hệ số TRAVEL_RATE) quy về hệ số ngày thường của bản Cài đặt OT ngày `day`, làm tròn phút.
    Trả (phút quy đổi, hệ số ngày thường)."""
    rates, _ = ot_convert.rates_of(ot_policy.pay_rate_for(day))
    weekday = float(rates['weekday']) or 1
    return round((minutes or 0) * ot_calc.TRAVEL_RATE / weekday), weekday


def _travel_fields(session, member, routes=None):
    """Dòng di chuyển: giờ ở travel_minutes (hệ số 1), không cộng vào cột OT / loại ngày / quy đổi nghỉ bù;
    travel_equiv_minutes = quy về hệ số ngày thường (cộng vào Tổng tính lương). Công trình = chặng «A → B»
    (ot_travel.routes_for — đi từ công ty, đi tiếp từ công trình trước, về công ty)."""
    equiv, weekday_rate = travel_equivalent(member.ot_minutes, session.work_date)
    route = (routes or {}).get(member.id)
    extra = {'travel_route': ot_travel.route_text(route), 'building_name': ot_travel.route_text(route)} if route else {}
    return {
        **extra,
        'travel_equiv_minutes': equiv,
        'travel_equiv_rate': weekday_rate,
        'is_travel': True,
        'travel_direction': session.ot_source,
        'travel_label': session.get_ot_source_display(),
        'travel_minutes': member.ot_minutes,
        'travel_rate': ot_calc.TRAVEL_RATE,
        'ot_minutes': 0,
        'night_minutes': 0,
        'bonus_minutes': 0,
        'split': {'weekday': 0, 'rest_day': 0, 'holiday': 0},
    }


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
                'pending': {'ot': 0, 'count': 0, 'confirm': 0, 'travel': 0},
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
        entry = person(record.employee)
        entry['rows'].append(row)

    pending = (
        OvertimeSessionMember.objects.filter(
            session__work_date__gte=first, session__work_date__lte=last,
            session__status__in=ot.CLOSED_STATUSES, review_status=OvertimeSessionMember.REVIEW_PENDING,
        )
        .select_related('user', 'session', 'session__staff_task', 'session__project_task')
    )
    pending = list(pending)
    approved_travel = list(
        OvertimeSessionMember.objects.filter(
            session__work_date__gte=first, session__work_date__lte=last,
            session__ot_source__in=ot.TRAVEL_SOURCES, session__status__in=ot.CLOSED_STATUSES,
            review_status__in=ot.APPROVED,
        )
        .select_related('user', 'session', 'session__staff_task', 'session__project_task')
    )
    routes = ot_travel.routes_for([m for m in pending if ot.is_travel(m.session)] + approved_travel)
    for member in pending:
        session = member.session
        end = member.left_at or session.ended_at
        entry = person(member.user)
        travel = ot.is_travel(session)
        if travel:
            entry['pending']['travel'] += member.ot_minutes
        else:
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
            **(_travel_fields(session, member, routes) if travel else {}),
        })

    for member in approved_travel:
        if not member.ot_minutes:
            continue
        session = member.session
        entry = person(member.user)
        entry['rows'].append({
            'id': f't{member.id}',
            'member_id': member.id,
            'work_date': session.work_date.isoformat(),
            'day_kind': day_kind(session.work_date),
            'work_type': ot.RECORD_SOURCE[session.source_type][2],
            'work_type_display': '',
            'building_name': ot.source_label(session),
            'start': _local_hhmm(member.started_at),
            'end': _local_hhmm(member.left_at or session.ended_at),
            'break_minutes': 0,
            'night_minutes': 0,
            'bonus_minutes': 0,
            'note': ', '.join(ot.FLAG_LABELS.get(flag, flag) for flag in member.flags or []),
            'manual_override': False,
            'origin': 'travel',
            'review_status': 'approved',
            'session_ids': [session.id],
            **_travel_fields(session, member, routes),
        })

    # Ô nghỉ bù lấy OT của tháng này = ô có ngày liền trước nằm trong tháng (gồm ô đầu tháng sau;
    # ô đầu tháng này lấy OT cuối tháng trước thì nằm ở Bảng OT tháng trước)
    comp_hol = comp_holidays(first, last)
    comp_cells = defaultdict(list)
    for emp_id, cells in _comp_cells(first, comp_target_day(last, comp_hol) or last).items():
        for cell in cells:
            source = comp_source_day(cell[0], comp_hol)
            if source and first <= source <= last:
                comp_cells[emp_id].append(cell)
    month_pay = _month_pay(first, last)
    for entry in people.values():
        ot_rows = [row for row in entry['rows'] if not row.get('is_travel')]
        entry['comp'] = _allocate_comp(ot_rows, comp_cells.get(entry['employee_id'], []), month_pay, comp_hol)
        entry['totals']['comp_days'] = entry['comp']['granted']
        for row in entry['rows']:
            if row.get('is_travel'):
                row['conversion'] = None
                if row['origin'] == 'travel':
                    entry['totals']['travel'] += row['travel_minutes']
                    entry['totals']['travel_equiv'] += row['travel_equiv_minutes']
                    entry['totals']['travel_count'] += 1
            elif row['origin'] == 'pending':  # dòng chờ duyệt: xem trước quy đổi riêng, chưa cộng vào tổng
                row['conversion'] = _conversion(row, date.fromisoformat(row['work_date']))
            else:
                _add(entry['totals'], row)
        entry['totals']['paid_weekday'] = entry['totals']['left_weekday'] + entry['totals']['travel_equiv']
    employees = sorted(people.values(), key=lambda item: item['name'].casefold())
    grand = _empty()
    pending_total = {'ot': 0, 'count': 0, 'confirm': 0, 'travel': 0}
    for entry in employees:
        entry['rows'].sort(key=lambda row: (row['work_date'], row['start']))
        for key in grand:
            grand[key] += entry['totals'][key]
        pending_total['ot'] += entry['pending']['ot']
        pending_total['count'] += entry['pending']['count']
        pending_total['confirm'] += entry['pending']['confirm']
        pending_total['travel'] += entry['pending']['travel']
    pay_rates = _pay_versions(first, last)
    return {
        'year': year,
        'month': month,
        'totals': grand,
        # Cột chỉ hiện khi có tác dụng: đêm = tháng có bản đặt Phụ cấp giờ đêm; bù tối thiểu = có phút bù
        'show_night': any(item['night_allowance_percent'] is not None for item in pay_rates),
        'show_bonus': grand['bonus'] > 0,
        'pending': pending_total,
        'pay_rates': pay_rates,
        'lock': _lock_status(year, month),
        'ot_scope': _ot_scope(year, month),
        'employees': employees,
    }
