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
  pending: { label: 'Chờ duyệt', tone: 'warning', hint: 'Phiên OT chưa duyệt — chưa cộng vào tổng' },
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
  const totals = { ot: 0, weekday: 0, rest_day: 0, holiday: 0, night: 0, bonus: 0, count: 0 }
  const pending = { ot: 0, count: 0 }
  employees.forEach((item) => {
    Object.keys(totals).forEach((key) => { totals[key] += item.totals[key] || 0 })
    pending.ot += item.pending.ot || 0
    pending.count += item.pending.count || 0
  })
  return { employees, totals, pending }
}

/** Các dòng chi tiết (kể cả chờ duyệt) kèm tên nhân viên — dùng cho Excel / PDF. */
export function flattenRows(employees) {
  return employees.flatMap((item) => item.rows.map((row) => ({ ...row, employee_name: item.name })))
}
