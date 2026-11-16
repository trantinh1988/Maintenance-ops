import axios from 'axios'
import { clearToolDrafts } from './toolDraft'
import { clearAuthStorage, readAuthState } from './authStorage'

// Sử dụng relative path để gọi API qua Nginx reverse proxy
// Nginx sẽ route /api/* → backend:8000/api/*
export const getApiBaseURL = () => {
  // Ưu tiên biến môi trường (cho trường hợp đặc biệt)
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL
  }
  
  // Sử dụng relative path - Nginx sẽ proxy đến backend
  // Khi chạy qua domain: http://maintenance-ops.local/api/...
  // Khi chạy localhost: http://localhost/api/... (nếu có nginx) hoặc fallback
  const hostname = window.location.hostname
  
  // Nếu là maintenance-ops.local hoặc domain khác, dùng relative path
  if (hostname === 'maintenance-ops.local' || hostname.includes('.')) {
    return '/api'
  }
  
  // Fallback cho localhost (development không qua nginx)
  // Nếu không có nginx, vẫn có thể dùng localhost:8000
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'http://localhost:8000/api'
  }
  
  // Default: relative path
  return '/api'
}

const api = axios.create({
  baseURL: getApiBaseURL(),
  // Mặc định 55s — nhỏ hơn nginx proxy_read_timeout (60s) để giải phóng slot queue khi backend treo
  timeout: 55000,
  // Không set Content-Type mặc định - để axios tự động detect dựa trên data type
  // FormData sẽ tự động set multipart/form-data, JSON sẽ set application/json
})

// Giới hạn request đồng thời để tránh cạn worker Gunicorn trên VPS (504 Gateway Timeout)
const MAX_CONCURRENT_REQUESTS = 4
let inFlightRequests = 0
const requestWaitQueue = []

/** Auth/health không xếp hàng — login phải luôn được gửi ngay dù các request nặng đang chạy. */
const PRIORITY_PATH_RE = /^\/?(?:auth\/|health\/)/

const isPriorityRequest = (config) => {
  if (config?.skipConcurrencyQueue || config?.__priority) return true
  const url = String(config?.url || '').split('?')[0]
  return PRIORITY_PATH_RE.test(url)
}

const resetRequestQueue = () => {
  inFlightRequests = 0
  requestWaitQueue.length = 0
}

export const cancelAllPendingRequests = () => {
  resetRequestQueue()
}

const acquireRequestSlot = () =>
  new Promise((resolve) => {
    if (inFlightRequests < MAX_CONCURRENT_REQUESTS) {
      inFlightRequests += 1
      resolve()
      return
    }
    requestWaitQueue.push(resolve)
  })

const releaseRequestSlot = () => {
  inFlightRequests = Math.max(0, inFlightRequests - 1)
  const next = requestWaitQueue.shift()
  if (next) {
    inFlightRequests += 1
    next()
  }
}

/**
 * Extract array data from API response
 * Handles: array, paginated {results}, wrapped {data}
 */
export const getResponseData = (response) => {
  const data = response.data
  if (Array.isArray(data)) return data
  if (data?.results && Array.isArray(data.results)) return data.results
  if (data?.data && Array.isArray(data.data)) return data.data
  return []
}

/** Lấy object từ API response (không dùng getResponseData — hàm đó trả [] với object). */
export const getResponseObject = (response) => {
  const data = response?.data
  if (data && typeof data === 'object' && !Array.isArray(data)) return data
  return null
}

/**
 * Câu báo lỗi đọc được từ lỗi axios / DRF:
 * detail | message | error → lỗi theo trường đầu tiên ({field: ["..."]}) → fallback.
 */
export const getApiErrorMessage = (error, fallback = 'Có lỗi xảy ra') => {
  const data = error?.response?.data
  if (!data) return fallback
  if (typeof data === 'string') return data.length < 300 ? data : fallback
  const direct = data.detail || data.message || data.error
  if (typeof direct === 'string' && direct) return direct
  for (const value of Object.values(data)) {
    const first = Array.isArray(value) ? value[0] : value
    if (typeof first === 'string' && first) return first
  }
  return fallback
}

/**
 * Lấy toàn bộ dữ liệu từ API có phân trang (lặp theo next/count).
 * Dùng khi backend trả { results, count, next } hoặc mảng trực tiếp.
 */
