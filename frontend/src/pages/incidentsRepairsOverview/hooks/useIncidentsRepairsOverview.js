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

export const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: `Tháng ${i + 1}`,
}))

/** Hoàn thành / Đang BT theo lịch tháng (ngày bắt đầu, mỗi công trình một lần). */
function scheduleMonthCount(plansSummary, month, status) {
  if (!plansSummary) return 0
  if (month) {
    const bucket = (plansSummary.by_month || []).find((row) => row.month === month)
    return bucket?.[status] ?? 0
  }
  if (status === 'in_progress') {
    return plansSummary.in_progress_buildings ?? plansSummary.by_status?.in_progress ?? 0
  }
  return plansSummary.by_status?.[status] ?? 0
}

function emptyOverdueCounts() {
  return { planned: 0, in_progress: 0, total: 0 }
}

function addOverdueCounts(acc, row) {
  const planned = row?.planned ?? 0
  const inProgress = row?.in_progress ?? 0
  acc.planned += planned
  acc.in_progress += inProgress
  acc.total += row?.total ?? (planned + inProgress)
}

/**
 * Chưa làm = công trình quá hạn chưa làm trong tháng.
 * Đang BT / Hoàn thành = công trình có đợt bắt đầu trong tháng (mỗi công trình một lần).
 */
export function splitOverdueKpi(plansSummary, year, month) {
  const current = emptyOverdueCounts()
  const earlier = emptyOverdueCounts()
  for (const row of plansSummary?.overdue_by_month || []) {
    const rowYear = row?.year
    const rowMonth = row?.month
    const isCurrent = Boolean(month) && rowYear === year && rowMonth === month
    const isEarlier = Boolean(month) && (
      rowYear < year || (rowYear === year && rowMonth < month)
    )
    if (!month || isCurrent) addOverdueCounts(current, row)
    else if (isEarlier) addOverdueCounts(earlier, row)
  }
  const done = scheduleMonthCount(plansSummary, month, 'done')
  const inProgress = scheduleMonthCount(plansSummary, month, 'in_progress')
  const overdueTotal = plansSummary?.overdue_count ?? (current.total + earlier.total)
  return {
    maintenanceKpi: {
      total: current.planned + inProgress + done,
      by_status: {
        planned: current.planned,
        in_progress: inProgress,
        done,
      },
    },
    earlierOverdue: month
      ? { ...earlier, overdueTotal, month, year }
      : null,
    overdueTotal,
  }
}

export function useIncidentsRepairsOverview() {
  const user = useAuthStore((s) => s.user)
  // Cùng nguồn số liệu với "Tổng quan bảo trì" (kế hoạch đợt)
  const canViewMaintenance =
    canViewModule(user, 'assignments_maintenance')
    || canViewModule(user, 'maintenance_plans')
    || canViewModule(user, 'maintenance_overview')
  const canViewIncidents = canViewModule(user, 'incidents')
  const canViewRepairs = canViewModule(user, 'repairs')
  const canViewRevenue = canViewModule(user, 'repairs_revenue')
  const canViewOverview = canViewModule(user, 'incidents_repairs_overview')

  const currentYear = dayjs().year()
  const currentMonth = dayjs().month() + 1
  const [year, setYear] = useState(() => getStoredOperatingYear(true) || currentYear)
  const [month, setMonth] = useState(currentMonth)
  const [loading, setLoading] = useState(false)
  const [plansSummary, setPlansSummary] = useState(null)
  const [incidentKpi, setIncidentKpi] = useState(null)
  const [repairKpi, setRepairKpi] = useState(null)
  const [revenueKpi, setRevenueKpi] = useState(null)
  const fetchGen = useRef(0)

  const yearOptions = useMemo(() => {
    const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]
    if (year && !years.includes(year)) years.push(year)
    return [...new Set(years)].sort((a, b) => b - a).map((y) => ({ label: String(y), value: y }))
  }, [currentYear, year])

  const overdueSplit = useMemo(
    () => splitOverdueKpi(plansSummary, year, month),
    [plansSummary, year, month]
  )
  const maintenanceKpi = plansSummary ? overdueSplit.maintenanceKpi : null
  const previousMonthKpi = plansSummary ? overdueSplit.earlierOverdue : null
  const overdueTotal = overdueSplit.overdueTotal

  const fetchOverview = useCallback(async ({ force = false } = {}) => {
    if (
      !canViewOverview
      && !canViewMaintenance
      && !canViewIncidents
      && !canViewRepairs
      && !canViewRevenue
    ) {
      setPlansSummary(null)
      setIncidentKpi(null)
      setRepairKpi(null)
      setRevenueKpi(null)
      return
    }

    const gen = ++fetchGen.current
    setLoading(true)
    try {
      const params = {}
      if (year) params.operating_year = year
      if (month) params.month = month

      const tasks = []
      if (canViewMaintenance) {
        if (force) invalidateDashboardSummaryCache()
        tasks.push(
          fetchDashboardSummary(api, {
            operating_year: year,
            force,
            timeout: 60000,
          })
            .then((res) => setPlansSummary(res?.data || null))
            .catch((err) => {
              console.error('[IncidentsRepairsOverview] maintenance plans kpi:', err)
              setPlansSummary(null)
            })
        )
      } else {
        setPlansSummary(null)
      }

      if (canViewIncidents) {
        tasks.push(
          api
            .get('/incidents/kpi-summary/', { params })
            .then((res) => setIncidentKpi(getResponseObject(res)))
            .catch((err) => {
              console.error('[IncidentsRepairsOverview] incidents kpi:', err)
              setIncidentKpi(null)
            })
        )
      } else {
        setIncidentKpi(null)
      }

      if (canViewRepairs) {
        tasks.push(
          api
            .get('/repairs/kpi-summary/', { params })
            .then((res) => setRepairKpi(getResponseObject(res)))
            .catch((err) => {
              console.error('[IncidentsRepairsOverview] repairs kpi:', err)
              setRepairKpi(null)
            })
        )
      } else {
        setRepairKpi(null)
      }

      if (canViewRevenue) {
        tasks.push(
          api
            .get('/repairs/revenue-summary/', { params })
            .then((res) => setRevenueKpi(getResponseObject(res)))
            .catch((err) => {
              console.error('[IncidentsRepairsOverview] revenue kpi:', err)
              setRevenueKpi(null)
            })
        )
      } else {
        setRevenueKpi(null)
      }

      await Promise.all(tasks)
    } finally {
      if (gen === fetchGen.current) setLoading(false)
    }
  }, [
    canViewOverview,
    canViewMaintenance,
    canViewIncidents,
    canViewRepairs,
    canViewRevenue,
    year,
    month,
  ])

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
    maintenanceKpi,
    previousMonthKpi,
    overdueTotal,
    incidentKpi,
    repairKpi,
    revenueKpi,
    canViewMaintenance,
    canViewIncidents,
    canViewRepairs,
    canViewRevenue,
    canViewOverview,
    refresh: () => fetchOverview({ force: true }),
  }
}
