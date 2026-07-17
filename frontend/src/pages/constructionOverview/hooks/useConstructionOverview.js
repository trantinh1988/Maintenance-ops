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

export function useConstructionOverview() {
  const user = useAuthStore((s) => s.user)
  const canViewProjects = canViewModule(user, 'projects')
  const canViewConstruction = canViewModule(user, 'assignments_construction')

  const currentYear = dayjs().year()
  const [year, setYear] = useState(() => getStoredOperatingYear(true) || currentYear)
  const [month, setMonth] = useState(null) // null = tất cả tháng
  const [loading, setLoading] = useState(false)
  const [projectKpi, setProjectKpi] = useState(null)
  const [constructionKpi, setConstructionKpi] = useState(null)

  const yearOptions = useMemo(() => {
    const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]
    if (year && !years.includes(year)) years.push(year)
    return [...new Set(years)].sort((a, b) => b - a).map((y) => ({ label: String(y), value: y }))
  }, [currentYear, year])

  const fetchOverview = useCallback(async () => {
    setLoading(true)
    try {
      const tasks = []
      if (canViewProjects) {
        const projectParams = {}
        if (year) projectParams.year = year
        if (month) projectParams.month = month
        tasks.push(
          api
            .get('/projects/kpi-summary/', { params: projectParams })
            .then((res) => setProjectKpi(getResponseObject(res)))
            .catch((err) => {
              console.error('[ConstructionOverview] projects kpi:', err)
              setProjectKpi(null)
            })
        )
      } else {
        setProjectKpi(null)
      }

      if (canViewConstruction) {
        const constructionParams = {}
        if (year) constructionParams.operating_year = year
        if (month) constructionParams.month = month
        tasks.push(
          api
            .get('/construction-works/kpi-summary/', { params: constructionParams })
            .then((res) => setConstructionKpi(getResponseObject(res)))
            .catch((err) => {
              console.error('[ConstructionOverview] construction kpi:', err)
              setConstructionKpi(null)
            })
        )
      } else {
        setConstructionKpi(null)
      }

      await Promise.all(tasks)
    } finally {
      setLoading(false)
    }
  }, [canViewProjects, canViewConstruction, year, month])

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
    projectKpi,
    constructionKpi,
    canViewProjects,
    canViewConstruction,
    refresh: fetchOverview,
  }
}
