import dayjs from 'dayjs'

export const DEFAULT_BUSINESS_HOUR_START = 8
export const DEFAULT_BUSINESS_HOUR_END = 17
export const DEFAULT_AFTER_HOURS_GRACE_MINUTES = 60
export const DEFAULT_OFF_WEEKDAYS = [0]
export const DEFAULT_LUNCH_BREAK_MINUTES = 90
export const DEFAULT_AUTO_BREAK_MIN_OT_MINUTES = 360
export const OT_ELIGIBLE_DEPARTMENT = 'kỹ thuật'
export const EXTERNAL_TEAM_DEPARTMENT = 'đội ngoài'

let workScheduleConfig = {
  businessHourStart: DEFAULT_BUSINESS_HOUR_START,
  businessHourEnd: DEFAULT_BUSINESS_HOUR_END,
  afterHoursGraceMinutes: DEFAULT_AFTER_HOURS_GRACE_MINUTES,
  saturdayOff: false,
  sundayOff: true,
  offWeekdays: [...DEFAULT_OFF_WEEKDAYS],
  defaultLunchBreakMinutes: DEFAULT_LUNCH_BREAK_MINUTES,
  autoBreakMinOtMinutes: DEFAULT_AUTO_BREAK_MIN_OT_MINUTES,
}

export function getDefaultWorkScheduleConfig() {
  return {
    businessHourStart: DEFAULT_BUSINESS_HOUR_START,
    businessHourEnd: DEFAULT_BUSINESS_HOUR_END,
    afterHoursGraceMinutes: DEFAULT_AFTER_HOURS_GRACE_MINUTES,
    saturdayOff: false,
    sundayOff: true,
    offWeekdays: [...DEFAULT_OFF_WEEKDAYS],
    defaultLunchBreakMinutes: DEFAULT_LUNCH_BREAK_MINUTES,
    autoBreakMinOtMinutes: DEFAULT_AUTO_BREAK_MIN_OT_MINUTES,
  }
}

function normalizeGraceMinutes(value, fallback = DEFAULT_AFTER_HOURS_GRACE_MINUTES) {
  const n = parseInt(value, 10)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return n
}

function sanitizeOffWeekdays(days) {
  if (!Array.isArray(days)) return [...DEFAULT_OFF_WEEKDAYS]
  const normalized = [...new Set(days
    .map((d) => parseInt(d, 10))
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))]
  return normalized.length ? normalized : [...DEFAULT_OFF_WEEKDAYS]
}

export function getWorkScheduleConfig() {
  return { ...workScheduleConfig, offWeekdays: [...(workScheduleConfig.offWeekdays || DEFAULT_OFF_WEEKDAYS)] }
}

export function setWorkScheduleConfig(config) {
  if (!config) return
  const saturdayOff = config.saturdayOff === true
  const sundayOff = config.sundayOff ?? workScheduleConfig.sundayOff ?? true
  const afterHoursGraceMinutes = normalizeGraceMinutes(
    config.afterHoursGraceMinutes,
    workScheduleConfig.afterHoursGraceMinutes ?? DEFAULT_AFTER_HOURS_GRACE_MINUTES,
  )
  const defaultLunchBreakMinutes = normalizeNonNegInt(
    config.defaultLunchBreakMinutes,
    workScheduleConfig.defaultLunchBreakMinutes ?? DEFAULT_LUNCH_BREAK_MINUTES,
  )
  const autoBreakMinOtMinutes = normalizeNonNegInt(
    config.autoBreakMinOtMinutes,
    workScheduleConfig.autoBreakMinOtMinutes ?? DEFAULT_AUTO_BREAK_MIN_OT_MINUTES,
  )
  const offWeekdays = Array.isArray(config.offWeekdays)
    ? sanitizeOffWeekdays(config.offWeekdays)
    : buildOffWeekdays(saturdayOff, sundayOff)

  workScheduleConfig = {
    businessHourStart: config.businessHourStart ?? workScheduleConfig.businessHourStart,
    businessHourEnd: config.businessHourEnd ?? workScheduleConfig.businessHourEnd,
    afterHoursGraceMinutes,
    saturdayOff,
    sundayOff,
    offWeekdays,
    defaultLunchBreakMinutes,
    autoBreakMinOtMinutes,
  }
}

function buildOffWeekdays(saturdayOff, sundayOff) {
  const days = []
  if (sundayOff !== false) days.push(0)
  if (saturdayOff === true) days.push(6)
  return days
}

function normalizeNonNegInt(value, fallback = 0) {
  const n = parseInt(value, 10)
  if (!Number.isFinite(n) || n < 0) return fallback
  return n
}

export function normalizeDepartment(department) {
  return String(department || '').trim().toLowerCase()
}

/** Đội ngoài — không gắn OT trên Lịch công tác / tab OT. */
export function isExternalTeamDepartment(department) {
  return normalizeDepartment(department) === EXTERNAL_TEAM_DEPARTMENT
}

