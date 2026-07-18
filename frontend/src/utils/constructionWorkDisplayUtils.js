import dayjs from 'dayjs'

export const CONSTRUCTION_STATUS_LABELS = {
  pending: 'Chưa bắt đầu',
  in_progress: 'Đang thực hiện',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
}

export const CONSTRUCTION_STATUS_COLORS = {
  pending: 'default',
  in_progress: 'processing',
  completed: 'success',
  cancelled: 'error',
}

export const CONSTRUCTION_STATUS_BORDER_COLORS = {
  pending: '#d9d9d9',
  in_progress: '#1677ff',
  completed: '#52c41a',
  cancelled: '#ff4d4f',
}

export const CONSTRUCTION_STATUS_STATS = [
  { key: 'pending', label: 'Chưa bắt đầu', color: '#8c8c8c', bg: '#fafafa' },
  { key: 'in_progress', label: 'Đang thực hiện', color: '#1677ff', bg: '#e6f4ff' },
  { key: 'completed', label: 'Hoàn thành', color: '#52c41a', bg: '#f6ffed' },
  { key: 'cancelled', label: 'Đã hủy', color: '#ff4d4f', bg: '#fff2f0' },
]

/** Ưu tiên hiển thị: Đang thực hiện → Chưa bắt đầu → Hoàn thành → Đã hủy */
export const CONSTRUCTION_STATUS_SORT_PRIORITY = {
  in_progress: 0,
  pending: 1,
  completed: 2,
  cancelled: 3,
}

export function compareConstructionWorks(a, b) {
  const statusA = CONSTRUCTION_STATUS_SORT_PRIORITY[a?.status] ?? 99
  const statusB = CONSTRUCTION_STATUS_SORT_PRIORITY[b?.status] ?? 99
  if (statusA !== statusB) return statusA - statusB

  const aStart = a?.start_date ? dayjs(a.start_date).valueOf() : null
  const bStart = b?.start_date ? dayjs(b.start_date).valueOf() : null
  if (aStart != null || bStart != null) {
    if (aStart == null) return 1
    if (bStart == null) return -1
    if (bStart !== aStart) return bStart - aStart
  }

  const aCreated = a?.created_at ? dayjs(a.created_at).valueOf() : null
  const bCreated = b?.created_at ? dayjs(b.created_at).valueOf() : null
  if (aCreated == null && bCreated == null) return 0
  if (aCreated == null) return 1
  if (bCreated == null) return -1
  return bCreated - aCreated
}

export function sortConstructionWorks(items) {
  return [...(items || [])].sort(compareConstructionWorks)
}

export function getConstructionStatusLabel(status) {
  return CONSTRUCTION_STATUS_LABELS[status] || status
}

export function getConstructionStatusColor(status) {
  return CONSTRUCTION_STATUS_COLORS[status] || 'default'
}

export function collectEmployeeNames(record, users = []) {
  const employeeNames = []

  if (record?.assignments && Array.isArray(record.assignments) && record.assignments.length > 0) {
    record.assignments.forEach((a) => {
      const name = a.user_name || a.user?.full_name || a.name
      if (name) employeeNames.push(name)
    })
  }

  if (employeeNames.length === 0 && record?.employee_ids && Array.isArray(record.employee_ids)) {
    record.employee_ids.filter(Boolean).forEach((userId) => {
      const user = users.find((u) => u.id === userId)
      if (user) employeeNames.push(user.full_name || user.username || `User ${userId}`)
    })
  }

  if (employeeNames.length === 0 && record?.employee_name) {
    employeeNames.push(record.employee_name)
  }

  return employeeNames
}

export function getEmployeeNamesText(record, users = []) {
  const names = collectEmployeeNames(record, users)
  return names.length > 0 ? names.join(', ') : '-'
}

export function formatEmployeeCountLabel(count) {
  if (!count || count <= 0) return '-'
  return `${count} nhân viên`
}

export function formatDateRange(startDate, endDate) {
  const fmt = 'DD/MM/YYYY HH:mm'
  const start = startDate && dayjs(startDate).isValid() ? dayjs(startDate).format(fmt) : null
  const end = endDate && dayjs(endDate).isValid() ? dayjs(endDate).format(fmt) : null

  if (start && end) return `${start} → ${end}`
  if (start) return start
  if (end) return end
  return '-'
}

