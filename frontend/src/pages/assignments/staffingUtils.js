import dayjs from 'dayjs'
import { lunchBounds } from '../../utils/workCalendar'

export const SHIFT_AM = 'am'
export const SHIFT_PM = 'pm'
export const SHIFT_FULL = 'full'
/** Chu kỳ click ô: trống → N → S → C → trống */
export const SHIFT_CYCLE = [SHIFT_FULL, SHIFT_AM, SHIFT_PM]
export const SHIFT_WEIGHT = { [SHIFT_AM]: 0.5, [SHIFT_PM]: 0.5, [SHIFT_FULL]: 1 }
export const SHIFT_LABEL_SHORT = { [SHIFT_AM]: 'S', [SHIFT_PM]: 'C', [SHIFT_FULL]: 'N' }
export const SHIFT_LABEL_FULL = { [SHIFT_AM]: 'Sáng', [SHIFT_PM]: 'Chiều', [SHIFT_FULL]: 'Full' }

/** Normalize employee name — never return a React-invalid object child. */
export const resolveEmployeeName = (name) => {
  if (typeof name === 'string') return name
  if (name && typeof name === 'object') {
    if (typeof name.user_name === 'string') return name.user_name
    if (typeof name.name === 'string') return name.name
    if (typeof name.full_name === 'string') return name.full_name
  }
  if (name == null || typeof name === 'object') return ''
  return String(name)
}

/** Tên NV kèm nhãn ca: "Nguyễn A (S)". Không có shift → chỉ tên. */
export const formatNameWithShift = (name, shift) => {
  const label = resolveEmployeeName(name)
  const shiftVal = (name && typeof name === 'object' && name.shift && !shift)
    ? name.shift
    : shift
  if (!shiftVal) return label
  const normalized = normalizeShift(shiftVal, null)
  const badge = normalized ? SHIFT_LABEL_SHORT[normalized] : null
  if (!label) return badge ? `(${badge})` : ''
  return badge ? `${label} (${badge})` : label
}

export const weightFromShift = (shift) => {
  if (!shift) return 0
  return Number(SHIFT_WEIGHT[shift]) || 0
}

export const normalizeShift = (value, defaultShift = SHIFT_FULL) => {
  const raw = String(value || '').trim().toLowerCase()
  if (raw === SHIFT_AM || raw === SHIFT_PM || raw === SHIFT_FULL) return raw
  return defaultShift
}

export const nextShiftInCycle = (current) => {
  if (!current) return SHIFT_FULL
  const idx = SHIFT_CYCLE.indexOf(current)
  if (idx < 0) return SHIFT_FULL
  if (idx >= SHIFT_CYCLE.length - 1) return null
  return SHIFT_CYCLE[idx + 1]
}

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

/**
 * Ca phải nằm trong khung giờ của việc (chốt 2026-10-30, mirror backend services/shift_day_weight.py):
 * chỉ ràng buộc ngày đầu / cuối — ca Sáng = việc bắt đầu trước giờ nghỉ trưa, ca Chiều = kết thúc sau hết
 * nghỉ trưa (mốc theo Cài đặt OT của ngày đó — utils/workCalendar.lunchBounds, 2026-11-19),
 * chạm cả hai buổi = N; nằm gọn giờ nghỉ trưa = S hoặc C. Giờ 00:00 = không ghi giờ (không ràng buộc);
 * giờ kết thúc không sau giờ bắt đầu = không ràng buộc.
 */
// Mốc ca theo Cài đặt OT (nghỉ trưa) — xem utils/workCalendar.js

const minutesOf = (d) => d.hour() * 60 + d.minute()
const hasClock = (d) => d.hour() !== 0 || d.minute() !== 0 || d.second() !== 0

/** { startMin, endMin } của việc trong ngày workDateStr; null = không ràng buộc. */
export const dayTimeBounds = (workDateStr, rangeStart, rangeEnd) => {
  const s = rangeStart ? dayjs(rangeStart) : null
  const e = rangeEnd ? dayjs(rangeEnd) : null
  const startMin = s?.isValid() && s.isSame(workDateStr, 'day') && hasClock(s) ? minutesOf(s) : null
  const endMin =
    e?.isValid() && e.isSame(workDateStr, 'day') && hasClock(e) && (!s?.isValid() || e.isAfter(s))
      ? minutesOf(e)
      : null
  return { startMin, endMin }
}

