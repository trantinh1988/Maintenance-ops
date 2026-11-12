import dayjs from 'dayjs'
import { EXPIRING_SOON_DAYS, WARRANTY_OPTIONS } from './constants'

export function computeStatus(startDate, endDate) {
  if (!startDate || !endDate) return { label: '-', color: 'default', key: 'unknown' }
  const today = dayjs().startOf('day')
  const start = dayjs(startDate).startOf('day')
  const end = dayjs(endDate).startOf('day')

  if (end.isBefore(today)) {
    return { label: 'Hết bảo hành', color: 'error', key: 'expired' }
  }
  if (today.isAfter(start) || today.isSame(start)) {
    if (today.isBefore(end) || today.isSame(end)) {
      return { label: 'Còn bảo hành', color: 'success', key: 'in_warranty' }
    }
  }
  return { label: 'Chưa hiệu lực', color: 'default', key: 'not_started' }
}

export function getDaysLeft(endDate) {
  if (!endDate) return null
  return dayjs(endDate).startOf('day').diff(dayjs().startOf('day'), 'day')
}

export function getDisplayStatus(startDate, endDate) {
  const base = computeStatus(startDate, endDate)
  if (base.key === 'in_warranty') {
    const daysLeft = getDaysLeft(endDate)
    if (daysLeft != null && daysLeft <= EXPIRING_SOON_DAYS) {
      return {
        ...base,
        key: 'expiring_soon',
        label: `Sắp hết (${daysLeft} ngày)`,
        color: 'warning',
        daysLeft,
      }
    }
  }
  return base
}

export function getWarrantyProgress(startDate, endDate) {
  if (!startDate || !endDate) return 0
  const start = dayjs(startDate).startOf('day')
  const end = dayjs(endDate).startOf('day')
  const today = dayjs().startOf('day')
  const total = end.diff(start, 'day')
  if (total <= 0) return 100
  const elapsed = today.diff(start, 'day')
  return Math.min(100, Math.max(0, Math.round((elapsed / total) * 100)))
}

export function getWarrantyProgressColor(statusKey) {
  if (statusKey === 'expired') return '#ff4d4f'
  if (statusKey === 'expiring_soon') return '#fa8c16'
  if (statusKey === 'in_warranty') return 'var(--c-tx-52c41a)'
  return 'var(--c-bg-d9d9d9)'
}

export function getWarrantyLabel(months) {
  const option = WARRANTY_OPTIONS.find((o) => o.value === months)
  return option ? option.label : months ? `${months} Tháng` : '-'
}

/** end_date = start_date + warranty_months (cùng logic convert backend). */
export function computeWarrantyEndDate(startDate, warrantyMonths) {
  if (!startDate || warrantyMonths == null || warrantyMonths === '') return null
  const months = Number(warrantyMonths)
  if (!Number.isFinite(months) || months <= 0) return null
  const start = dayjs(startDate)
  if (!start.isValid()) return null
  return start.add(months, 'month')
}

const STATUS_SORT_ORDER = {
  expiring_soon: 0,
  in_warranty: 1,
  not_started: 2,
  unknown: 3,
  expired: 4,
}

export function sortProjectsForDisplay(projects) {
  return [...projects].sort((a, b) => {
    const sa = getDisplayStatus(a.start_date, a.end_date)
    const sb = getDisplayStatus(b.start_date, b.end_date)
    const orderDiff = (STATUS_SORT_ORDER[sa.key] ?? 9) - (STATUS_SORT_ORDER[sb.key] ?? 9)
    if (orderDiff !== 0) return orderDiff
    const aStart = a.start_date ? dayjs(a.start_date).valueOf() : 0
    const bStart = b.start_date ? dayjs(b.start_date).valueOf() : 0
    return bStart - aStart
  })
}

export function computeKpiCounts(projects) {
  const counts = {
    total: projects.length,
    inWarranty: 0,
    expiringSoon: 0,
    expired: 0,
    notStarted: 0,
  }

  projects.forEach((project) => {
    const status = getDisplayStatus(project.start_date, project.end_date)
    if (status.key === 'expired') counts.expired += 1
    else if (status.key === 'expiring_soon') {
      counts.expiringSoon += 1
      counts.inWarranty += 1
    } else if (status.key === 'in_warranty') counts.inWarranty += 1
    else if (status.key === 'not_started') counts.notStarted += 1
  })

  return counts
}

export function filterByKpi(projects, kpiFilter) {
  if (!kpiFilter || kpiFilter === 'all') return projects
  return projects.filter((project) => {
    const status = getDisplayStatus(project.start_date, project.end_date)
    if (kpiFilter === 'in_warranty') {
      return status.key === 'in_warranty' || status.key === 'expiring_soon'
    }
    if (kpiFilter === 'expiring_soon') return status.key === 'expiring_soon'
    if (kpiFilter === 'expired') return status.key === 'expired'
    if (kpiFilter === 'not_started') return status.key === 'not_started'
    return true
  })
}

export function getRowClassName(record) {
  const status = getDisplayStatus(record.start_date, record.end_date)
  if (status.key === 'expired') return 'warranty-row-expired'
  if (status.key === 'expiring_soon') return 'warranty-row-expiring'
  return ''
}
