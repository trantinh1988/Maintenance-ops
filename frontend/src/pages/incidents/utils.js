import dayjs from 'dayjs'
import {
  INCIDENT_PRIORITY_LABELS,
  INCIDENT_STATUS_LABELS,
} from '../../constants/incidentRepairLabels'

export const VALID_INCIDENT_STATUSES = Object.keys(INCIDENT_STATUS_LABELS)

export const INCIDENT_STATUS_HEX = {
  open: '#cf1322',
  in_progress: '#0958d9',
  resolved: '#389e0d',
  closed: '#434343',
  transferred: '#d46b08',
}

export const PRIORITY_OPTIONS = Object.entries(INCIDENT_PRIORITY_LABELS).map(([value, label]) => ({
  value,
  label,
}))

export const STATUS_OPTIONS = Object.entries(INCIDENT_STATUS_LABELS).map(([value, label]) => ({
  value,
  label,
}))

export const EMPTY_FILTERS = {
  dateRange: null,
  category: null,
  zone: null,
  building: null,
  priority: null,
  status: null,
}

/** Hydrate list filters from Tổng quan deep-link (?status=&start_date=&end_date=&building_ids=). */
export function parseIncidentFiltersFromSearchParams(searchParams) {
  const next = { ...EMPTY_FILTERS }
  const statusParam = searchParams.get('status')
  if (statusParam && VALID_INCIDENT_STATUSES.includes(statusParam)) {
    next.status = statusParam
  }
  const buildingIdsParam = searchParams.get('building_ids')
  if (buildingIdsParam) {
    const firstId = parseInt(String(buildingIdsParam).split(',')[0], 10)
    if (Number.isFinite(firstId)) next.building = firstId
  }
  const startDateParam = searchParams.get('start_date')
  const endDateParam = searchParams.get('end_date')
  if (startDateParam && endDateParam) {
    const start = dayjs(startDateParam)
    const end = dayjs(endDateParam)
    if (start.isValid() && end.isValid()) next.dateRange = [start, end]
  }
  return next
}

export function parseOperatingYearFromSearchParams(searchParams, fallback) {
  const yearParam = searchParams.get('operating_year')
  if (yearParam) {
    const y = parseInt(yearParam, 10)
    if (Number.isFinite(y)) return y
  }
  return fallback
}

function sameDayRange(a, b) {
  if (!a && !b) return true
  if (!a || !b || a.length !== 2 || b.length !== 2) return false
  return a[0].isSame(b[0], 'day') && a[1].isSame(b[1], 'day')
}

/** Merge URL deep-link into filters; return prev when unchanged to avoid extra fetches. */
export function mergeIncidentFiltersFromSearchParams(prev, searchParams) {
  const parsed = parseIncidentFiltersFromSearchParams(searchParams)
  const hasStatus = searchParams.has('status')
  const hasBuilding = searchParams.has('building_ids')
  const hasDates = searchParams.has('start_date') && searchParams.has('end_date')

  let changed = false
  const next = { ...prev }
  if (hasStatus && next.status !== parsed.status) {
    next.status = parsed.status
    changed = true
  }
  if (hasBuilding && next.building !== parsed.building) {
    next.building = parsed.building
    changed = true
  }
  if (hasDates && !sameDayRange(next.dateRange, parsed.dateRange)) {
    next.dateRange = parsed.dateRange
    changed = true
  }
  return changed ? next : prev
}

export function formatDateTime(value) {
  if (!value) return '-'
  return dayjs(value).format('DD/MM/YYYY HH:mm')
}

export function getApiErrorMessage(error, fallback = 'Có lỗi xảy ra') {
  const data = error?.response?.data
  if (!data) return fallback
  if (typeof data.detail === 'string') return data.detail
  if (typeof data.message === 'string') return data.message
  if (typeof data === 'object') {
    const joined = Object.values(data).flat().filter(Boolean).join(', ')
    if (joined) return joined
  }
  return fallback
}

export function collectZonesFromTree(nodes, acc = []) {
  if (!nodes || !Array.isArray(nodes)) return acc
  nodes.forEach((node) => {
    if (node.building_type === 'zone') acc.push(node)
    if (node.children) collectZonesFromTree(node.children, acc)
  })
  return acc
}

export function buildIncidentPayload(values) {
  return {
    building: values.building_id,
    system_type: values.system_type_id,
    title: values.title,
    error_description: values.error_description || null,
    priority: values.priority || 'medium',
    equipment_ids: values.equipment_ids || [],
  }
}

export function getEquipmentIds(incident) {
  return (incident?.equipment_list || [])
    .map((eq) => eq.equipment ?? eq.equipment_id)
    .filter((id) => id != null)
}

export function labelAssignmentStatus(status) {
  if (status === 'completed') return 'Hoàn thành'
  if (status === 'in_progress') return 'Đang xử lý'
  return 'Đã phân công'
}

export function assignmentTimelineColor(status) {
  if (status === 'completed') return 'green'
  if (status === 'in_progress') return 'blue'
  return 'gray'
}

export function buildYearOptions(operatingYearsList, activeOperatingYear) {
  const currentYear = dayjs().year()
  const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
  const fallback = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
  return [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallback])]
    .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
    .sort((a, b) => b - a)
    .map((y) => ({ label: String(y), value: y }))
}
