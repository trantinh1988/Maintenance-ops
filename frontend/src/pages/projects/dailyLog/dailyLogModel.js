/** Nhật ký công trình — logic thuần cho tab Nhật ký (dữ liệu từ GET /projects/:id/daily-log/). */
import dayjs from 'dayjs'

export const DEFAULT_DAYS = 14
export const MAX_DAYS = 62

const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']

export const defaultRange = (today = dayjs()) => [today.subtract(DEFAULT_DAYS - 1, 'day'), today]

export const dayTitle = (iso) => {
  const d = dayjs(iso)
  return `${WEEKDAYS[d.day()]}, ${d.format('DD/MM/YYYY')}`
}

export const shiftLabel = (s) => ({ N: 'cả ngày', S: 'sáng', C: 'chiều' }[s] || '')

/** Dòng ghi chú của một Công việc: ghi chú đã lưu (bảng nhật ký) + các dòng Telegram cũ. */
export const entryNotes = (entry) => {
  const out = []
  if ((entry.body || '').trim()) {
    out.push({ at: '', text: entry.body.trim(), by: entry.updated_by || '' })
  }
  for (const line of entry.lines || []) out.push(line)
  return out
}

/** Lọc «Chỉ dòng chưa có nhật ký»: giữ ngày còn dòng thiếu, bỏ ghi chú chung. */
export const filterDays = (days, { onlyMissing = false } = {}) => {
  if (!onlyMissing) return days || []
  return (days || [])
    .map((d) => ({ ...d, general: null, entries: d.entries.filter((e) => e.missing) }))
    .filter((d) => d.entries.length)
}

export const progressText = (p) => {
  if (!p || p.after == null) return ''
  return p.before == null ? `${p.after}%` : `${p.before}% → ${p.after}%`
}
