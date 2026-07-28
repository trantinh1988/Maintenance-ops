import dayjs from 'dayjs'

/** Convert day/month filter fields → { start, end } YYYY-MM-DD or null. */
export function resolveDateFilterBounds(filters = {}) {
  const mode = filters.dateMode || 'day'
  if (mode === 'day' && filters.filterDate) {
    const day = dayjs(filters.filterDate)
    if (!day.isValid()) return null
    const iso = day.format('YYYY-MM-DD')
    return { start: iso, end: iso }
  }
  if (mode === 'month' && filters.filterMonth) {
    const month = dayjs(filters.filterMonth)
    if (!month.isValid()) return null
    return {
      start: month.startOf('month').format('YYYY-MM-DD'),
      end: month.endOf('month').format('YYYY-MM-DD'),
    }
  }
  return null
}

/** KPI / overview: month number (1–12) when a date filter is active. */
export function resolveDateFilterMonthNumber(filters = {}) {
  const mode = filters.dateMode || 'day'
  if (mode === 'day' && filters.filterDate) {
    const d = dayjs(filters.filterDate)
    return d.isValid() ? d.month() + 1 : null
  }
  if (mode === 'month' && filters.filterMonth) {
    const m = dayjs(filters.filterMonth)
    return m.isValid() ? m.month() + 1 : null
  }
  return null
}

/** Human label for export headers. */
export function formatDateFilterLabel(filters = {}) {
  const mode = filters.dateMode || 'day'
  if (mode === 'day' && filters.filterDate) {
    const d = dayjs(filters.filterDate)
    return d.isValid() ? d.format('DD/MM/YYYY') : null
  }
  if (mode === 'month' && filters.filterMonth) {
    const m = dayjs(filters.filterMonth)
    return m.isValid() ? m.format('MM/YYYY') : null
  }
  return null
}

/**
 * Hydrate day/month fields from URL start_date + end_date.
 * Same calendar day → day mode; otherwise → month mode (start month).
 */
export function hydrateDateFiltersFromRange(startDateParam, endDateParam) {
  if (!startDateParam || !endDateParam) return null
  const start = dayjs(startDateParam)
  const end = dayjs(endDateParam)
  if (!start.isValid() || !end.isValid()) return null
  if (start.isSame(end, 'day')) {
    return { dateMode: 'day', filterDate: start, filterMonth: null }
  }
  return { dateMode: 'month', filterMonth: start.startOf('month'), filterDate: null }
}

export function sameDateFilterState(a = {}, b = {}) {
  const modeA = a.dateMode || 'day'
  const modeB = b.dateMode || 'day'
  if (modeA !== modeB) return false
  if (modeA === 'day') {
    if (!a.filterDate && !b.filterDate) return true
    if (!a.filterDate || !b.filterDate) return false
    return dayjs(a.filterDate).isSame(dayjs(b.filterDate), 'day')
  }
  if (!a.filterMonth && !b.filterMonth) return true
  if (!a.filterMonth || !b.filterMonth) return false
  return dayjs(a.filterMonth).isSame(dayjs(b.filterMonth), 'month')
}

/** Apply dateMode mutual-clear rules onto a filter draft object. */
export function applyDateModeFilterChange(prev, key, value) {
  const next = { ...prev, [key]: value }
  if (key === 'dateMode') {
    if (value === 'day') next.filterMonth = null
    if (value === 'month') next.filterDate = null
  }
  return next
}
