import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import api, { getApiErrorMessage, getResponseObject } from '../../../utils/api'
import { useAuthStore } from '../../../store/authStore'
import { canViewModule } from '../../../utils/permissions'
import { getStoredOperatingYear } from '../../../utils/apiCache'

export const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: `Tháng ${i + 1}`,
}))

/** Một lần gọi GET /construction-overview/ — xem backend services/construction_overview.py */
export function useConstructionOverview() {
  const user = useAuthStore((s) => s.user)
  const canViewProjects = canViewModule(user, 'projects')
  const canViewConstruction = canViewModule(user, 'assignments_construction')

  const currentYear = dayjs().year()
  const [year, setYear] = useState(() => getStoredOperatingYear(true) || currentYear)
  const [month, setMonth] = useState(null) // null = cả năm
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [data, setData] = useState(null)
  const requestRef = useRef(0)

  const yearOptions = useMemo(() => {
    const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]
    if (year && !years.includes(year)) years.push(year)
    return [...new Set(years)].sort((a, b) => b - a).map((y) => ({ label: String(y), value: y }))
  }, [currentYear, year])

  const fetchOverview = useCallback(async () => {
    if (!canViewProjects && !canViewConstruction) return
    const requestId = ++requestRef.current
    setLoading(true)
    setError(null)
    try {
      const params = { year }
      if (month) params.month = month
      const res = await api.get('/construction-overview/', { params })
      if (requestId === requestRef.current) setData(getResponseObject(res))
    } catch (err) {
      if (requestId === requestRef.current) {
        setError(getApiErrorMessage(err, 'Không tải được số liệu tổng quan'))
      }
    } finally {
      if (requestId === requestRef.current) setLoading(false)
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
    error,
    data,
    canViewProjects,
    canViewConstruction,
    refresh: fetchOverview,
  }
}