/** Chỉ phòng Kỹ thuật được tính OT. */
export function isOtEligibleDepartment(department) {
  return normalizeDepartment(department) === OT_ELIGIBLE_DEPARTMENT
}

/** True nếu trong danh sách NV có ít nhất 1 người thuộc Kỹ thuật.
 *  Chỉ trả false khi biết chắc toàn bộ assignee là Đội ngoài (không có Kỹ thuật).
 *  Thiếu thông tin phòng ban → true (BE vẫn lọc khi sync).
 */
export function hasOtEligibleAssignee(userIds, usersById) {
  const ids = Array.isArray(userIds) ? userIds : []
  if (!ids.length) return false
  const map = usersById && typeof usersById === 'object' ? usersById : {}
  let knownEligible = 0
  let knownExternal = 0
  let unknown = 0
  ids.forEach((id) => {
    const u = map[id] || map[String(id)]
    if (!u) {
      unknown += 1
      return
    }
    if (isOtEligibleDepartment(u.department)) knownEligible += 1
    else if (isExternalTeamDepartment(u.department)) knownExternal += 1
    else unknown += 1
  })
  if (knownEligible > 0) return true
  if (knownExternal > 0 && knownEligible === 0 && unknown === 0) return false
  return true
}

/** @deprecated dùng getWorkScheduleConfig().businessHourStart */
export const BUSINESS_HOUR_START = DEFAULT_BUSINESS_HOUR_START
/** @deprecated dùng getWorkScheduleConfig().businessHourEnd */
export const BUSINESS_HOUR_END = DEFAULT_BUSINESS_HOUR_END

function parseHourFromTimeValue(value) {
  if (value == null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const s = String(value)
  const match = s.match(/^(\d{1,2})/)
  if (match) return parseInt(match[1], 10)
  const d = dayjs(s, ['HH:mm:ss', 'HH:mm'], true)
  return d.isValid() ? d.hour() : null
}

export function parseWorkScheduleSettingsFromApi(data) {
  if (!data) return getDefaultWorkScheduleConfig()
  const start = parseHourFromTimeValue(data.business_hour_start)
  const end = parseHourFromTimeValue(data.business_hour_end)
  const afterHoursGraceMinutes = normalizeGraceMinutes(data.after_hours_grace_minutes)
  const saturdayOff = data.saturday_off === true
  const sundayOff = data.sunday_off !== false
  const defaultLunchBreakMinutes = normalizeNonNegInt(
    data.default_lunch_break_minutes,
    DEFAULT_LUNCH_BREAK_MINUTES,
  )
  const autoBreakMinOtMinutes = normalizeNonNegInt(
    data.auto_break_min_ot_minutes,
    DEFAULT_AUTO_BREAK_MIN_OT_MINUTES,
  )
  return {
    businessHourStart: start ?? DEFAULT_BUSINESS_HOUR_START,
    businessHourEnd: end ?? DEFAULT_BUSINESS_HOUR_END,
    afterHoursGraceMinutes,
    saturdayOff,
    sundayOff,
    offWeekdays: buildOffWeekdays(saturdayOff, sundayOff),
    defaultLunchBreakMinutes,
    autoBreakMinOtMinutes,
  }
}

export function formatHourForApi(hour) {
  const h = Math.max(0, Math.min(23, parseInt(hour, 10) || 0))
  return `${String(h).padStart(2, '0')}:00:00`
}

import { hasPermission } from './permissions'

export function canManageOvertime(user) {
  if (!user) return false
  // Khớp backend overtime_utils.user_can_manage_overtime — theo ma trận, không theo mã vai trò
  return (
    hasPermission(user, 'hr_schedule', 'edit') ||
    hasPermission(user, 'hr_attendance', 'edit') ||
    hasPermission(user, 'hr_attendance', 'create') ||
    hasPermission(user, 'hr_attendance', 'view') ||
    hasPermission(user, 'assignments_maintenance', 'edit')
  )
}

export function normalizeDateSet(raw) {
  if (raw == null) return new Set()
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string' && raw.trim()
      ? [raw]
      : []
  const set = new Set()
  arr.forEach((d) => {
    if (d == null) return
    let parsed
    if (typeof d === 'string') {
      const dateStr = d.length >= 10 ? d.slice(0, 10) : d
      parsed = dayjs(dateStr)
    } else if (typeof d === 'object' && d.date) {
      parsed = dayjs(d.date)
    } else {
      parsed = dayjs(d)
    }
    if (parsed.isValid()) set.add(parsed.format('YYYY-MM-DD'))
  })
  return set
}

export function normalizeDateList(raw) {
  return [...normalizeDateSet(raw)].sort()
}

export function isSundayDate(dateInput, config = workScheduleConfig) {
  const d = dayjs(dateInput)
  return d.isValid() && d.day() === 0 && (config.offWeekdays ?? DEFAULT_OFF_WEEKDAYS).includes(0)
}

export function isSaturdayDate(dateInput, config = workScheduleConfig) {
  const d = dayjs(dateInput)
  return d.isValid() && d.day() === 6 && (config.offWeekdays ?? DEFAULT_OFF_WEEKDAYS).includes(6)
}

/** Ngày nghỉ theo cài đặt (mặc định chỉ Chủ nhật). */
export function isOffDayDate(dateInput, config = workScheduleConfig) {
  const d = dayjs(dateInput)
  if (!d.isValid()) return false
  const offDays = config.offWeekdays ?? DEFAULT_OFF_WEEKDAYS
  return offDays.includes(d.day())
}

/** Thứ 2 – Thứ 7 (ngày hành chính khi T7 không đánh dấu nghỉ) */
export function isBusinessDayDate(dateInput, config = workScheduleConfig) {
  const d = dayjs(dateInput)
  if (!d.isValid()) return false
  return !isOffDayDate(d, config)
}

/** @deprecated dùng isBusinessDayDate */
export function isWeekdayDate(dateInput, config = workScheduleConfig) {
  return isBusinessDayDate(dateInput, config)
}

export function getOffDayLabel(dateInput, config = workScheduleConfig) {
  if (isSundayDate(dateInput, config)) return 'Chủ nhật'
  if (isSaturdayDate(dateInput, config)) return 'Thứ Bảy'
  return ''
}

function hasMeaningfulTime(dateInput) {
  if (dateInput == null || dateInput === '') return false
  const s = String(dateInput)
  if (!s.includes('T') && !s.includes(':')) return false
  // Prefer wall-clock in ISO string (tránh lệch UTC → local khi gắn OT)
  if (/T\d{1,2}:\d{2}/.test(s)) return true
  const d = dayjs(dateInput)
  if (!d.isValid()) return false
  return d.hour() !== 0 || d.minute() !== 0
}

/** Lấy phút trong ngày từ HH:mm trên chuỗi ISO (ưu tiên), tránh lệch múi giờ. */
function extractClockMinutes(dateInput) {
  if (dateInput == null || dateInput === '') return null
  const s = String(dateInput)
  const m = s.match(/T(\d{1,2}):(\d{2})/)
  if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10)
  const d = dayjs(dateInput)
  if (!d.isValid()) return null
  return d.hour() * 60 + d.minute()
}

