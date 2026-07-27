import { useCallback, useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import api, { getResponseData, getResponseObject } from '../../../utils/api'
import { fetchDashboardSummary, peekDashboardSummaryCache } from '../../../utils/apiCache'
import { setVisibleInterval } from '../../../utils/visibilityPoll'
import {
  computeBackoffUntilMs,
  shouldSkipFetchDueToBackoff,
} from '../../../utils/incidentRepairQuery'
import { useAuthStore } from '../../../store/authStore'
import { OPERATING_YEAR_STORAGE_KEY } from '../../Maintenance/hooks'
import {
  fetchDashboardScheduleToday,
  peekScheduleTodaySessionCache,
  rememberScheduleTodaySessionCache,
} from '../utils/fetchDashboardScheduleToday'
import { sortByFieldsDesc } from '../utils/statusLabels'

const emptyModuleKpis = () => ({
  construction: {
    projectInProgress: 0,
    projectPlanning: 0,
    workInProgress: 0,
    workPending: 0,
  },
  maintenance: {
    due: 0,
    overdue: 0,
    inProgress: 0,
    expiredHd: 0,
    inactive: 0,
    buildings: 0,
  },
  hr: {
    leaveMorning: 0,
    leaveAfternoon: 0,
    leave: 0,
    onSite: 0,
  },
})

function getOperatingYear() {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return null
}

/** Top 5 Dashboard: mọi trạng thái — ưu tiên Ghi nhận (open) trước */
function normalizeIncidents(rawList) {
  const incidents = (Array.isArray(rawList) ? rawList : []).filter(Boolean)
  // Ưu tiên "Ghi nhận" (open) trên cùng, sau đó theo thời gian mới nhất
  const byDateDesc = sortByFieldsDesc(['created_at', 'reported_at'])
  return incidents
    .sort((a, b) => {
      const aOpen = a?.status === 'open' ? 1 : 0
      const bOpen = b?.status === 'open' ? 1 : 0
      if (bOpen !== aOpen) return bOpen - aOpen
      return byDateDesc(a, b)
    })
    .slice(0, 5)
}

function normalizeRepairs(rawList) {
  let repairsList = Array.isArray(rawList) ? rawList : []
  repairsList = repairsList.sort((a, b) => {
    const aReceived = a?.status === 'received' ? 1 : 0
    const bReceived = b?.status === 'received' ? 1 : 0
    if (bReceived !== aReceived) return bReceived - aReceived
    return sortByFieldsDesc(['created_at', 'receive_date', 'updated_at'])(a, b)
  })
  return repairsList.slice(0, 5)
}

/** Soft-realtime: poll nhẹ endpoint đã cache (không spam full=1). */
const SCHEDULE_POLL_MS = 45 * 1000
/** Soft-realtime sự cố: cùng nhịp lịch — ưu tiên open rồi top 5 mọi trạng thái. */
const INCIDENTS_POLL_MS = 45 * 1000

export function useDashboardData() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const _hasHydrated = useAuthStore((state) => state._hasHydrated)

  const [moduleKpis, setModuleKpis] = useState(emptyModuleKpis)
  const [kpiLoading, setKpiLoading] = useState({
    construction: true,
    maintenance: true,
    hr: true,
  })
  const [recentIncidents, setRecentIncidents] = useState([])
  const [recentRepairs, setRecentRepairs] = useState([])
  const [incidentsLoading, setIncidentsLoading] = useState(true)
  const [repairsLoading, setRepairsLoading] = useState(true)

  const [scheduleTasks, setScheduleTasks] = useState([])
  const scheduleTasksAllRef = useRef([])
  const [scheduleTasksTotal, setScheduleTasksTotal] = useState(0)
  const [scheduleTasksPagination, setScheduleTasksPagination] = useState({ current: 1, pageSize: 5 })
  const [scheduleTasksLoading, setScheduleTasksLoading] = useState(true)
  const schedulePaginationRef = useRef({ current: 1, pageSize: 5 })
  schedulePaginationRef.current = scheduleTasksPagination

  const dashboardFetchingRef = useRef(false)
  const scheduleTasksFetchingRef = useRef(false)
  const incidentsFetchingRef = useRef(false)
  const dashboardBackoffUntilRef = useRef(0)
  const scheduleTasksBackoffUntilRef = useRef(0)
  const incidentsBackoffUntilRef = useRef(0)
  const dashboardHomeCacheRef = useRef({ key: null, fetchedAt: 0, data: null })
  const dashboardHomeInflightRef = useRef(null)
  const incidentsFastPaintedRef = useRef(false)
  const schedulePaintedRef = useRef(false)

  const applyMaintenancePlans = useCallback((summary) => {
    setModuleKpis((prev) => ({
      ...prev,
      maintenance: {
        ...prev.maintenance,
        due: summary?.due_count ?? 0,
        overdue: summary?.overdue_count ?? 0,
        inProgress: summary?.in_progress_buildings ?? 0,
      },
    }))
  }, [])

  const applyBuildingsKpi = useCallback((kpi) => {
    setModuleKpis((prev) => ({
      ...prev,
      maintenance: {
        ...prev.maintenance,
        expiredHd: kpi?.expired_hd_count ?? 0,
        inactive: kpi?.inactive_buildings ?? 0,
        buildings: kpi?.total_buildings ?? 0,
      },
    }))
  }, [])

  /**
   * Fast path + soft-realtime: top 5 mọi trạng thái, Ghi nhận luôn trước.
   * silent=true: không bật spinner (poll / visibility) — giữ list cũ nếu lỗi.
   */
  const fetchIncidentsFast = useCallback(async ({ silent = false } = {}) => {
    if (incidentsFetchingRef.current) return
    if (shouldSkipFetchDueToBackoff(incidentsBackoffUntilRef.current)) return
    incidentsFetchingRef.current = true
    try {
      const cacheTtl = silent ? 20 : 30
      const common = {
        page: 1,
        ordering: '-created_at',
        cache_ttl: cacheTtl,
      }
      // Song song: lấy Ghi nhận (ưu tiên) + gần đây nhất để đủ top 5 mọi trạng thái
      const [openRes, recentRes] = await Promise.all([
        api.get('/incidents/', {
          params: { ...common, status: 'open', page_size: 5 },
          timeout: 15000,
        }),
        api.get('/incidents/', {
          params: { ...common, page_size: 10 },
          timeout: 15000,
        }),
      ])
      const openList = getResponseData(openRes) || []
      const recentList = getResponseData(recentRes) || []
      const openIds = new Set(openList.map((i) => i?.id).filter((id) => id != null))
      const rest = recentList.filter((i) => i && !openIds.has(i.id))
      setRecentIncidents(normalizeIncidents([...openList, ...rest]))
      incidentsFastPaintedRef.current = true
      setIncidentsLoading(false)
    } catch (err) {
      const backoff = computeBackoffUntilMs(err)
      if (backoff) incidentsBackoffUntilRef.current = backoff
      if (!silent) {
        console.warn('[Dashboard] fast incidents failed:', err?.message || err)
        // giữ spinner — home sẽ fill
      }
    } finally {
      incidentsFetchingRef.current = false
    }
  }, [])

  const applyScheduleData = useCallback((scheduleData) => {
    const list = Array.isArray(scheduleData) ? scheduleData : []
    scheduleTasksAllRef.current = list
    rememberScheduleTodaySessionCache(list)
    schedulePaintedRef.current = true

    const prev = schedulePaginationRef.current || { current: 1, pageSize: 5 }
    const pageSize = prev.pageSize || 5
    const maxPage = Math.max(1, Math.ceil((list.length || 0) / pageSize))
    const current = prev.current > maxPage ? 1 : prev.current
    const start = (current - 1) * pageSize

    setScheduleTasksTotal(list.length)
    setScheduleTasks(list.slice(start, start + pageSize))
    if (current !== prev.current) {
      setScheduleTasksPagination({ ...prev, current })
    }
  }, [])

  const fetchPhase1 = useCallback(async () => {
    if (dashboardFetchingRef.current) return
    if (shouldSkipFetchDueToBackoff(dashboardBackoffUntilRef.current)) return
    dashboardFetchingRef.current = true

    const operatingYear = getOperatingYear()
    const todayStr = dayjs().format('YYYY-MM-DD')

    setKpiLoading({ construction: true, maintenance: true, hr: true })
    setIncidentsLoading(true)
    setRepairsLoading(true)
    incidentsFastPaintedRef.current = false

    try {
      // 1) Ưu tiên sự cố — kick off trước để chiếm slot concurrency
      const incidentsFastPromise = fetchIncidentsFast()

      // 2) Home (repairs + fallback incidents)
      const homeParams = { cache_ttl: 60 }
      if (operatingYear != null) homeParams.operating_year = operatingYear
      const cacheKey = JSON.stringify({ operating_year: operatingYear ?? 'all' })
      const now = Date.now()
      const cachedHome = dashboardHomeCacheRef.current

      let homePromise
      if (cachedHome?.key === cacheKey && now - cachedHome.fetchedAt < 60 * 1000) {
        homePromise = Promise.resolve(cachedHome.data || {})
      } else if (dashboardHomeInflightRef.current?.key === cacheKey) {
        homePromise = dashboardHomeInflightRef.current.promise
      } else {
        homePromise = api
          .get('/dashboard/home/', { params: homeParams, timeout: 45000 })
          .then((res) => {
            const home = res?.data || {}
            dashboardHomeCacheRef.current = { key: cacheKey, fetchedAt: Date.now(), data: home }
            return home
          })
          .catch((err) => {
            const backoff = computeBackoffUntilMs(err)
            if (backoff) dashboardBackoffUntilRef.current = backoff
            return null
          })
        dashboardHomeInflightRef.current = { key: cacheKey, promise: homePromise }
      }

      // 3) KPI nhẹ còn lại (sau khi đã kick incidents + home)
      const projectParams = {}
      const constructionParams = {}
      if (operatingYear != null) {
        projectParams.year = operatingYear
        constructionParams.operating_year = operatingYear
      }

      const constructionPromise = Promise.all([
        api
          .get('/projects/kpi-summary/', { params: projectParams, timeout: 30000 })
          .then((res) => getResponseObject(res))
          .catch(() => null),
        api
          .get('/construction-works/kpi-summary/', { params: constructionParams, timeout: 30000 })
          .then((res) => getResponseObject(res))
          .catch(() => null),
      ])

      const buildingsPromise = api
        .get('/buildings/kpi-summary/', { params: { cache_ttl: 60 }, timeout: 30000 })
        .then((res) => getResponseObject(res))
        .catch(() => null)

      const hrPromise = api
        .get('/hr/overview/', { params: { mode: 'day', date: todayStr }, timeout: 30000 })
        .then((res) => getResponseObject(res))
        .catch(() => null)

      const cachedSummary = peekDashboardSummaryCache({ operating_year: operatingYear })
      if (cachedSummary) {
        applyMaintenancePlans(cachedSummary)
      }

      let buildingsReady = false
      let plansReady = Boolean(cachedSummary)
      const markMaintenanceReady = () => {
        if (buildingsReady && plansReady) {
          setKpiLoading((prev) => ({ ...prev, maintenance: false }))
        }
      }

      const plansPromise = fetchDashboardSummary(api, {
        operating_year: operatingYear,
        timeout: 60000,
      })
        .then((summaryRes) => {
          applyMaintenancePlans(summaryRes?.data || {})
        })
        .catch((summaryErr) => {
          console.warn('[Dashboard] dashboard-summary failed:', summaryErr?.message || summaryErr)
          if (!cachedSummary) {
            setModuleKpis((prev) => ({
              ...prev,
              maintenance: {
                ...prev.maintenance,
                due: 0,
                overdue: 0,
                inProgress: 0,
              },
            }))
          }
        })
        .finally(() => {
          plansReady = true
          markMaintenanceReady()
        })

      const homeDone = homePromise.then((home) => {
        if (home) {
          // Chỉ ghi đè incidents nếu fast path chưa paint (tránh flicker)
          if (!incidentsFastPaintedRef.current) {
            setRecentIncidents(normalizeIncidents(home.recent_incidents))
          }
          setRecentRepairs(normalizeRepairs(home.recent_repairs))
        }
        setIncidentsLoading(false)
        setRepairsLoading(false)
      })

      const constructionDone = constructionPromise.then((pair) => {
        const [projectKpi, constructionKpi] = pair || [null, null]
        setModuleKpis((prev) => ({
          ...prev,
          construction: {
            projectInProgress: projectKpi?.by_status?.in_progress ?? projectKpi?.in_progress ?? 0,
            projectPlanning: projectKpi?.by_status?.planning ?? 0,
            workInProgress: constructionKpi?.by_status?.in_progress ?? constructionKpi?.in_progress ?? 0,
            workPending: constructionKpi?.by_status?.pending ?? constructionKpi?.pending ?? 0,
          },
        }))
        setKpiLoading((prev) => ({ ...prev, construction: false }))
      })

      const buildingsDone = buildingsPromise.then((kpi) => {
        if (kpi) applyBuildingsKpi(kpi)
        buildingsReady = true
        markMaintenanceReady()
      })

      const plansDone = plansPromise

      const hrDone = hrPromise.then((hrData) => {
        setModuleKpis((prev) => ({
          ...prev,
          hr: {
            leaveMorning: hrData?.attendance?.leave_morning ?? 0,
            leaveAfternoon: hrData?.attendance?.leave_afternoon ?? 0,
            leave: hrData?.attendance?.leave ?? 0,
            onSite: hrData?.ky_thuat?.on_site ?? 0,
          },
        }))
        setKpiLoading((prev) => ({ ...prev, hr: false }))
      })

      await Promise.all([
        incidentsFastPromise,
        homeDone,
        constructionDone,
        buildingsDone,
        plansDone,
        hrDone,
      ])
    } catch (error) {
      console.error('Error fetching dashboard phase1:', error)
      setIncidentsLoading(false)
      setRepairsLoading(false)
      setKpiLoading({ construction: false, maintenance: false, hr: false })
    } finally {
      dashboardFetchingRef.current = false
      dashboardHomeInflightRef.current = null
    }
  }, [applyBuildingsKpi, applyMaintenancePlans, fetchIncidentsFast])

  const fetchSchedule = useCallback(async ({ silent = false } = {}) => {
    if (scheduleTasksFetchingRef.current) return
    if (shouldSkipFetchDueToBackoff(scheduleTasksBackoffUntilRef.current)) return
    scheduleTasksFetchingRef.current = true
    if (!silent || !schedulePaintedRef.current) {
      setScheduleTasksLoading(true)
    }
    try {
      const scheduleData = await fetchDashboardScheduleToday({
        backoffUntilRef: scheduleTasksBackoffUntilRef,
      })
      applyScheduleData(scheduleData)
    } catch (error) {
      console.error('Error fetching schedule tasks:', error)
      if (!schedulePaintedRef.current) {
        setScheduleTasks([])
        setScheduleTasksTotal(0)
        scheduleTasksAllRef.current = []
      }
    } finally {
      scheduleTasksFetchingRef.current = false
      setScheduleTasksLoading(false)
    }
  }, [applyScheduleData])

  useEffect(() => {
    const all = Array.isArray(scheduleTasksAllRef.current) ? scheduleTasksAllRef.current : []
    const { current, pageSize } = scheduleTasksPagination
    const start = (current - 1) * pageSize
    setScheduleTasks(all.slice(start, start + pageSize))
  }, [scheduleTasksPagination.current, scheduleTasksPagination.pageSize, scheduleTasksTotal])

  // Phase 1: KPI / sự cố / sửa chữa
  useEffect(() => {
    if (!_hasHydrated || !isAuthenticated) return
    let cancelled = false
    const load = async () => {
      if (!cancelled) await fetchPhase1()
    }
    load()
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, _hasHydrated, fetchPhase1])

  // Soft-realtime sự cố — poll nhẹ khi tab visible (phase1 đã paint lần đầu)
  useEffect(() => {
    if (!_hasHydrated || !isAuthenticated) return

    let cancelled = false

    const runIncidents = (opts) => {
      if (!cancelled) fetchIncidentsFast(opts)
    }

    const incidentsInterval = setVisibleInterval(() => {
      runIncidents({ silent: true })
    }, INCIDENTS_POLL_MS)

    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        runIncidents({ silent: true })
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisible)
    }

    return () => {
      cancelled = true
      incidentsInterval()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible)
      }
    }
  }, [isAuthenticated, _hasHydrated, fetchIncidentsFast])

  // Phase 2: lịch công tác — soft-realtime (1 API nhẹ + poll khi tab visible)
  useEffect(() => {
    if (!_hasHydrated || !isAuthenticated) return

    let cancelled = false

    // Stale-while-revalidate: paint cache session ngay nếu có
    const cached = peekScheduleTodaySessionCache()
    if (cached && !cancelled) {
      applyScheduleData(cached)
      setScheduleTasksLoading(false)
    }

    const runSchedule = (opts) => {
      if (!cancelled) fetchSchedule(opts)
    }
    runSchedule({ silent: Boolean(cached) })

    const scheduleInterval = setVisibleInterval(() => {
      if (!cancelled) fetchSchedule({ silent: true })
    }, SCHEDULE_POLL_MS)

    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        runSchedule({ silent: true })
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisible)
    }

    return () => {
      cancelled = true
      scheduleInterval()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible)
      }
    }
  }, [isAuthenticated, _hasHydrated, fetchSchedule, applyScheduleData])

  return {
    moduleKpis,
    kpiLoading,
    recentIncidents,
    recentRepairs,
    incidentsLoading,
    repairsLoading,
    scheduleTasks,
    scheduleTasksTotal,
    scheduleTasksPagination,
    setScheduleTasksPagination,
    scheduleTasksLoading,
  }
}
