const OPERATING_YEAR_STORAGE_KEY = 'mo_operating_year'

export const FROM_SCHEDULES_URL = '/maintenance/plans/from_schedules/'
/** Cache client-side 3 phút — khớp Redis backend, tránh gọi trùng giữa Dashboard/AppLayout/Maintenance */
export const FROM_SCHEDULES_CLIENT_TTL_MS = 3 * 60 * 1000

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
  const operatingYear =
    params.operating_year != null && params.operating_year !== ''
      ? params.operating_year
      : getStoredOperatingYear()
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
