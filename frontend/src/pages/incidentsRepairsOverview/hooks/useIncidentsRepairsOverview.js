import { useCallback, useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { useAuthStore } from '../../../store/authStore'
import { canViewModule } from '../../../utils/permissions'
import { getStoredOperatingYear } from '../../../utils/apiCache'

export const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: `Tháng ${i + 1}`,
}))

export function useIncidentsRepairsOverview() {
  const user = useAuthStore((s) => s.user)
  const canViewIncidents = canViewModule(user, 'incidents')
  const canViewRepairs = canViewModule(user, 'repairs')
  const canViewRevenue = canViewModule(user, 'repairs_revenue')
  const canViewOverview = canViewModule(user, 'incidents_repairs_overview')

  const currentYear = dayjs().year()
  const currentMonth = dayjs().month() + 1
  const [year, setYear] = useState(() => getStoredOperatingYear(true) || currentYear)
  const [month, setMonth] = useState(currentMonth)
  const [loading, setLoading] = useState(false)
  const [incidentKpi, setIncidentKpi] = useState(null)
  const [repairKpi, setRepairKpi] = useState(null)
  const [revenueKpi, setRevenueKpi] = useState(null)

  const yearOptions = useMemo(() => {
    const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]
    if (year && !years.includes(year)) years.push(year)
    return [...new Set(years)].sort((a, b) => b - a).map((y) => ({ label: String(y), value: y }))
  }, [currentYear, year])

  const fetchOverview = useCallback(async () => {
    if (!canViewOverview && !canViewIncidents && !canViewRepairs && !canViewRevenue) {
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
  }, [canViewOverview, canViewIncidents, canViewRepairs, canViewRevenue, year, month])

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
    incidentKpi,
    repairKpi,
    revenueKpi,
    canViewIncidents,
    canViewRepairs,
    canViewRevenue,
    canViewOverview,
    refresh: fetchOverview,
  }
}