export const getAllPaginatedData = async (url, params = {}, options = {}) => {
  const pageSize = options.pageSize ?? 50
  const maxPages = options.maxPages ?? 100
  const maxRetries = options.maxRetries ?? 0
  const signal = options.signal
  const skipConcurrencyQueue = options.skipConcurrencyQueue ?? false
  const retryDelayMs = options.retryDelayMs ?? 400
  // > 1: trang 1 cho biết tổng số, các trang còn lại gửi song song (tối đa `concurrency` request cùng lúc)
  const concurrency = Math.max(1, options.concurrency ?? 1)

  const getPage = (page) => api.get(url, {
    params: { ...params, page, page_size: pageSize },
    signal,
    skipConcurrencyQueue,
  })

  const fetchParallel = async () => {
    const first = (await getPage(1)).data
    if (Array.isArray(first)) return { all: first, expectedCount: null }
    const firstItems = Array.isArray(first?.results ?? first?.data) ? (first.results ?? first.data) : []
    const totalCount = typeof first?.count === 'number' ? first.count : null
    // Server có thể giới hạn page_size nhỏ hơn yêu cầu → tính số trang theo cỡ trang thật
    const perPage = firstItems.length
    if (totalCount == null || !perPage || perPage >= totalCount || !first?.next) {
      return { all: firstItems, expectedCount: totalCount }
    }
    const lastPage = Math.min(Math.ceil(totalCount / perPage), maxPages)
    const pages = new Array(lastPage + 1)
    pages[1] = firstItems
    let nextPage = 2
    const worker = async () => {
      while (nextPage <= lastPage) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        const page = nextPage
        nextPage += 1
        const data = (await getPage(page)).data
        pages[page] = Array.isArray(data?.results ?? data?.data) ? (data.results ?? data.data) : []
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, lastPage - 1) }, worker))
    return { all: pages.slice(1).flat(), expectedCount: lastPage < Math.ceil(totalCount / perPage) ? null : totalCount }
  }

  const fetchAllPages = async () => {
    if (concurrency > 1) return fetchParallel()
    const all = []
    let page = 1
    let hasMore = true
    let expectedCount = null

    while (hasMore) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }

      const response = await api.get(url, {
        params: { ...params, page, page_size: pageSize },
        signal,
        skipConcurrencyQueue,
      })
      const respData = response.data

      if (Array.isArray(respData)) {
        all.push(...respData)
        break
      }

      const pageResults = respData?.results ?? respData?.data ?? []
      const items = Array.isArray(pageResults) ? pageResults : []
      all.push(...items)

      const totalCount = typeof respData?.count === 'number' ? respData.count : null
      const hasNext = !!respData?.next
      if (totalCount != null) {
        expectedCount = totalCount
      }

      if (totalCount != null) {
        hasMore = all.length < totalCount
      } else if (items.length === 0) {
        hasMore = false
      } else {
        hasMore = hasNext
      }

      if (items.length === 0 && !hasNext) {
        hasMore = false
      }

      page += 1
      if (page > maxPages) break
    }

    return { all, expectedCount }
  }

  let lastError = null
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const { all, expectedCount } = await fetchAllPages()
      const incomplete = expectedCount != null && all.length < expectedCount
      if (incomplete && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)))
        continue
      }
      if (incomplete) {
        throw new Error(`Incomplete pagination: received ${all.length} of ${expectedCount}`)
      }
      return all
    } catch (error) {
      lastError = error
      if (signal?.aborted || error?.name === 'AbortError' || error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED') {
        throw error
      }
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)))
        continue
      }
      throw error
    }
  }

  throw lastError || new Error('getAllPaginatedData failed')
}

// Request interceptor
api.interceptors.request.use(
  async (config) => {
    if (!isPriorityRequest(config)) {
      await acquireRequestSlot()
      config.__slotAcquired = true
    } else {
      config.__priority = true
    }

    // Nếu data là FormData, xóa Content-Type header để axios tự động set multipart/form-data với boundary
    if (config.data instanceof FormData) {
      // Xóa Content-Type khỏi headers để axios tự động set với boundary phù hợp
      if (config.headers) {
        delete config.headers['Content-Type']
        delete config.headers['content-type']
      }
    } else if (
      config.data
      && typeof config.data === 'object'
      && !(config.data instanceof FormData)
      && !(typeof Blob !== 'undefined' && config.data instanceof Blob)
      && !(config.data instanceof ArrayBuffer)
    ) {
      // Nếu là object (JSON), set Content-Type là application/json
      if (!config.headers['Content-Type'] && !config.headers['content-type']) {
        config.headers['Content-Type'] = 'application/json'
      }
    }
    
    // Token mới nhất trong kho phiên (tab khác có thể vừa làm mới token), rồi tới axios defaults.
    let stored = config.__authRetried ? null : readAuthState()?.token
    // Access sắp / đã hết hạn → làm mới trước khi gửi, để không loạt request nào nhận 401
    // (trước đây trang Hôm nay gửi ~10 request cùng lúc, cả loạt 401 rồi mới làm mới).
    if (stored && !isAuthEndpoint(config.url) && (refreshInFlight || shouldRefreshAhead(stored))) {
      try {
        stored = await refreshSession()
      } catch {
        // Lỗi mạng / phiên hết: gửi token cũ, interceptor response xử lý như trước.
      }
    }
    if (config.__authRetried) {
      // Lần gửi lại sau khi làm mới token: giữ token mới đã gắn.
    } else if (stored) {
      config.headers.Authorization = `Bearer ${stored}`
    } else if (!config.headers.Authorization && api.defaults.headers.common['Authorization']) {
      config.headers.Authorization = api.defaults.headers.common['Authorization']
    }
    return config
  },
  (error) => {
    return Promise.reject(error)
  }
)

