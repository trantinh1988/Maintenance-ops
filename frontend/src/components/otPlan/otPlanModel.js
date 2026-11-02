/**
 * Ô Tăng ca trên lưới phân công (đặc tả OT mục 6.2) — logic thuần, dùng chung cho lưới của 5 loại việc.
 * Người dùng không thấy mã "N+T19": ô hiện ca + giờ ("N 19h"), chỉ OT ("20h"), chưa chốt giờ ("?").
 */

export const cellKey = (userId, date) => `${Number(userId)}|${date}`

/** "19:00" → "19h", "19:30" → "19h30". */
export const hourLabel = (hhmm) => {
  if (!hhmm) return '?'
  const [h, m] = String(hhmm).split(':')
  return m && m !== '00' ? `${Number(h)}h${m}` : `${Number(h)}h`
}

/** Kiểu hiển thị ô: day-ot (có ca + OT), only (chỉ OT), unknown (chưa rõ giờ). */
export const cellView = (cell, shift) => {
  if (!cell) return null
  if (!cell.planned_start) return { kind: 'unknown', tag: '?' }
  return { kind: shift ? 'day-ot' : 'only', tag: hourLabel(cell.planned_start) }
}

export const cellTip = (cell) => {
  if (!cell) return ''
  const start = cell.planned_start || 'chưa rõ giờ'
  const head = cell.from_ticket ? `OT (${cell.ticket_source_label})` : 'Tăng ca'
  const parts = [`${head}: ${start}${cell.planned_end ? ` → ${cell.planned_end}` : ''}`]
  if (cell.note) parts.push(cell.note)
  if (cell.ticket_status && cell.ticket_status !== 'planned') parts.push(`Phiếu: ${cell.ticket_status_label}`)
  return parts.join(' · ')
}

export const WEEKDAY_OPTIONS = [
  { value: 0, label: 'T2' },
  { value: 1, label: 'T3' },
  { value: 2, label: 'T4' },
  { value: 3, label: 'T5' },
  { value: 4, label: 'T6' },
  { value: 5, label: 'T7' },
  { value: 6, label: 'CN' },
]

/** Giờ nhanh (Cài đặt OT) → "HH:00". */
export const quickHourValue = (hour) => `${String(hour).padStart(2, '0')}:00`
