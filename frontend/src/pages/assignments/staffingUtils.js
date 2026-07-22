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

/** Ranh giới phân ca Sáng / Chiều (phút từ 00:00). */
export const SHIFT_NOON_MINUTES = 13 * 60

/**
 * Hệ số ngày công theo khoảng giờ trong một ngày.
 * - end <= 13:00 → 0.5 (chỉ sáng)
 * - start >= 13:00 → 0.5 (chỉ chiều)
 * - start < 13:00 và end > 13:00 → 1.0
 */
export const getShiftDayWeight = (dayStart, dayEnd) => {
  const start = dayjs(dayStart)
  const end = dayjs(dayEnd)
  if (!start.isValid() || !end.isValid()) return 1

  let s = start
  let e = end
  if (e.isBefore(s)) {
    s = end
    e = start
  }

  const startMins = s.hour() * 60 + s.minute()
  const endMins = e.hour() * 60 + e.minute()

  if (startMins < SHIFT_NOON_MINUTES && endMins > SHIFT_NOON_MINUTES) return 1
  if (endMins <= SHIFT_NOON_MINUTES) return 0.5
  if (startMins >= SHIFT_NOON_MINUTES) return 0.5
  return 1
}

/** Cắt khoảng start–end vào một ngày YYYY-MM-DD → { start, end } dayjs. */
export const clipRangeToWorkDate = (rangeStart, rangeEnd, workDateStr) => {
  const day = dayjs(workDateStr).startOf('day')
  if (!day.isValid()) return null

  const rangeS = rangeStart ? dayjs(rangeStart) : null
  const rangeE = rangeEnd ? dayjs(rangeEnd) : null
  const dayStart = day.startOf('day')
  const dayEnd = day.hour(23).minute(59).second(59)

  const start =
    rangeS && rangeS.isValid() && rangeS.isSame(day, 'day') ? rangeS : dayStart
  const end =
    rangeE && rangeE.isValid() && rangeE.isSame(day, 'day') ? rangeE : dayEnd

  return {
    start,
    end: end.isBefore(start) ? start : end,
  }
}

export const weightForWorkDate = (workDateStr, rangeStart, rangeEnd) => {
  const clipped = clipRangeToWorkDate(rangeStart, rangeEnd, workDateStr)
  if (!clipped) return 1
  return getShiftDayWeight(clipped.start, clipped.end)
}

/** Format số ngày công (0.5, 1, 1.5...) bỏ số 0 thừa. */
export const formatPersonDaysNumber = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  const rounded = Math.round(n * 100) / 100
  if (Number.isInteger(rounded)) return String(rounded)
  return String(rounded).replace(/\.?0+$/, '')
}

/** Headcount từng ngày có phân công (bỏ ngày không tick). */
export const headcountsFromStaffingDays = (days = []) =>
  (days || [])
    .map((day) => {
      const workDate = day?.work_date
      const headcount =
        typeof day?.headcount === 'number' && day.headcount > 0
          ? day.headcount
          : (day?.user_ids || []).filter(Boolean).length
      if (!workDate || headcount <= 0) return null
      return { workDate, headcount }
    })
    .filter(Boolean)

/**
 * Tính tổng ngày công có hệ số ca từ danh sách days.
 * @returns {{ totalPersonDays: number, dayRows: Array<{workDate, headcount, weight, personDays}> }}
 */
export const sumPersonDaysWithShift = (days = [], rangeStart, rangeEnd) => {
  const rows = headcountsFromStaffingDays(days).map(({ workDate, headcount }) => {
    const weight = weightForWorkDate(workDate, rangeStart, rangeEnd || rangeStart)
    const personDays = Math.round(headcount * weight * 100) / 100
    return { workDate, headcount, weight, personDays }
  })
  const totalPersonDays =
    Math.round(rows.reduce((sum, r) => sum + r.personDays, 0) * 100) / 100
  return { totalPersonDays, dayRows: rows }
}

/**
 * Thống kê ngày công từ daily_staffing API (hoặc ước tính legacy).
 * Chỉ đếm ngày có NV được tick — nhân hệ số ca Sáng/Chiều.
 *
 * @param {object|null} dailyStaffing - { staffing_summary, days }
 * @param {object} [opts]
 * @param {string|Date} [opts.startDate]
 * @param {string|Date} [opts.endDate]
 * @param {number} [opts.poolSize] - số NV trong pool (assignments / employee_ids)
 */
export const formatStaffingLaborStats = (dailyStaffing, opts = {}) => {
  const summary = dailyStaffing?.staffing_summary
  const days = dailyStaffing?.days
  const rangeStart = opts.startDate
  const rangeEnd = opts.endDate || opts.startDate
  const { totalPersonDays: fromDaysTotal, dayRows } = sumPersonDaysWithShift(
    days,
    rangeStart,
    rangeEnd,
  )
  const hasDayTicks = dayRows.length > 0
  const headcounts = dayRows.map((r) => r.headcount)

  if (hasDayTicks || summary?.staffing_mode === 'daily') {
    const total = hasDayTicks
      ? fromDaysTotal
      : Number(summary?.total_person_days) || 0
    const min = headcounts.length
      ? Math.min(...headcounts)
      : summary?.min_headcount
    const max = headcounts.length
      ? Math.max(...headcounts)
      : summary?.max_headcount
    let headcountLabel = '—'
    if (min != null && max != null) {
      headcountLabel = min === max ? `${min}` : `${min}–${max}`
    }
    const totalLabel = `${formatPersonDaysNumber(total)} ngày công`
    return {
      totalPersonDays: total,
      headcountLabel,
      isEstimate: false,
      totalLabel,
      headcountDisplay: headcountLabel,
      note: null,
      dayRows,
    }
  }

  // Legacy: chưa có lịch theo ngày → ước tính có hệ số ca theo từng ngày trong khoảng.
  const poolSize = Number(opts.poolSize) || 0
  const dateCols = enumerateTaskDates(rangeStart, rangeEnd)
  let total = 0
  if (poolSize > 0 && dateCols.length > 0) {
    total = dateCols.reduce((sum, d) => {
      const w = weightForWorkDate(d, rangeStart, rangeEnd)
      return sum + poolSize * w
    }, 0)
    total = Math.round(total * 100) / 100
  }
  const headcountLabel = poolSize > 0 ? `${poolSize}` : '—'

  return {
    totalPersonDays: total,
    headcountLabel,
    isEstimate: total > 0,
    totalLabel: `${formatPersonDaysNumber(total)} ngày công`,
    headcountDisplay: headcountLabel,
    note: total > 0 ? 'Ước tính (chưa lập lịch theo ngày)' : null,
    dayRows: [],
  }
}