function formatMinutesAsTime(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
}

function getAfterHoursThresholdMinutes(config = workScheduleConfig) {
  const endHour = config.businessHourEnd ?? DEFAULT_BUSINESS_HOUR_END
  const grace = normalizeGraceMinutes(config.afterHoursGraceMinutes, DEFAULT_AFTER_HOURS_GRACE_MINUTES)
  return (endHour * 60) + grace
}

export function getAfterHoursThresholdLabel(config = workScheduleConfig) {
  return formatMinutesAsTime(getAfterHoursThresholdMinutes(config))
}

/**
 * Ngoài giờ ngày hành chính:
 * - Trước giờ bắt đầu HC: tính ngay
 * - Sau giờ kết thúc HC: chỉ tính khi vượt mốc + grace (mặc định từ 18:00 nếu HC kết thúc 17:00)
 * - Trong khung HC (kể cả kết thúc đúng giờ HC): không tính OT
 */
export function isOutsideBusinessHours(rowStart, rowEnd, config = workScheduleConfig) {
  const startHour = config.businessHourStart ?? DEFAULT_BUSINESS_HOUR_START
  const endHour = config.businessHourEnd ?? DEFAULT_BUSINESS_HOUR_END
  const startBoundary = startHour * 60
  const businessEndBoundary = endHour * 60
  const afterHoursThreshold = getAfterHoursThresholdMinutes(config)
  const startHasTime = hasMeaningfulTime(rowStart)
  const endHasTime = hasMeaningfulTime(rowEnd)

  if (!startHasTime && !endHasTime) return false

  const startMinutes = startHasTime ? extractClockMinutes(rowStart) : null
  const endMinutes = endHasTime ? extractClockMinutes(rowEnd) : null

  // Cùng ngày tường / khoảng hợp lệ nằm trọn trong khung HC → không OT
  if (
    startMinutes != null
    && endMinutes != null
    && endMinutes >= startMinutes
    && startMinutes >= startBoundary
    && endMinutes <= businessEndBoundary
  ) {
    return false
  }

  if (startMinutes != null) {
    if (startMinutes < startBoundary || startMinutes >= afterHoursThreshold) return true
  }

  if (endMinutes != null) {
    if (endMinutes < startBoundary || endMinutes >= afterHoursThreshold) return true
  }

  // Dải giờ bị đảo (thường khi tách ngày) => ngoài giờ
  if (startMinutes != null && endMinutes != null && endMinutes < startMinutes) {
    return true
  }

  return false
}

