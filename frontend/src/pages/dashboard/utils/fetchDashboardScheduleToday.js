import dayjs from 'dayjs'
import api from '../../../utils/api'
import { computeBackoffUntilMs } from '../../../utils/incidentRepairQuery'
import { fetchScheduleToday } from './fetchScheduleToday'

const WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY = 'work_schedule_employee_overrides_v1'

const normalizeKeyText = (v) => {
  try {
    return String(v || '')
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  } catch (_) {
    return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase()
  }
}

function applyEmployeeOverrides(scheduleData) {
  if (!Array.isArray(scheduleData) || scheduleData.length === 0) return scheduleData
  try {
    const raw = localStorage.getItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY)
    const overrides = raw ? (() => { try { return JSON.parse(raw) } catch (_) { return {} } })() : {}
    if (!overrides || typeof overrides !== 'object' || Object.keys(overrides).length === 0) {
      return scheduleData
    }
    return scheduleData.map((item) => {
      const datePart = item.execution_date || ''
      const buildingName = String(item.building_name || '').trim()
      const buildingKey = item.building_id != null && item.building_id !== ''
        ? `id:${String(item.building_id)}`
        : `name:${normalizeKeyText(buildingName)}`
      const workType = item.work_type || ''
      const reportsStyleKey = `${datePart}|${buildingKey}|${workType}`
      const ov = overrides[reportsStyleKey]
      if (!ov) return item
      const user_names = Array.isArray(ov.user_names) ? ov.user_names : []
      const user_name = user_names.length > 0
        ? user_names.map((u) => u.user_name).filter(Boolean).join(', ')
        : null
      return {
        ...item,
        user_names,
        user_ids: user_names.map((u) => u.user_id),
        user_name,
      }
    })
  } catch (_) {
    return scheduleData
  }
}

/**
 * Soft-realtime path: 1 API nhẹ /dashboard/schedule-today/.
 * Fallback sang fetchScheduleToday nếu endpoint lỗi (deploy lệch phiên bản).
 */
export async function fetchDashboardScheduleToday({ backoffUntilRef } = {}) {
  try {
    const res = await api.get('/dashboard/schedule-today/', {
      params: { cache_ttl: 45 },
      timeout: 20000,
    })
    const payload = res?.data || {}
    const items = Array.isArray(payload.items) ? payload.items : []
    return applyEmployeeOverrides(items)
  } catch (err) {
    const backoff = computeBackoffUntilMs(err)
    if (backoff && backoffUntilRef) backoffUntilRef.current = backoff
    const status = err?.response?.status
    // 404/405: backend chưa có endpoint → fallback pipeline cũ 1 lần
    if (status === 404 || status === 405) {
      console.warn('[Dashboard] schedule-today missing, fallback fetchScheduleToday')
      return fetchScheduleToday({ backoffUntilRef })
    }
    throw err
  }
}

export function peekScheduleTodaySessionCache() {
  try {
    const raw = sessionStorage.getItem('mo:dashboard_schedule_today_v1')
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || !Array.isArray(parsed.items)) return null
    const today = dayjs().format('YYYY-MM-DD')
    if (parsed.date && parsed.date !== today) return null
    const age = Date.now() - (parsed.fetchedAt || 0)
    if (age > 5 * 60 * 1000) return null
    return parsed.items
  } catch (_) {
    return null
  }
}

export function rememberScheduleTodaySessionCache(items) {
  try {
    sessionStorage.setItem(
      'mo:dashboard_schedule_today_v1',
      JSON.stringify({
        fetchedAt: Date.now(),
        date: dayjs().format('YYYY-MM-DD'),
        items: Array.isArray(items) ? items : [],
      }),
    )
  } catch (_) {}
}
