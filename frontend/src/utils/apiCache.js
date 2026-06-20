const OPERATING_YEAR_STORAGE_KEY = 'mo_operating_year'

export const FROM_SCHEDULES_URL = '/maintenance/plans/from_schedules/'
/** Cache client-side 5 phút — dữ liệu bảo trì không cần realtime từng giây */
export const FROM_SCHEDULES_CLIENT_TTL_MS = 5 * 60 * 1000

export const DASHBOARD_SUMMARY_URL = '/maintenance/plans/from_schedules/dashboard-summary/'
/** Cache client-side 5 phút cho dashboard summary (vài KB, tính toán server-side) */
export const DASHBOARD_SUMMARY_CLIENT_TTL_MS = 5 * 60 * 1000

const fromSchedulesStore = new Map()
const fromSchedulesInflight = new Map()

/**
 * Năm vận hành đang chọn (đồng bộ toàn app — cùng key Redis backend).
 */
export function getStoredOperatingYear(fallbackToCurrent = true) {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {
    // ignore
  }
  if (fallbackToCurrent) return new Date().getFullYear()
  return null
}

function normalizeFromSchedulesParams(params = {}) {
  // Ưu tiên tham số truyền vào; nếu không có thì đọc localStorage (không fallback về năm hiện tại).
  // fallbackToCurrent=false đảm bảo khi người dùng chưa chọn năm, API trả toàn bộ dữ liệu mọi năm.
  const operatingYear =
    params.operating_year != null && params.operating_year !== ''
      ? params.operating_year
      : getStoredOperatingYear(false)
  const normalized = {}
  if (operatingYear != null && operatingYear !== '') {
    normalized.operating_year = operatingYear
  }
  return normalized
}

export function fromSchedulesCacheKey(params = {}) {
  const norm = normalizeFromSchedulesParams(params)
  return `${FROM_SCHEDULES_URL}?${JSON.stringify(norm)}`
}

/** Kiểm tra cache client còn hiệu lực (không gọi network). */
export function peekFromSchedulesCache(params = {}) {
  const key = fromSchedulesCacheKey(params)
  const hit = fromSchedulesStore.get(key)
  if (!hit) return null
  if (Date.now() - hit.fetchedAt >= FROM_SCHEDULES_CLIENT_TTL_MS) return null
  return hit.data
}

export function invalidateFromSchedulesCache() {
  fromSchedulesStore.clear()
}

// ─── Dashboard Summary cache ────────────────────────────────────────────────
const dashboardSummaryStore = new Map()
const dashboardSummaryInflight = new Map()

function normalizeDashboardSummaryParams(params = {}) {
  const year =
    params.operating_year != null && params.operating_year !== ''
      ? params.operating_year
      : getStoredOperatingYear()
  return year != null && year !== '' ? { operating_year: year } : {}
}

export function dashboardSummaryCacheKey(params = {}) {
  const norm = normalizeDashboardSummaryParams(params)
  return `${DASHBOARD_SUMMARY_URL}?${JSON.stringify(norm)}`
}

/** Kiểm tra cache client còn hiệu lực — không gọi network. */
export function peekDashboardSummaryCache(params = {}) {
  const key = dashboardSummaryCacheKey(params)
  const hit = dashboardSummaryStore.get(key)
  if (!hit) return null
  if (Date.now() - hit.fetchedAt >= DASHBOARD_SUMMARY_CLIENT_TTL_MS) return null
  return hit.data
}

export function invalidateDashboardSummaryCache() {
  dashboardSummaryStore.clear()
}

/**
 * GET dashboard-summary với SWR (Stale-While-Revalidate) + dedupe inflight.
 * @param {import('axios').AxiosInstance} apiClient
 * @param {{ operating_year?: number, force?: boolean, timeout?: number, cache_ttl?: number }} opts
 */
export async function fetchDashboardSummary(apiClient, opts = {}) {
  const {
    operating_year,
    force = false,
    timeout = 60000,
    cache_ttl = 300,
  } = opts

  const params = normalizeDashboardSummaryParams({ operating_year })
  const cacheKey = dashboardSummaryCacheKey(params)

  if (!force) {
    const cached = peekDashboardSummaryCache(params)
    if (cached != null) {
      return {
        data: cached,
        status: 200,
        statusText: 'OK',
        headers: {},
        config: { url: DASHBOARD_SUMMARY_URL, params },
        __fromClientCache: true,
      }
    }

    const inflight = dashboardSummaryInflight.get(cacheKey)
    if (inflight) return inflight
  }

  const apiParams = { ...params, cache_ttl: force ? 0 : cache_ttl }

  const promise = apiClient
    .get(DASHBOARD_SUMMARY_URL, { timeout, params: apiParams })
    .then((response) => {
      dashboardSummaryStore.set(cacheKey, {
        data: response.data,
        fetchedAt: Date.now(),
      })
      dashboardSummaryInflight.delete(cacheKey)
      return response
    })
    .catch((err) => {
      dashboardSummaryInflight.delete(cacheKey)
      throw err
    })

  if (!force) {
    dashboardSummaryInflight.set(cacheKey, promise)
  }

  return promise
}

/**
 * GET from_schedules với cache client + dedupe request đang bay.
 * @param {import('axios').AxiosInstance} apiClient
 * @param {{ operating_year?: number, force?: boolean, timeout?: number, cache_ttl?: number }} opts
 */
export async function fetchFromSchedules(apiClient, opts = {}) {
  const {
    operating_year,
    force = false,
    timeout = 90000,
    cache_ttl = 120,
  } = opts

  const params = normalizeFromSchedulesParams({ operating_year })
  const cacheKey = fromSchedulesCacheKey(params)

  if (!force) {
    const cached = peekFromSchedulesCache(params)
    if (cached != null) {
      return {
        data: cached,
        status: 200,
        statusText: 'OK',
        headers: {},
        config: { url: FROM_SCHEDULES_URL, params },
        __fromClientCache: true,
      }
    }

    const inflight = fromSchedulesInflight.get(cacheKey)
    if (inflight) return inflight
  }

  const apiParams = {
    ...params,
    cache_ttl: force ? 0 : cache_ttl,
  }

  const promise = apiClient
    .get(FROM_SCHEDULES_URL, { timeout, params: apiParams })
    .then((response) => {
      fromSchedulesStore.set(cacheKey, {
        data: response.data,
        fetchedAt: Date.now(),
      })
      fromSchedulesInflight.delete(cacheKey)
      return response
    })
    .catch((err) => {
      fromSchedulesInflight.delete(cacheKey)
      throw err
    })

  if (!force) {
    fromSchedulesInflight.set(cacheKey, promise)
  }

  return promise
}
