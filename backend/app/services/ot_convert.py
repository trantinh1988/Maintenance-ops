"""Quy đổi giờ OT ra ngày công bù — THEO NGHỈ BÙ THỰC TẾ (người dùng chốt 2026-11-07, sửa lần 3). Hàm thuần.

Luật:
- OT bắt đầu tính từ hết giờ hành chính (ngày thường 17:00, Thứ Bảy 16:00 — theo Cài đặt OT; ot_calc đã cắt sẵn).
- Mỗi giờ OT mang hệ số của loại ngày (Cài đặt OT → Hệ số lương): ngày thường weekday_rate, ngày nghỉ rest_day_rate,
  ngày lễ holiday_rate (chưa đặt → tạm dùng hệ số ngày nghỉ, ghi rõ).
- Công bù CHỈ phát sinh khi nhân viên nghỉ bù trên bảng chấm công (B = 1 công, BS / BC = 0,5 công) và đang bật
  «Quy đổi ra ngày công». Mỗi công bù lấy từ quỹ giờ OT NGÀY THƯỜNG đã duyệt trong tháng:
  1 công = tỉ lệ quy đổi (7,5 giờ hệ số 1) ÷ hệ số ngày thường = 5 giờ OT thực làm; nửa công = 2,5 giờ.
  Lấy theo thứ tự thời gian (OT trước dùng trước) — overtime_board._allocate_comp.
  Ví dụ: 21:00 → 06:00 = 9 giờ hệ số 1,5; hôm sau nghỉ bù B → dùng 5 giờ, còn 4 giờ hệ số 1,5.
  Không nghỉ bù → toàn bộ là OT thường (không tự đổi ra công). Ngày nghỉ / lễ không dùng cho nghỉ bù.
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


def days_text(days):
    """1.0 → '1'; 0.5 → '0,5'."""
    return hours_text(int(round(days * 60)))


def minutes_per_day(threshold, weekday_rate):
    """Số phút OT thực làm (hệ số ngày thường) đổi được 1 công bù: 450 ÷ 1,5 = 300."""
    rate = weekday_rate if weekday_rate and weekday_rate > 0 else Decimal(1)
    return int((Decimal(threshold) / rate).quantize(Decimal(1), rounding=ROUND_HALF_UP)) or 1


def convert(split, bonus_minutes, pay, *, day_kind='weekday', night_minutes=0, comp_minutes=0, comp_parts=None):
    """split = {'weekday', 'rest_day', 'holiday'} phút OT thực làm (chưa gồm bù), bonus_minutes = giờ bù tối thiểu,
    comp_minutes = phút OT ngày thường của lượt này đã dùng cho nghỉ bù (do Bảng OT phân bổ theo ô B / BS / BC).

    Trả dict:
      done          phút thực làm (+ bù) theo loại ngày
      rates         hệ số theo loại ngày
      comp_days     số công nghỉ bù lấy từ lượt này (comp_minutes ÷ per_day, có thể lẻ)
      comp_used     = comp_minutes (đã kẹp ≤ phút ngày thường)
      left          phút OT còn lại theo loại ngày (vẫn mang hệ số của loại đó)
      per_day       phút thực làm ngày thường cho 1 công (tỉ lệ ÷ hệ số)
      convert_enabled, threshold, note (câu giải thích cho kế toán)"""
    done = {kind: int(split.get(kind) or 0) for kind in KINDS}
    if bonus_minutes:
        target = max(KINDS, key=lambda k: (done[k], k == day_kind))
        done[target] += int(bonus_minutes)
    rates, holiday_fallback = rates_of(pay)
    enabled = bool(getattr(pay, 'convert_enabled', False))
    threshold = int(getattr(pay, 'convert_threshold_minutes', 0) or DEFAULT_THRESHOLD)
    per_day = minutes_per_day(threshold, rates['weekday'])

    comp_used = max(0, min(int(comp_minutes or 0), done['weekday'])) if enabled else 0
    comp_days = round(comp_used / per_day, 2) if comp_used else 0
    left = {**done, 'weekday': done['weekday'] - comp_used}

    parts = []
    for kind in KINDS:
        if not done[kind]:
            continue
        rate = rate_text(rates[kind])
        text = f'{KIND_LABEL[kind]} {hours_text(done[kind])}h × hệ số {rate}'
        if kind == 'weekday' and comp_used:
            # Công thức từng bước cho người đọc phiếu: công nghỉ bù × tỉ lệ (giờ hệ số 1) ÷ hệ số = giờ OT dùng
            for part in comp_parts or [{'label': '', 'minutes': comp_used, 'cell_days': comp_days}]:
                label = f" {part['label']}" if part.get('label') else ''
                cell_days = part.get('cell_days') or comp_days
                full = int(round(cell_days * per_day))
                if part['minutes'] >= full:
                    text += (f'. Nghỉ bù{label}: {days_text(cell_days)} công × {hours_text(threshold)}h = '
                             f'{hours_text(int(round(cell_days * threshold)))}h (hệ số 1) ÷ {rate} = '
                             f"{hours_text(part['minutes'])}h OT")
                else:
                    text += (f". Nghỉ bù{label}: cần {hours_text(full)}h OT "
                             f"({days_text(cell_days)} công × {hours_text(threshold)}h ÷ {rate}), lấy {hours_text(part['minutes'])}h "
                             f'từ lượt này, phần còn lại từ lượt OT khác')
            text += (f'. Còn lại: {hours_text(done[kind])}h − {hours_text(comp_used)}h = '
                     f'{hours_text(left[kind])}h × hệ số {rate}') if left[kind] else '. Không còn giờ OT'
        if kind == 'holiday' and holiday_fallback:
            text += ' — chưa đặt hệ số lễ, tạm dùng hệ số ngày nghỉ'
        parts.append(text)
    if bonus_minutes:
        parts.append(f'gồm {hours_text(bonus_minutes)}h bù tối thiểu gọi ra')
    night_pct = getattr(pay, 'night_allowance_percent', None)
    if night_minutes and night_pct:
        parts.append(f'trong đó đêm {hours_text(night_minutes)}h — phụ cấp đêm {rate_text(night_pct)}% (kế toán tính)')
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
