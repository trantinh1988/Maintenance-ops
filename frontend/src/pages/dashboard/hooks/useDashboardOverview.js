import { useCallback, useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import { setVisibleInterval } from '../../../utils/visibilityPoll'
import { computeBackoffUntilMs, shouldSkipFetchDueToBackoff } from '../../../utils/incidentRepairQuery'
import { useAuthStore } from '../../../store/authStore'
import {
  fetchDashboardScheduleToday,
  peekScheduleTodaySessionCache,
  rememberScheduleTodaySessionCache,
} from '../utils/fetchDashboardScheduleToday'
import { peekOverviewCache, rememberOverviewCache } from '../utils/overviewCache'

/**
 * Cập nhật nền mỗi 30 giây khi tab đang mở. Backend làm hết hạn cache ngay khi dữ liệu đổi
 * (signals + lưu lưới phân công), nên mỗi lần gọi đều ra số mới nhất.
 */
const POLL_MS = 30 * 1000
/** Quay lại tab / cửa sổ: tải ngay nếu lần cuối đã cũ hơn chừng này (tránh gọi dồn khi chuyển qua lại) */
const FOCUS_STALE_MS = 5 * 1000

/**
 * Dữ liệu Dashboard: 2 request — `/dashboard/overview/` (mọi khối số liệu, theo quyền) và
 * `/dashboard/schedule-today/` (lịch công tác hôm nay). Có cache phiên thì vẽ ngay rồi tải lại nền.
 */
export function useDashboardOverview() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const hydrated = useAuthStore((s) => s._hasHydrated)
  const userId = useAuthStore((s) => s.user?.id ?? null)

  const [data, setData] = useState(() => peekOverviewCache(userId))
  const [loading, setLoading] = useState(() => !peekOverviewCache(userId))
  const [error, setError] = useState(null)
  const [updatedAt, setUpdatedAt] = useState(null)
  const [refreshing, setRefreshing] = useState(false)

  const [schedule, setSchedule] = useState(() => peekScheduleTodaySessionCache())
  const [scheduleLoading, setScheduleLoading] = useState(() => !peekScheduleTodaySessionCache())

  const overviewBusy = useRef(false)
  const scheduleBusy = useRef(false)
  const backoffUntil = useRef(0)
  const scheduleBackoffUntil = useRef(0)

  const loadOverview = useCallback(async ({ force = false, silent = false } = {}) => {
    if (overviewBusy.current) return
    if (!force && shouldSkipFetchDueToBackoff(backoffUntil.current)) return
    overviewBusy.current = true
    if (!silent) setLoading(true)
    if (force) setRefreshing(true)
    try {
      const res = await api.get('/dashboard/overview/', {
        params: force ? { cache_ttl: 0 } : {},
        timeout: 30000,
      })
      const payload = res?.data || null
      setData(payload)
      setError(null)
      setUpdatedAt(dayjs())
      rememberOverviewCache(userId, payload)
    } catch (err) {
      const backoff = computeBackoffUntilMs(err)
      if (backoff) backoffUntil.current = backoff
      // Giữ số cũ nếu đã có; chỉ báo lỗi khi chưa có gì để hiện
      setError(err)
    } finally {
      overviewBusy.current = false
      setLoading(false)
      setRefreshing(false)
    }
  }, [userId])

  const loadSchedule = useCallback(async ({ silent = false } = {}) => {
    if (scheduleBusy.current) return
    if (shouldSkipFetchDueToBackoff(scheduleBackoffUntil.current)) return
    scheduleBusy.current = true
    if (!silent) setScheduleLoading(true)
    try {
      const items = await fetchDashboardScheduleToday({ backoffUntilRef: scheduleBackoffUntil })
      setSchedule(items)
      rememberScheduleTodaySessionCache(items)
    } catch (err) {
      console.warn('[Dashboard] schedule-today failed:', err?.message || err)
      setSchedule((prev) => prev || [])
    } finally {
      scheduleBusy.current = false
      setScheduleLoading(false)
    }
  }, [])

  const refresh = useCallback(() => {
    loadOverview({ force: true, silent: Boolean(data) })
    loadSchedule({ silent: Boolean(schedule) })
  }, [loadOverview, loadSchedule, data, schedule])

  useEffect(() => {
    if (!hydrated || !isAuthenticated) return undefined
    const hasOverview = Boolean(peekOverviewCache(userId))
    const hasSchedule = Boolean(peekScheduleTodaySessionCache())
    loadOverview({ silent: hasOverview })
    loadSchedule({ silent: hasSchedule })

    let lastTick = Date.now()
    const tick = () => {
      lastTick = Date.now()
      loadOverview({ silent: true })
      loadSchedule({ silent: true })
    }
    const stopPoll = setVisibleInterval(tick, POLL_MS)
    // Quay lại tab hoặc cửa sổ (vd. vừa sửa phiếu ở tab khác) → tải ngay
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastTick >= FOCUS_STALE_MS) tick()
    }
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
    return () => {
      stopPoll()
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', onReturn)
    }
  }, [hydrated, isAuthenticated, userId, loadOverview, loadSchedule])

  return {
    data,
    loading: loading && !data,
    error: data ? null : error,
    updatedAt,
    schedule: schedule || [],
    scheduleLoading: scheduleLoading && !schedule,
    refresh,
    refreshing,
  }
}
