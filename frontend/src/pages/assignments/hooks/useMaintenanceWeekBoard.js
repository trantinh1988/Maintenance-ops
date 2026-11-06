import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../../../utils/api'
import { WEEK_DAYS } from '../dispatchCalendarModel'

/**
 * Lịch tuần của đội Kỹ thuật, chỉ việc Bảo trì — đọc API Lịch công tác có sẵn
 * (`/work-schedule/board/?from=&to=&team=tech&sources=maintenance`, cần quyền hr_schedule.view).
 * Chỉ đọc; `enabled` = đang ở chế độ Lịch theo kỹ thuật viên.
 */
export function useMaintenanceWeekBoard({ weekStart, enabled }) {
  const [board, setBoard] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const abortRef = useRef(null)
  const from = weekStart.format('YYYY-MM-DD')
  const to = weekStart.add(WEEK_DAYS - 1, 'day').format('YYYY-MM-DD')

  const reload = useCallback(async () => {
    if (!enabled) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const { data } = await api.get('/work-schedule/board/', {
        params: { from, to, team: 'tech', sources: 'maintenance' },
        signal: controller.signal,
        timeout: 30000,
      })
      if (controller.signal.aborted) return
      setBoard(data)
      setError(null)
    } catch (err) {
      if (controller.signal.aborted) return
      setError(err?.response?.data?.detail || 'Không tải được lịch tuần')
    } finally {
      if (abortRef.current === controller) setLoading(false)
    }
  }, [enabled, from, to])

  useEffect(() => {
    reload()
    return () => abortRef.current?.abort()
  }, [reload])

  return { board, loading, error, reload }
}
