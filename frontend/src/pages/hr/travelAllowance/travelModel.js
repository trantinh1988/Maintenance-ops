// Công tác phí — logic thuần cho trang (backend tính hết: services/travel_allowance.py)
import dayjs from 'dayjs'

export const MODE_OPTIONS = [
  { value: 'city', label: 'Xe máy · TP.HCM', hint: 'Tính km + PC công trình' },
  { value: 'near', label: 'Xe máy · ngoài TP.HCM', hint: 'Tính km + PC công trình' },
  { value: 'province', label: 'Công tác tỉnh', hint: 'Không tính km · phụ cấp theo ngày' },
]
export const MODE_LABEL = Object.fromEntries(MODE_OPTIONS.map((m) => [m.value, m.label]))

const WEEKDAY = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

export const fmtMoney = (v) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')}đ`
export const fmtNum = (v) => (v == null ? '' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 1 }))
// Diễn giải tiền xăng của một ngày (giá theo bản Cài đặt công tác phí của ngày đó)
export function fuelHint(day) {
  if (!day.fuel_price) return ''
  const from = day.rate_from ? ` (bản áp dụng từ ${day.rate_from.split('-').reverse().slice(0, 2).join('/')})` : ''
  return `${fmtNum(day.km)} km ÷ ${fmtNum(day.km_per_liter)} km/lít × ${Number(day.fuel_price).toLocaleString('vi-VN')}đ/lít${from}`
}
export const fmtKm = (v) => (v == null ? '—' : `${fmtNum(v)} km`)
export const fmtHours = (v) => (v ? `${Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} giờ` : '')
export const dayLabel = (iso) => `${WEEKDAY[(dayjs(iso).day() + 6) % 7]} ${dayjs(iso).format('DD/MM')}`

/** Chuỗi công trình «A 12 km × 2 · B 15 km × 2» (mỗi công trình đi về công ty). */
export function routeText(day) {
  if (!day?.legs?.length) return ''
  return day.legs.map((leg) => `${leg.to} ${leg.km == null ? '?' : fmtNum(leg.km)} km × 2`).join(' · ')
}

/** Ghi chú dưới số km: «6 × 2» / «5 × 2 + 7 × 2». */
export function kmNote(day) {
  if (!day?.legs?.length) return ''
  return day.legs.map((l) => `${l.km == null ? '?' : fmtNum(l.km)} × 2`).join(' + ')
}

export function missingText(day) {
  return (day?.missing || []).map((m) => (m.site_id ? `${m.name} (chưa có km từ công ty)` : `${m.name} (chưa có trong bảng km)`))
    .join('; ')
}

/** Dòng của phiếu tuần (bảng xoay: dòng = mục, cột = ngày) — dùng cho bảng và file xuất. */
export const SHEET_ROWS = [
  { key: 'morning', label: 'Sáng' },
  { key: 'afternoon', label: 'Chiều' },
  { key: 'km', label: 'K/cách km', total: (t) => fmtKm(t.km) },
  { key: 'fuel', label: 'Tiền xăng', total: (t) => fmtMoney(t.fuel) },
  { key: 'ot_weekday', label: 'Ngoài giờ NT', total: (t) => fmtHours(t.ot_weekday) },
  { key: 'ot_rest', label: 'Ngoài giờ CN', total: (t) => fmtHours(t.ot_rest) },
  { key: 'travel', label: 'Di chuyển (quy đổi)', total: (t) => fmtHours(t.travel_equiv) },
  { key: 'site_pc', label: 'PC công trình', total: (t) => fmtMoney(t.site_pc) },
  { key: 'lunch', label: 'PC cơm trưa', total: (t) => fmtMoney(t.lunch) },
  { key: 'night_pc', label: 'PC tăng ca đêm', total: (t) => fmtMoney(t.night_pc) },
  { key: 'night_meal', label: 'Cơm tối', total: (t) => fmtMoney(t.night_meal) },
  { key: 'province', label: 'CT tỉnh', total: (t) => fmtMoney(t.province) },
]

export const AMOUNT_ITEMS = ['site_pc', 'lunch', 'night_pc', 'night_meal']

