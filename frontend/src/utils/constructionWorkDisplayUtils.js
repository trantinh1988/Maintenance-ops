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

export function countByStatus(items, statusKey = 'status') {
  return (items || []).reduce((acc, item) => {
    const key = item?.[statusKey]
    if (key) acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})
}
