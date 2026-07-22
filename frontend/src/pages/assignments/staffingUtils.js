import dayjs from 'dayjs'

/** Liệt kê mọi ngày lịch trong khoảng start–end (inclusive), format YYYY-MM-DD. */
export const enumerateTaskDates = (startDate, finishDate) => {
  if (!startDate || !finishDate) return []
  const start = dayjs(startDate).startOf('day')
  const end = dayjs(finishDate).startOf('day')
  if (!start.isValid() || !end.isValid() || end.isBefore(start)) return []
  const dates = []
  let cur = start
  while (!cur.isAfter(end, 'day')) {
    dates.push(cur.format('YYYY-MM-DD'))
    cur = cur.add(1, 'day')
  }
  return dates
}

/** Map(userId -> Set(dateStr)) → payload days API. */
export const gridToDaysPayload = (dateColumns, rowUserIds, checkedMap) =>
  dateColumns.map((workDate) => ({
    work_date: workDate,
    user_ids: rowUserIds.filter((uid) => checkedMap.get(uid)?.has(workDate)),
  }))

/** Union user ids có ít nhất một ngày được tick. */
export const unionUserIdsFromChecked = (checkedMap) => {
  const ids = []
  checkedMap.forEach((dates, uid) => {
    if (dates && dates.size > 0) ids.push(Number(uid))
  })
  return ids.sort((a, b) => a - b)
}

/** Hydrate Map từ API days [{work_date, user_ids}]. */
export const daysToCheckedMap = (days = []) => {
  const map = new Map()
  ;(days || []).forEach((day) => {
    const workDate = day?.work_date
    if (!workDate) return
    ;(day.user_ids || []).forEach((uid) => {
      const id = Number(uid)
      if (!map.has(id)) map.set(id, new Set())
      map.get(id).add(workDate)
    })
  })
  return map
}

/**
 * Seed tick tất cả ngày trong khoảng cho pool user (legacy / chưa có daily).
 */
export const seedCheckedForRange = (userIds, dateColumns) => {
  const map = new Map()
  ;(userIds || []).forEach((uid) => {
    const id = Number(uid)
    map.set(id, new Set(dateColumns))
  })
  return map
}

/** Giữ tick trong giao khoảng ngày mới khi đổi start/end. */
export const pruneCheckedToDates = (checkedMap, dateColumns) => {
  const allowed = new Set(dateColumns)
  const next = new Map()
  checkedMap.forEach((dates, uid) => {
    const kept = new Set([...dates].filter((d) => allowed.has(d)))
    if (kept.size) next.set(Number(uid), kept)
  })
  return next
}

export const hasAnyDailyAssignment = (checkedMap) => {
  for (const dates of checkedMap.values()) {
    if (dates && dates.size > 0) return true
  }
  return false
}

/** Headcount từng ngày có phân công (bỏ ngày không tick). */
export const headcountsFromStaffingDays = (days = []) =>
  (days || [])
    .map((day) => {
      if (typeof day?.headcount === 'number' && day.headcount > 0) return day.headcount
      return (day?.user_ids || []).filter(Boolean).length
    })
    .filter((n) => n > 0)

/**
 * Thống kê ngày công từ daily_staffing API (hoặc ước tính legacy).
 * Chỉ đếm ngày có NV được tick — không tính ngày trống trong khoảng.
 *
 * @param {object|null} dailyStaffing - { staffing_summary, days }
 * @param {object} [opts]
 * @param {string|Date} [opts.startDate]
 * @param {string|Date} [opts.endDate]
 * @param {number} [opts.poolSize] - số NV trong pool (assignments / employee_ids)
 * @returns {{
 *   totalPersonDays: number,
 *   headcountLabel: string,
 *   isEstimate: boolean,
 *   totalLabel: string,
 *   headcountDisplay: string,
 *   note: string|null,
 * }}
 */
export const formatStaffingLaborStats = (dailyStaffing, opts = {}) => {
  const summary = dailyStaffing?.staffing_summary
  const days = dailyStaffing?.days
  const fromDays = headcountsFromStaffingDays(days)
  const hasDayTicks = fromDays.length > 0

  // Ưu tiên đếm từ days (chỉ ngày được chọn), rồi mới dùng summary API.
  if (hasDayTicks || summary?.staffing_mode === 'daily') {
    const total = hasDayTicks
      ? fromDays.reduce((sum, n) => sum + n, 0)
      : Number(summary?.total_person_days) || 0
    const min = hasDayTicks ? Math.min(...fromDays) : summary?.min_headcount
    const max = hasDayTicks ? Math.max(...fromDays) : summary?.max_headcount
    let headcountLabel = '—'
    if (min != null && max != null) {
      headcountLabel = min === max ? `${min}` : `${min}–${max}`
    }
    return {
      totalPersonDays: total,
      headcountLabel,
      isEstimate: false,
      totalLabel: `${total} ngày công`,
      headcountDisplay: headcountLabel,
      note: null,
    }
  }

  // Legacy: chưa có lịch theo ngày → ước tính trên toàn khoảng (có chú thích).
  const poolSize = Number(opts.poolSize) || 0
  const dateCols = enumerateTaskDates(opts.startDate, opts.endDate || opts.startDate)
  const dayCount = dateCols.length
  const total = poolSize > 0 && dayCount > 0 ? poolSize * dayCount : 0
  const headcountLabel = poolSize > 0 ? `${poolSize}` : '—'

  return {
    totalPersonDays: total,
    headcountLabel,
    isEstimate: total > 0,
    totalLabel: `${total} ngày công`,
    headcountDisplay: headcountLabel,
    note: total > 0 ? 'Ước tính (chưa lập lịch theo ngày)' : null,
  }
}
