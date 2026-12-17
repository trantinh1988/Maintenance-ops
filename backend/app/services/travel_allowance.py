"""Công tác phí (người dùng chốt 2026-12-11; mockup «Mockup công tác phí km»).

Nguồn: Lịch công tác (`work_schedule_board.build_board`) — mỗi người mỗi ngày đi những công trình nào, ca nào.
Một ngày của một người:

- **Điểm dừng** = các việc người đó có ca trên lưới (S / C / N) + nơi có giờ OT **đã duyệt** (`OvertimeRecord` theo
  người + ngày + phiếu, `_ot_stops` — người dùng chốt 2026-12-17, phương án A: ô Tăng ca kế hoạch không làm thì
  không tính km; OT làm thật không có ô / không có tên trên lưới vẫn tính). Phiếu OT đã làm chưa duyệt xong = ô ngày
  ghi «Tăng ca chờ duyệt — chưa tính km» (`ot_pending`), duyệt xong tự tính. Phụ trách mà
  không có tên trên lưới = không đi (không tính). Công trình của việc: `site_id` của lịch; Sửa chữa / Hạng mục nhỏ
  theo `WorkSite`; không có thì khớp đúng tên công trình (`customers.fold`), không khớp = «chưa gắn công trình».
- **Km** (người dùng chốt 2026-12-17, bỏ tính chặng A → B): mỗi công trình khác nhau trong ngày = km Cty → công
  trình × 2 (sáng A 5 km + chiều B 7 km = 5 × 2 + 7 × 2 = 24 km); cùng một công trình cả sáng lẫn chiều = một
  lượt × 2. Thiếu km công trình → ngày «thiếu km» (không cộng vào tổng, liệt kê công trình thiếu). Bảng
  `TravelSiteDistance` (km cặp) còn trong CSDL nhưng không dùng nữa.
  Trưa về công ty rồi chiều đi lại = 2 lượt: lịch không biết → người duyệt sửa km ngày (`TravelDayOverride`, lý do);
  sửa ngày cũng chọn được «Công tác tỉnh» (mode province: phụ cấp tỉnh, không km / PC / cơm).
- **Công tác tỉnh**: có điểm dừng ở công trình «Công tác tỉnh» → cả ngày 120k (theo bản cài đặt), không km, không
  PC công trình, không cơm. Chủ nhật không có việc nằm giữa hai ngày công tác tỉnh (T7 và T2) = nghỉ lại ở tỉnh →
  vẫn tính khi bật `province_sunday_rest` — trừ khi Thứ Bảy có chặng di chuyển VỀ công ty (T2) đã duyệt (người dùng
  chốt 2026-12-17: đã về công ty thì Chủ nhật không phải nghỉ lại ở tỉnh).
- **PC công trình** (công trình «Xe máy · TP.HCM» và «Xe máy · ngoài TP.HCM» — người dùng đổi 2026-12-17, trước chỉ
  TP.HCM): buổi sáng (ca S / N) + buổi chiều (C / N) — 1 buổi = 20k, 2 buổi = 40k. Chỉ Tăng ca không tính buổi.
- **PC cơm trưa**: đi đủ 2 buổi ở công trình xe máy (TP.HCM hoặc ngoài) và có công trình cách công ty ≥ 25 km.
- **Chủ nhật** đi công trình TP.HCM: PC + cơm như ngày thường khi bật `sunday_city_normal` (tắt = chỉ km).
- **Tăng ca đêm** (người dùng chốt 2026-12-17, `_nights`): ngày thường (`day_kind` = weekday), có giờ OT đã duyệt
  (`job.people[].ot` của lịch = `OvertimeRecord`, giờ gốc) ở công trình «Xe máy · TP.HCM» / «Xe máy · ngoài TP.HCM»
  (công trình chưa đặt cách đi = TP.HCM; Công tác tỉnh bỏ), chỉ tăng ca **bắt đầu từ giờ hết ca chiều** (khung
  giờ HC cuối của Cài đặt OT ngày đó: T2–T6 17:00, T7 16:00) hoặc kéo qua đêm — tăng ca sáng sớm (6h–8h) không phải
  tăng ca đêm (người dùng chốt 2026-12-17; ban ngày đã có PC công trình) → tổng giờ cả đêm < `night_min_hours` (4h) =
  `night_half_amount` 20k, từ 4h = `night_full_amount` 40k (`night_enabled`). **Cơm tối** `night_meal_amount` 30k khi
  hôm sau ngày tăng ca có nghỉ bù (B / BS / BC trên bảng công) VÀ có công trình tăng ca cách công ty ≥
  `night_meal_min_km` 25 km; bật `night_meal_near_enabled` (mặc định tắt) = cả công trình dưới mốc (vẫn cần nghỉ
  bù). Ghi vào cột ngày tăng ca KẾT THÚC (giờ xong < giờ bắt đầu = qua đêm → ngày hôm sau), cộng thêm vào PC ngày.
  Mức theo bản cài đặt của ngày tăng ca.
- **Nhãn buổi** (`am_label` / `pm_label`, người dùng chốt 2026-12-17): buổi không có việc → nghỉ phép / nghỉ bù theo
  bảng công; không thì ngày lễ = «Nghỉ lễ», nghỉ tuần (CN, T7 không có giờ HC) = «Ngày nghỉ» khi ngày đó không có
  tăng ca; ngày làm việc đã qua của đội Kỹ thuật = «Ở công ty».
- **Sửa tay số tiền** (người dùng chốt 2026-12-17): PC công trình / cơm trưa / tăng ca đêm / cơm tối của một người
  một ngày sửa được (`TravelDayAmount`, lý do bắt buộc) — thay số tự tính, ngày trả `amount_edits[mục]` = {amount,
  auto, note}. Tên các mục này đổi được ở Cài đặt (`item_labels`, lưu trong `TravelAllowanceBotSettings.item_labels`).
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
    'night_enabled': True,
    'night_min_hours': Decimal('4'),
    'night_half_amount': 20000,
    'night_full_amount': 40000,
    'night_meal_amount': 30000,
    'night_meal_min_km': Decimal('25'),
    'night_meal_near_enabled': False,
}
RATE_FIELDS = tuple(DEFAULTS)
INT_FIELDS = ('site_half_amount', 'site_full_amount', 'lunch_amount', 'fuel_price', 'province_per_day',
              'night_half_amount', 'night_full_amount', 'night_meal_amount')
BOOL_FIELDS = ('province_sunday_rest', 'sunday_city_normal', 'night_enabled', 'night_meal_near_enabled')
DECIMAL_FIELDS = ('lunch_min_km', 'km_per_liter', 'night_min_hours', 'night_meal_min_km')
COMP_LEAVES = frozenset({'COMP', 'COMP_MORNING', 'COMP_AFTERNOON'})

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
    night_enabled: bool
    night_min_hours: Decimal
    night_half_amount: int
    night_full_amount: int
    night_meal_amount: int
    night_meal_min_km: Decimal
    night_meal_near_enabled: bool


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


AMOUNT_ITEMS = ('site_pc', 'lunch', 'night_pc', 'night_meal')
ITEM_LABELS = {'site_pc': 'PC công trình', 'lunch': 'PC cơm trưa', 'night_pc': 'PC tăng ca đêm', 'night_meal': 'Cơm tối'}


def amounts_ready() -> bool:
    from django.db import connection

    try:
        return 'travel_day_amounts' in connection.introspection.table_names()
    except Exception:  # noqa: BLE001
        return False


def item_labels() -> dict:
    """Tên hiển thị các mục phụ cấp (người dùng đổi được ở Cài đặt; trống = tên mặc định)."""
    from app.services.travel_allowance_bot import get_settings

    out = dict(ITEM_LABELS)
    try:
        row = get_settings()
        custom = (getattr(row, 'item_labels', None) or {}) if row is not None else {}
    except Exception:  # noqa: BLE001 — chưa migrate cột mới
        custom = {}
    for key in ITEM_LABELS:
        value = str(custom.get(key) or '').strip()
        if value:
            out[key] = value[:40]
    return out


def save_labels(data, user=None) -> dict:
    from app.services.travel_allowance_bot import get_settings

    row = get_settings()
    if row is None:
        raise ValueError('Chưa cập nhật cơ sở dữ liệu (migrate).')
    labels = {}
    for key in ITEM_LABELS:
        value = str((data or {}).get(key) or '').strip()[:40]
        if value and value != ITEM_LABELS[key]:
            labels[key] = value
    row.item_labels = labels
    row.updated_by = user if getattr(user, 'pk', None) else None
    row.save(update_fields=['item_labels', 'updated_by', 'updated_at'])
    return item_labels()


def save_amount(user_id, work_date, item, amount, note, by=None):
    """Sửa tay số tiền một mục phụ cấp của một ngày (thay số tự tính), bắt buộc lý do."""
    from app.models import TravelDayAmount

    if item not in AMOUNT_ITEMS:
        raise ValueError('Mục phụ cấp không hợp lệ')
    note = str(note or '').strip()
    if not note:
        raise ValueError('Ghi lý do sửa')
    try:
        value = int(Decimal(str(amount).replace('.', '').replace(',', '')))
    except (ArithmeticError, ValueError, TypeError):
        raise ValueError('Số tiền không hợp lệ')
    if value < 0 or value > 10_000_000:
        raise ValueError('Số tiền không hợp lệ')
    row, _ = TravelDayAmount.objects.update_or_create(
        user_id=user_id, work_date=work_date, item=item,
        defaults={'amount': value, 'note': note[:255], 'updated_by': by},
    )
    return row


def add_site(name, *, mode, km_from_company, user=None):
    """Thêm công trình vào bảng km theo tên trên lịch: tên trùng (không dấu) một công trình có sẵn → dùng công
    trình đó (chỉ đặt km); không có → tạo «Công trình khách hàng» (`customer_sites.create_site`) cùng tên để lịch
    tự khớp theo tên (`_resolve_sites`). Trả (building, created)."""
    from app.models import Building
    from app.services import customer_sites
    from app.services.customers import fold

    name = ' '.join(str(name or '').split())[:255]
    if not name:
        raise ValueError('Nhập tên công trình')
    key = fold(name)
    match = [b for b in Building.objects.filter(building_type__in=('building', 'site')).only('id', 'name')
             if fold(b.name) == key]
    created = False
    if match:
        building = match[0]
    else:
        try:
            building = customer_sites.create_site({'name': name}, user=user)
        except customer_sites.SiteError as exc:
            raise ValueError(str(exc))
        created = True
    save_profile(building, mode=mode, km_from_company=km_from_company, user=user)
    return building, created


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


def _person_stops(day, uid, ot_stops=()):
    """Điểm dừng của người trong ngày: việc có ca trên lưới + nơi có giờ OT đã duyệt (`ot_stops`, xem
    `_ot_stops`). Ô Tăng ca kế hoạch (`ot_only` của lịch) không còn là điểm dừng — buổi Tăng ca không làm
    (phiếu hủy / từ chối) không được tính km (người dùng chốt 2026-12-17, phương án A)."""
    stops = []
    for job in day['jobs']:
        p = next((x for x in job['people'] if x['user_id'] == uid), None)
        if p is None or not p.get('shift') or p.get('ot_only'):
            continue
        stops.append({
            'site_id': job['stop_site'], 'key': job['stop_key'],
            'name': job.get('site_name') or job.get('title') or '', 'shift': p.get('shift'),
            'source': job.get('source'), 'title': job.get('title'),
        })
    for st in ot_stops:
        stops.append({**st, 'shift': None})
    stops.sort(key=lambda s: (SHIFT_ORDER.get(s['shift'], 3), s['name']))
    return stops


# OvertimeRecord.source_type → (loại việc, model) để tìm công trình của giờ OT
OT_RECORD_KINDS = {
    'MAINTENANCE': 'maintenance', 'INCIDENT': 'incident', 'CONSTRUCTION': 'construction',
    'REPAIR': 'repair', 'PROJECT_TASK': 'project_task',
}


def _ot_sites(refs):
    """refs: {(loại, id)} → {(loại, id): (building_id | None, tên)} — công trình của phiếu có giờ OT."""
    from app.models import Building, ConstructionWork, Incident, PersonnelTask, ProjectTask, Repair
    from app.services import customer_sites

    by_kind = defaultdict(set)
    for kind, sid in refs:
        if sid:
            by_kind[kind].add(sid)
    out = {}
    for pk, bid, name in PersonnelTask.objects.filter(id__in=by_kind['maintenance']).values_list(
            'id', 'building_id', 'building__name'):
        out[('maintenance', pk)] = (bid, name or '')
    for pk, bid, name in Incident.objects.filter(id__in=by_kind['incident']).values_list(
            'id', 'building_id', 'building__name'):
        out[('incident', pk)] = (bid, name or '')
    for pk, bid, bname, pname in ProjectTask.objects.filter(id__in=by_kind['project_task']).values_list(
            'id', 'project__building_id', 'project__building__name', 'project__name'):
        out[('project_task', pk)] = (bid, bname or pname or '')
    for kind, model in (('construction', ConstructionWork), ('repair', Repair)):
        ids = by_kind[kind]
        if not ids:
            continue
        linked = customer_sites.site_ids_for(kind, ids) if customer_sites.tables_ready() else {}
        for pk, name in model.objects.filter(id__in=ids).values_list('id', 'building_name'):
            out[(kind, pk)] = (linked.get(pk), (name or '').strip())
    names = dict(Building.objects.filter(id__in={v[0] for v in out.values() if v[0]}).values_list('id', 'name'))
    return {k: (bid, names.get(bid) or name) for k, (bid, name) in out.items()}


def _ot_stops(date_from, date_to):
    """Giờ OT đã duyệt (`OvertimeRecord`, cùng nguồn cột Ngoài giờ) theo người + ngày + phiếu → điểm dừng
    «chỉ Tăng ca»; cả OT không có ô / không có tên trên lưới (OT ghi sau, Cần ở lại, Yêu cầu tăng ca).
    Phiếu OT đã làm mà chưa duyệt xong → `pending` (chưa tính km, ô ngày ghi chú).

    Trả ({(hồ sơ, ngày iso): [stop]}, {(hồ sơ, ngày iso): [tên công trình]})."""
    from app.models import Building, OvertimeRecord, OvertimeSession, OvertimeSessionMember
    from app.services import overtime_sessions as ot
    from app.services.customers import fold
    from app.services.staff_assignment_stats_service import StaffAssignmentStatsService

    records = list(OvertimeRecord.objects.filter(
        work_date__gte=date_from, work_date__lte=date_to, ot_hours__gt=0,
    ).values_list('employee_id', 'work_date', 'source_type', 'source_id', 'building_name'))
    members = list(
        OvertimeSessionMember.objects.filter(
            session__work_date__gte=date_from, session__work_date__lte=date_to,
            session__status__in=(OvertimeSession.STATUS_OPEN, *ot.CLOSED_STATUSES),
            review_status=OvertimeSessionMember.REVIEW_PENDING,
        ).exclude(session__ot_source__in=ot.TRAVEL_SOURCES)
        .exclude(session__approval=OvertimeSession.APPROVAL_REJECTED)
        .values_list('user_id', 'session__work_date', 'session__source_type', 'session__source_id',
                     'session__project_task_id')
    )
    pending_refs = []
    for uid, day, stype, sid, ptask in members:
        if stype == 'project':
            if not ptask:
                continue
            pending_refs.append((uid, day, 'project_task', ptask, ''))
        else:
            pending_refs.append((uid, day, stype, sid, ''))
    rec_refs = [(uid, day, OT_RECORD_KINDS.get((stype or '').upper()), sid, bname) for uid, day, stype, sid, bname in records]
    every = rec_refs + pending_refs
    if not every:
        return {}, {}
    _u, to_canon, _l = StaffAssignmentStatsService._canonical_user_map(sorted({r[0] for r in every}))
    sites = _ot_sites({(k, sid) for _uid, _d, k, sid, _n in every if k})
    by_name = {}
    for bid, name in Building.objects.filter(building_type__in=('building', 'site')).values_list('id', 'name'):
        by_name.setdefault(fold(name), []).append(bid)

    def stop_of(kind, sid, fallback):
        bid, name = sites.get((kind, sid), (None, ''))
        name = name or (fallback or '').strip()
        if not bid and name:
            match = by_name.get(fold(name)) or []
            bid = match[0] if len(match) == 1 else None
        if not bid and not name:
            return None
        return {'site_id': bid, 'key': f'b{bid}' if bid else f'n:{fold(name)}', 'name': name,
                'source': kind, 'title': name}

    stops = defaultdict(list)
    for uid, day, kind, sid, bname in rec_refs:
        st = stop_of(kind, sid, bname)
        if st is None:
            continue
        key = (to_canon.get(uid, uid), day.isoformat())
        if all(x['key'] != st['key'] for x in stops[key]):
            stops[key].append(st)
    pending = defaultdict(list)
    for uid, day, kind, sid, _n in pending_refs:
        st = stop_of(kind, sid, '')
        name = st['name'] if st else 'Tăng ca'
        key = (to_canon.get(uid, uid), day.isoformat())
        if name not in pending[key]:
            pending[key].append(name)
    return dict(stops), dict(pending)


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
    from app.models import OvertimeSession, OvertimeSessionMember
    from app.services import overtime_sessions as ot
    from app.services.overtime_board import travel_equivalent

    out = defaultdict(lambda: {'hours': 0.0, 'equiv': 0.0, 'back': False})
    members = OvertimeSessionMember.objects.filter(
        session__work_date__gte=date_from, session__work_date__lte=date_to,
        session__ot_source__in=ot.TRAVEL_SOURCES, session__status__in=ot.CLOSED_STATUSES,
        review_status__in=ot.APPROVED,
    ).select_related('session')
    for m in members:
        if not m.ot_minutes:
            if m.session.ot_source == OvertimeSession.SOURCE_TRAVEL_BACK:  # chặng về nằm trọn giờ HC: vẫn là đã về
                out[(to_canon.get(m.user_id, m.user_id), m.session.work_date.isoformat())]['back'] = True
            continue
        equiv, _rate = travel_equivalent(m.ot_minutes, m.session.work_date)
        cell = out[(to_canon.get(m.user_id, m.user_id), m.session.work_date.isoformat())]
        cell['hours'] = round(cell['hours'] + m.ot_minutes / 60, 2)
        cell['equiv'] = round(cell['equiv'] + equiv / 60, 2)
        cell['back'] = cell['back'] or m.session.ot_source == OvertimeSession.SOURCE_TRAVEL_BACK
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


def _ot_items(day, uid):
    """Giờ OT đã duyệt của một người trong ngày, theo từng việc của lịch: [{site_id, name, hours, start, end}]."""
    out = []
    for job in day['jobs']:
        p = next((x for x in job['people'] if x['user_id'] == uid), None)
        ot = (p or {}).get('ot')
        if not ot or not ot.get('hours'):
            continue
        out.append({'site_id': job['stop_site'], 'name': job.get('site_name') or job.get('title') or '',
                    'hours': float(ot['hours']), 'start': ot.get('start'), 'end': ot.get('end')})
    return out


def _hm(value):
    try:
        h, m = str(value).split(':')[:2]
        return int(h) * 60 + int(m)
    except (TypeError, ValueError):
        return None


def _day_end_minutes(day):
    """Phút hết giờ hành chính của ngày (khung cuối của Cài đặt OT); None = không có khung."""
    from app.services import ot_calc, ot_policy

    try:
        windows = ot_calc.business_windows(day, ot_policy.policy_for(day))
    except Exception:  # noqa: BLE001
        return None
    return windows[-1][1] if windows else None


def _is_night(item, day_end):
    """Tăng ca đêm = bắt đầu từ giờ hết ca chiều trở đi, hoặc kéo qua đêm (giờ xong < giờ bắt đầu)."""
    start, end = _hm(item.get('start')), _hm(item.get('end'))
    if start is None:
        return True  # không rõ giờ: giữ như trước
    if end is not None and end < start:
        return True
    return day_end is None or start >= day_end


def _nights(person, uid, day_by_iso, profiles, rates, holidays):
    """{ngày iso ghi vào phiếu: [đêm tăng ca]} — xem luật «Tăng ca đêm» ở đầu file."""
    from app.models import TravelSiteProfile
    from app.services.ot_policy import day_kind

    out = defaultdict(list)
    for iso, day in day_by_iso.items():
        d = date.fromisoformat(iso)
        if day_kind(d, holidays) != 'weekday':
            continue
        rate = rate_for(d, rates)
        if not rate.night_enabled:
            continue
        day_end = _day_end_minutes(d)
        items = []
        for it in _ot_items(day, uid):
            prof = profiles.get(it['site_id']) if it['site_id'] else None
            if prof is not None and prof.mode == TravelSiteProfile.MODE_PROVINCE:
                continue
            if not _is_night(it, day_end):
                continue
            it['km'] = _km(prof.km_from_company) if prof is not None else None
            items.append(it)
        if not items:
            continue
        hours = round(sum(it['hours'] for it in items), 2)
        overnight = any(it['start'] and it['end'] and it['end'] < it['start'] for it in items)
        target = (d + timedelta(days=1)) if overnight else d
        next_leave = ((person.get('cells') or {}).get((d + timedelta(days=1)).isoformat()) or {}).get('leave_type')
        comp_next = next_leave in COMP_LEAVES
        far = any(it['km'] is not None and it['km'] >= float(rate.night_meal_min_km) for it in items)
        meal = rate.night_meal_amount if comp_next and (far or rate.night_meal_near_enabled) else 0
        out[target.isoformat()].append({
            'ot_date': iso, 'hours': hours, 'overnight': overnight,
            'sites': sorted({it['name'] for it in items}),
            'amount': rate.night_full_amount if hours >= float(rate.night_min_hours) else rate.night_half_amount,
            'meal': meal, 'comp_next': comp_next, 'far': far,
            'min_hours': float(rate.night_min_hours), 'meal_min_km': float(rate.night_meal_min_km),
        })
    return out


def build_sheet(*, date_from: date, date_to: date, team='tech', user_ids=None) -> dict:
    from app.models import TravelDayOverride, TravelSiteProfile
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
    rates = load_rates()
    overrides = {}
    if ready:
        for o in TravelDayOverride.objects.filter(work_date__gte=date_from, work_date__lte=date_to):
            overrides[(o.user_id, o.work_date.isoformat())] = o
    amount_edits = {}
    if amounts_ready():
        from app.models import TravelDayAmount
        for a in TravelDayAmount.objects.filter(work_date__gte=date_from, work_date__lte=date_to):
            amount_edits[(a.user_id, a.work_date.isoformat(), a.item)] = a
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
    ot_stops, ot_pending = _ot_stops(date_from - timedelta(days=1), date_to + timedelta(days=1))

    missing_sites: dict = {}
    today = timezone.localdate()

    def plan(day, uid):
        stops = _person_stops(day, uid, ot_stops.get((uid, day['date'])) or ())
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
        nights = _nights(person, uid, day_by_iso, profiles, rates, holidays)
        totals = {k: 0 for k in ('km', 'fuel', 'site_pc', 'lunch', 'night_pc', 'night_meal', 'province', 'ot_weekday', 'ot_comp', 'ot_rest', 'travel_hours', 'travel_equiv', 'missing_days', 'no_fuel_days', 'ot_pending_days')}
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
                'nights': nights.get(iso, []),
                'ot_weekday': 0.0, 'ot_weekday_raw': 0.0, 'ot_comp': 0.0, 'ot_rest': 0.0, 'travel_hours': 0.0, 'travel_equiv': 0.0,
                'leave_type': cell.get('leave_type'),
                # Phiếu OT đã làm, chưa duyệt xong → chưa tính km (tính khi duyệt — phiếu tính lại mỗi lần xem)
                'ot_pending': list(ot_pending.get((uid, iso)) or []),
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
            if tr and tr['equiv']:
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
                _price_city_day(row, pl, rate, kind, profiles, missing_sites, person, iso)
            elif cur.weekday() == 6 and rate.province_sunday_rest:
                prev_pl = plans.get((cur - timedelta(days=1)).isoformat())
                next_pl = plans.get((cur + timedelta(days=1)).isoformat())
                came_back = (travel.get((uid, (cur - timedelta(days=1)).isoformat())) or {}).get('back')
                if prev_pl and next_pl and prev_pl['province'] and next_pl['province'] and not came_back:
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
            _day_labels(row, kind, cur <= today and team == 'tech')
            row['night_pc'] = sum(n['amount'] for n in row['nights'])
            row['night_meal'] = sum(n['meal'] for n in row['nights'])
            row['amount_edits'] = {}
            for item in AMOUNT_ITEMS:
                edit = amount_edits.get((uid, iso, item))
                if edit is not None:
                    row['amount_edits'][item] = {'amount': edit.amount, 'auto': row[item], 'note': edit.note}
                    row[item] = edit.amount
            totals['night_pc'] += row['night_pc']
            totals['night_meal'] += row['night_meal']
            if row['no_fuel_price']:
                totals['no_fuel_days'] += 1
            if row['missing']:
                totals['missing_days'] += 1
            if row['ot_pending']:
                totals['ot_pending_days'] += 1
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
        totals['amount'] = (totals['fuel'] + totals['site_pc'] + totals['lunch'] + totals['night_pc']
                            + totals['night_meal'] + totals['province'])
        active = any(r['morning'] or r['afternoon'] or r['ot_only'] or r['province'] or r['ot_weekday_raw'] or r['ot_rest']
                     or r['travel_equiv'] or r['ot_pending']
                     for r in rows)
        if not active:
            continue
        out_people.append({
            'user_id': uid, 'full_name': person['full_name'], 'employee_code': person.get('employee_code'),
            'team': person.get('team'), 'days': rows, 'totals': totals,
        })
    out_people.sort(key=lambda p: (p['employee_code'] or '~', p['full_name']))

    summary = {k: sum(p['totals'][k] for p in out_people)
               for k in ('km', 'fuel', 'site_pc', 'lunch', 'night_pc', 'night_meal', 'province', 'amount',
                         'missing_days', 'no_fuel_days', 'ot_pending_days')}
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
        'labels': item_labels(),
        'missing_sites': sorted(missing_sites.values(), key=lambda m: (-len(m['people']), m['name'])),
    }


LEAVE_LABEL = {
    'LEAVE': 'Nghỉ phép', 'MORNING': 'Phép sáng', 'AFTERNOON': 'Phép chiều',
    'COMP': 'Nghỉ bù', 'COMP_MORNING': 'Bù sáng', 'COMP_AFTERNOON': 'Bù chiều',
}
MORNING_LEAVES = frozenset({'LEAVE', 'MORNING', 'COMP', 'COMP_MORNING'})
AFTERNOON_LEAVES = frozenset({'LEAVE', 'AFTERNOON', 'COMP', 'COMP_AFTERNOON'})


def _day_labels(row, kind, office):
    """Nhãn buổi không có việc: nghỉ phép / nghỉ bù · Nghỉ lễ · Ngày nghỉ · Ở công ty (xem đầu file)."""
    worked_off = row['ot_rest'] or row['ot_only'] or row['morning'] or row['afternoon']
    for key, leaves, label_key in (('morning', MORNING_LEAVES, 'am_label'), ('afternoon', AFTERNOON_LEAVES, 'pm_label')):
        label = ''
        if not row[key] and not row['province']:
            if row['leave_type'] in leaves:
                label = LEAVE_LABEL[row['leave_type']]
            elif kind == 'holiday':
                label = '' if worked_off else 'Nghỉ lễ'
            elif kind != 'weekday':
                label = '' if worked_off else 'Ngày nghỉ'
            elif office:
                label = 'Ở công ty'
        row[label_key] = label


def _price_city_day(row, pl, rate, kind, profiles, missing_sites, person, iso):
    from app.models import TravelSiteProfile

    # Km = Σ (km Cty → công trình × 2) cho từng công trình khác nhau trong ngày (người dùng chốt 2026-12-17:
    # không tính chặng A → B; một công trình đi cả sáng lẫn chiều chỉ tính một lượt đi về).
    legs = []
    missing = []
    seen = set()
    for stop in pl['stops']:
        if stop['key'] in seen:
            continue
        seen.add(stop['key'])
        prof = profiles.get(stop['site_id']) if stop['site_id'] else None
        km = prof.km_from_company if prof is not None else None
        if km is None:
            missing.append({'type': 'site', 'name': stop['name'], 'site_id': stop['site_id']})
            entry = missing_sites.setdefault(stop['key'], {
                'key': stop['key'], 'site_id': stop['site_id'], 'name': stop['name'], 'people': [], 'dates': [],
            })
            if person['full_name'] not in entry['people']:
                entry['people'].append(person['full_name'])
            if iso not in entry['dates']:
                entry['dates'].append(iso)
        legs.append({'from': 'Công ty', 'to': stop['name'], 'km': _km(km), 'km_round': None if km is None else _km(km * 2)})
    row['legs'] = legs
    row['missing'] = missing
    if not missing:
        row['km'] = row['km_auto'] = round(sum(leg['km_round'] for leg in legs), 1)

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
        bike = {TravelSiteProfile.MODE_CITY, TravelSiteProfile.MODE_NEAR}
        city_buoi = int(bool(bike & am)) + int(bool(bike & pm))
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