/**
 * Tính ngoài giờ cho một dòng lịch (một ngày).
 * - Chủ nhật (và T7 nếu bật cài đặt): luôn ngoài giờ (trừ khi đã Xóa ghi chú / ot_cleared)
 * - Thứ 2–Thứ 7 (T7 là ngày HC): ngoài giờ nếu giờ thực hiện ngoài khung HC
 * - overtime_dates chỉ tính OT khi có Khoản TG (time_from + time_to) — tránh OT ảo từ dữ liệu cũ
 * - otEligible=false (vd. chỉ Đội ngoài / tạm ngưng): không gắn OT
 */
export function isOtClearedNote(notes, dayStr) {
  if (!notes || typeof notes !== 'object' || !dayStr) return false
  const raw = notes[dayStr]
  if (!raw || typeof raw !== 'object') return false
  return raw.ot_cleared === true || raw.suppress_ot === true
}

export function buildOtClearedNotePayload() {
  return { ot_cleared: true }
}

export function computeRowOvertime({
  dayDate,
  dayStr,
  rowStart,
  rowEnd,
  overtimeDates,
  overtimeDateNotes,
  otEligible = true,
  config = workScheduleConfig,
}) {
  if (otEligible === false) {
    return { is_overtime: false, overtime_reason: null, shouldHide: false }
  }

  // Nút «Xóa ghi chú» — chặn mọi OT (tay + tự động) cho ngày này
  if (dayStr && isOtClearedNote(overtimeDateNotes, dayStr)) {
    return { is_overtime: false, overtime_reason: null, shouldHide: false }
  }

  const offDay = isOffDayDate(dayDate, config)
  const weekendOvertime = offDay
  const afterHours = isBusinessDayDate(dayDate, config) && isOutsideBusinessHours(rowStart, rowEnd, config)
  // Chỉ OT thủ công khi có Khoản TG thật (không dùng overtime_dates trống)
  const manualOvertime = Boolean(
    dayStr
    && normalizeDateSet(overtimeDates).has(dayStr)
    && hasKhoanOvertimeNote(overtimeDateNotes, dayStr),
  )

  const is_overtime = weekendOvertime || afterHours || manualOvertime

  let overtime_reason = null
  if (weekendOvertime) {
    overtime_reason = isSundayDate(dayDate, config) ? 'sunday' : 'saturday'
  } else if (afterHours) {
    overtime_reason = 'after_hours'
  } else if (manualOvertime) {
    overtime_reason = 'manual'
  }

  return { is_overtime, overtime_reason, shouldHide: false }
}

export function formatOvertimeNoteEntry(raw) {
  if (raw == null || raw === '') return null
  if (typeof raw === 'object' && (raw.ot_cleared === true || raw.suppress_ot === true)) {
    return null
  }
  if (typeof raw === 'string') return raw.trim() || null
  if (typeof raw === 'object') {
    const from = raw.time_from || raw.from || ''
    const to = raw.time_to || raw.to || ''
    const note = raw.note || raw.text || ''
    const breakMinutes = raw.break_minutes ?? raw.break_mins
    const breakPart = (breakMinutes != null && Number(breakMinutes) > 0)
      ? ` nghỉ ${breakMinutes}p`
      : ''
    if (from && to) {
      return `${from}–${to}${breakPart}${note ? ` (${note})` : ''}`
    }
    return (typeof note === 'string' ? note.trim() : '') || null
  }
  return null
}

export function getOvertimeNoteForDay(notes, dayStr) {
  if (!notes || typeof notes !== 'object' || !dayStr) return null
  return formatOvertimeNoteEntry(notes[dayStr])
}

/**
 * Loại bỏ OT thứ 7 tự động từ dữ liệu cũ, nhưng vẫn giữ thứ 7 nếu có Khoản ngoài giờ (time_from + time_to).
 * Khi T7 được cấu hình là ngày nghỉ (saturdayOff): giữ nguyên overtime_dates.
 */
export function hasKhoanOvertimeNote(notes, dayStr) {
  if (!notes || typeof notes !== 'object' || !dayStr) return false
  if (isOtClearedNote(notes, dayStr)) return false
  const raw = notes[dayStr]
  if (raw == null || raw === '') return false
  if (typeof raw === 'string') {
    return Boolean(parseTimePeriodString(raw))
  }
  if (typeof raw === 'object') {
    const from = raw.time_from || raw.from || ''
    const to = raw.time_to || raw.to || ''
    return Boolean(from && to)
  }
  return false
}

export function sanitizeSaturdayOvertimeDates(rawDates, notes = {}, config = workScheduleConfig) {
  if (config.saturdayOff === true) {
    return normalizeDateList(rawDates)
  }
  const notesMap = notes && typeof notes === 'object' ? notes : {}
  return normalizeDateList(rawDates).filter((d) => {
    const day = dayjs(d)
    if (!day.isValid() || day.day() !== 6) return true
    // Chỉ giữ T7 khi có Khoản TG thật — bỏ dấu OT T7 cũ / ghi chú rỗng
    return hasKhoanOvertimeNote(notesMap, d)
  })
}

