/** Nhật ký công trình — logic thuần cho tab Nhật ký (dữ liệu từ GET /projects/:id/daily-log/). */
import dayjs from 'dayjs'

export const DEFAULT_DAYS = 14
export const MAX_DAYS = 186 // ~6 tháng / lần xem — khớp MAX_DAYS backend (2026-12-06, trước 62)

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

/** Lịch chọn ngày: 'log' = có nhật ký (ghi chú / ảnh / Đã làm / %), 'work' = chỉ có người trên lưới. */
export const calendarMarks = (calendar) => {
  const marks = new Map()
  for (const d of calendar?.work_days || []) marks.set(d, 'work')
  for (const d of calendar?.log_days || []) marks.set(d, 'log')
  return marks
}

/** Khoảng ngày có nhật ký của dự án — dòng mô tả trong dấu «?». */
export const logSpanText = (calendar, today = dayjs()) => {
  if (!calendar?.first) return 'Dự án chưa có ngày nào có nhật ký.'
  const first = dayjs(calendar.first)
  const last = dayjs(calendar.last)
  const n = calendar.log_days?.length || 0
  const lastLabel = last.isSame(today, 'day') ? `${last.format('DD/MM/YYYY')} (hôm nay)` : last.format('DD/MM/YYYY')
  return `Nhật ký bắt đầu ghi từ ${first.format('DD/MM/YYYY')}, gần nhất ${lastLabel} — ${n} ngày có nhật ký, trải trong ${last.diff(first, 'day') + 1} ngày.`
}

/** Mốc chọn nhanh của ô khoảng ngày. «Toàn bộ nhật ký» cắt còn MAX_DAYS ngày gần nhất khi dài hơn. */
export const rangePresets = (calendar, today = dayjs()) => {
  const t = today.startOf('day')
  const out = [
    { label: '7 ngày', value: [t.subtract(6, 'day'), t] },
    { label: '14 ngày', value: [t.subtract(13, 'day'), t] },
    { label: '30 ngày', value: [t.subtract(29, 'day'), t] },
    { label: 'Tháng này', value: [t.startOf('month'), t] },
    { label: 'Tháng trước', value: [t.subtract(1, 'month').startOf('month'), t.subtract(1, 'month').endOf('month').startOf('day')] },
    { label: '3 tháng', value: [t.subtract(3, 'month').add(1, 'day'), t] },
  ]
  if (calendar?.first) {
    const end = dayjs(calendar.last).startOf('day')
    let start = dayjs(calendar.first).startOf('day')
    if (end.diff(start, 'day') + 1 > MAX_DAYS) start = end.subtract(MAX_DAYS - 1, 'day')
    out.push({ label: 'Toàn bộ nhật ký', value: [start, end] })
  }
  return out
}

/** Chặn chọn khoảng dài hơn MAX_DAYS (đang chọn ngày thứ hai). */
export const tooLong = (current, from) => Boolean(from && Math.abs(current.diff(from, 'day')) >= MAX_DAYS)