/** Dòng phiếu với tên mục phụ cấp người dùng đã đặt (data.labels của API). */
export function sheetRows(labels) {
  return SHEET_ROWS.map((r) => (labels?.[r.key] ? { ...r, label: labels[r.key] } : r))
}

const LEAVE_LABEL = {
  LEAVE: 'Nghỉ phép', MORNING: 'Phép sáng', AFTERNOON: 'Phép chiều',
  COMP: 'Nghỉ bù', COMP_MORNING: 'Bù sáng', COMP_AFTERNOON: 'Bù chiều',
}

/** Chữ của một ô (dùng cho xuất / in). */
export function cellText(rowKey, day) {
  switch (rowKey) {
    case 'morning':
      return day.morning.join(', ') || day.am_label || ''
    case 'afternoon': {
      const base = day.afternoon.join(', ') || day.pm_label || ''
      const ot = day.ot_only.length ? `Tăng ca: ${day.ot_only.join(', ')}` : ''
      const pending = day.ot_pending?.length ? `Tăng ca chờ duyệt (chưa tính km): ${day.ot_pending.join(', ')}` : ''
      return [base, ot, pending].filter(Boolean).join(' · ')
    }
    case 'km':
      if (day.province) return day.override?.mode === 'province' ? 'Công tác tỉnh (sửa)' : (day.province_rest ? 'CN nghỉ tại tỉnh' : 'Công tác tỉnh')
      if (day.km != null) return `${fmtNum(day.km)}${day.override ? ' (sửa)' : ''}`
      return day.missing.length ? 'Thiếu km' : ''
    case 'fuel': return day.fuel ? fmtNum(day.fuel) : (day.no_fuel_price ? 'Chưa có giá xăng' : '')
    case 'ot_weekday': return day.ot_comp
      ? `${fmtHours(day.ot_weekday)} (nghỉ bù −${fmtHours(day.ot_comp)})`
      : fmtHours(day.ot_weekday)
    case 'ot_rest': return fmtHours(day.ot_rest)
    case 'travel': return day.travel_equiv ? `${fmtHours(day.travel_equiv)} (thực tế ${fmtHours(day.travel_hours)})` : ''
    case 'site_pc': return day.site_pc ? fmtNum(day.site_pc) : ''
    case 'lunch': return day.lunch ? fmtNum(day.lunch) : ''
    case 'night_pc': return day.night_pc ? fmtNum(day.night_pc) : ''
    case 'night_meal': return day.night_meal ? fmtNum(day.night_meal) : ''
    case 'province': return day.province_amount ? fmtNum(day.province_amount) : ''
    default: return ''
  }
}

/** Diễn giải PC tăng ca đêm / cơm tối của một ngày (tooltip). */
export function nightHint(day, key) {
  return (day.nights || []).map((n) => {
    const head = `Tăng ca ${dayjs(n.ot_date).format('DD/MM')}${n.overnight ? ' (qua đêm)' : ''} · ${fmtHours(n.hours)} · ${n.sites.join(', ')}`
    if (key === 'night_pc') return `${head}: ${n.hours >= n.min_hours ? `từ ${fmtNum(n.min_hours)}h` : `dưới ${fmtNum(n.min_hours)}h`} → ${fmtNum(n.amount)}đ`
    if (n.meal) return `${head}: hôm sau nghỉ bù → cơm tối ${fmtNum(n.meal)}đ`
    if (!n.comp_next) return `${head}: hôm sau không nghỉ bù → không có cơm tối`
    return `${head}: công trình dưới ${fmtNum(n.meal_min_km)} km → không có cơm tối`
  }).join('\n')
}

export function leaveLabel(type) {
  return LEAVE_LABEL[type] || ''
}

/** Mốc nhanh của kỳ: tuần (T2 → CN) hoặc tháng. */
export function periodRange(mode, anchor) {
  const d = dayjs(anchor)
  if (mode === 'month') return [d.startOf('month'), d.endOf('month')]
  const monday = d.subtract((d.day() + 6) % 7, 'day').startOf('day')
  return [monday, monday.add(6, 'day')]
}