export function buildOvertimeNotePayload({ timeFrom, timeTo, note, breakMinutes, breakMode }) {
  const mode = ['auto', 'manual', 'none'].includes(breakMode) ? breakMode : 'auto'
  const payload = {
    time_from: timeFrom,
    time_to: timeTo,
    note: note || '',
    break_mode: mode,
  }
  if (mode === 'manual') {
    payload.break_minutes = Math.max(0, parseInt(breakMinutes, 10) || 0)
  } else if (mode === 'none') {
    payload.break_minutes = 0
  } else if (breakMinutes != null && breakMinutes !== '') {
    payload.break_minutes = Math.max(0, parseInt(breakMinutes, 10) || 0)
  }
  return payload
}

/** Gợi ý trên form khoản OT: giờ kết thúc sớm hơn giờ bắt đầu = sang sáng hôm sau. */
export const OVERNIGHT_RANGE_HINT =
  'Nếu giờ kết thúc sớm hơn giờ bắt đầu (vd. 22:00–02:00) thì tính sang sáng hôm sau.'

function clockMinutes(value) {
  if (value == null || value === '') return null
  if (dayjs.isDayjs?.(value) || (value && typeof value.hour === 'function')) {
    return value.hour() * 60 + value.minute()
  }
  const m = String(value).match(/^(\d{1,2}):(\d{2})/)
  if (!m) return null
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10)
}

function toDayjsClock(value) {
  if (value == null || value === '') return null
  if (dayjs.isDayjs?.(value) || (value && typeof value.hour === 'function' && typeof value.add === 'function')) {
    return value.second(0).millisecond(0)
  }
  const m = String(value).match(/^(\d{1,2}):(\d{2})/)
  if (!m) return null
  return dayjs().hour(parseInt(m[1], 10)).minute(parseInt(m[2], 10)).second(0).millisecond(0)
}

/** True khi mốc kết thúc đứng trước mốc bắt đầu trong cùng ngày lịch (vd. 22:00 → 02:00). */
export function isOvernightRange(timeFrom, timeTo) {
  const start = clockMinutes(timeFrom)
  const end = clockMinutes(timeTo)
  if (start == null || end == null) return false
  return end < start
}

/**
 * Cặp dayjs cho TimePicker.RangePicker.
 * Qua đêm thì giờ kết thúc nằm ở ngày hôm sau để ô chọn không đảo thứ tự.
 */
export function toTimeRangeValue(timeFrom, timeTo) {
  const start = toDayjsClock(timeFrom)
  let end = toDayjsClock(timeTo)
  if (!start || !end) return null
  if (isOvernightRange(start, end)) end = end.add(1, 'day')
  return [start, end]
}

/** Phút giữa hai mốc HH:mm (hỗ trợ qua đêm). */
export function minutesBetweenHhmm(timeFrom, timeTo) {
  const start = clockMinutes(timeFrom)
  const end = clockMinutes(timeTo)
  if (start == null || end == null) return 0
  const endMinutes = end < start ? end + 24 * 60 : end
  return Math.max(endMinutes - start, 0)
}

export function formatOtPreviewLabel(preview, { prefix = 'OT thực tế', fractionDigits = null } = {}) {
  if (!preview) return ''
  const fmt = (n) => (fractionDigits == null ? String(n) : Number(n).toFixed(fractionDigits))
  const base = `${prefix}: ${fmt(preview.otHours)}h (gộp ${fmt(preview.grossHours)}h − nghỉ ${preview.breakMinutes}p)`
  return preview.overnight ? `${base}. Qua đêm — tính sang sáng hôm sau.` : base
}

export function resolveBreakMinutes({
  timeFrom,
  timeTo,
  breakMode = 'auto',
  breakMinutes = 0,
  isOffDay = false,
  config = workScheduleConfig,
}) {
  const gross = minutesBetweenHhmm(timeFrom, timeTo)
  if (gross <= 0) return 0
  const mode = ['auto', 'manual', 'none'].includes(breakMode) ? breakMode : 'auto'
  if (mode === 'none') return 0
  if (mode === 'manual') return Math.min(Math.max(0, parseInt(breakMinutes, 10) || 0), gross)

  if (!isOffDay) return 0
  const lunch = config.defaultLunchBreakMinutes ?? DEFAULT_LUNCH_BREAK_MINUTES
  const minOt = config.autoBreakMinOtMinutes ?? DEFAULT_AUTO_BREAK_MIN_OT_MINUTES
  const startH = config.businessHourStart ?? DEFAULT_BUSINESS_HOUR_START
  const endH = config.businessHourEnd ?? DEFAULT_BUSINESS_HOUR_END
  const parseM = (v) => {
    if (dayjs.isDayjs?.(v) || (v && typeof v.hour === 'function')) return v.hour() * 60 + v.minute()
    const m = String(v).match(/^(\d{1,2}):(\d{2})/)
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null
  }
  let fromM = parseM(timeFrom)
  let toM = parseM(timeTo)
  if (fromM == null || toM == null) return 0
  if (toM < fromM) toM += 24 * 60
  const coversFull = fromM <= startH * 60 && toM >= endH * 60
  if (coversFull || gross >= minOt) return Math.min(lunch, gross)
  return 0
}

