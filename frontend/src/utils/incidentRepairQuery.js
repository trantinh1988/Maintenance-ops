/** Tham số list nhẹ cho badge/thông báo — không kéo hàng trăm bản ghi. */
export const NOTIFICATION_INCIDENT_PARAMS = {
  status: 'open',
  page: 1,
  page_size: 20,
  cache_ttl: 120,
}

export const NOTIFICATION_REPAIR_PARAMS = {
  page: 1,
  page_size: 20,
  cache_ttl: 120,
}

/** Chỉ lấy count từ pagination (page_size=1). */
export const DASHBOARD_INCIDENT_COUNT_PARAMS = {
  status: 'open',
  page: 1,
  page_size: 1,
  cache_ttl: 120,
}

export const DASHBOARD_INCIDENT_RECENT_PARAMS = {
  status_in: 'open,pending,in_progress,transferred',
  page: 1,
  page_size: 5,
  cache_ttl: 120,
}

export const DASHBOARD_REPAIR_RECENT_PARAMS = {
  page: 1,
  page_size: 5,
  cache_ttl: 120,
}

export const DEFAULT_LIST_PAGE_SIZE = 20

/** Backoff sau lỗi 504/timeout — không retry vô hạn. */
export function shouldSkipFetchDueToBackoff(backoffUntilMs) {
  return typeof backoffUntilMs === 'number' && Date.now() < backoffUntilMs
}

export function computeBackoffUntilMs(error, baseMs = 5 * 60 * 1000) {
  const status = error?.response?.status
  const isTimeout =
    status === 504 ||
    status === 502 ||
    status === 503 ||
    error?.code === 'ECONNABORTED'
  return isTimeout ? Date.now() + baseMs : 0
}

export function parsePaginatedList(response) {
  const data = response?.data
  if (Array.isArray(data)) {
    return { results: data, count: data.length }
  }
  const results = data?.results ?? data?.data ?? []
  const count = typeof data?.count === 'number' ? data.count : results.length
  return {
    results: Array.isArray(results) ? results : [],
    count,
  }
}
