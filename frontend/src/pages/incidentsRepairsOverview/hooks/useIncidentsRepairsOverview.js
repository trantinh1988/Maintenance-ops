import { useCallback, useEffect, useMemo, useState } from 'react'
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

/** Map dashboard-summary (planned/in_progress/done) → KPI panel Bảo trì. */
function mapPlansSummaryToMaintenanceKpi(plansSummary, month) {
  if (!plansSummary) return null

  if (month) {
    const bucket =
      (plansSummary.by_month || []).find((row) => row.month === month) || {
        total: 0,
        planned: 0,
        in_progress: 0,
        done: 0,
      }
    return {
      total: bucket.total ?? 0,
      by_status: {
        planned: bucket.planned ?? 0,
        in_progress: bucket.in_progress ?? 0,
        done: bucket.done ?? 0,
      },
    }
  }

  const byStatus = plansSummary.by_status || {}
  return {
    total: plansSummary.total_batches ?? 0,
    by_status: {
      planned: byStatus.planned ?? 0,
      in_progress: byStatus.in_progress ?? 0,
      done: byStatus.done ?? 0,
    },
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

  const yearOptions = useMemo(() => {
    const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]
    if (year && !years.includes(year)) years.push(year)
    return [...new Set(years)].sort((a, b) => b - a).map((y) => ({ label: String(y), value: y }))
  }, [currentYear, year])

  const maintenanceKpi = useMemo(
    () => mapPlansSummaryToMaintenanceKpi(plansSummary, month),
    [plansSummary, month]
  )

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
      setLoading(false)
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
