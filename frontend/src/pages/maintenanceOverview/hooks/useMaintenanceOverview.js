import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../../utils/api'
import { useAuthStore } from '../../../store/authStore'
import { canViewModule } from '../../../utils/permissions'
import { getStoredOperatingYear } from '../../../utils/apiCache'
import { OPERATING_YEAR_STORAGE_KEY } from '../../Maintenance/hooks'

export const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: `Tháng ${i + 1}`,
}))

function persistOperatingYear(year) {
  try {
    if (year != null && year !== '') localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(year))
  } catch {
    // trình duyệt chặn localStorage — bỏ qua
  }
}

/** Một lần gọi GET /maintenance-overview/ cho cả trang (services/maintenance_overview.py). */
export function useMaintenanceOverview() {
  const user = useAuthStore((s) => s.user)
  const canViewBuildings = canViewModule(user, 'buildings')
  const canViewPlans = canViewModule(user, 'maintenance_plans')
  const canViewOverview = canViewModule(user, 'maintenance_overview')
  const canViewReports = canViewModule(user, 'maintenance_reports')

  const currentYear = dayjs().year()
  const [year, setYearState] = useState(() => getStoredOperatingYear(true) || currentYear)
  const [month, setMonth] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [data, setData] = useState(null)
  const seqRef = useRef(0)

  const setYear = useCallback((next) => {
    setYearState(next)
    persistOperatingYear(next)
  }, [])

  const yearOptions = useMemo(() => {
    const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
    if (year && !years.includes(year)) years.push(year)
    return [...new Set(years)].sort((a, b) => b - a).map((y) => ({ label: String(y), value: y }))
  }, [currentYear, year])

  const load = useCallback(
    async ({ force = false } = {}) => {
      if (!canViewOverview && !canViewBuildings && !canViewPlans) return
      const seq = ++seqRef.current
      setLoading(true)
      setError(null)
      try {
        const params = { year }
        if (month) params.month = month
        if (force) params.cache_ttl = 0
        const res = await api.get('/maintenance-overview/', { params, timeout: 60000 })
        if (seq === seqRef.current) setData(res.data || null)
      } catch (err) {
        if (seq === seqRef.current) {
          setError(getApiErrorMessage(err, 'Không tải được số liệu tổng quan bảo trì.'))
        }
      } finally {
        if (seq === seqRef.current) setLoading(false)
      }
    },
    [canViewOverview, canViewBuildings, canViewPlans, year, month]
  )

  useEffect(() => {
    load()
  }, [load])

  return {
    year,
    setYear,
    month,
    setMonth,
    yearOptions,
    monthOptions: MONTH_OPTIONS,
    loading,
    error,
    data,
    canViewBuildings: canViewBuildings || canViewOverview,
    canViewPlans: canViewPlans || canViewOverview,
    canViewReports,
    refresh: () => load({ force: true }),
  }
}
