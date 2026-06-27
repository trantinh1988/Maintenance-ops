/** Số ngày công từ Workspace (duration_days) — luôn số nguyên */

export const formatPlannedDays = (days) => {
  const d = parseInt(days, 10)
  return Number.isNaN(d) || d < 0 ? '0' : String(d)
}

export const formatActualDays = (days) => {
  const d = parseInt(days, 10)
  if (Number.isNaN(d) || d <= 0) return '—'
  return String(d)
}

export const formatDaysWithUnit = (days, { actual = false } = {}) => {
  const text = actual ? formatActualDays(days) : formatPlannedDays(days)
  if (text === '—') return '—'
  return `${text} ngày`
}

/** Đọc planned_days từ API mới hoặc fallback API cũ (giờ → ngày nguyên) */
export const readPlannedDays = (record) => {
  if (record?.planned_days != null) return parseInt(record.planned_days, 10) || 0
  const hours = parseFloat(record?.planned_effort_hours)
  if (!Number.isNaN(hours) && hours > 0) return Math.max(Math.round(hours / 8), 1)
  return 0
}

export const readActualDays = (record) => {
  if (record?.actual_days != null) return parseInt(record.actual_days, 10) || 0
  const hours = parseFloat(record?.actual_effort_hours)
  if (!Number.isNaN(hours) && hours > 0) return Math.max(Math.round(hours / 8), 1)
  return 0
}

export const readSummaryPlannedDays = (summary) =>
  summary?.total_planned_days ?? readPlannedDays({ planned_effort_hours: summary?.total_planned_effort_hours })

export const readSummaryActualDays = (summary) =>
  summary?.total_actual_days ?? readActualDays({ actual_effort_hours: summary?.total_actual_effort_hours })
