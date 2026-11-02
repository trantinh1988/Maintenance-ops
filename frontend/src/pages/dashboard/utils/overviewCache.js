import dayjs from 'dayjs'

/**
 * Cache phiên của `/dashboard/overview/` — dùng chung cho trang Hôm nay và badge trên sidebar,
 * để hai nơi không gọi trùng request.
 */
const OVERVIEW_CACHE_KEY = 'mo:dashboard_overview_v1'
const OVERVIEW_CACHE_MAX_AGE = 10 * 60 * 1000

/** { data, fetchedAt } còn hợp lệ (đúng người, hôm nay, chưa quá 10 phút) hoặc null */
export function peekOverviewCacheEntry(userId) {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(OVERVIEW_CACHE_KEY) || 'null')
    if (!parsed?.data || parsed.userId !== userId) return null
    if (parsed.date !== dayjs().format('YYYY-MM-DD')) return null
    if (Date.now() - (parsed.fetchedAt || 0) > OVERVIEW_CACHE_MAX_AGE) return null
    return { data: parsed.data, fetchedAt: parsed.fetchedAt || 0 }
  } catch (_) {
    return null
  }
}

export function peekOverviewCache(userId) {
  return peekOverviewCacheEntry(userId)?.data || null
}

export function rememberOverviewCache(userId, data) {
  try {
    sessionStorage.setItem(
      OVERVIEW_CACHE_KEY,
      JSON.stringify({ userId, fetchedAt: Date.now(), date: dayjs().format('YYYY-MM-DD'), data }),
    )
  } catch (_) {}
  try {
    window.dispatchEvent(new CustomEvent(OVERVIEW_UPDATED_EVENT))
  } catch (_) {}
}

/** Phát khi có số mới — sidebar cập nhật badge ngay khi trang Hôm nay vừa tải */
export const OVERVIEW_UPDATED_EVENT = 'mo:dashboard-overview-updated'
