"""Quy đổi giờ OT ra nghỉ bù — THEO CA NGHỈ BÙ THỰC TẾ (người dùng chốt 2026-11-07, sửa lần 4). Hàm thuần.

Luật:
- OT bắt đầu tính từ hết giờ hành chính (ngày thường 17:00, Thứ Bảy 16:00 — theo Cài đặt OT; ot_calc đã cắt sẵn).
- Mỗi giờ OT mang hệ số của loại ngày (Cài đặt OT → Hệ số lương): ngày thường weekday_rate, ngày nghỉ rest_day_rate,
  ngày lễ holiday_rate (chưa đặt → tạm dùng hệ số ngày nghỉ, ghi rõ).
- Nghỉ bù CHỈ phát sinh khi nhân viên nghỉ bù trên bảng chấm công (B = cả ngày, BS = ca sáng, BC = ca chiều) và
  đang bật «Cho nghỉ bù từ giờ OT». Giờ nghỉ = số giờ hành chính thật của ca đó vào NGÀY NGHỈ BÙ (Cài đặt OT →
  Quy định tính OT): ca sáng = khung giờ trước nghỉ trưa, ca chiều = khung giờ sau nghỉ trưa, cả ngày = cả hai.
  Giờ OT ngày thường cần dùng = giờ nghỉ ÷ hệ số ngày thường. Ví dụ (giờ HC 08:00–11:30, 13:00–17:00, T7 13:00–16:00,
  hệ số 1,5), OT ngày thường 3,5h:
    BS (sáng T2–T7, 3,5h): 3,5 ÷ 1,5 = 2,33h OT → còn 1,17h hệ số 1,5
    BC (chiều T2–T6, 4h):  4 ÷ 1,5 = 2,67h OT   → còn 0,83h hệ số 1,5
    BC (chiều T7, 3h):     3 ÷ 1,5 = 2h OT      → còn 1,5h hệ số 1,5
  Chỉ lấy giờ OT ngày thường đã duyệt của NGÀY LỊCH LIỀN TRƯỚC ngày nghỉ bù (2026-11-11,
  overtime_board._allocate_comp / comp_source_day); không đủ thì không ghi được ô đó, OT thừa giữ là OT. Không nghỉ bù → toàn bộ là OT thường. Ngày nghỉ / lễ không dùng.
- Bảng OT chỉ xuất số giờ (theo hệ số) — kế toán tính tiền / công tác phí.
- Giờ bù tối thiểu gọi ra (B1 / B3) tính vào loại ngày có nhiều phút nhất của lượt đó.
"""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

KINDS = ('weekday', 'rest_day', 'holiday')
KIND_LABEL = {'weekday': 'Ngày thường', 'rest_day': 'Ngày nghỉ', 'holiday': 'Ngày lễ'}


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


SHIFT_LABEL = {'B': 'cả ngày', 'BS': 'ca sáng', 'BC': 'ca chiều'}


def _clip(windows, lo, hi):
    return [(max(a, lo), min(b, hi)) for a, b in windows if min(b, hi) > max(a, lo)]


def _hhmm(minutes):
    return f'{minutes // 60:02d}:{minutes % 60:02d}'


def shift_windows(windows, lunch_start, lunch_end, code):
    """Khung giờ hành chính của ca nghỉ bù (phút trong ngày): BS = phần trước nghỉ trưa, BC = phần sau, B = cả ngày."""
    if code == 'BS':
        return _clip(windows, 0, lunch_start)
    if code == 'BC':
        return _clip(windows, lunch_end, 24 * 60)
    return list(windows)


