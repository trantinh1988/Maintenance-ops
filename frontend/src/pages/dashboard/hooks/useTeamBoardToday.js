import { useCallback, useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import { setVisibleInterval } from '../../../utils/visibilityPoll'
import {
  getWorkScheduleConfig,
  parseWorkScheduleSettingsFromApi,
  setWorkScheduleConfig,
} from '../../../utils/sundayOvertimeUtils'

/** Lịch công tác nặng hơn số liệu Dashboard → cập nhật nền thưa hơn (2 phút) */
const POLL_MS = 2 * 60 * 1000

/**
 * Lịch công tác hôm nay của một đội (`/work-schedule/board/?from=&to=&team=`), cho timeline trên trang Hôm nay.
 * Cần quyền hr_schedule.view (enabled). Kèm giờ hành chính (`/work-schedule/settings/`) để quy ca ra giờ.
 * `refreshKey` đổi (bấm Làm mới trên trang) → tải lại ngay.
 */
export default function useTeamBoardToday({ team, enabled, refreshKey }) {
  const [boards, setBoards] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [hours, setHours] = useState(() => {
    const c = getWorkScheduleConfig()
    return { start: c.businessHourStart, end: c.businessHourEnd }
  })
  const abortRef = useRef(null)

  useEffect(() => {
    if (!enabled) return
    api.get('/work-schedule/settings/')
      .then((res) => {
        const parsed = parseWorkScheduleSettingsFromApi(res?.data)
        setWorkScheduleConfig(parsed)
        setHours({ start: parsed.businessHourStart, end: parsed.businessHourEnd })
      })
      .catch(() => {})
  }, [enabled])

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!enabled) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    if (!silent) setLoading(true)
    const today = dayjs().format('YYYY-MM-DD')
    try {
      const { data } = await api.get('/work-schedule/board/', {
        params: { from: today, to: today, team },
        signal: controller.signal,
        timeout: 30000,
      })
      if (controller.signal.aborted) return
      setBoards((prev) => ({ ...prev, [team]: data }))
      setError(null)
    } catch (err) {
      if (controller.signal.aborted) return
      setError(err?.response?.data?.detail || 'Không tải được lịch hôm nay')
    } finally {
      if (abortRef.current === controller) setLoading(false)
    }
  }, [enabled, team])

  useEffect(() => {
    if (!enabled) return undefined
    load({ silent: Boolean(boards[team]) })
    const stop = setVisibleInterval(() => load({ silent: true }), POLL_MS)
    return () => {
      stop()
      abortRef.current?.abort()
    }
    // boards chỉ dùng để biết đã có dữ liệu đội này chưa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, team, load, refreshKey])

  const board = boards[team] || null
  return { board, loading: loading && !board, error: board ? null : error, hours }
}
