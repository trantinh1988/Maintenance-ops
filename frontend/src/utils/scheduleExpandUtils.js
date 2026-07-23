import dayjs from 'dayjs'
import {
  computeRowOvertime,
  getOvertimeNoteForDay,
  getWorkScheduleConfig,
  isOffDayDate,
  normalizeDateSet,
} from './sundayOvertimeUtils'
import { normalizeShift, SHIFT_FULL } from '../pages/assignments/staffingUtils'

function buildDayRowTimes(dayDate, i, calendarDays, task) {
  const { businessHourStart, businessHourEnd } = getWorkScheduleConfig()
  const isFirst = i === 0
  const isLast = i === calendarDays - 1
  let rowStart = task.incident_execution_datetime || task.execution_date
  let rowEnd = task.incident_end_datetime || task.end_date

  if (isOffDayDate(dayDate)) {
    if (isFirst && isLast) {
      rowStart = task.incident_execution_datetime || task.execution_date
      rowEnd = task.incident_end_datetime || task.end_date
    } else if (isFirst) {
      rowStart = task.incident_execution_datetime || task.execution_date
      rowEnd = dayDate.hour(23).minute(59).second(0).format('YYYY-MM-DDTHH:mm:ss')
    } else if (isLast) {
      rowStart = dayDate.hour(0).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
      rowEnd = task.incident_end_datetime || task.end_date
    } else {
      rowStart = dayDate.hour(0).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
      rowEnd = dayDate.hour(23).minute(59).second(0).format('YYYY-MM-DDTHH:mm:ss')
    }
    return { rowStart, rowEnd }
  }

  if (isFirst && isLast) {
    rowStart = task.incident_execution_datetime || task.execution_date
    rowEnd = task.incident_end_datetime || task.end_date
  } else if (isFirst) {
    rowStart = task.incident_execution_datetime || task.execution_date
    rowEnd = dayDate.hour(businessHourEnd).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
  } else if (isLast) {
    rowStart = dayDate.hour(businessHourStart).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
    rowEnd = task.incident_end_datetime || task.end_date
  } else {
    rowStart = dayDate.hour(businessHourStart).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
    rowEnd = dayDate.hour(businessHourEnd).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
  }

  return { rowStart, rowEnd }
}

function dayHasStaffing(day) {
  if (!day) return false
  if (Array.isArray(day.assignments) && day.assignments.length > 0) return true
  if (Array.isArray(day.user_ids) && day.user_ids.length > 0) return true
  return false
}

const toWorkDateKey = (value) => {
  if (!value) return ''
  const raw = String(value).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10)
  const d = dayjs(raw)
  return d.isValid() ? d.format('YYYY-MM-DD') : ''
}

/** Map daily_staffing.days → assignments[{user_id, user_name, shift}] theo ngày. */
function buildUsersByDate(dailyDays) {
  const usersByDate = {}
  ;(dailyDays || []).forEach((day) => {
    const workDate = toWorkDateKey(day?.work_date)
    if (!workDate) return
    const namesById = {}
    ;(day.users || []).forEach((u) => {
      if (u?.id != null) {
        namesById[u.id] = { name: u.name, shift: normalizeShift(u.shift, SHIFT_FULL) }
      }
    })

    if (Array.isArray(day.assignments) && day.assignments.length > 0) {
      usersByDate[workDate] = day.assignments
        .map((a) => {
          const uid = a?.user_id ?? a?.id
          if (uid == null) return null
          const fromUsers = namesById[uid]
          return {
            user_id: uid,
            user_name: a?.name || fromUsers?.name || null,
            shift: normalizeShift(a?.shift ?? fromUsers?.shift, SHIFT_FULL),
          }
        })
        .filter(Boolean)
      return
    }

    usersByDate[workDate] = (day.user_ids || []).map((uid) => ({
      user_id: uid,
      user_name: namesById[uid]?.name || null,
      shift: namesById[uid]?.shift || SHIFT_FULL,
    }))
  })
  return usersByDate
}

/**
 * Expand tasks theo từng ngày lịch.
 * - Ngày nghỉ (mặc định CN): luôn hiển thị, tự gắn ngoài giờ
 * - Ngày hành chính (T2–T7): tự gắn ngoài giờ nếu giờ thực hiện ngoài khung HC
 * - excluded_dates / status paused: đánh dấu tạm ngưng — không gắn icon OT
 * - daily_staffing.days: gán assignments đúng theo ngày (Điều phối), kèm shift
 * - Đã có daily_staffing: ngày không gán NV → không đưa vào lịch công tác (không fallback pool)
 */
