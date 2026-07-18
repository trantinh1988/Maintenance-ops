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
