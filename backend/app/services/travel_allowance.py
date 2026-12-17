"""Công tác phí (người dùng chốt 2026-12-11; mockup «Mockup công tác phí km»).

Nguồn: Lịch công tác (`work_schedule_board.build_board`) — mỗi người mỗi ngày đi những công trình nào, ca nào.
Một ngày của một người:

- **Điểm dừng** = các việc người đó có ca trên lưới (S / C / N) hoặc chỉ có ô Tăng ca (`ot_only`). Phụ trách mà
  không có tên trên lưới = không đi (không tính). Công trình của việc: `site_id` của lịch; Sửa chữa / Hạng mục nhỏ
  theo `WorkSite`; không có thì khớp đúng tên công trình (`customers.fold`), không khớp = «chưa gắn công trình».
- **Lộ trình** Cty → công trình theo thứ tự ca (S → N → C → chỉ Tăng ca) → Cty; hai việc liền nhau cùng công trình
  gộp một điểm. Km = km Cty → đầu + Σ km cặp liền nhau (`TravelSiteDistance`, nhập tay) + km cuối → Cty. Một công
  trình = km × 2. Thiếu km công trình / cặp → ngày «thiếu km» (không cộng vào tổng, liệt kê chặng thiếu).
  Trưa về công ty rồi chiều đi lại = 2 lượt: lịch không biết → người duyệt sửa km ngày (`TravelDayOverride`, lý do);
  sửa ngày cũng chọn được «Công tác tỉnh» (mode province: phụ cấp tỉnh, không km / PC / cơm).
- **Công tác tỉnh**: có điểm dừng ở công trình «Công tác tỉnh» → cả ngày 120k (theo bản cài đặt), không km, không
  PC công trình, không cơm. Chủ nhật không có việc nằm giữa hai ngày công tác tỉnh (T7 và T2) = nghỉ lại ở tỉnh →
  vẫn tính khi bật `province_sunday_rest`.
- **PC công trình** (chỉ công trình «Xe máy · TP.HCM»): buổi sáng (ca S / N) + buổi chiều (C / N) — 1 buổi = 20k,
  2 buổi = 40k. Chỉ Tăng ca không tính buổi.
- **PC cơm trưa**: đi đủ 2 buổi ở công trình xe máy (TP.HCM hoặc ngoài) và có công trình cách công ty ≥ 25 km.
- **Chủ nhật** đi công trình TP.HCM: PC + cơm như ngày thường khi bật `sunday_city_normal` (tắt = chỉ km).
- **Tiền xăng** = km ÷ km/lít × giá xăng của bản cài đặt ngày đó (làm tròn đồng).
- Ngoài giờ NT / CN = giờ OT đã duyệt của ngày (`cells[].ot_hours` của lịch = `OvertimeRecord`): ngày thường → NT,
  nghỉ tuần / lễ → CN. **NT trừ phần đã quy đổi nghỉ bù** (người dùng đổi 2026-12-16, trước là giờ gốc): phút
  `conversion.comp_used` của Bảng OT (`overtime_board.build_board`, cùng luật B / BS / BC lấy OT ngày liền trước)
  theo người + ngày OT → NT = giờ còn lại như cột «Còn lại ngày thường» của Bảng OT; ngày gắn `ot_weekday_raw` +
  `ot_comp` (giờ đã đổi nghỉ bù) để giao diện ghi rõ.
- Di chuyển (người dùng chốt 2026-12-11) = phiếu di chuyển T1 / T2 đã duyệt (`_travel_hours`, không nằm trong
  OvertimeRecord), ghi dòng riêng theo giờ QUY ĐỔI về hệ số ngày thường như Bảng OT
  (`overtime_board.travel_equivalent`: giờ × 1 ÷ hệ số ngày thường, 6h → 4h khi hệ số 1,5), kèm giờ thực tế.

Cài đặt theo phiên bản (`TravelAllowanceRate`): bản có `effective_from` lớn nhất ≤ ngày; ngày áp dụng chọn tùy ý,
kể cả ngày đã qua (người dùng chốt 2026-12-12: giá xăng nhập trễ áp lùi), lưu trùng ngày = sửa, xóa được mọi bản
nhưng phải còn ít nhất một bản. Ngày trước bản đầu tiên dùng bản đầu tiên; không có bản nào → `DEFAULTS`.
Giá xăng của ngày = 0 mà có km → ngày gắn `no_fuel_price`, tổng `no_fuel_days` (giao diện báo «Chưa có giá xăng»).
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.utils import timezone

MAX_DAYS = 62
SHIFT_ORDER = {'am': 0, 'full': 1, 'pm': 2, None: 3}  # S → N → C → chỉ Tăng ca
MORNING = frozenset({'am', 'full'})
AFTERNOON = frozenset({'pm', 'full'})

DEFAULTS = {
    'site_half_amount': 20000,
    'site_full_amount': 40000,
    'lunch_min_km': Decimal('25'),
    'lunch_amount': 30000,
    'km_per_liter': Decimal('45'),
    'fuel_price': 0,
    'province_per_day': 120000,
    'province_sunday_rest': True,
    'sunday_city_normal': True,
}
RATE_FIELDS = tuple(DEFAULTS)
INT_FIELDS = ('site_half_amount', 'site_full_amount', 'lunch_amount', 'fuel_price', 'province_per_day')
BOOL_FIELDS = ('province_sunday_rest', 'sunday_city_normal')
DECIMAL_FIELDS = ('lunch_min_km', 'km_per_liter')

_READY = False


def tables_ready() -> bool:
    global _READY
    if _READY:
        return True
    from django.db import connection

    try:
        _READY = 'travel_allowance_rates' in connection.introspection.table_names()
    except Exception:  # noqa: BLE001
        return False
    return _READY


# ---------------------------------------------------------------- cài đặt theo phiên bản

@dataclass
class Rate:
    effective_from: date | None
    site_half_amount: int
    site_full_amount: int
    lunch_min_km: Decimal
    lunch_amount: int
    km_per_liter: Decimal
    fuel_price: int
    province_per_day: int
    province_sunday_rest: bool
    sunday_city_normal: bool


def _rate_from(row) -> Rate:
    if row is None:
        return Rate(effective_from=None, **DEFAULTS)
    return Rate(effective_from=row.effective_from, **{name: getattr(row, name) for name in RATE_FIELDS})


def load_rates():
    """Mọi bản, mới nhất trước."""
    from app.models import TravelAllowanceRate

    if not tables_ready():
        return []
    return list(TravelAllowanceRate.objects.select_related('created_by').order_by('-effective_from'))


def rate_for(day, rows=None) -> Rate:
    rows = load_rates() if rows is None else rows
    for row in rows:  # mới nhất trước
        if row.effective_from <= day:
            return _rate_from(row)
    # Ngày trước bản đầu tiên: dùng bản đầu tiên (người dùng báo 2026-12-11 — lưu cài đặt lần đầu ngày 11/12
    # thì các ngày 07–10/12 rơi về DEFAULTS giá xăng 0, tiền xăng trống). Chưa có bản nào → DEFAULTS.
    return _rate_from(rows[-1] if rows else None)


def rate_payload(row) -> dict:
    rate = _rate_from(row)
    data = {name: getattr(rate, name) for name in RATE_FIELDS}
    for name in DECIMAL_FIELDS:
        data[name] = float(data[name])
    data['effective_from'] = rate.effective_from.isoformat() if rate.effective_from else None
    if row is not None:
        data['note'] = row.note
        data['created_by_name'] = getattr(row.created_by, 'full_name', None) or getattr(row.created_by, 'username', None)
        data['created_at'] = row.created_at.isoformat() if row.created_at else None
    return data


def _clean_rate(data) -> dict:
    values = {}
    for name in RATE_FIELDS:
        raw = data.get(name, DEFAULTS[name])
        if name in BOOL_FIELDS:
            values[name] = bool(raw)
            continue
        try:
            number = Decimal(str(raw).replace(',', '.'))
        except Exception:  # noqa: BLE001
            raise ValueError(f'Giá trị không hợp lệ: {name}')
        if number < 0:
            raise ValueError('Không nhập số âm')
        values[name] = int(number) if name in INT_FIELDS else number.quantize(Decimal('0.1'))
    if values['km_per_liter'] <= 0:
        raise ValueError('Số km / lít phải lớn hơn 0')
    return values


def save_rate(user, effective_from, data):
    from app.models import TravelAllowanceRate

    if not isinstance(effective_from, date):
        raise ValueError('Chọn ngày áp dụng')
    values = _clean_rate(data)
    with transaction.atomic():
        row = TravelAllowanceRate.objects.filter(effective_from=effective_from).first()
        row = row or TravelAllowanceRate(effective_from=effective_from, created_by=user)
        for name, value in values.items():
            setattr(row, name, value)
        row.note = str(data.get('note') or '')[:255]
        row.save()
    return row


def delete_rate(effective_from):
    from app.models import TravelAllowanceRate

    if TravelAllowanceRate.objects.count() <= 1:
        raise ValueError('Phải giữ ít nhất một bản cài đặt')
    deleted, _ = TravelAllowanceRate.objects.filter(effective_from=effective_from).delete()
    if not deleted:
        raise ValueError('Không tìm thấy bản này')


# ---------------------------------------------------------------- công trình & km

def _km(value):
    return None if value is None else float(value)


def pair_key(a, b):
    return (a, b) if a < b else (b, a)


def save_profile(building, *, mode, km_from_company, user=None):
    from app.models import TravelSiteProfile

    if mode not in dict(TravelSiteProfile.MODE_CHOICES):
        raise ValueError('Cách đi không hợp lệ')
    km = None
    if km_from_company not in (None, ''):
        km = Decimal(str(km_from_company).replace(',', '.')).quantize(Decimal('0.1'))
        if km < 0 or km > 2000:
            raise ValueError('Km không hợp lệ')
    profile, _ = TravelSiteProfile.objects.update_or_create(
        building=building, defaults={'mode': mode, 'km_from_company': km, 'updated_by': user},
    )
    return profile


def save_distance(site_a_id, site_b_id, km, user=None):
    from app.models import Building, TravelSiteDistance

    if not site_a_id or not site_b_id or int(site_a_id) == int(site_b_id):
        raise ValueError('Chọn hai công trình khác nhau')
    a, b = pair_key(int(site_a_id), int(site_b_id))
    if Building.objects.filter(pk__in=[a, b]).count() != 2:
        raise ValueError('Không tìm thấy công trình')
    value = Decimal(str(km).replace(',', '.')).quantize(Decimal('0.1'))
    if value <= 0 or value > 2000:
        raise ValueError('Km không hợp lệ')
    row, _ = TravelSiteDistance.objects.update_or_create(
        site_a_id=a, site_b_id=b, defaults={'km': value, 'updated_by': user},
    )
    return row


def save_override(user_id, work_date, km, note, by=None, mode='km'):
    """Sửa ngày: `mode` km (nhập km) hoặc province (Công tác tỉnh: phụ cấp tỉnh, không km / PC / cơm)."""
    from app.models import TravelDayOverride

    note = str(note or '').strip()
    if not note:
        raise ValueError('Ghi lý do sửa')
    mode = mode or TravelDayOverride.MODE_KM
    if mode not in (TravelDayOverride.MODE_KM, TravelDayOverride.MODE_PROVINCE):
        raise ValueError('Cách sửa không hợp lệ')
    value = None
    if mode == TravelDayOverride.MODE_KM:
        if km in (None, ''):
            raise ValueError('Nhập km')
        value = Decimal(str(km).replace(',', '.')).quantize(Decimal('0.1'))
        if value < 0 or value > 2000:
            raise ValueError('Km không hợp lệ')
    row, _ = TravelDayOverride.objects.update_or_create(
        user_id=user_id, work_date=work_date,
        defaults={'mode': mode, 'km': value, 'note': note[:255], 'updated_by': by},
    )
    return row


def site_rows() -> list[dict]:
    """Danh sách công trình (bảo trì + công trình khách hàng) kèm cách đi / km."""
    from app.models import Building, TravelSiteProfile

    profiles = {p.building_id: p for p in TravelSiteProfile.objects.all()} if tables_ready() else {}
    zones = dict(Building.objects.filter(building_type__in=('zone', 'category')).values_list('id', 'name'))
    rows = []
    for b in Building.objects.filter(building_type__in=('building', 'site')).order_by('name').values(
        'id', 'name', 'address', 'parent_id', 'building_type',
    ):
        p = profiles.get(b['id'])
        rows.append({
            'id': b['id'],
            'name': b['name'],
            'address': b['address'] or '',
            'zone_name': zones.get(b['parent_id']),
            'is_maintenance': b['building_type'] == 'building',
            'mode': p.mode if p else None,
            'km_from_company': _km(p.km_from_company) if p else None,
            'updated_at': p.updated_at.isoformat() if p and p.updated_at else None,
        })
    return rows


def distance_rows() -> list[dict]:
    from app.models import TravelSiteDistance

    if not tables_ready():
        return []
    return [
        {
            'id': d.id, 'site_a_id': d.site_a_id, 'site_a_name': d.site_a.name,
            'site_b_id': d.site_b_id, 'site_b_name': d.site_b.name, 'km': _km(d.km),
            'updated_at': d.updated_at.isoformat() if d.updated_at else None,
        }
        for d in TravelSiteDistance.objects.select_related('site_a', 'site_b').order_by('site_a__name', 'site_b__name')
    ]


# ---------------------------------------------------------------- tính phiếu

def _money(value) -> int:
    return int(Decimal(value).quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def _resolve_sites(days):
    """Gắn `stop_site` (id Building hoặc None) + `stop_key` cho mọi việc của lịch."""
    from app.models import Building
    from app.services import customer_sites
    from app.services.customers import fold

    by_kind = {'repair': set(), 'construction': set()}
    for d in days:
        for job in d['jobs']:
            if not job.get('site_id') and job.get('source') in by_kind and job.get('source_id'):
                by_kind[job['source']].add(job['source_id'])
    linked = {}
    if customer_sites.tables_ready():
        for kind, ids in by_kind.items():
            for obj_id, bid in customer_sites.site_ids_for(kind, ids).items():
                linked[(kind, obj_id)] = bid
    names = {}
    for bid, name in Building.objects.filter(building_type__in=('building', 'site')).values_list('id', 'name'):
        names.setdefault(fold(name), []).append(bid)
    for d in days:
        for job in d['jobs']:
            bid = job.get('site_id') or linked.get((job.get('source'), job.get('source_id')))
            if not bid and job.get('site_name'):
                match = names.get(fold(job['site_name'])) or []
                bid = match[0] if len(match) == 1 else None
            job['stop_site'] = bid
            job['stop_key'] = f'b{bid}' if bid else f"n:{fold(job.get('site_name') or job.get('title') or '')}"


def _person_stops(day, uid):
    stops = []
    for job in day['jobs']:
        p = next((x for x in job['people'] if x['user_id'] == uid), None)
        if p is None or not (p.get('shift') or p.get('ot_only')):
            continue
        shift = None if p.get('ot_only') else p.get('shift')
        stops.append({
            'site_id': job['stop_site'], 'key': job['stop_key'],
            'name': job.get('site_name') or job.get('title') or '', 'shift': shift,
            'source': job.get('source'), 'title': job.get('title'),
        })
    stops.sort(key=lambda s: (SHIFT_ORDER.get(s['shift'], 3), s['name']))
    return stops


def _route(stops):
    """Gộp điểm liền nhau cùng công trình."""
    route = []
    for s in stops:
        if route and route[-1]['key'] == s['key']:
            continue
        route.append(s)
    return route


def _travel_hours(date_from, date_to, to_canon):
    """{(hồ sơ, ngày iso): {'hours': giờ thực tế, 'equiv': giờ quy đổi NT}} từ phiếu di chuyển đã duyệt."""
    from app.models import OvertimeSessionMember
    from app.services import overtime_sessions as ot
    from app.services.overtime_board import travel_equivalent

    out = defaultdict(lambda: {'hours': 0.0, 'equiv': 0.0})
    members = OvertimeSessionMember.objects.filter(
        session__work_date__gte=date_from, session__work_date__lte=date_to,
        session__ot_source__in=ot.TRAVEL_SOURCES, session__status__in=ot.CLOSED_STATUSES,
        review_status__in=ot.APPROVED,
    ).select_related('session')
    for m in members:
        if not m.ot_minutes:
            continue
        equiv, _rate = travel_equivalent(m.ot_minutes, m.session.work_date)
        cell = out[(to_canon.get(m.user_id, m.user_id), m.session.work_date.isoformat())]
        cell['hours'] = round(cell['hours'] + m.ot_minutes / 60, 2)
        cell['equiv'] = round(cell['equiv'] + equiv / 60, 2)
    return out


def _comp_used(date_from, date_to):
    """{(hồ sơ, ngày iso): giờ OT ngày thường đã dùng cho nghỉ bù} theo Bảng OT của các tháng chạm kỳ."""
    from app.services.overtime_board import build_board as build_ot_board

    out = defaultdict(float)
    year, month = date_from.year, date_from.month
    while (year, month) <= (date_to.year, date_to.month):
        try:
            board = build_ot_board(year, month)
        except Exception:  # Bảng OT lỗi không được làm hỏng phiếu công tác phí
            board = {'employees': []}
        for entry in board['employees']:
            for row in entry['rows']:
                used = ((row.get('conversion') or {}).get('comp_used') or 0) if row.get('origin') != 'pending' else 0
                if used:
                    out[(entry['employee_id'], row['work_date'])] += used / 60
        month += 1
        if month > 12:
            year, month = year + 1, 1
    return out


def build_sheet(*, date_from: date, date_to: date, team='tech', user_ids=None) -> dict:
    from app.models import TravelDayOverride, TravelSiteDistance, TravelSiteProfile
    from app.services.ot_policy import day_kind, holidays_between
    from app.services.work_schedule_board import build_board

    if date_to < date_from:
        date_from, date_to = date_to, date_from
    if (date_to - date_from).days >= MAX_DAYS:
        date_to = date_from + timedelta(days=MAX_DAYS - 1)
    # Lấy thêm một ngày mỗi phía để biết Chủ nhật đầu / cuối kỳ có nằm giữa chuyến công tác tỉnh
    board = build_board(date_from=date_from - timedelta(days=1), date_to=date_to + timedelta(days=1),
                        team=team, user_ids=user_ids)
    days = board['days']
    _resolve_sites(days)

    ready = tables_ready()
    profiles = {p.building_id: p for p in TravelSiteProfile.objects.all()} if ready else {}
    distances = {(d.site_a_id, d.site_b_id): d.km for d in TravelSiteDistance.objects.all()} if ready else {}
    rates = load_rates()
    overrides = {}
    if ready:
        for o in TravelDayOverride.objects.filter(work_date__gte=date_from, work_date__lte=date_to):
            overrides[(o.user_id, o.work_date.isoformat())] = o
    holidays = holidays_between(date_from - timedelta(days=1), date_to + timedelta(days=1))
    day_by_iso = {d['date']: d for d in days}
    people = {p['user_id']: p for p in board['people']}
    travel = {}
    if team == 'tech':
        from app.services.staff_assignment_stats_service import StaffAssignmentStatsService
        from app.models import OvertimeSessionMember
        raw = list(OvertimeSessionMember.objects.filter(
            session__work_date__gte=date_from, session__work_date__lte=date_to,
        ).values_list('user_id', flat=True).distinct())
        _u, to_canon, _l = StaffAssignmentStatsService._canonical_user_map(sorted(set(raw)))
        travel = _travel_hours(date_from, date_to, to_canon)
    comp_used = _comp_used(date_from, date_to)

    missing_pairs: dict = {}
    missing_sites: dict = {}

    def plan(day, uid):
        stops = _person_stops(day, uid)
        if not stops:
            return None
        route = _route(stops)
        province = any(
            s['site_id'] and profiles.get(s['site_id']) and profiles[s['site_id']].mode == TravelSiteProfile.MODE_PROVINCE
            for s in route
        )
        return {'stops': stops, 'route': route, 'province': province}

    out_people = []
    for uid, person in people.items():
        rows = []
        plans = {iso: plan(day_by_iso[iso], uid) for iso in day_by_iso}
        totals = {k: 0 for k in ('km', 'fuel', 'site_pc', 'lunch', 'province', 'ot_weekday', 'ot_comp', 'ot_rest', 'travel_hours', 'travel_equiv', 'missing_days', 'no_fuel_days')}
        cur = date_from
        while cur <= date_to:
            iso = cur.isoformat()
            rate = rate_for(cur, rates)
            kind = day_kind(cur, holidays)
            pl = plans.get(iso)
            cell = (person.get('cells') or {}).get(iso) or {}
            row = {
                'date': iso, 'weekday': cur.weekday(), 'day_kind': kind,
                'morning': [], 'afternoon': [], 'ot_only': [], 'legs': [], 'km': None, 'km_auto': None,
                'missing': [], 'override': None, 'province': False, 'province_rest': False,
                'fuel': 0, 'site_pc': 0, 'lunch': 0, 'province_amount': 0,
                'ot_weekday': 0.0, 'ot_weekday_raw': 0.0, 'ot_comp': 0.0, 'ot_rest': 0.0, 'travel_hours': 0.0, 'travel_equiv': 0.0,
                'leave_type': cell.get('leave_type'),
            }
            ot = float(cell.get('ot_hours') or 0)
            if kind == 'weekday':
                comp = min(ot, round(comp_used.get((uid, iso), 0), 2))
                row['ot_weekday_raw'] = ot
                row['ot_comp'] = comp
                row['ot_weekday'] = round(ot - comp, 2)
            else:
                row['ot_rest'] = ot
            tr = travel.get((uid, iso))
            if tr:
                row['travel_hours'] = tr['hours']
                row['travel_equiv'] = tr['equiv']
            if pl:
                for s in pl['stops']:
                    label = s['name']
                    if s['shift'] in MORNING and label not in row['morning']:
                        row['morning'].append(label)
                    if s['shift'] in AFTERNOON and label not in row['afternoon']:
                        row['afternoon'].append(label)
                    if s['shift'] is None and label not in row['ot_only']:
                        row['ot_only'].append(label)
            if pl and pl['province']:
                row['province'] = True
                row['province_amount'] = rate.province_per_day
            elif pl:
                _price_city_day(row, pl, rate, kind, profiles, distances, missing_pairs, missing_sites, person, iso)
            elif cur.weekday() == 6 and rate.province_sunday_rest:
                prev_pl = plans.get((cur - timedelta(days=1)).isoformat())
                next_pl = plans.get((cur + timedelta(days=1)).isoformat())
                if prev_pl and next_pl and prev_pl['province'] and next_pl['province']:
                    row['province'] = row['province_rest'] = True
                    row['province_amount'] = rate.province_per_day
            ov = overrides.get((uid, iso))
            if ov is not None and ov.mode == 'province':
                # Người duyệt đánh dấu Công tác tỉnh: phụ cấp tỉnh, bỏ km / PC công trình / cơm trưa.
                row.update({
                    'override': {'mode': 'province', 'km': None, 'note': ov.note},
                    'province': True, 'province_rest': False, 'province_amount': rate.province_per_day,
                    'km': None, 'missing': [], 'site_pc': 0, 'lunch': 0,
                })
            elif ov is not None and not row['province']:
                row['override'] = {'mode': 'km', 'km': _km(ov.km), 'note': ov.note}
                row['km'] = _km(ov.km)
                row['missing'] = []
            if row['km'] is not None and rate.km_per_liter:
                row['fuel'] = _money(Decimal(str(row['km'])) / rate.km_per_liter * rate.fuel_price)
            row['no_fuel_price'] = bool(row['km']) and not rate.fuel_price
            row['fuel_price'] = rate.fuel_price
            row['km_per_liter'] = float(rate.km_per_liter)
            row['rate_from'] = rate.effective_from.isoformat() if rate.effective_from else None
            if row['no_fuel_price']:
                totals['no_fuel_days'] += 1
            if row['missing']:
                totals['missing_days'] += 1
            totals['km'] += row['km'] or 0
            totals['fuel'] += row['fuel']
            totals['site_pc'] += row['site_pc']
            totals['lunch'] += row['lunch']
            totals['province'] += row['province_amount']
            totals['ot_weekday'] += row['ot_weekday']
            totals['ot_comp'] += row['ot_comp']
            totals['ot_rest'] += row['ot_rest']
            totals['travel_hours'] += row['travel_hours']
            totals['travel_equiv'] += row['travel_equiv']
            rows.append(row)
            cur += timedelta(days=1)
        totals['km'] = round(totals['km'], 1)
        totals['ot_weekday'] = round(totals['ot_weekday'], 2)
        totals['ot_comp'] = round(totals['ot_comp'], 2)
        totals['ot_rest'] = round(totals['ot_rest'], 2)
        totals['travel_hours'] = round(totals['travel_hours'], 2)
        totals['travel_equiv'] = round(totals['travel_equiv'], 2)
        totals['amount'] = totals['fuel'] + totals['site_pc'] + totals['lunch'] + totals['province']
        active = any(r['morning'] or r['afternoon'] or r['ot_only'] or r['province'] or r['ot_weekday_raw'] or r['ot_rest']
                     or r['travel_equiv']
                     for r in rows)
        if not active:
            continue
        out_people.append({
            'user_id': uid, 'full_name': person['full_name'], 'employee_code': person.get('employee_code'),
            'team': person.get('team'), 'days': rows, 'totals': totals,
        })
    out_people.sort(key=lambda p: (p['employee_code'] or '~', p['full_name']))

    summary = {k: sum(p['totals'][k] for p in out_people)
               for k in ('km', 'fuel', 'site_pc', 'lunch', 'province', 'amount', 'missing_days', 'no_fuel_days')}
    summary['km'] = round(summary['km'], 1)
    summary['people'] = len(out_people)
    summary['province_days'] = sum(1 for p in out_people for r in p['days'] if r['province'])
    return {
        'date_from': date_from.isoformat(),
        'date_to': date_to.isoformat(),
        'team': team,
        'rates': [rate_payload(r) for r in rates],
        'people': out_people,
        'summary': summary,
        'missing_pairs': sorted(missing_pairs.values(), key=lambda m: (-len(m['people']), m['a_name'], m['b_name'])),
        'missing_sites': sorted(missing_sites.values(), key=lambda m: (-len(m['people']), m['name'])),
    }


def _price_city_day(row, pl, rate, kind, profiles, distances, missing_pairs, missing_sites, person, iso):
    from app.models import TravelSiteProfile

    route = pl['route']
    legs = []
    missing = []

    def from_company(stop):
        prof = profiles.get(stop['site_id']) if stop['site_id'] else None
        if prof is None or prof.km_from_company is None:
            missing.append({'type': 'site', 'name': stop['name'], 'site_id': stop['site_id']})
            entry = missing_sites.setdefault(stop['key'], {
                'key': stop['key'], 'site_id': stop['site_id'], 'name': stop['name'], 'people': [], 'dates': [],
            })
            if person['full_name'] not in entry['people']:
                entry['people'].append(person['full_name'])
            if iso not in entry['dates']:
                entry['dates'].append(iso)
            return None
        return prof.km_from_company

    first = from_company(route[0])
    legs.append({'from': 'Công ty', 'to': route[0]['name'], 'km': _km(first)})
    for a, b in zip(route, route[1:]):
        km = None
        if a['site_id'] and b['site_id']:
            km = distances.get(pair_key(a['site_id'], b['site_id']))
        if km is None:
            missing.append({'type': 'pair', 'a': a['name'], 'b': b['name']})
            if a['site_id'] and b['site_id']:
                k = pair_key(a['site_id'], b['site_id'])
                names = (a['name'], b['name']) if k[0] == a['site_id'] else (b['name'], a['name'])
                entry = missing_pairs.setdefault(k, {
                    'site_a_id': k[0], 'site_b_id': k[1], 'a_name': names[0], 'b_name': names[1],
                    'people': [], 'dates': [],
                })
                if person['full_name'] not in entry['people']:
                    entry['people'].append(person['full_name'])
                if iso not in entry['dates']:
                    entry['dates'].append(iso)
        legs.append({'from': a['name'], 'to': b['name'], 'km': _km(km)})
    last = first if len(route) == 1 else from_company(route[-1])
    legs.append({'from': route[-1]['name'], 'to': 'Công ty', 'km': _km(last)})
    row['legs'] = legs
    # bỏ trùng thông báo thiếu (một công trình vừa đầu vừa cuối)
    seen, uniq = set(), []
    for m in missing:
        key = (m['type'], m.get('name'), m.get('a'), m.get('b'))
        if key not in seen:
            seen.add(key)
            uniq.append(m)
    row['missing'] = uniq
    if not uniq:
        row['km'] = row['km_auto'] = round(sum(leg['km'] for leg in legs), 1)

    # Phụ cấp: chỉ tính buổi có ca (không tính chỉ Tăng ca)
    def modes(shift_set):
        out = set()
        for s in pl['stops']:
            if s['shift'] in shift_set:
                prof = profiles.get(s['site_id']) if s['site_id'] else None
                out.add(prof.mode if prof else TravelSiteProfile.MODE_CITY)
        return out

    am, pm = modes(MORNING), modes(AFTERNOON)
    allowance_day = not (kind != 'weekday' and row['weekday'] == 6 and not rate.sunday_city_normal)
    if allowance_day:
        city_buoi = int(TravelSiteProfile.MODE_CITY in am) + int(TravelSiteProfile.MODE_CITY in pm)
        if city_buoi == 2:
            row['site_pc'] = rate.site_full_amount
        elif city_buoi == 1:
            row['site_pc'] = rate.site_half_amount
        if am and pm:
            far = [
                profiles[s['site_id']].km_from_company for s in pl['stops']
                if s['shift'] and s['site_id'] and profiles.get(s['site_id'])
                and profiles[s['site_id']].km_from_company is not None
            ]
            if far and max(far) >= rate.lunch_min_km:
                row['lunch'] = rate.lunch_amount