export function expandTasksByCalendarDay(tasks) {
  const expandedData = []
  if (!Array.isArray(tasks)) return expandedData

  tasks.forEach((task) => {
    const excludedSet = normalizeDateSet(task.excluded_dates)
    const notesMap = task.overtime_date_notes && typeof task.overtime_date_notes === 'object'
      ? task.overtime_date_notes
      : {}

    const startDt = task.execution_date ? dayjs(task.execution_date) : null
    const endDt = task.end_date ? dayjs(task.end_date) : null

    if (!startDt || !startDt.isValid()) {
      expandedData.push(task)
      return
    }

    const startDay = startDt.startOf('day').clone()
    const endDay = endDt && endDt.isValid() ? endDt.startOf('day').clone() : startDay.clone()
    const calendarDays = endDay.diff(startDay, 'day') + 1

    const dailyDays = task?.daily_staffing?.days
    const hasDaily = Array.isArray(dailyDays) && dailyDays.some(dayHasStaffing)
    const usersByDate = hasDaily ? buildUsersByDate(dailyDays) : {}

    /** Khi đã lập lịch theo ngày: chỉ lấy NV đúng ngày; ngày trống = [] (không fallback pool). */
    const assignmentsForDay = (dayStr) => {
      if (!hasDaily) return undefined
      return usersByDate[dayStr] || []
    }

    /** Ngày không có NV trong daily_staffing → không hiện trên lịch công tác. */
    const shouldSkipEmptyDailyDay = (dayStr, isPaused) => {
      if (!hasDaily || isPaused) return false
      const dayAssignments = assignmentsForDay(dayStr)
      return Array.isArray(dayAssignments) && dayAssignments.length === 0
    }

    const pushExpandedRow = (dayDate, dayStr, rowStart, rowEnd, extra = {}) => {
      const isPaused = extra.status === 'paused' || excludedSet.has(dayStr)
      if (shouldSkipEmptyDailyDay(dayStr, isPaused)) return

      const ot = computeRowOvertime({
        dayDate,
        dayStr,
        rowStart,
        rowEnd,
        overtimeDates: task.overtime_dates,
        overtimeDateNotes: notesMap,
        otEligible: !isPaused,
      })

      const dayAssignments = assignmentsForDay(dayStr)
      expandedData.push({
        ...task,
        id: extra.id || `${task.id}_day_${dayStr}`,
        original_task_id: task.original_task_id || task.id,
        execution_date: dayStr,
        incident_execution_datetime: rowStart,
        incident_end_datetime: rowEnd,
        status: extra.status ?? task.status ?? 'pending',
        is_overtime: ot.is_overtime,
        overtime_reason: ot.overtime_reason,
        overtime_note: isPaused ? null : getOvertimeNoteForDay(notesMap, dayStr),
        ...(dayAssignments !== undefined ? { assignments: dayAssignments } : {}),
        ...extra,
      })
    }

    if (calendarDays <= 1) {
      const dayStr = startDay.format('YYYY-MM-DD')
      const rowStart = task.incident_execution_datetime || task.execution_date
      const rowEnd = task.incident_end_datetime || task.end_date
      const isPaused = excludedSet.has(dayStr)
      if (shouldSkipEmptyDailyDay(dayStr, isPaused)) return

      const ot = computeRowOvertime({
        dayDate: startDay,
        dayStr,
        rowStart,
        rowEnd,
        overtimeDates: task.overtime_dates,
        overtimeDateNotes: notesMap,
        otEligible: !isPaused,
      })

      const dayAssignments = assignmentsForDay(dayStr)

      if (isPaused) {
        expandedData.push({
          ...task,
          execution_date: dayStr,
          status: 'paused',
          is_overtime: false,
          overtime_reason: null,
          overtime_note: null,
          ...(dayAssignments !== undefined ? { assignments: dayAssignments } : {}),
        })
        return
      }

      expandedData.push({
        ...task,
        execution_date: dayStr,
        is_overtime: ot.is_overtime,
        overtime_reason: ot.overtime_reason,
        overtime_note: getOvertimeNoteForDay(notesMap, dayStr),
        ...(dayAssignments !== undefined ? { assignments: dayAssignments } : {}),
      })
      return
    }

    for (let i = 0; i < calendarDays; i += 1) {
      const dayDate = startDay.clone().add(i, 'day')
      const dayStr = dayDate.format('YYYY-MM-DD')
      const { rowStart, rowEnd } = buildDayRowTimes(dayDate, i, calendarDays, task)
      const isPaused = excludedSet.has(dayStr)

      pushExpandedRow(dayDate, dayStr, rowStart, rowEnd, {
        status: isPaused ? 'paused' : task.status || 'pending',
      })
    }
  })

  return expandedData
}