/** Set các ca hợp lệ của một ngày theo khung giờ của việc. */
export const allowedShiftsForWorkDate = (workDateStr, rangeStart, rangeEnd) => {
  const { startMin, endMin } = dayTimeBounds(workDateStr, rangeStart, rangeEnd)
  if (startMin == null && endMin == null) return new Set([SHIFT_FULL, SHIFT_AM, SHIFT_PM])
  const [morningBefore, afternoonAfter] = lunchBounds(workDateStr)
  const morning = startMin == null || startMin < morningBefore
  const afternoon = endMin == null || endMin > afternoonAfter
  if (!morning && !afternoon) return new Set([SHIFT_AM, SHIFT_PM])
  const allowed = new Set()
  if (morning) allowed.add(SHIFT_AM)
  if (afternoon) allowed.add(SHIFT_PM)
  if (morning && afternoon) allowed.add(SHIFT_FULL)
  return allowed
}

/** Đưa ca về ca hợp lệ gần nhất (N → nửa buổi còn lại, S ↔ C). */
export const fitShift = (shift, allowed) => {
  if (!shift || allowed.has(shift)) return shift
  if (allowed.has(SHIFT_FULL)) return SHIFT_FULL
  return allowed.has(SHIFT_AM) ? SHIFT_AM : SHIFT_PM
}

/** Câu giải thích vì sao ngày bị giới hạn ca, null nếu không giới hạn. */
export const shiftWindowHint = (workDateStr, rangeStart, rangeEnd) => {
  const allowed = allowedShiftsForWorkDate(workDateStr, rangeStart, rangeEnd)
  if (allowed.has(SHIFT_FULL)) return null
  const { startMin, endMin } = dayTimeBounds(workDateStr, rangeStart, rangeEnd)
  const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  const parts = []
  const [morningBefore, afternoonAfter] = lunchBounds(workDateStr)
  if (startMin != null && startMin >= morningBefore) parts.push(`bắt đầu ${fmt(startMin)}`)
  if (endMin != null && endMin <= afternoonAfter) parts.push(`kết thúc ${fmt(endMin)}`)
  const only = [SHIFT_FULL, SHIFT_AM, SHIFT_PM].filter((x) => allowed.has(x)).map((x) => SHIFT_LABEL_FULL[x])
  return `Việc ${parts.join(', ')} — chỉ ca ${only.join(' / ')}`
}

/** Sửa ca các ô ngày đầu / cuối không còn hợp lệ. Trả { next, changed }. */
export const fitCheckedToWindow = (checkedMap, rangeStart, rangeEnd) => {
  let changed = 0
  const next = new Map()
  ;(checkedMap || new Map()).forEach((row, uid) => {
    if (!isShiftMap(row)) {
      next.set(uid, row)
      return
    }
    const fitted = new Map()
    row.forEach((shift, d) => {
      const f = fitShift(shift, allowedShiftsForWorkDate(d, rangeStart, rangeEnd))
      if (f !== shift) changed += 1
      fitted.set(d, f)
    })
    next.set(uid, fitted)
  })
  return { next: changed ? next : checkedMap, changed }
}

export const weightForWorkDate = (workDateStr, rangeStart, rangeEnd) =>
  weightFromShift(inferShiftForWorkDate(workDateStr, rangeStart, rangeEnd))

/** Ca mặc định cho một ngày: rộng nhất trong các ca hợp lệ (N > S > C). */
export const inferShiftForWorkDate = (workDateStr, rangeStart, rangeEnd) => {
  const allowed = allowedShiftsForWorkDate(workDateStr, rangeStart, rangeEnd)
  if (allowed.has(SHIFT_FULL)) return SHIFT_FULL
  return allowed.has(SHIFT_AM) ? SHIFT_AM : SHIFT_PM
}

/** Format số ngày công (0.5, 1, 1.5...) bỏ số 0 thừa. */
export const formatPersonDaysNumber = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  const rounded = Math.round(n * 100) / 100
  if (Number.isInteger(rounded)) return String(rounded)
  return String(rounded).replace(/\.?0+$/, '')
}

