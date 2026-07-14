import dayjs from 'dayjs'

export const DEFAULT_BUSINESS_HOUR_START = 8
export const DEFAULT_BUSINESS_HOUR_END = 17
export const DEFAULT_AFTER_HOURS_GRACE_MINUTES = 60
export const DEFAULT_OFF_WEEKDAYS = [0]

let workScheduleConfig = {
  businessHourStart: DEFAULT_BUSINESS_HOUR_START,
  businessHourEnd: DEFAULT_BUSINESS_HOUR_END,
  afterHoursGraceMinutes: DEFAULT_AFTER_HOURS_GRACE_MINUTES,
  saturdayOff: false,
  sundayOff: true,
  offWeekdays: [...DEFAULT_OFF_WEEKDAYS],
}

export function getDefaultWorkScheduleConfig() {
  return {
    businessHourStart: DEFAULT_BUSINESS_HOUR_START,
    businessHourEnd: DEFAULT_BUSINESS_HOUR_END,
    afterHoursGraceMinutes: DEFAULT_AFTER_HOURS_GRACE_MINUTES,
    saturdayOff: false,
    sundayOff: true,
    offWeekdays: [...DEFAULT_OFF_WEEKDAYS],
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
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6 && d !== 6))]
  return normalized
}

export function getWorkScheduleConfig() {
  return { ...workScheduleConfig, offWeekdays: [...(workScheduleConfig.offWeekdays || DEFAULT_OFF_WEEKDAYS)] }
}

export function setWorkScheduleConfig(config) {
  if (!config) return
  const saturdayOff = false
  const sundayOff = config.sundayOff ?? workScheduleConfig.sundayOff ?? true
  const afterHoursGraceMinutes = normalizeGraceMinutes(
    config.afterHoursGraceMinutes,
    workScheduleConfig.afterHoursGraceMinutes ?? DEFAULT_AFTER_HOURS_GRACE_MINUTES,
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
  }
}

function buildOffWeekdays(saturdayOff, sundayOff) {
  const days = []
  if (sundayOff !== false) days.push(0)
  return days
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
  const saturdayOff = false
  const sundayOff = data.sunday_off !== false
  return {
    businessHourStart: start ?? DEFAULT_BUSINESS_HOUR_START,
    businessHourEnd: end ?? DEFAULT_BUSINESS_HOUR_END,
    afterHoursGraceMinutes,
    saturdayOff,
    sundayOff,
    offWeekdays: buildOffWeekdays(saturdayOff, sundayOff),
  }
}

export function formatHourForApi(hour) {
  const h = Math.max(0, Math.min(23, parseInt(hour, 10) || 0))
  return `${String(h).padStart(2, '0')}:00:00`
}

import { hasPermission } from './permissions'

export function canManageOvertime(user) {
  return (
    hasPermission(user, 'hr_schedule', 'edit') ||
    hasPermission(user, 'hr_attendance', 'edit') ||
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
  const d = dayjs(dateInput)
  if (!d.isValid()) return false
  return d.hour() !== 0 || d.minute() !== 0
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
 * - Sau giờ kết thúc HC: chỉ tính khi vượt mốc +60 phút (mặc định từ 18:00 nếu giờ HC kết thúc là 17:00)
 */
export function isOutsideBusinessHours(rowStart, rowEnd, config = workScheduleConfig) {
  const startHour = config.businessHourStart ?? DEFAULT_BUSINESS_HOUR_START
  const startBoundary = startHour * 60
  const afterHoursThreshold = getAfterHoursThresholdMinutes(config)
  const startHasTime = hasMeaningfulTime(rowStart)
  const endHasTime = hasMeaningfulTime(rowEnd)

  if (!startHasTime && !endHasTime) return false

  if (startHasTime) {
    const start = dayjs(rowStart)
    const startMinutes = start.hour() * 60 + start.minute()
    if (startMinutes < startBoundary || startMinutes >= afterHoursThreshold) return true
  }

  if (endHasTime) {
    const end = dayjs(rowEnd)
    const endMinutes = end.hour() * 60 + end.minute()
    if (endMinutes < startBoundary || endMinutes >= afterHoursThreshold) return true
  }

  // Dải giờ bị đảo (thường xuất hiện khi row được tách theo ngày) => ngoài giờ.
  if (startHasTime && endHasTime) {
    const start = dayjs(rowStart)
    const end = dayjs(rowEnd)
    if (start.isValid() && end.isValid() && end.isBefore(start)) return true
  }

  return false
}

/**
 * Tính ngoài giờ cho một dòng lịch (một ngày).
 * - Chủ nhật (và T7 nếu bật cài đặt): luôn ngoài giờ
 * - Thứ 2–Thứ 7: ngoài giờ nếu giờ thực hiện ngoài khung HC
 */
export function computeRowOvertime({ dayDate, dayStr, rowStart, rowEnd, overtimeDates }) {
  const offDay = isOffDayDate(dayDate)
  const weekendOvertime = offDay
  const afterHours = isBusinessDayDate(dayDate) && isOutsideBusinessHours(rowStart, rowEnd)
  const manualOvertime = Boolean(dayStr && normalizeDateSet(overtimeDates).has(dayStr))

  const is_overtime = weekendOvertime || afterHours || manualOvertime

  let overtime_reason = null
  if (weekendOvertime) {
    overtime_reason = isSundayDate(dayDate) ? 'sunday' : 'saturday'
  } else if (afterHours) {
    overtime_reason = 'after_hours'
  } else if (manualOvertime) {
    overtime_reason = 'manual'
  }

  return { is_overtime, overtime_reason, shouldHide: false }
}

export function formatOvertimeNoteEntry(raw) {
  if (raw == null || raw === '') return null
  if (typeof raw === 'string') return raw.trim() || null
  if (typeof raw === 'object') {
    const from = raw.time_from || raw.from || ''
    const to = raw.time_to || raw.to || ''
    const note = raw.note || raw.text || ''
    if (from && to) {
      return `${from}–${to}${note ? ` (${note})` : ''}`
    }
    return note.trim() || null
  }
  return null
}

export function getOvertimeNoteForDay(notes, dayStr) {
  if (!notes || typeof notes !== 'object' || !dayStr) return null
  return formatOvertimeNoteEntry(notes[dayStr])
}

/**
 * Loại bỏ OT thứ 7 tự động từ dữ liệu cũ, nhưng vẫn giữ thứ 7 nếu có ghi chú OT thủ công.
 */
export function sanitizeSaturdayOvertimeDates(rawDates, notes = {}) {
  const notesMap = notes && typeof notes === 'object' ? notes : {}
  return normalizeDateList(rawDates).filter((d) => {
    const day = dayjs(d)
    if (!day.isValid() || day.day() !== 6) return true
    return Boolean(formatOvertimeNoteEntry(notesMap[d]))
  })
}

export function buildOvertimeNotePayload({ timeFrom, timeTo, note }) {
  return {
    time_from: timeFrom,
    time_to: timeTo,
    note: note || '',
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
    ? [
        dayjs().hour(parsed.startH).minute(parsed.startM).second(0).millisecond(0),
        dayjs().hour(parsed.endH).minute(parsed.endM).second(0).millisecond(0),
      ]
    : null
  return {
    overtimeTimeRange,
    note: ot.overtime_note_text !== '-' ? ot.overtime_note_text : '',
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
        .map((u) => (typeof u === 'object' && u?.user_name ? u.user_name : (typeof u === 'string' ? u : null)))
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
