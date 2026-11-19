/**
 * Bảng OT tháng gom theo nhân viên (dữ liệu từ GET /hr/overtime/board/). Logic thuần: nhãn, định dạng, làm phẳng
 * để xuất. Phút đã được backend chia theo loại ngày (ngày thường / ngày nghỉ / lễ) và phần đêm 22:00–06:00.
 */
import dayjs from 'dayjs'

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

/** 450 phút → "7,5"; 0 → "–". */
export const hoursText = (minutes, empty = '–') => {
  if (!minutes) return empty
  const text = (minutes / 60).toFixed(1).replace('.', ',')
  return text.endsWith(',0') ? text.slice(0, -2) : text
}

export const DAY_KIND = {
  weekday: { label: 'Ngày thường', short: 'Thường', tone: 'info' },
  rest_day: { label: 'Ngày nghỉ', short: 'Nghỉ', tone: 'warning' },
  holiday: { label: 'Ngày lễ', short: 'Lễ', tone: 'danger' },
}

/** Nguồn của dòng: phiên OT đã duyệt / tự tính từ Lịch công tác / chỉnh tay / phiên chờ duyệt (chưa cộng). */
export const ORIGIN = {
  session: { label: 'Phiên OT', tone: 'success', hint: 'Giờ vào / ra có ảnh, đã duyệt' },
  schedule: { label: 'Lịch công tác', tone: 'neutral', hint: 'Tự tính từ Lịch công tác (người / việc chưa dùng phiên OT)' },
  manual: { label: 'Chỉnh tay', tone: 'accent', hint: 'Đã chỉnh tay — đồng bộ không ghi đè' },
  pending: { label: 'Chờ duyệt', tone: 'warning', hint: 'Phiếu OT chưa duyệt hoặc chờ nhân viên xác nhận — chưa cộng vào tổng' },
  travel: { label: 'Di chuyển', tone: 'info', hint: 'Phiếu di chuyển đã duyệt — hệ số 1 (quy về hệ số ngày thường để tính lương), chỉ phần ngoài giờ hành chính, không cộng vào Tổng giờ OT, không quy đổi nghỉ bù' },
}

/** Giờ của dòng: dòng di chuyển dùng travel_minutes (cột riêng), dòng OT dùng ot_minutes. */
export const rowMinutes = (row) => (row.is_travel ? row.travel_minutes : row.ot_minutes)

/**
 * Cách tính của dòng di chuyển: "Di chuyển đi 6h × 1 ÷ 1,5 = 4h (×1,5) — …".
 * Quy về hệ số ngày thường (người dùng chốt 2026-11-19): giờ × 1 ÷ hệ số ngày thường của bản Cài đặt OT ngày đi.
 */
export const travelNote = (row) => {
  const rate = String(row.travel_equiv_rate ?? 1.5).replace('.', ',')
  return `${row.travel_label || 'Di chuyển'} ${hoursText(row.travel_minutes, '0')}h × ${row.travel_rate || 1} ÷ ${rate} = `
    + `${hoursText(row.travel_equiv_minutes, '0')}h (×${rate}) — chỉ phần ngoài giờ hành chính, không quy đổi nghỉ bù`
}

export const WORK_TYPE_LABEL = {
  maintenance: 'Bảo trì',
  incident: 'Sự cố',
  construction: 'Hạng mục nhỏ',
  repair: 'Sửa chữa',
  project: 'Dự án',
}

export const dayText = (iso) => {
  const day = dayjs(iso)
  return day.isValid() ? `${WEEKDAY[day.day()]} ${day.format('DD/MM')}` : ''
}

export const periodText = (row) => (row.start && row.end ? `${row.start}–${row.end}` : '–')

export const breakText = (minutes) => {
  const m = Number(minutes) || 0
  if (m <= 0) return '–'
  if (m % 60 === 0) return `${m / 60}h`
  return m > 60 ? `${Math.floor(m / 60)}h${m % 60}p` : `${m}p`
}

/** Lọc theo nhân viên; tính lại tổng của phần đang xem. */
export function viewBoard(board, employeeId) {
  const employees = (board?.employees || []).filter((item) => !employeeId || item.employee_id === employeeId)
  const totals = {
    ot: 0, weekday: 0, rest_day: 0, holiday: 0, night: 0, bonus: 0, count: 0,
    comp_days: 0, comp_used: 0, left_weekday: 0, left_rest_day: 0, left_holiday: 0,
    travel: 0, travel_count: 0, travel_equiv: 0, paid_weekday: 0,
  }
  const pending = { ot: 0, count: 0, confirm: 0, travel: 0 }
  employees.forEach((item) => {
    Object.keys(totals).forEach((key) => { totals[key] += item.totals[key] || 0 })
    pending.ot += item.pending.ot || 0
    pending.count += item.pending.count || 0
    pending.confirm += item.pending.confirm || 0
    pending.travel += item.pending.travel || 0
  })
  return { employees, totals, pending }
}

