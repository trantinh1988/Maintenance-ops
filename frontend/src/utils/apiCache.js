const OPERATING_YEAR_STORAGE_KEY = 'mo_operating_year'

export const FROM_SCHEDULES_URL = '/maintenance/plans/from_schedules/'
/** Cache client-side 10 phút — giảm số lần gọi from_schedules/dashboard-summary trên VPS */
export const FROM_SCHEDULES_CLIENT_TTL_MS = 10 * 60 * 1000

export const DASHBOARD_SUMMARY_URL = '/maintenance/plans/from_schedules/dashboard-summary/'
/** Cache client-side 10 phút cho dashboard summary */
export const DASHBOARD_SUMMARY_CLIENT_TTL_MS = 10 * 60 * 1000

const fromSchedulesStore = new Map()
const fromSchedulesInflight = new Map()

// ─── Persistent cache (localStorage) ─────────────────────────────────────────
// Giữ dữ liệu qua F5 / mở lại tab để lần vào trang sau hiển thị tức thì (SWR),
// không phải chờ mạng. Chỉ là lớp lưu — không đổi luồng fetch/logic hiện tại.
const PERSIST_PREFIX = 'mo_cache:'
/**
 * Lộ trình H3 (2026-12-03): localStorage chỉ ~5 MB và dùng chung cả app (phiên đăng nhập, cài đặt…).
 * from_schedules mỗi năm ~1,4 MB → 3 khóa đã chiếm gần hết. Giá trị lớn hơn ngưỡng này chỉ giữ trong RAM.
 * Đo bằng độ dài chuỗi JSON (ký tự ≈ byte với dữ liệu chủ yếu ASCII; tiếng Việt UTF-16 vẫn ≤ 2× ngưỡng).
 */
export const PERSIST_MAX_CHARS = 200 * 1024
/** Phiên bản khóa dashboard-summary hiện tại — khóa `mo_cache:v<số>:` khác phiên bản này là rác */
const DASHBOARD_SUMMARY_VERSION = 'v6'

const hasLocalStorage = (() => {
  try {
    return typeof window !== 'undefined' && !!window.localStorage
  } catch (_) {
    return false
  }
})()

function persistRead(cacheKey, ttlMs) {
  if (!hasLocalStorage) return null
  try {
    const raw = window.localStorage.getItem(PERSIST_PREFIX + cacheKey)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.fetchedAt !== 'number') return null
    if (Date.now() - parsed.fetchedAt >= ttlMs) {
      window.localStorage.removeItem(PERSIST_PREFIX + cacheKey)
      return null
    }
    return parsed
  } catch (_) {
    return null
  }
}

function persistWrite(cacheKey, data, fetchedAt) {
  if (!hasLocalStorage) return
  const storageKey = PERSIST_PREFIX + cacheKey
  let payload
  try {
    payload = JSON.stringify({ data, fetchedAt })
  } catch (_) {
    return
  }
  if (payload.length > PERSIST_MAX_CHARS) {
    // Quá lớn: không lưu bền (RAM vẫn giữ), bỏ luôn bản cũ còn trong localStorage
    try { window.localStorage.removeItem(storageKey) } catch (_) { /* ignore */ }
    return
  }
  try {
    window.localStorage.setItem(storageKey, payload)
  } catch (_) {
    // Vượt quota: dọn các entry cache cũ của app rồi thử lại 1 lần.
    try {
      for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
        const k = window.localStorage.key(i)
        if (k && k.startsWith(PERSIST_PREFIX) && k !== storageKey) {
          window.localStorage.removeItem(k)
        }
      }
      window.localStorage.setItem(storageKey, payload)
    } catch (_) {
      // Bỏ qua — cache in-memory vẫn hoạt động bình thường.
    }
  }
}

/**
 * Dọn localStorage khi mở app (gọi một lần ở main.jsx): xóa khóa `mo_cache:` của phiên bản cũ
 * (`v<số>:` khác phiên bản hiện tại) và mọi khóa `mo_cache:` lớn hơn PERSIST_MAX_CHARS (vd. from_schedules cũ).
 * Trả số khóa đã xóa.
 */
export function cleanupPersistedCache() {
  if (!hasLocalStorage) return 0
  let removed = 0
  try {
    const versionRe = /^v\d+:/
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const k = window.localStorage.key(i)
      if (!k || !k.startsWith(PERSIST_PREFIX)) continue
      const rest = k.slice(PERSIST_PREFIX.length)
      const oldVersion = versionRe.test(rest) && !rest.startsWith(`${DASHBOARD_SUMMARY_VERSION}:`)
      const tooBig = (window.localStorage.getItem(k) || '').length > PERSIST_MAX_CHARS
      if (oldVersion || tooBig) {
        window.localStorage.removeItem(k)
        removed += 1
      }
    }
  } catch (_) {
    // ignore
  }
  return removed
}

