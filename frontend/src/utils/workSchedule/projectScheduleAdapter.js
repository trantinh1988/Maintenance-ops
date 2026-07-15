import dayjs from 'dayjs'
import api, { getResponseData } from '../api'
import {
  computeRowOvertime,
  getOvertimeNoteForDay,
  hasOtEligibleAssignee,
  normalizeDateSet,
  sanitizeSaturdayOvertimeDates,
} from '../sundayOvertimeUtils'

/**
 * Fetch project work schedule rows from Tab Phân công (daily staffing only).
 */
export async function fetchProjectScheduleEntries(params = {}) {
  const response = await api.get('/work-schedule/project-entries/', { params })
  const data = getResponseData(response)
  return Array.isArray(data) ? data : []
}

/**
 * Apply overtime / paused status per day — không dùng expandTasksByCalendarDay.
 * Đội ngoài không gắn OT (otEligible=false).
 */
export function applyProjectScheduleDayMeta(rows, { otEligibleByTaskId } = {}) {
  if (!Array.isArray(rows)) return []

  return rows.map((task) => {
    const dayStr = task.execution_date
      ? dayjs(task.execution_date).format('YYYY-MM-DD')
      : null
    if (!dayStr) return task

    const excludedSet = normalizeDateSet(task.excluded_dates)
    const notesMap = task.overtime_date_notes && typeof task.overtime_date_notes === 'object'
      ? task.overtime_date_notes
      : {}

    const rowStart = task.incident_execution_datetime || `${dayStr}T08:00:00`
    const rowEnd = task.incident_end_datetime || `${dayStr}T17:00:00`
    const dayDate = dayjs(dayStr)
    const taskKey = task.original_task_id ?? task.id
    const otEligible = otEligibleByTaskId
      ? otEligibleByTaskId[taskKey] !== false && otEligibleByTaskId[String(taskKey)] !== false
      : true
    const status = excludedSet.has(dayStr)
      ? 'paused'
      : (task.project_status || task.status || 'planning')
    const isPaused = status === 'paused'
    const ot = computeRowOvertime({
      dayDate,
      dayStr,
      rowStart,
      rowEnd,
      overtimeDates: task.overtime_dates,
      overtimeDateNotes: notesMap,
      otEligible: otEligible && !isPaused,
    })

    return {
      ...task,
      execution_date: dayStr,
      end_date: dayStr,
      incident_execution_datetime: rowStart,
      incident_end_datetime: rowEnd,
      status,
      is_overtime: ot.is_overtime,
      overtime_reason: ot.overtime_reason,
      overtime_note: isPaused ? null : getOvertimeNoteForDay(notesMap, dayStr),
    }
  })
}

/**
 * Transform API rows to the shared Lịch công tác task shape.
 */
export function transformProjectScheduleRows(rows, users = []) {
  return (Array.isArray(rows) ? rows : []).map((entry) => {
    let assignments = Array.isArray(entry.assignments) ? [...entry.assignments] : []
    if (assignments.length === 0 && entry.user_ids?.length) {
      assignments = entry.user_ids.map((userId, i) => ({
        user_id: userId,
        user_name: entry.user_names?.[i]?.user_name
          || users.find((u) => u.id === userId)?.full_name
          || null,
      }))
    }

    const notes = entry.overtime_date_notes && typeof entry.overtime_date_notes === 'object'
      ? entry.overtime_date_notes
      : {}

    return {
      id: entry.id,
      original_task_id: entry.original_task_id,
      execution_date: entry.execution_date,
      end_date: entry.end_date,
      incident_execution_datetime: entry.incident_execution_datetime,
      incident_end_datetime: entry.incident_end_datetime,
      building_name: entry.building_name,
      building_id: entry.building_id,
      system_type_name: null,
      so_thu_tu_dot: null,
      assignments,
      status: entry.status,
      project_status: entry.project_status,
      work_type: 'project',
      source: 'project_task',
      project_id: entry.project_id,
      project_name: entry.project_name,
      task_name: entry.task_name,
      excluded_dates: entry.excluded_dates || [],
      excluded_date_notes: entry.excluded_date_notes || {},
      overtime_dates: sanitizeSaturdayOvertimeDates(entry.overtime_dates || [], notes),
      overtime_date_notes: notes,
      leader_id: entry.leader_id,
      leader_name: entry.leader_name,
    }
  })
}

export async function loadProjectScheduleTasks({ params = {}, users = [] } = {}) {
  const raw = await fetchProjectScheduleEntries(params)
  const transformed = transformProjectScheduleRows(raw, users)
  const usersById = Object.fromEntries((users || []).map((u) => [u.id, u]))
  const otEligibleByTaskId = {}
  transformed.forEach((task) => {
    const key = task.original_task_id ?? task.id
    const ids = (task.assignments || []).map((a) => a.user_id).filter(Boolean)
    // Fallback: nếu thiếu users list thì vẫn gắn OT (BE sẽ lọc Đội ngoài khi sync)
    otEligibleByTaskId[key] = ids.length
      ? hasOtEligibleAssignee(ids, usersById)
      : true
  })
  return applyProjectScheduleDayMeta(transformed, { otEligibleByTaskId })
}
