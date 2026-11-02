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

/**
 * Tổng quan Bảo trì & Sửa chữa — một request `GET /incidents-repairs-overview/?year=&month=`.
 * Backend tự bỏ khối không có quyền xem; FE chỉ cần biết có quyền nào để hiện thông báo.
 */
export function useIncidentsRepairsOverview() {
  const user = useAuthStore((s) => s.user)
  const canViewMaintenance =
    canViewModule(user, 'assignments_maintenance')
    || canViewModule(user, 'maintenance_plans')
    || canViewModule(user, 'maintenance_overview')
  const canViewIncidents = canViewModule(user, 'incidents')
  const canViewRepairs = canViewModule(user, 'repairs')
  const canViewRevenue = canViewModule(user, 'repairs_revenue')
  const canViewAny = canViewMaintenance || canViewIncidents || canViewRepairs || canViewRevenue

  const currentYear = dayjs().year()
  const [year, setYear] = useState(() => getStoredOperatingYear(true) || currentYear)
  const [month, setMonth] = useState(dayjs().month() + 1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [data, setData] = useState(null)
  const fetchGen = useRef(0)

  const yearOptions = useMemo(() => {
    const years = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]
    if (year && !years.includes(year)) years.push(year)
    return [...new Set(years)].sort((a, b) => b - a).map((y) => ({ label: String(y), value: y }))
  }, [currentYear, year])

  const fetchOverview = useCallback(async () => {
    if (!canViewAny) {
      setData(null)
      return
    }
    const gen = ++fetchGen.current
    setLoading(true)
    setError(null)
    try {
      const params = { year }
      if (month) params.month = month
      const res = await api.get('/incidents-repairs-overview/', { params, timeout: 60000 })
      if (gen === fetchGen.current) setData(getResponseObject(res))
    } catch (err) {
      if (gen === fetchGen.current) {
        setError(getApiErrorMessage(err, 'Không tải được số liệu tổng quan'))
      }
    } finally {
      if (gen === fetchGen.current) setLoading(false)
    }
  }, [canViewAny, year, month])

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
    canViewMaintenance,
    canViewIncidents,
    canViewRepairs,
    canViewRevenue,
    canViewAny,
    refresh: fetchOverview,
  }
}