const isShiftMap = (value) => value instanceof Map

/** Lấy shift của user×ngày từ Map (hỗ trợ legacy Set). */
export const getCellShift = (checkedMap, userId, dateStr) => {
  const row = checkedMap?.get(Number(userId)) ?? checkedMap?.get(userId)
  if (!row) return null
  if (isShiftMap(row)) return row.get(dateStr) || null
  if (row instanceof Set) return row.has(dateStr) ? SHIFT_FULL : null
  return null
}

/** Map(userId -> Map(date -> shift)) → payload days API. */
export const gridToDaysPayload = (dateColumns, rowUserIds, checkedMap) =>
  dateColumns.map((workDate) => {
    const assignments = []
    ;(rowUserIds || []).forEach((uid) => {
      const shift = getCellShift(checkedMap, uid, workDate)
      if (!shift) return
      assignments.push({ user_id: Number(uid), shift })
    })
    return {
      work_date: workDate,
      assignments,
      user_ids: assignments.map((a) => a.user_id),
    }
  })

/** Union user ids có ít nhất một ngày được gán ca. */
export const unionUserIdsFromChecked = (checkedMap) => {
  const ids = []
  ;(checkedMap || new Map()).forEach((dates, uid) => {
    if (!dates) return
    if (isShiftMap(dates) && dates.size > 0) ids.push(Number(uid))
    else if (dates instanceof Set && dates.size > 0) ids.push(Number(uid))
  })
  return ids.sort((a, b) => a - b)
}

/** Hydrate Map từ API days (assignments hoặc user_ids). */
export const daysToCheckedMap = (days = [], { rangeStart, rangeEnd } = {}) => {
  const map = new Map()
  ;(days || []).forEach((day) => {
    const workDate = day?.work_date
    if (!workDate) return
    const defaultShift = inferShiftForWorkDate(workDate, rangeStart, rangeEnd || rangeStart)
    const items =
      Array.isArray(day.assignments) && day.assignments.length
        ? day.assignments
        : (day.user_ids || []).map((uid) => ({ user_id: uid, shift: defaultShift }))
    items.forEach((item) => {
      const id = Number(item?.user_id ?? item?.id ?? item)
      if (!Number.isFinite(id)) return
      const shift = normalizeShift(item?.shift, defaultShift)
      if (!map.has(id)) map.set(id, new Map())
      map.get(id).set(workDate, shift)
    })
  })
  return map
}

/**
 * Seed hàng NV trên lưới.
 * - Không truyền defaultShiftOrFn / truyền null: ô ngày để trống.
 * - Truyền string | (dateStr) => shift: gán ca cho mọi ngày trong khoảng.
 */
export const seedCheckedForRange = (userIds, dateColumns, defaultShiftOrFn = null) => {
  const map = new Map()
  ;(userIds || []).forEach((uid) => {
    const id = Number(uid)
    if (!Number.isFinite(id)) return
    const dateMap = new Map()
    if (defaultShiftOrFn != null) {
      ;(dateColumns || []).forEach((d) => {
        const raw =
          typeof defaultShiftOrFn === 'function'
            ? defaultShiftOrFn(d)
            : defaultShiftOrFn
        const shift = normalizeShift(raw, null)
        if (shift) dateMap.set(d, shift)
      })
    }
    map.set(id, dateMap)
  })
  return map
}

/** Giữ ca trong giao khoảng ngày mới khi đổi start/end. */
export const pruneCheckedToDates = (checkedMap, dateColumns) => {
  const allowed = new Set(dateColumns)
  const next = new Map()
  ;(checkedMap || new Map()).forEach((dates, uid) => {
    if (isShiftMap(dates)) {
      const kept = new Map()
      dates.forEach((shift, d) => {
        if (allowed.has(d) && shift) kept.set(d, shift)
      })
      if (kept.size) next.set(Number(uid), kept)
      return
    }
    if (dates instanceof Set) {
      const kept = new Map()
      ;[...dates].forEach((d) => {
        if (allowed.has(d)) kept.set(d, SHIFT_FULL)
      })
      if (kept.size) next.set(Number(uid), kept)
    }
  })
  return next
}