// ---- Làm mới token (access 60 phút; refresh token theo «Duy trì đăng nhập») ----
// authStore đăng ký cầu nối để tránh import vòng (authStore import api).
const authBridge = {
  onRefreshed: null, // (data: {access, refresh}) => void
  onPasswordChangeRequired: null,
}

export const setAuthBridge = (handlers) => Object.assign(authBridge, handlers)

const AUTH_ENDPOINTS = ['/auth/login/', '/auth/refresh/', '/auth/logout/', '/auth/forgot-password/']
const isAuthEndpoint = (url = '') => AUTH_ENDPOINTS.some((path) => url.includes(path))

let refreshInFlight = null

// ---- Làm mới trước khi hết hạn ----
const REFRESH_AHEAD_SECONDS = 60
const MIN_AHEAD_INTERVAL_MS = 30000
// Lệch đồng hồ máy người dùng so với máy chủ (giây), đo từ `iat` của token vừa cấp.
let clockSkew = 0
let lastAheadAt = 0

const jwtPayload = (token) => {
  try {
    const part = String(token).split('.')[1]
    if (!part) return null
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')))
  } catch {
    return null
  }
}

const shouldRefreshAhead = (token) => {
  if (!readAuthState()?.refresh_token) return false
  const exp = Number(jwtPayload(token)?.exp)
  if (!exp) return false
  const serverNow = Date.now() / 1000 - clockSkew
  if (exp - serverNow > REFRESH_AHEAD_SECONDS) return false
  // Chặn vòng lặp nếu đồng hồ lệch bất thường: tối đa một lần chủ động / 30 giây.
  if (Date.now() - lastAheadAt < MIN_AHEAD_INTERVAL_MS) return false
  lastAheadAt = Date.now()
  return true
}

/**
 * Đổi refresh token lấy access mới (một request cho mọi lời gọi đang chờ).
 * Trả access mới; lỗi `sessionEnded = true` = phải đăng nhập lại; lỗi mạng thì giữ phiên.
 */
export const refreshSession = () => {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refresh = readAuthState()?.refresh_token
      if (!refresh) {
        const err = new Error('Không có refresh token')
        err.sessionEnded = true
        throw err
      }
      try {
        const response = await axios.post(`${api.defaults.baseURL}/auth/refresh/`, { refresh }, { timeout: 30000 })
        const data = response.data || {}
        const iat = Number(jwtPayload(data.access)?.iat)
        if (iat) clockSkew = Date.now() / 1000 - iat
        api.defaults.headers.common['Authorization'] = `Bearer ${data.access}`
        authBridge.onRefreshed?.(data)
        return data.access
      } catch (error) {
        const status = error?.response?.status
        if (status === 401 || status === 400) error.sessionEnded = true
        throw error
      }
    })().finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

const endSessionAndGoToLogin = () => {
  if (window.location.pathname === '/login') return
  cancelAllPendingRequests()
  clearToolDrafts()
  clearAuthStorage()
  window.location.href = '/login'
}

// Response interceptor
api.interceptors.response.use(
  (response) => {
    if (response.config?.__slotAcquired) releaseRequestSlot()
    return response
  },
  async (error) => {
    const config = error.config
    if (config?.__slotAcquired) {
      releaseRequestSlot()
      config.__slotAcquired = false
    }
    const status = error.response?.status

    if (status === 403 && error.response?.data?.code === 'password_change_required') {
      authBridge.onPasswordChangeRequired?.()
      return Promise.reject(error)
    }

    if (status === 401 && config && !isAuthEndpoint(config.url)) {
      if (!config.__authRetried && readAuthState()?.refresh_token) {
        try {
          const access = await refreshSession()
          config.__authRetried = true
          if (!config.headers) config.headers = {}
          config.headers.Authorization = `Bearer ${access}`
          return api(config)
        } catch (refreshError) {
          // Mất mạng lúc làm mới: giữ phiên, để người dùng thử lại.
          if (!refreshError?.sessionEnded) return Promise.reject(error)
        }
      }
      endSessionAndGoToLogin()
    }
    return Promise.reject(error)
  }
)

export default api
