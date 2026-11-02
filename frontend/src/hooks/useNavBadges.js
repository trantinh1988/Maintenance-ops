import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../utils/api'
import { setVisibleInterval } from '../utils/visibilityPoll'
import { canViewModule } from '../utils/permissions'
import {
  OVERVIEW_UPDATED_EVENT,
  peekOverviewCacheEntry,
  rememberOverviewCache,
} from '../pages/dashboard/utils/overviewCache'

/** Badge cũ hơn chừng này thì tải lại (backend cache 30 giây / người, hết hạn ngay khi dữ liệu đổi) */
const STALE_MS = 60 * 1000

/**
 * Số trên menu = cùng số của trang Hôm nay (`/dashboard/overview/`), không tính riêng.
 * Trả về { [path menu]: { count, tone, title } } — chỉ mục có số > 0.
 */
export function navBadgesFromOverview(data) {
  if (!data) return {}
  const out = {}
  const put = (path, count, tone, title) => {
    if (Number(count) > 0) out[path] = { count: Number(count), tone, title }
  }
  const inc = data.incidents?.attention
  if (inc) {
    put('/incidents', inc.open, inc.overdue > 0 ? 'danger' : 'warning',
      `${inc.open} sự cố đang mở${inc.overdue ? ` · ${inc.overdue} quá hạn` : ''}`)
  }
  const rep = data.repairs?.attention
  if (rep) {
    put('/repairs', rep.open, rep.overdue > 0 ? 'danger' : 'warning',
      `${rep.open} phiếu đang mở${rep.overdue ? ` · ${rep.overdue} quá ngày hẹn` : ''}`)
  }
  const rounds = data.maintenance?.rounds
  if (rounds) {
    put('/assignments/add', rounds.overdue_buildings, 'danger',
      `${rounds.overdue_buildings} công trình quá hạn bảo trì`
      + (rounds.overdue_unplanned_buildings ? ` · ${rounds.overdue_unplanned_buildings} chưa điều phối` : ''))
  }
  if (data.construction) {
    put('/assignments/construction', data.construction.overdue, 'danger',
      `${data.construction.overdue} hạng mục quá hạn`)
  }
  if (data.projects) {
    put('/projects', data.projects.overdue, 'danger', `${data.projects.overdue} dự án quá hạn`)
  }
  return out
}

/** Badge sidebar: đọc cache phiên của trang Hôm nay, cũ thì tải lại nền (chỉ khi có quyền Dashboard). */
export default function useNavBadges(user) {
  const userId = user?.id ?? null
  const enabled = Boolean(user) && canViewModule(user, 'dashboard')
  const [badges, setBadges] = useState(() => navBadgesFromOverview(peekOverviewCacheEntry(userId)?.data))
  const busy = useRef(false)

  const load = useCallback(async () => {
    if (!enabled || busy.current) return
    const cached = peekOverviewCacheEntry(userId)
    if (cached && Date.now() - cached.fetchedAt < STALE_MS) {
      setBadges(navBadgesFromOverview(cached.data))
      return
    }
    busy.current = true
    try {
      const res = await api.get('/dashboard/overview/', { timeout: 30000 })
      if (res?.data) {
        rememberOverviewCache(userId, res.data)
        setBadges(navBadgesFromOverview(res.data))
      }
    } catch (_) {
      // Badge chỉ là phụ — lỗi thì giữ số cũ
    } finally {
      busy.current = false
    }
  }, [enabled, userId])

  useEffect(() => {
    if (!enabled) {
      setBadges({})
      return undefined
    }
    load()
    const stop = setVisibleInterval(load, STALE_MS)
    const onUpdated = () => setBadges(navBadgesFromOverview(peekOverviewCacheEntry(userId)?.data))
    window.addEventListener(OVERVIEW_UPDATED_EVENT, onUpdated)
    return () => {
      stop()
      window.removeEventListener(OVERVIEW_UPDATED_EVENT, onUpdated)
    }
  }, [enabled, load, userId])

  return badges
}
