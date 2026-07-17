import { useCallback, useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { useAuthStore } from '../../../store/authStore'
import { canViewModule } from '../../../utils/permissions'
import { getStoredOperatingYear } from '../../../utils/apiCache'

export function useConstructionOverview() {
  const user = useAuthStore((s) => s.user)
  const canViewProjects = canViewModule(user, 'projects')
  const canViewConstruction = canViewModule(user, 'assignments_construction')

  const currentYear = dayjs().year()
  const [year, setYear] = useState(() => getStoredOperatingYear(true) || currentYear)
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
        tasks.push(
          api
            .get('/projects/kpi-summary/', { params: year ? { year } : {} })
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
        tasks.push(
          api
            .get('/construction-works/kpi-summary/', {
              params: year ? { operating_year: year } : {},
            })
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
  }, [canViewProjects, canViewConstruction, year])

  useEffect(() => {
    fetchOverview()
  }, [fetchOverview])

  return {
    year,
    setYear,
    yearOptions,
    loading,
    projectKpi,
    constructionKpi,
    canViewProjects,
    canViewConstruction,
    refresh: fetchOverview,
  }
}
