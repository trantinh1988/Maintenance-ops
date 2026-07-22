import dayjs from 'dayjs'
import {
  computeRowOvertime,
  getOvertimeNoteForDay,
  getWorkScheduleConfig,
  isOffDayDate,
  normalizeDateSet,
} from './sundayOvertimeUtils'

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

/**
 * Expand tasks theo từng ngày lịch.
 * - Ngày nghỉ (mặc định CN): luôn hiển thị, tự gắn ngoài giờ
 * - Ngày hành chính (T2–T7): tự gắn ngoài giờ nếu giờ thực hiện ngoài khung HC
 * - excluded_dates / status paused: đánh dấu tạm ngưng — không gắn icon OT
 * - daily_staffing.days: gán assignments đúng theo ngày (Điều phối)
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
    const hasDaily = Array.isArray(dailyDays) && dailyDays.some((d) => (d.user_ids || []).length > 0)
    const usersByDate = {}
    if (hasDaily) {
      dailyDays.forEach((day) => {
        if (!day?.work_date) return
        const namesById = {}
        ;(day.users || []).forEach((u) => {
          if (u?.id != null) namesById[u.id] = u.name
        })
        usersByDate[day.work_date] = (day.user_ids || []).map((uid) => ({
          user_id: uid,
          user_name: namesById[uid] || null,
        }))
      })
    }

    const assignmentsForDay = (dayStr) => {
      if (!hasDaily) return undefined
      // Có bản ghi ngày trong daily → dùng đúng NV ngày đó (kể cả [])
      if (Object.prototype.hasOwnProperty.call(usersByDate, dayStr)) {
        return usersByDate[dayStr]
      }
      // Ngày không có trong daily_staffing → giữ assignments gốc (pool), không xóa NV
      return undefined
    }

    const pushExpandedRow = (dayDate, dayStr, rowStart, rowEnd, extra = {}) => {
      const isPaused = extra.status === 'paused' || excludedSet.has(dayStr)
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