export function previewOtHours({
  timeFrom,
  timeTo,
  breakMode = 'auto',
  breakMinutes = 0,
  isOffDay = false,
  config = workScheduleConfig,
}) {
  const grossM = minutesBetweenHhmm(timeFrom, timeTo)
  const breakM = resolveBreakMinutes({
    timeFrom, timeTo, breakMode, breakMinutes, isOffDay, config,
  })
  const otM = Math.max(grossM - breakM, 0)
  return {
    grossHours: Math.round((grossM / 60) * 100) / 100,
    breakMinutes: breakM,
    otHours: Math.round((otM / 60) * 100) / 100,
    overnight: isOvernightRange(timeFrom, timeTo),
  }
}

export function formatBusinessTimePeriod(config = workScheduleConfig) {
  const start = config.businessHourStart ?? DEFAULT_BUSINESS_HOUR_START
  const end = config.businessHourEnd ?? DEFAULT_BUSINESS_HOUR_END
  return `${String(start).padStart(2, '0')}:00–${String(end).padStart(2, '0')}:00`
}

export function isSundayOvertimeRow(record) {
  if (!record) return false
  if (record.overtime_reason === 'sunday') return true
  return isSundayDate(record.execution_date)
}

export function parseTimePeriodString(period) {
  if (!period || period === '-') return null
  const m = String(period).match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/)
  if (!m) return null
  return {
    startH: parseInt(m[1], 10),
    startM: parseInt(m[2], 10),
    endH: parseInt(m[3], 10),
    endM: parseInt(m[4], 10),
  }
}

/** Giá trị khởi tạo form ghi chú ngoài giờ từ dòng lịch (đã lưu hoặc mặc định CN). */
export function getOvertimeNoteFormDefaults(record, config = workScheduleConfig) {
  const ot = getOvertimeExportFields(record, config)
  const parsed = parseTimePeriodString(ot.overtime_time_period)
  const overtimeTimeRange = parsed
    ? toTimeRangeValue(
        `${String(parsed.startH).padStart(2, '0')}:${String(parsed.startM).padStart(2, '0')}`,
        `${String(parsed.endH).padStart(2, '0')}:${String(parsed.endM).padStart(2, '0')}`,
      )
    : null

  let breakMode = 'auto'
  let breakMinutes = config.defaultLunchBreakMinutes ?? DEFAULT_LUNCH_BREAK_MINUTES
  const rawNote = record?.overtime_date_notes?.[record?.execution_date]
    || record?.overtime_note_raw
  if (rawNote && typeof rawNote === 'object') {
    if (['auto', 'manual', 'none'].includes(rawNote.break_mode)) {
      breakMode = rawNote.break_mode
    }
    if (rawNote.break_minutes != null) {
      breakMinutes = parseInt(rawNote.break_minutes, 10) || 0
    }
  } else if (isOffDayDate(record?.execution_date, config)) {
    breakMode = 'auto'
    breakMinutes = config.defaultLunchBreakMinutes ?? DEFAULT_LUNCH_BREAK_MINUTES
  } else {
    breakMode = 'none'
    breakMinutes = 0
  }

  return {
    overtimeTimeRange,
    note: ot.overtime_note_text !== '-' ? ot.overtime_note_text : '',
    breakMode,
    breakMinutes,
  }
}

export const PAUSABLE_WORK_TYPES = new Set(['maintenance', 'incident', 'construction', 'repair', 'project'])

export function selectionCanPause(selectedRows) {
  if (!Array.isArray(selectedRows) || selectedRows.length === 0) return false
  return selectedRows.every((row) => rowIsPausable(row) && row.status !== 'paused')
}

export function selectionCanUnpause(selectedRows) {
  if (!Array.isArray(selectedRows) || selectedRows.length === 0) return false
  return selectedRows.every((row) => rowIsPausable(row) && row.status === 'paused')
}

export function hasManualOvertimeAssignment(record) {
  return Boolean(record?.overtime_note)
}

/** Danh sách YYYY-MM-DD mọi ngày trong khoảng [start, end]. */
export function getCalendarDaysInRange(startInput, endInput) {
  const start = dayjs(startInput)
  if (!start.isValid()) return []
  const endRaw = endInput ? dayjs(endInput) : start
  const end = endRaw.isValid() ? endRaw : start
  const from = start.startOf('day')
  const to = end.startOf('day')
  if (to.isBefore(from, 'day')) return []

  const days = []
  let cursor = from
  while (!cursor.isAfter(to, 'day')) {
    days.push(cursor.format('YYYY-MM-DD'))
    cursor = cursor.add(1, 'day')
  }
  return days
}

