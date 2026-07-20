import { useCallback, useEffect, useState } from 'react'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { useAuthStore } from '../../../store/authStore'
import { canViewModule } from '../../../utils/permissions'

export function useHrOverview() {
  const user = useAuthStore((s) => s.user)
  const canView =
    canViewModule(user, 'hr_overview')
    || canViewModule(user, 'hr_employees')
    || canViewModule(user, 'hr_attendance')
    || canViewModule(user, 'hr_schedule')

  const [mode, setMode] = useState('day')
  const [date, setDate] = useState(() => dayjs())
  const [month, setMonth] = useState(() => dayjs())
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const fetchOverview = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setError(null)
    try {
      const params =
        mode === 'month'
          ? { mode: 'month', year: month.year(), month: month.month() + 1 }
          : { mode: 'day', date: date.format('YYYY-MM-DD') }
      const res = await api.get('/hr/overview/', { params })
      setData(getResponseObject(res) || null)
    } catch (err) {
      setError(err?.response?.data?.detail || 'Không tải được tổng quan nhân sự')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [canView, mode, date, month])

  useEffect(() => {
    fetchOverview()
  }, [fetchOverview])

  return {
    canView,
    mode,
    setMode,
    date,
    setDate,
    month,
    setMonth,
    loading,
    data,
    error,
    refresh: fetchOverview,
  }
}
