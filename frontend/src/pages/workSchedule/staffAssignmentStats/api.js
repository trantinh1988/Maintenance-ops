import dayjs from 'dayjs'
import api from '../../../utils/api'
import { STAFF_STATS_DATE_PRESETS } from './constants'

export function resolveStatsDateRange(presetKey, customRange) {
  const today = dayjs().startOf('day')
  switch (presetKey) {
    case 'today':
      return [today, today.endOf('day')]
    case 'this_month':
      return [today.startOf('month'), today.endOf('month')]
    case 'last_month': {
      const last = today.subtract(1, 'month')
      return [last.startOf('month'), last.endOf('month')]
    }
    case 'this_year':
      return [today.startOf('year'), today.endOf('year')]
    case 'last_year': {
      const last = today.subtract(1, 'year')
      return [last.startOf('year'), last.endOf('year')]
    }
    case 'custom':
      if (Array.isArray(customRange) && customRange[0] && customRange[1]) {
        return [customRange[0].startOf('day'), customRange[1].endOf('day')]
      }
      return [today.startOf('month'), today.endOf('month')]
    default:
      return [today.startOf('month'), today.endOf('month')]
  }
}

export function defaultStatsPreset() {
  return STAFF_STATS_DATE_PRESETS.find((p) => p.key === 'this_month')?.key || 'this_month'
}

export async function fetchStaffAssignmentStats(params) {
  const { data } = await api.get('/work-schedule/staff-assignment-stats/', { params })
  return data
}

export async function fetchKpiGroups() {
  const { data } = await api.get('/work-schedule/staff-assignment-stats/groups/')
  return data
}

export async function saveKpiGroups(managerIds) {
  const { data } = await api.put('/work-schedule/staff-assignment-stats/groups/', { manager_ids: managerIds })
  return data
}

export async function fetchStaffAssignmentDetails(params) {
  const { data } = await api.get('/work-schedule/staff-assignment-stats/details/', { params })
  return data
}

export function buildStatsQueryParams({
  dateFrom,
  dateTo,
  userIds,
  role,
  sources,
  userId,
  departmentGroup,
}) {
  const params = {
    date_from: dayjs(dateFrom).format('YYYY-MM-DD'),
    date_to: dayjs(dateTo).format('YYYY-MM-DD'),
  }
  if (role && role !== 'all') params.role = role
  if (Array.isArray(userIds) && userIds.length > 0) {
    params.user_ids = userIds.join(',')
  } else if (userId != null) {
    params.user_id = userId
  }  if (Array.isArray(sources) && sources.length > 0 && sources.length < 5) {
    params.sources = sources.join(',')
  }
  if (departmentGroup) params.department_group = departmentGroup
  return params
}