export function getWeekdayLabel(dateInput) {
  const labels = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
  const d = dayjs(dateInput)
  return d.isValid() ? labels[d.day()] : ''
}

/** @deprecated dùng getOffDaysInRange */
export function getSundaysInRange(startInput, endInput) {
  return getOffDaysInRange(startInput, endInput).filter((d) => isSundayDate(d))
}

/** Danh sách YYYY-MM-DD của ngày nghỉ trong khoảng [start, end]. */
export function getOffDaysInRange(startInput, endInput, config = workScheduleConfig) {
  const start = dayjs(startInput)
  if (!start.isValid()) return []
  const endRaw = endInput ? dayjs(endInput) : start
  const end = endRaw.isValid() ? endRaw : start
  const from = start.startOf('day')
  const to = end.startOf('day')
  if (to.isBefore(from, 'day')) return []

  const offDays = []
  let cursor = from
  while (!cursor.isAfter(to, 'day')) {
    if (isOffDayDate(cursor, config)) {
      offDays.push(cursor.format('YYYY-MM-DD'))
    }
    cursor = cursor.add(1, 'day')
  }
  return offDays
}

export function mergeOvertimeDates(existing, additions) {
  return [...new Set([...normalizeDateList(existing), ...normalizeDateList(additions)])].sort()
}

export function removeOvertimeDates(existing, removals) {
  const removeSet = normalizeDateSet(removals)
  return normalizeDateList(existing).filter((d) => !removeSet.has(d))
}

export function getOvertimeReasonLabel(reason, config = workScheduleConfig) {
  if (reason === 'sunday') return 'Chủ nhật'
  if (reason === 'saturday') return 'Thứ Bảy'
  if (reason === 'after_hours') {
    const start = config.businessHourStart ?? DEFAULT_BUSINESS_HOUR_START
    const threshold = getAfterHoursThresholdLabel(config)
    return `Ngoài giờ HC (<${start}h hoặc >=${threshold})`
  }
  return 'Ngoài giờ'
}

function taskRefIsPausable(tr) {
  if (!tr || !PAUSABLE_WORK_TYPES.has(tr.work_type)) return false
  if (tr.source === 'personnel_task') return tr.task_id != null
  if (tr.source === 'construction_work') return tr.source_id != null
  if (tr.source === 'repair') return tr.source_id != null
  if (tr.source === 'project_task') return tr.task_id != null
  return false
}

export function rowIsPausable(row) {
  const refs = Array.isArray(row?.task_refs) ? row.task_refs : []
  if (refs.length === 0) {
    if (!PAUSABLE_WORK_TYPES.has(row?.work_type)) return false
    if (row.source === 'personnel_task') return row.task_id != null
    if (row.source === 'construction_work') return row.source_id != null
    if (row.source === 'repair') return row.source_id != null
    if (row.source === 'project_task') return row.task_id != null
    return false
  }
  return refs.every(taskRefIsPausable)
}

/** @deprecated dùng rowIsPausable */
export function rowIsPausableMaintenance(row) {
  return rowIsPausable(row)
}

/** Chuẩn hóa dữ liệu ngoài giờ cho xuất báo cáo / in / hiển thị bảng. */
export function getOvertimeExportFields(record, config = workScheduleConfig) {
  const hasNote = Boolean(record?.overtime_note)
  const isOvertime = Boolean(record?.is_overtime)

  if (!isOvertime && !hasNote) {
    return {
      overtime_flag: 'Không',
      overtime_reason_label: '-',
      overtime_time_period: '-',
      overtime_note_text: '-',
    }
  }

  const overtime_reason_label = isOvertime ? getOvertimeReasonLabel(record.overtime_reason, config) : '-'
  let overtime_time_period = '-'
  let overtime_note_text = '-'

  if (hasNote) {
    const raw = String(record.overtime_note)
    const parenMatch = raw.match(/^(.+?)\s*\((.+)\)\s*$/)
    if (parenMatch) {
      overtime_time_period = parenMatch[1].trim()
      overtime_note_text = parenMatch[2].trim()
    } else if (raw.includes('–') || (raw.includes('-') && raw.match(/\d/))) {
      overtime_time_period = raw
    } else {
      overtime_note_text = raw
    }
  } else if (isOvertime) {
    if (isSundayOvertimeRow(record)) {
      overtime_time_period = formatBusinessTimePeriod(config)
    } else {
      const start = record.incident_execution_datetime || record.execution_date
      const end = record.incident_end_datetime || record.end_date
      const s = start ? dayjs(start) : null
      const e = end ? dayjs(end) : null
      if (s?.isValid() && e?.isValid()) {
        if (record.overtime_reason === 'after_hours') {
          const dayAnchor = s.startOf('day')
          const businessStart = dayAnchor
            .hour(config.businessHourStart ?? DEFAULT_BUSINESS_HOUR_START)
            .minute(0)
            .second(0)
          const businessEnd = dayAnchor
            .hour(config.businessHourEnd ?? DEFAULT_BUSINESS_HOUR_END)
            .minute(0)
            .second(0)

          const overtimeSegments = []

          // Phần ngoài giờ trước giờ bắt đầu HC.
          if (s.isBefore(businessStart)) {
            const earlyEnd = e.isBefore(businessStart) ? e : businessStart
            if (earlyEnd.isAfter(s)) {
              overtimeSegments.push(`${s.format('HH:mm')}–${earlyEnd.format('HH:mm')}`)
            }
          }

          // Phần ngoài giờ sau giờ kết thúc HC.
          if (e.isAfter(businessEnd)) {
            const lateStart = s.isAfter(businessEnd) ? s : businessEnd
            if (e.isAfter(lateStart)) {
              overtimeSegments.push(`${lateStart.format('HH:mm')}–${e.format('HH:mm')}`)
            }
          }

          if (overtimeSegments.length > 0) {
            overtime_time_period = overtimeSegments.join(', ')
          } else {
            overtime_time_period = `${s.format('HH:mm')}–${e.format('HH:mm')}`
          }
        } else {
          overtime_time_period = `${s.format('HH:mm')}–${e.format('HH:mm')}`
        }
      } else if (s?.isValid() && hasMeaningfulTime(start)) {
        overtime_time_period = s.format('HH:mm')
      }
    }
  }

  return {
    overtime_flag: isOvertime || hasNote ? 'Có' : 'Không',
    overtime_reason_label,
    overtime_time_period,
    overtime_note_text,
  }
}

