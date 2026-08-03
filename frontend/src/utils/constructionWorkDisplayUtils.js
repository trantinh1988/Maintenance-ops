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

/** Ngày đã phân công NV từ daily_staffing.days (YYYY-MM-DD, tăng dần). */
export function getAssignedStaffingDates(dailyStaffing) {
  const days = dailyStaffing?.days
  if (!Array.isArray(days) || !days.length) return []

  const keys = new Set()
  days.forEach((d) => {
    const hasStaff =
      (Array.isArray(d?.user_ids) && d.user_ids.length > 0) ||
      (Array.isArray(d?.assignments) && d.assignments.length > 0) ||
      (Number(d?.headcount) > 0)
    if (!hasStaff) return
    const parsed = dayjs(d.work_date)
    if (parsed.isValid()) keys.add(parsed.format('YYYY-MM-DD'))
  })
  return [...keys].sort()
}

/**
 * Ngày dùng để tính timeline:
 * - Ưu tiên ngày đã phân công NV (daily_staffing)
 * - Đã lập lịch theo ngày nhưng chưa tick → []
 * - Legacy (chưa có lịch theo ngày) → [start, end] trừ tạm ngưng
 */
export function getConstructionTimelineDays(
  startDate,
  endDate,
  excludedDates = [],
  dailyStaffing = null,
) {
  const assigned = getAssignedStaffingDates(dailyStaffing)
  if (assigned.length) return assigned
  if (dailyStaffing?.staffing_summary?.staffing_mode === 'daily') return []
  return getConstructionWorkingDays(startDate, endDate, excludedDates)
}

function countPassedTimelineDays(working, todayKey) {
  if (!working.length) return 0
  if (todayKey < working[0]) return 0
  if (todayKey > working[working.length - 1]) return working.length
  let completedCount = 0
  for (const d of working) {
    if (d <= todayKey) completedCount += 1
    else break
  }
  return completedCount
}

/**
 * Timeline theo ngày được phân công (fallback khoảng start–end khi chưa lập lịch ngày).
 * Ví dụ 2 ngày phân công: ngày 1 = 50%, ngày 2 = 100%.
 */
export function getConstructionTimelineProgress(
  startDate,
  endDate,
  status,
  excludedDates = [],
  dailyStaffing = null,
) {
  if (status === 'completed') return 100
  const working = getConstructionTimelineDays(startDate, endDate, excludedDates, dailyStaffing)
  if (!working.length) return 0

  const today = dayjs().startOf('day').format('YYYY-MM-DD')
  const completedCount = countPassedTimelineDays(working, today)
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

export function getConstructionTimelineTooltip(
  startDate,
  endDate,
  status,
  excludedDates = [],
  dailyStaffing = null,
) {
  if (status === 'cancelled') return 'Đã hủy'
  if (status === 'completed') return 'Hoàn thành'

  const assigned = getAssignedStaffingDates(dailyStaffing)
  const usingAssigned = assigned.length > 0
  const working = getConstructionTimelineDays(startDate, endDate, excludedDates, dailyStaffing)
  if (!working.length) {
    return dailyStaffing?.staffing_summary?.staffing_mode === 'daily'
      ? 'Chưa có ngày phân công'
      : 'Chưa có thời gian'
  }

  const today = dayjs().startOf('day')
  const todayKey = today.format('YYYY-MM-DD')
  const totalDays = working.length
  const percent = getConstructionTimelineProgress(
    startDate,
    endDate,
    status,
    excludedDates,
    dailyStaffing,
  )
  const pauseCount = usingAssigned ? 0 : normalizeExcludedDateSet(excludedDates).size
  const pauseNote = pauseCount > 0 ? ` · tạm ngưng ${pauseCount} ngày` : ''
  const dayLabel = usingAssigned ? 'Ngày phân công' : 'Ngày làm'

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
  return `${dayLabel} ${currentDay}/${totalDays} · ${percent}%${pauseNote}`
}

export function countByStatus(items, statusKey = 'status') {
  return (items || []).reduce((acc, item) => {
    const key = item?.[statusKey]
    if (key) acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})
}

/** project_manager (hoặc role edit nhưng không delete) không được sửa hạng mục đã hoàn thành */
export function canMutateConstructionWork(
  work,
  { canEdit = true, canDelete = true, isProjectManager = false } = {}
) {
  if (!canEdit || !work) return false
  const lockAfterComplete = isProjectManager || (canEdit && !canDelete)
  if (lockAfterComplete && work.status === 'completed') return false
  return true
}

/** Luồng chuyển trạng thái nhanh: Chưa bắt đầu → Đang thực hiện → Hoàn thành */
export const CONSTRUCTION_STATUS_ADVANCE = {
  pending: 'in_progress',
  in_progress: 'completed',
}

export function getNextConstructionStatus(status) {
  return CONSTRUCTION_STATUS_ADVANCE[status] || null
}

/** Cho phép chuyển trạng thái khi còn pending / in_progress (không gắn với đã hoàn thành) */
export function canAdvanceConstructionStatus(work, { canEdit = true } = {}) {
  if (!canEdit || !work) return false
  return Boolean(getNextConstructionStatus(work.status))
}

export function canCompleteConstructionWork(work, opts) {
  return canAdvanceConstructionStatus(work, opts)
}

export function getConstructionStatusAdvanceMeta(status) {
  if (status === 'pending') {
    return {
      nextStatus: 'in_progress',
      title: 'Bắt đầu thực hiện',
      description: 'Chuyển công việc sang trạng thái Đang thực hiện?',
      okText: 'Bắt đầu',
      tooltip: 'Chuyển sang Đang thực hiện',
      successMessage: 'Đã chuyển sang Đang thực hiện',
      color: '#1677ff',
    }
  }
  if (status === 'in_progress') {
    return {
      nextStatus: 'completed',
      title: 'Xác nhận hoàn thành',
      description: 'Đánh dấu công việc thi công này là hoàn thành?',
      okText: 'Hoàn thành',
      tooltip: 'Hoàn thành',
      successMessage: 'Đã xác nhận hoàn thành công việc thi công',
      color: '#52c41a',
    }
  }
  return null
}
