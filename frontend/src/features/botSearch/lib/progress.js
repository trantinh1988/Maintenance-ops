/** Progress % for search result rows — khớp trang nguồn khi có. */
import { COMPLETED_STATUSES, IN_PROGRESS_STATUSES } from '../constants'
import { getConstructionTimelineProgress } from '../../../utils/constructionWorkDisplayUtils'

function parseDay(value) {
  if (!value) return null
  const d = new Date(String(value).slice(0, 10) + 'T00:00:00')
  return Number.isNaN(d.getTime()) ? null : d
}

function coerceProgress(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.min(100, Math.round(n)))
}

/**
 * @returns {{ percent: number, show: boolean, completed: boolean }}
 */
export function calcProgress(item) {
  const status = String(item?.status || '').toLowerCase()
  const type = item?.type

  if (COMPLETED_STATUSES.has(status)) {
    return { percent: 100, show: true, completed: true }
  }

  // Dự án: dùng overall_progress từ API (khớp trang Dự án), không tính theo lịch
  if (type === 'Dự án') {
    const pct = coerceProgress(item.progress ?? item.overall_progress)
    if (pct != null) {
      return { percent: pct, show: true, completed: pct >= 100 }
    }
    // Chưa có progress → 0% (vd. Lập kế hoạch), vẫn hiện thanh
    return { percent: 0, show: true, completed: false }
  }

  // Hạng mục nhỏ: cùng công thức timeline với trang Hạng mục nhỏ
  if (type === 'Hạng mục nhỏ') {
    const pct = getConstructionTimelineProgress(
      item.start_date,
      item.end_date,
      item.status,
      item.excluded_dates || [],
      item.daily_staffing || null,
    )
    return {
      percent: pct,
      show: status !== 'cancelled',
      completed: status === 'completed' || pct >= 100,
    }
  }

  if (!IN_PROGRESS_STATUSES.has(status)) {
    return { percent: 0, show: false, completed: false }
  }

  const explicit = coerceProgress(item.progress ?? item.overall_progress)
  if (explicit != null) {
    return { percent: explicit, show: true, completed: false }
  }

  const start = parseDay(item.start_date)
  const end = parseDay(item.end_date)
  if (!start || !end) {
    return { percent: 0, show: true, completed: false }
  }

  const span = end.getTime() - start.getTime()
  if (span <= 0) {
    return { percent: 0, show: true, completed: false }
  }

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const elapsed = today.getTime() - start.getTime()
  const percent = Math.max(0, Math.min(100, Math.round((elapsed / span) * 100)))
  return { percent, show: true, completed: false }
}
