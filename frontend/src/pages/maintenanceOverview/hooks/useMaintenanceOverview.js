import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { useAuthStore } from '../../../store/authStore'
import { canViewModule } from '../../../utils/permissions'
import {
  fetchDashboardSummary,
  getStoredOperatingYear,
  invalidateDashboardSummaryCache,
} from '../../../utils/apiCache'
import { OPERATING_YEAR_STORAGE_KEY } from '../../Maintenance/hooks'

const YEAR_KEY = OPERATING_YEAR_STORAGE_KEY

export const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: `Tháng ${i + 1}`,
}))

function persistOperatingYear(year) {
  try {
    if (year != null && year !== '') {
      localStorage.setItem(YEAR_KEY, String(year))
    }
  } catch (_) {
    // ignore
  }
}

export function useMaintenanceOverview() {
  const user = useAuthStore((s) => s.user)
  const canViewOverview = canViewModule(user, 'maintenance_overview')
  const canViewBuildings = canViewModule(user, 'buildings')
  const canViewPlans = canViewModule(user, 'maintenance_plans')

  const currentYear = dayjs().year()
  const currentMonth = dayjs().month() + 1
  const [year, setYearState] = useState(() => getStoredOperatingYear(true) || currentYear)
  const [month, setMonth] = useState(currentMonth)
  const [loading, setLoading] = useState(false)
  const [buildingsKpi, setBuildingsKpi] = useState(null)
  const [plansSummary, setPlansSummary] = useState(null)
  // Đổi năm liên tục: chỉ nhận kết quả của lần tải mới nhất
  const requestSeqRef = useRef(0)
  const [loadError, setLoadError] = useState(false)

  const setYear = useCallback((next) => {
    setYearState(next)
    persistOperatingYear(next)
  }, [])

  const yearOptions = useMemo(() => {
    const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]
    if (year && !years.includes(year)) years.push(year)
    return [...new Set(years)].sort((a, b) => b - a).map((y) => ({ label: String(y), value: y }))
  }, [currentYear, year])

  const monthBucket = useMemo(() => {
    if (!month || !plansSummary?.by_month) return null
    return plansSummary.by_month.find((row) => row.month === month) || null
  }, [month, plansSummary])

  /** KPI trạng thái CT theo tháng đang chọn; cùng tên CT trong tháng = 1. */
  const planStatusKpi = useMemo(() => {
    if (month) {
      const bucket = monthBucket || { total: 0, planned: 0, in_progress: 0, done: 0 }
      return {
        total_batches: bucket.total ?? 0,
        by_status: {
          planned: bucket.planned ?? 0,
          in_progress: bucket.in_progress ?? 0,
          done: bucket.done ?? 0,
        },
      }
    }
    return {
      total_batches: plansSummary?.total_batches ?? 0,
      by_status: plansSummary?.by_status || { planned: 0, in_progress: 0, done: 0 },
    }
  }, [month, monthBucket, plansSummary])

  const fetchOverview = useCallback(
    async ({ force = false } = {}) => {
      if (!canViewOverview && !canViewBuildings && !canViewPlans) {
        setBuildingsKpi(null)
        setPlansSummary(null)
        return
      }

      const seq = ++requestSeqRef.current
      const isLatest = () => seq === requestSeqRef.current
      setLoading(true)
      setLoadError(false)
      try {
        const tasks = []

        if (canViewBuildings) {
          tasks.push(
            api
              .get('/buildings/kpi-summary/', { params: force ? { cache_ttl: 0 } : undefined })
              .then((res) => {
                if (isLatest()) setBuildingsKpi(getResponseObject(res))
              })
              .catch((err) => {
                console.error('[MaintenanceOverview] buildings kpi:', err)
                if (isLatest()) {
                  setBuildingsKpi(null)
                  setLoadError(true)
                }
              })
          )
        } else {
          setBuildingsKpi(null)
        }

        if (canViewPlans) {
          if (force) invalidateDashboardSummaryCache()
          tasks.push(
            fetchDashboardSummary(api, {
              operating_year: year,
              force,
              timeout: 60000,
            })
              .then((res) => {
                if (isLatest()) setPlansSummary(res?.data || null)
              })
              .catch((err) => {
                console.error('[MaintenanceOverview] dashboard-summary:', err)
                if (isLatest()) {
                  setPlansSummary(null)
                  setLoadError(true)
                }
              })
          )
        } else {
          setPlansSummary(null)
        }

        await Promise.all(tasks)
      } finally {
        if (isLatest()) setLoading(false)
      }
    },
    [canViewOverview, canViewBuildings, canViewPlans, year]
  )

  useEffect(() => {
    fetchOverview()
  }, [fetchOverview])

  return {
    year,
    setYear,
    month,
    setMonth,
    yearOptions,
    monthOptions: MONTH_OPTIONS,
    loading,
    loadError,
    buildingsKpi,
    plansSummary,
    planStatusKpi,
    canViewOverview,
    canViewBuildings,
    canViewPlans,
    refresh: () => fetchOverview({ force: true }),
  }
}
