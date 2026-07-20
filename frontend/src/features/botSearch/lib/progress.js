/** Progress % for search result rows. */
import { COMPLETED_STATUSES, IN_PROGRESS_STATUSES } from '../constants'

function parseDay(value) {
  if (!value) return null
  const d = new Date(String(value).slice(0, 10) + 'T00:00:00')
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * @returns {{ percent: number, show: boolean, completed: boolean }}
 */
export function calcProgress(item) {
  const status = String(item?.status || '').toLowerCase()

  if (COMPLETED_STATUSES.has(status)) {
    return { percent: 100, show: true, completed: true }
  }

  if (!IN_PROGRESS_STATUSES.has(status)) {
    return { percent: 0, show: false, completed: false }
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