/** Các dòng chi tiết (kể cả chờ duyệt) kèm tên nhân viên — dùng cho Excel / PDF. */
export function flattenRows(employees) {
  return employees.flatMap((item) => item.rows.map((row) => ({ ...row, employee_name: item.name })))
}

const rateText = (rate) => (rate == null ? 'chưa đặt (dùng hệ số ngày nghỉ)' : String(rate).replace('.', ','))

/**
 * Câu "cách tính" của tháng cho người xem / kế toán (từ pay_rates của backend — bản ngày 1 + bản đổi giữa tháng).
 * Ví dụ: "Hệ số: thường × 1,5 · nghỉ × 2 · lễ × 3 · Nghỉ bù: 1 công = 7,5h hệ số 1 = 7,5 ÷ 1,5 = 5h OT ngày thường".
 */
export function payLegend(payRates) {
  return (payRates || []).map((pay, index) => {
    const head = index ? `Từ ${dayjs(pay.from).format('DD/MM')}: ` : ''
    const rates = `Hệ số: thường × ${rateText(pay.weekday_rate)} · nghỉ × ${rateText(pay.rest_day_rate)} · lễ × ${rateText(pay.holiday_rate)}`
    const convert = pay.convert_enabled
      ? `Nghỉ bù (B / BS / BC trên bảng chấm công): giờ OT ngày thường dùng = giờ hành chính của ca nghỉ ÷ ${rateText(pay.weekday_rate)} (${compShiftText(pay)}), OT trước dùng trước; giờ còn lại giữ hệ số; không nghỉ bù = OT thường`
      : 'Nghỉ bù từ OT: tắt — toàn bộ giờ OT giữ theo hệ số, tính công tác phí'
    const night = pay.night_allowance_percent ? ` · Phụ cấp đêm ${rateText(pay.night_allowance_percent)}% cho giờ trong khung đêm (kế toán tính)` : ''
    const weekday = pay.weekday_rate || 1.5
    const travel = ` · Di chuyển ×1 quy về ×${rateText(weekday)}: giờ ÷ ${rateText(weekday)} (6h → ${hoursText(Math.round(360 / weekday))}h)`
    return `${head}${rates} · ${convert}${night}${travel}`
  })
}

/** Ví dụ từng ca theo giờ hành chính: "BS 3,5h ÷ 1,5 = 2,33h · BC 4h ÷ 1,5 = 2,67h · BC Thứ 7 3h ÷ 1,5 = 2h". */
function compShiftText(pay) {
  const rate = pay.weekday_rate || 1
  const item = (label, minutes) => (minutes
    ? `${label} ${hoursText(minutes)}h ÷ ${rateText(rate)} = ${hoursText(Math.round(minutes / rate))}h` : null)
  const week = pay.comp_shifts?.weekday || {}
  const sat = pay.comp_shifts?.saturday || {}
  return [
    item('B', week.B), item('BS', week.BS), item('BC', week.BC),
    sat.BS && sat.BS !== week.BS ? item('BS Thứ 7', sat.BS) : null,
    sat.BC && sat.BC !== week.BC ? item('BC Thứ 7', sat.BC) : null,
  ].filter(Boolean).join(' · ')
}

/** Phần giờ của một dòng OT đã dùng cho ô nghỉ bù: "BS 03/11 (2,33h)". */
export const compOffText = (list) => (list || [])
  .map((item) => `${item.code} ${dayjs(item.day).format('DD/MM')} (${hoursText(item.minutes)}h)`).join(', ')

/** Các ô nghỉ bù của nhân viên kèm ngày OT nguồn (= ngày liền trước): "BS 03/11 ← OT 02/11". */
export const compCellsText = (cells) => (cells || [])
  .map((cell) => `${cell.code} ${dayjs(cell.day).format('DD/MM')}`
    + (cell.covered
      ? ` ← OT ${[...new Set(cell.sources)].map((d) => dayjs(d).format('DD/MM')).join(', ')}`
      : ` (OT ngày ${cell.source_day ? dayjs(cell.source_day).format('DD/MM') : 'trước'} không đủ giờ)`))
  .join('; ')

/** Công bù: 1 → "1"; 0 → "–". */
export const daysText = (days, empty = '–') => (days ? String(days) : empty)
