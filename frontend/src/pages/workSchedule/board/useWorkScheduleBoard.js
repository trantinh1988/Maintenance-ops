import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../../../utils/api'
import { fetchOvertimeSessions } from '../overtimeSessions'
import { attachSessions } from './boardModel'

/**
 * Tải Lịch công tác: GET /api/work-schedule/board/ + Phiên OT (chỉ Kỹ thuật).
 * Đổi tham số liên tục (chọn ngày, đổi đội) → hủy request cũ.
 */
export default function useWorkScheduleBoard({ dateRange, team, userId, sources }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const abortRef = useRef(null)

  const from = dateRange?.[0]?.format('YYYY-MM-DD')
  const to = dateRange?.[1]?.format('YYYY-MM-DD')
  const sourcesKey = (sources || []).join(',')

  const load = useCallback(async () => {
    if (!from || !to) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    try {
      const params = { from, to, team }
      if (userId) params.user_id = userId
      if (sourcesKey) params.sources = sourcesKey
      const [{ data: board }, sessions] = await Promise.all([
        api.get('/work-schedule/board/', { params, signal: controller.signal }),
        team === 'tech' ? fetchOvertimeSessions(dateRange, controller.signal) : Promise.resolve([]),
      ])
      if (controller.signal.aborted) return
      setData(attachSessions(board, sessions))
    } catch (err) {
      if (controller.signal.aborted) return
      setError(err?.response?.data?.detail || 'Không tải được Lịch công tác')
      setData(null)
    } finally {
      if (abortRef.current === controller) setLoading(false)
    }
    // dateRange đổi luôn kéo theo from / to
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, team, userId, sourcesKey])

  useEffect(() => {
    load()
    return () => abortRef.current?.abort()
  }, [load])

  return { data, loading, error, reload: load }
}
