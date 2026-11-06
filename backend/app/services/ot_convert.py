"""Quy đổi giờ OT ra ngày công bù (người dùng chốt 2026-11-06, sửa lần 2). Hàm thuần, không đọc DB.

Luật cho một lượt OT (một dòng Bảng OT = một người · một việc · một ngày bắt đầu):
- OT bắt đầu tính từ hết giờ hành chính (ngày thường 17:00, Thứ Bảy 16:00 — theo Cài đặt OT; ot_calc đã cắt sẵn).
- Mỗi giờ OT mang hệ số của loại ngày (Cài đặt OT → Hệ số lương): ngày thường weekday_rate, ngày nghỉ rest_day_rate,
  ngày lễ holiday_rate (chưa đặt → tạm dùng hệ số ngày nghỉ, ghi rõ).
- Bật «Quy đổi ra ngày công» — chỉ phần NGÀY THƯỜNG:
  1 công bù = tỉ lệ quy đổi (mặc định 7,5 giờ hệ số 1) → cần tỉ lệ ÷ hệ số ngày thường giờ OT thực làm
  (7,5 ÷ 1,5 = 5 giờ). Đủ bao nhiêu lần thì bấy nhiêu công; giờ thực làm còn lại vẫn là OT với hệ số ngày thường.
  Ví dụ 21:00 → 06:00 = 9 giờ hệ số 1,5 → dùng 5 giờ = 1 công bù (nghỉ bù 7,5 giờ), còn 4 giờ hệ số 1,5.
  Chưa đủ (vd. 3 giờ) → toàn bộ là OT thường. Ngày nghỉ / lễ không quy đổi.
- Tắt quy đổi: không có công bù, giữ nguyên giờ thực làm theo từng hệ số.
- Bảng OT chỉ xuất số giờ (theo hệ số) — kế toán tính tiền / công tác phí.
- Giờ bù tối thiểu gọi ra (B1 / B3) tính vào loại ngày có nhiều phút nhất của lượt đó.
"""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

KINDS = ('weekday', 'rest_day', 'holiday')
KIND_LABEL = {'weekday': 'Ngày thường', 'rest_day': 'Ngày nghỉ', 'holiday': 'Ngày lễ'}
DEFAULT_THRESHOLD = 450


def hours_text(minutes):
    """450 → '7,5'; 480 → '8'; 25 → '0,42'."""
    value = Decimal(minutes) / 60
    text = f'{value:.2f}'.rstrip('0').rstrip('.')
    return text.replace('.', ',')


def rate_text(rate):
    text = f'{Decimal(str(rate)):.2f}'.rstrip('0').rstrip('.')
    return text.replace('.', ',')


def rates_of(pay):
    """Hệ số theo loại ngày từ một bản OvertimePayRate. holiday None → dùng hệ số ngày nghỉ (ghi rõ ở ghi chú)."""
    holiday = pay.holiday_rate
    return {
        'weekday': Decimal(str(pay.weekday_rate)),
        'rest_day': Decimal(str(pay.rest_day_rate)),
        'holiday': Decimal(str(holiday if holiday is not None else pay.rest_day_rate)),
    }, holiday is None


def minutes_per_day(threshold, weekday_rate):
    """Số phút OT thực làm (hệ số ngày thường) đổi được 1 công bù: 450 ÷ 1,5 = 300."""
    rate = weekday_rate if weekday_rate and weekday_rate > 0 else Decimal(1)
    return int((Decimal(threshold) / rate).quantize(Decimal(1), rounding=ROUND_HALF_UP)) or 1


def convert(split, bonus_minutes, pay, *, day_kind='weekday'):
    """split = {'weekday', 'rest_day', 'holiday'} phút OT thực làm (chưa gồm bù), bonus_minutes = giờ bù tối thiểu.

    Trả dict:
      done          phút thực làm (+ bù) theo loại ngày
      rates         hệ số theo loại ngày
      comp_days     số công bù (mỗi công = threshold phút hệ số 1)
      comp_used     phút thực làm ngày thường đã đổi ra công bù
      left          phút OT còn lại theo loại ngày (vẫn mang hệ số của loại đó)
      per_day       phút thực làm ngày thường cho 1 công (threshold ÷ hệ số)
      convert_enabled, threshold, note (câu giải thích cho kế toán)"""
    done = {kind: int(split.get(kind) or 0) for kind in KINDS}
    if bonus_minutes:
        target = max(KINDS, key=lambda k: (done[k], k == day_kind))
        done[target] += int(bonus_minutes)
    rates, holiday_fallback = rates_of(pay)
    enabled = bool(getattr(pay, 'convert_enabled', False))
    threshold = int(getattr(pay, 'convert_threshold_minutes', 0) or DEFAULT_THRESHOLD)
    per_day = minutes_per_day(threshold, rates['weekday'])

    comp_days = done['weekday'] // per_day if enabled else 0
    comp_used = comp_days * per_day
    left = {**done, 'weekday': done['weekday'] - comp_used}

    parts = []
    for kind in KINDS:
        if not done[kind]:
            continue
        rate = rate_text(rates[kind])
        text = f'{KIND_LABEL[kind]} {hours_text(done[kind])}h hệ số {rate}'
        if kind == 'weekday' and enabled:
            rule = f'{hours_text(threshold)}h ÷ {rate} = {hours_text(per_day)}h'
            if comp_days:
                text += f' → dùng {hours_text(comp_used)}h ({rule}) = {comp_days} công bù'
                text += f'; còn {hours_text(left[kind])}h hệ số {rate}' if left[kind] else '; không còn giờ OT'
            else:
                text += f' (chưa đủ {rule} để đổi 1 công → OT thường)'
        elif kind != 'weekday' and enabled:
            text += ' (không quy đổi công)'
        if kind == 'holiday' and holiday_fallback:
            text += ' — chưa đặt hệ số lễ, tạm dùng hệ số ngày nghỉ'
        parts.append(text)
    if bonus_minutes:
        parts.append(f'gồm {hours_text(bonus_minutes)}h bù tối thiểu gọi ra')
    return {
        'done': done,
        'rates': {kind: float(rates[kind]) for kind in KINDS},
        'comp_days': comp_days,
        'comp_used': comp_used,
        'left': left,
        'per_day': per_day,
        'convert_enabled': enabled,
        'threshold': threshold,
        'note': '; '.join(parts),
    }