/** Chuẩn hóa danh sách ngày tạm ngưng → Set 'YYYY-MM-DD'. */
export function normalizeExcludedDateSet(excludedDates = []) {
  const set = new Set()
  ;(excludedDates || []).forEach((d) => {
    const parsed = dayjs(d)
    if (parsed.isValid()) set.add(parsed.format('YYYY-MM-DD'))
  })
  return set
}

/**
 * Các ngày thực hiện trong khoảng [start, end], trừ ngày tạm ngưng.
 * Trả về mảng 'YYYY-MM-DD' tăng dần.
 */
export function getConstructionWorkingDays(startDate, endDate, excludedDates = []) {
  if (!startDate || !endDate) return []
  const start = dayjs(startDate).startOf('day')
  const end = dayjs(endDate).startOf('day')
  if (!start.isValid() || !end.isValid() || end.isBefore(start)) return []

  const excluded = normalizeExcludedDateSet(excludedDates)
  const days = []
  let cur = start.clone()
  while (cur.isBefore(end) || cur.isSame(end, 'day')) {
    const key = cur.format('YYYY-MM-DD')
    if (!excluded.has(key)) days.push(key)
    cur = cur.add(1, 'day')
  }
  return days
}

/**
 * Timeline theo ngày thực hiện (bỏ qua ngày tạm ngưng).
 * Ví dụ CV 2 ngày làm: ngày 1 = 50%, ngày 2 = 100%.
 */
export function getConstructionTimelineProgress(startDate, endDate, status, excludedDates = []) {
  if (status === 'completed') return 100
  const working = getConstructionWorkingDays(startDate, endDate, excludedDates)
  if (!working.length) return 0

  const today = dayjs().startOf('day').format('YYYY-MM-DD')
  if (today < working[0]) return 0
  if (today > working[working.length - 1]) return 100

  let completedCount = 0
  for (const d of working) {
    if (d <= today) completedCount += 1
    else break
  }
  return Math.min(100, Math.max(0, Math.round((completedCount / working.length) * 100)))
}

/** Màu timeline theo trạng thái (mỗi trạng thái một màu riêng). */
export function getConstructionTimelineColor(startDate, endDate, status) {
  if (status === 'cancelled') return '#ff4d4f'
  if (status === 'completed') return '#52c41a'
  if (status === 'in_progress') {
    // Quá hạn vẫn giữ tông cảnh báo riêng trong lúc đang thực hiện
    if (endDate && dayjs(endDate).isValid()) {
      const end = dayjs(endDate).startOf('day')
      if (dayjs().startOf('day').isAfter(end)) return '#fa8c16'
    }
    return '#1677ff'
  }
  // pending / chưa bắt đầu
  return '#8c8c8c'
}

export function getConstructionTimelineTooltip(startDate, endDate, status, excludedDates = []) {
  if (status === 'cancelled') return 'Đã hủy'
  if (status === 'completed') return 'Hoàn thành'

  const working = getConstructionWorkingDays(startDate, endDate, excludedDates)
  if (!working.length) return 'Chưa có thời gian'

  const today = dayjs().startOf('day')
  const todayKey = today.format('YYYY-MM-DD')
  const totalDays = working.length
  const percent = getConstructionTimelineProgress(startDate, endDate, status, excludedDates)
  const pauseCount = normalizeExcludedDateSet(excludedDates).size
  const pauseNote = pauseCount > 0 ? ` · tạm ngưng ${pauseCount} ngày` : ''

  if (todayKey < working[0]) {
    const days = dayjs(working[0]).diff(today, 'day')
    return days > 0
      ? `Còn ${days} ngày đến khi bắt đầu${pauseNote}`
      : `Bắt đầu hôm nay${pauseNote}`
  }
  if (todayKey > working[working.length - 1]) {
    const days = today.diff(dayjs(working[working.length - 1]), 'day')
    return days > 0
      ? `Đã quá hạn ${days} ngày${pauseNote}`
      : `Kết thúc hôm nay${pauseNote}`
  }

  let currentDay = 0
  for (const d of working) {
    currentDay += 1
    if (d >= todayKey) break
  }
  return `Ngày làm ${currentDay}/${totalDays} · ${percent}%${pauseNote}`
}

export function countByStatus(items, statusKey = 'status') {
  return (items || []).reduce((acc, item) => {
    const key = item?.[statusKey]
    if (key) acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})
}
