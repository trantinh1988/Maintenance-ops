/** 1 ngày công = 8 giờ — khớp logic backend WBS / personnel contribution */
export const WORK_HOURS_PER_DAY = 8

export const hoursToDays = (hours) => {
  const h = parseFloat(hours)
  if (Number.isNaN(h) || h <= 0) return null
  return Math.round((h / WORK_HOURS_PER_DAY) * 10) / 10
}

/** Ngày kế hoạch — luôn hiển thị số (kể cả 0) */
export const formatPlannedDays = (hours) => {
  const h = parseFloat(hours)
  if (Number.isNaN(h) || h <= 0) return '0'
  return String(hoursToDays(h))
}

/** Ngày thực tế — trống khi chưa có */
export const formatActualDays = (hours) => {
  const days = hoursToDays(hours)
  return days == null ? '—' : String(days)
}

export const formatDaysWithUnit = (hours, { actual = false } = {}) => {
  const text = actual ? formatActualDays(hours) : formatPlannedDays(hours)
  if (text === '—') return '—'
  return `${text} ngày`
}