export const hasAnyDailyAssignment = (checkedMap) => {
  for (const dates of (checkedMap || new Map()).values()) {
    if (isShiftMap(dates) && dates.size > 0) return true
    if (dates instanceof Set && dates.size > 0) return true
  }
  return false
}

/** Liệt kê assignment có shift từ days API. */
export const assignmentsFromStaffingDays = (days = []) => {
  const rows = []
  ;(days || []).forEach((day) => {
    const workDate = day?.work_date
    if (!workDate) return
    const items =
      Array.isArray(day.assignments) && day.assignments.length
        ? day.assignments
        : (day.users || []).map((u) => ({
            user_id: u.id,
            shift: u.shift || SHIFT_FULL,
            name: u.name,
          }))
    if (items.length) {
      items.forEach((item) => {
        const userId = Number(item.user_id ?? item.id)
        if (!Number.isFinite(userId)) return
        const shift = normalizeShift(item.shift)
        rows.push({
          workDate,
          userId,
          shift,
          name: item.name || '',
          weight: weightFromShift(shift),
          personDays: weightFromShift(shift),
        })
      })
      return
    }
    ;(day.user_ids || []).forEach((uid) => {
      const userId = Number(uid)
      if (!Number.isFinite(userId)) return
      rows.push({
        workDate,
        userId,
        shift: SHIFT_FULL,
        name: '',
        weight: 1,
        personDays: 1,
      })
    })
  })
  return rows
}

/**
 * Tính tổng ngày công từ days (ưu tiên shift từng NV).
 */
export const sumPersonDaysWithShift = (days = [], rangeStart, rangeEnd) => {
  const assignmentRows = assignmentsFromStaffingDays(days)
  if (assignmentRows.length) {
    const byDate = new Map()
    assignmentRows.forEach((row) => {
      if (!byDate.has(row.workDate)) {
        byDate.set(row.workDate, { workDate: row.workDate, headcount: 0, personDays: 0, assignments: [] })
      }
      const bucket = byDate.get(row.workDate)
      bucket.headcount += 1
      bucket.personDays += row.personDays
      bucket.assignments.push(row)
    })
    const dayRows = [...byDate.values()]
      .map((d) => ({
        ...d,
        personDays: Math.round(d.personDays * 100) / 100,
        weight: d.headcount > 0 ? Math.round((d.personDays / d.headcount) * 100) / 100 : 0,
      }))
      .sort((a, b) => String(a.workDate).localeCompare(String(b.workDate)))
    const totalPersonDays =
      Math.round(dayRows.reduce((sum, r) => sum + r.personDays, 0) * 100) / 100
    return { totalPersonDays, dayRows, assignmentRows }
  }

  // Fallback legacy: headcount × weight theo thời gian Task
  const legacy = (days || [])
    .map((day) => {
      const workDate = day?.work_date
      const headcount =
        typeof day?.headcount === 'number' && day.headcount > 0
          ? day.headcount
          : (day?.user_ids || []).filter(Boolean).length
      if (!workDate || headcount <= 0) return null
      const weight = weightForWorkDate(workDate, rangeStart, rangeEnd || rangeStart)
      return {
        workDate,
        headcount,
        weight,
        personDays: Math.round(headcount * weight * 100) / 100,
      }
    })
    .filter(Boolean)
  const totalPersonDays =
    Math.round(legacy.reduce((sum, r) => sum + r.personDays, 0) * 100) / 100
  return { totalPersonDays, dayRows: legacy, assignmentRows: [] }
}

/**
 * Thống kê ngày công từ daily_staffing API (hoặc ước tính legacy).
 */
export const formatStaffingLaborStats = (dailyStaffing, opts = {}) => {
  const summary = dailyStaffing?.staffing_summary
  const days = dailyStaffing?.days
  const rangeStart = opts.startDate
  const rangeEnd = opts.endDate || opts.startDate
  const { totalPersonDays: fromDaysTotal, dayRows, assignmentRows } = sumPersonDaysWithShift(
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
    return {
      totalPersonDays: total,
      headcountLabel,
      isEstimate: false,
      totalLabel: `${formatPersonDaysNumber(total)} ngày công`,
      headcountDisplay: headcountLabel,
      note: null,
      dayRows,
      assignmentRows,
    }
  }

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
    assignmentRows: [],
  }
}