function persistRemoveByPrefix(urlPrefix) {
  if (!hasLocalStorage) return
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const k = window.localStorage.key(i)
      if (k && k.startsWith(PERSIST_PREFIX + urlPrefix)) {
        window.localStorage.removeItem(k)
      }
    }
  } catch (_) {
    // ignore
  }
}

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
  if (hit && Date.now() - hit.fetchedAt < FROM_SCHEDULES_CLIENT_TTL_MS) {
    return hit.data
  }
  // In-memory miss/hết hạn → thử localStorage (giữ qua F5) rồi hydrate lại RAM.
  const persisted = persistRead(key, FROM_SCHEDULES_CLIENT_TTL_MS)
  if (persisted) {
    fromSchedulesStore.set(key, { data: persisted.data, fetchedAt: persisted.fetchedAt })
    return persisted.data
  }
  return null
}

export function invalidateFromSchedulesCache() {
  fromSchedulesStore.clear()
  persistRemoveByPrefix(FROM_SCHEDULES_URL)
}

// ─── Dashboard Summary cache ────────────────────────────────────────────────
const dashboardSummaryStore = new Map()
const dashboardSummaryInflight = new Map()

function normalizeDashboardSummaryParams(params = {}) {
  const year =
    params.operating_year != null && params.operating_year !== ''
      ? params.operating_year
      : getStoredOperatingYear(false)
  return year != null && year !== '' ? { operating_year: year } : {}
}

export function dashboardSummaryCacheKey(params = {}) {
  const norm = normalizeDashboardSummaryParams(params)
  // v6: Đang BT theo đợt đang làm trong tháng, không lấy từ quá hạn
  return `${DASHBOARD_SUMMARY_VERSION}:${DASHBOARD_SUMMARY_URL}?${JSON.stringify(norm)}`
}

/** Kiểm tra cache client còn hiệu lực — không gọi network. */
export function peekDashboardSummaryCache(params = {}) {
  const key = dashboardSummaryCacheKey(params)
  const hit = dashboardSummaryStore.get(key)
  if (hit && Date.now() - hit.fetchedAt < DASHBOARD_SUMMARY_CLIENT_TTL_MS) {
    return hit.data
  }
  const persisted = persistRead(key, DASHBOARD_SUMMARY_CLIENT_TTL_MS)
  if (persisted) {
    dashboardSummaryStore.set(key, { data: persisted.data, fetchedAt: persisted.fetchedAt })
    return persisted.data
  }
  return null
}

export function invalidateDashboardSummaryCache() {
  dashboardSummaryStore.clear()
  persistRemoveByPrefix(DASHBOARD_SUMMARY_URL)
  // Xóa luôn key cũ (trước v2) còn sót trong localStorage
  persistRemoveByPrefix('v2:' + DASHBOARD_SUMMARY_URL)
  persistRemoveByPrefix('v3:' + DASHBOARD_SUMMARY_URL)
  persistRemoveByPrefix('v4:' + DASHBOARD_SUMMARY_URL)
  persistRemoveByPrefix('v5:' + DASHBOARD_SUMMARY_URL)
  persistRemoveByPrefix('v6:' + DASHBOARD_SUMMARY_URL)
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
    cache_ttl = 600,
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
      const now = Date.now()
      dashboardSummaryStore.set(cacheKey, { data: response.data, fetchedAt: now })
      persistWrite(cacheKey, response.data, now)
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
 * GET from_schedules với cache client (in-memory + localStorage) + dedupe request đang bay.
 * @param {import('axios').AxiosInstance} apiClient
 * @param {{ operating_year?: number, force?: boolean, timeout?: number }} opts
 */
export async function fetchFromSchedules(apiClient, opts = {}) {
  const {
    operating_year,
    force = false,
    timeout = 90000,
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

  // Không gửi cache_ttl khi đọc bình thường → cache key backend chỉ phụ thuộc
  // operating_year, khớp với cache đã được warmer nạp trước (server dùng TTL mặc định).
  // Khi force: gửi cache_ttl=0 để backend bỏ qua cache và tính lại.
  const apiParams = force ? { ...params, cache_ttl: 0 } : { ...params }

  const promise = apiClient
    .get(FROM_SCHEDULES_URL, { timeout, params: apiParams })
    .then((response) => {
      const now = Date.now()
      fromSchedulesStore.set(cacheKey, { data: response.data, fetchedAt: now })
      persistWrite(cacheKey, response.data, now)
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