def comp_shift(day, code, policy, holidays=()):
    """Ca nghỉ bù của một ngày theo bản Cài đặt OT của ngày đó → {'minutes', 'label'}; None nếu ngày đó không phải
    ngày làm việc (nghỉ tuần / lễ / Thứ 7 không có giờ HC) hoặc ca không có giờ hành chính."""
    from app.services import ot_calc

    if ot_calc.day_type(day, policy, holidays) != ot_calc.NORMAL:
        return None
    parts = shift_windows(ot_calc.business_windows(day, policy), ot_calc.hm(policy.lunch_start),
                          ot_calc.hm(policy.lunch_end), code)
    minutes = sum(b - a for a, b in parts)
    if not minutes:
        return None
    spans = ', '.join(f'{_hhmm(a)}–{_hhmm(b)}' for a, b in parts)
    return {'minutes': minutes, 'label': f'{SHIFT_LABEL[code]} {spans}'}


def comp_need(shift_minutes, weekday_rate):
    """Phút OT ngày thường cần cho một ca nghỉ bù = giờ nghỉ ÷ hệ số ngày thường: 210 ÷ 1,5 = 140 (2,33h)."""
    rate = Decimal(str(weekday_rate)) if weekday_rate and Decimal(str(weekday_rate)) > 0 else Decimal(1)
    return int((Decimal(shift_minutes) / rate).quantize(Decimal(1), rounding=ROUND_HALF_UP)) or 1


def convert(split, bonus_minutes, pay, *, day_kind='weekday', night_minutes=0, comp_minutes=0, comp_parts=None):
    """split = {'weekday', 'rest_day', 'holiday'} phút OT thực làm (chưa gồm bù), bonus_minutes = giờ bù tối thiểu,
    comp_minutes = phút OT ngày thường của lượt này đã dùng cho nghỉ bù (do Bảng OT phân bổ theo ô B / BS / BC),
    comp_parts = từng ô nghỉ bù lượt này góp giờ: {label, shift_label, shift_minutes, need, minutes, cell_days}.

    Trả dict:
      done          phút thực làm (+ bù) theo loại ngày
      rates         hệ số theo loại ngày
      comp_days     số công nghỉ bù lượt này góp (phần giờ góp ÷ giờ cần của ô × công của ô, có thể lẻ)
      comp_used     = comp_minutes (đã kẹp ≤ phút ngày thường)
      left          phút OT còn lại theo loại ngày (vẫn mang hệ số của loại đó)
      convert_enabled, note (câu giải thích cho kế toán)"""
    done = {kind: int(split.get(kind) or 0) for kind in KINDS}
    if bonus_minutes:
        target = max(KINDS, key=lambda k: (done[k], k == day_kind))
        done[target] += int(bonus_minutes)
    rates, holiday_fallback = rates_of(pay)
    enabled = bool(getattr(pay, 'convert_enabled', False))

    comp_used = max(0, min(int(comp_minutes or 0), done['weekday'])) if enabled else 0
    parts_in = [part for part in (comp_parts or []) if part.get('minutes')] if comp_used else []
    comp_days = round(sum(part['minutes'] / part['need'] * part['cell_days'] for part in parts_in), 2)
    left = {**done, 'weekday': done['weekday'] - comp_used}

    parts = []
    for kind in KINDS:
        if not done[kind]:
            continue
        rate = rate_text(rates[kind])
        text = f'{KIND_LABEL[kind]} {hours_text(done[kind])}h × hệ số {rate}'
        if kind == 'weekday' and comp_used:
            # Từng bước cho người đọc phiếu: giờ của ca nghỉ ÷ hệ số = giờ OT dùng
            for part in parts_in:
                head = (f"Nghỉ bù {part['label']} ({part['shift_label']} = {hours_text(part['shift_minutes'])}h): "
                        f"{hours_text(part['shift_minutes'])}h ÷ {rate} = {hours_text(part['need'])}h OT")
                if part['minutes'] < part['need']:
                    head += f", lấy {hours_text(part['minutes'])}h từ lượt này, phần còn lại từ lượt OT khác"
                text += f'. {head}'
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
        'convert_enabled': enabled,
        'note': '; '.join(parts),
    }