export function getOvertimeReportColumns() {
  return [
    { title: 'STT', key: 'stt', width: 50 },
    { title: 'Ngày', dataIndex: 'execution_date', key: 'execution_date', width: 110 },
    { title: 'Giờ làm việc', key: 'work_time', width: 120 },
    { title: 'Công trình', dataIndex: 'building_name', key: 'building_name', width: 160 },
    { title: 'Hệ thống', dataIndex: 'system_type_names', key: 'system_type_names', width: 140 },
    { title: 'Nhân viên', dataIndex: 'user_names', key: 'user_names', width: 140 },
    { title: 'Loại thực hiện', dataIndex: 'work_type', key: 'work_type', width: 100 },
    { title: 'Lý do ngoài giờ', key: 'overtime_reason_label', width: 130 },
    { title: 'Khoản TG ngoài giờ', key: 'overtime_time_period', width: 130 },
    { title: 'Ghi chú ngoài giờ', key: 'overtime_note_text', width: 160 },
  ]
}

export function mapRowToOvertimeExportCells(record, col, rowIndex = 0) {
  const ot = getOvertimeExportFields(record)
  if (col.key === 'stt') return rowIndex + 1
  if (col.key === 'execution_date') {
    const d = record.execution_date ? dayjs(record.execution_date) : null
    return d?.isValid() ? d.format('DD/MM/YYYY') : '-'
  }
  if (col.key === 'work_time') {
    const start = record.incident_execution_datetime || record.execution_date
    const end = record.incident_end_datetime || record.end_date
    const s = start ? dayjs(start) : null
    const e = end ? dayjs(end) : null
    if (s?.isValid() && e?.isValid()) return `${s.format('HH:mm')}–${e.format('HH:mm')}`
    if (s?.isValid() && hasMeaningfulTime(start)) return s.format('HH:mm')
    return '-'
  }
  if (col.key === 'system_type_names') {
    const systems = Array.isArray(record.system_type_names) && record.system_type_names.length
      ? record.system_type_names
      : (record.system_type_name ? [record.system_type_name] : [])
    return systems.length ? systems.join(', ') : '-'
  }
  if (col.key === 'user_names') {
    const userNamesArray = record.user_names || []
    if (Array.isArray(userNamesArray) && userNamesArray.length > 0) {
      const names = userNamesArray
        .map((u) => {
          if (typeof u === 'string') return u
          if (typeof u === 'object' && u) {
            const n = u.user_name
            if (typeof n === 'string') return n
            if (n && typeof n === 'object' && typeof n.user_name === 'string') return n.user_name
          }
          return null
        })
        .filter(Boolean)
      if (names.length) return names.join(', ')
    }
    return record.user_name || '-'
  }
  if (col.key === 'work_type') {
    const labels = { maintenance: 'Bảo trì', incident: 'Sự cố', construction: 'Thi công', repair: 'Sửa chữa' }
    return labels[record.work_type] || record.work_type || '-'
  }
  if (col.key === 'overtime_reason_label') return ot.overtime_reason_label
  if (col.key === 'overtime_time_period') return ot.overtime_time_period
  if (col.key === 'overtime_note_text') return ot.overtime_note_text
  return record[col.dataIndex] || record[col.key] || '-'
}
