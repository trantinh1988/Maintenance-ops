import dayjs from 'dayjs'

/**
 * Lọc thời gian của Sự cố / Sửa chữa / Hạng mục nhỏ.
 * State: dateMode 'day' (filterDate) | 'month' (filterMonth) | 'range' (filterRange = [dayjs, dayjs]).
 * Thanh lọc mới (components/filters/FilterBar) làm việc với khoảng { start, end } —
 * chuyển qua lại bằng periodFromDateFilters / dateFiltersFromPeriod.
 */

const EMPTY_DATE_FIELDS = { dateMode: 'day', filterDate: null, filterMonth: null, filterRange: null }

/** Convert day/month/range filter fields → { start, end } YYYY-MM-DD or null. */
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
  if (mode === 'range' && Array.isArray(filters.filterRange) && filters.filterRange.length === 2) {
    const start = dayjs(filters.filterRange[0])
    const end = dayjs(filters.filterRange[1])
    if (!start.isValid() || !end.isValid()) return null
    return { start: start.format('YYYY-MM-DD'), end: end.format('YYYY-MM-DD') }
  }
  return null
}

/** Khoảng đang lọc dạng { start: dayjs, end: dayjs } cho FilterBar, hoặc null. */
export function periodFromDateFilters(filters = {}) {
  const bounds = resolveDateFilterBounds(filters)
  if (!bounds) return null
  return { start: dayjs(bounds.start), end: dayjs(bounds.end) }
}

/** Khoảng từ FilterBar → các trường dateMode (một ngày = day, trọn tháng = month, còn lại = range). */
export function dateFiltersFromPeriod(period) {
  if (!period?.start || !period?.end) return { ...EMPTY_DATE_FIELDS }
  const start = dayjs(period.start).startOf('day')
  const end = dayjs(period.end).startOf('day')
  if (start.isSame(end, 'day')) {
    return { ...EMPTY_DATE_FIELDS, dateMode: 'day', filterDate: start }
  }
  if (start.date() === 1 && start.isSame(end, 'month') && end.isSame(end.endOf('month'), 'day')) {
    return { ...EMPTY_DATE_FIELDS, dateMode: 'month', filterMonth: start }
  }
  return { ...EMPTY_DATE_FIELDS, dateMode: 'range', filterRange: [start, end] }
}

/** KPI / overview: month number (1–12) when the date filter lies in one month. */
export function resolveDateFilterMonthNumber(filters = {}) {
  const bounds = resolveDateFilterBounds(filters)
  if (!bounds) return null
  const start = dayjs(bounds.start)
  const end = dayjs(bounds.end)
  if (!start.isSame(end, 'month')) return null
  return start.month() + 1
}

/** Human label for export headers. */
export function formatDateFilterLabel(filters = {}) {
  const bounds = resolveDateFilterBounds(filters)
  if (!bounds) return null
  const start = dayjs(bounds.start)
  const end = dayjs(bounds.end)
  if (start.isSame(end, 'day')) return start.format('DD/MM/YYYY')
  if ((filters.dateMode || 'day') === 'month') return start.format('MM/YYYY')
  return `${start.format('DD/MM/YYYY')} – ${end.format('DD/MM/YYYY')}`
}

/**
 * Hydrate date fields from URL start_date + end_date.
 * Same day → day; full calendar month → month; otherwise → range.
 */
export function hydrateDateFiltersFromRange(startDateParam, endDateParam) {
  if (!startDateParam || !endDateParam) return null
  const start = dayjs(startDateParam)
  const end = dayjs(endDateParam)
  if (!start.isValid() || !end.isValid()) return null
  return dateFiltersFromPeriod({ start, end })
}

export function sameDateFilterState(a = {}, b = {}) {
  const ba = resolveDateFilterBounds(a)
  const bb = resolveDateFilterBounds(b)
  if (!ba && !bb) return true
  if (!ba || !bb) return false
  return ba.start === bb.start && ba.end === bb.end
}

/** Apply dateMode mutual-clear rules onto a filter draft object. */
export function applyDateModeFilterChange(prev, key, value) {
  const next = { ...prev, [key]: value }
  if (key === 'dateMode') {
    if (value !== 'day') next.filterDate = null
    if (value !== 'month') next.filterMonth = null
    if (value !== 'range') next.filterRange = null
  }
  return next
}
