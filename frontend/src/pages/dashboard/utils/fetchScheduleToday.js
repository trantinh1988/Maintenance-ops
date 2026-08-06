import dayjs from 'dayjs'
import api, { getResponseData, getAllPaginatedData } from '../../../utils/api'
import { expandTasksByCalendarDay } from '../../../utils/scheduleExpandUtils'
import { loadProjectScheduleTasks } from '../../../utils/workSchedule/projectScheduleAdapter'
import {
  computeBackoffUntilMs,
} from '../../../utils/incidentRepairQuery'

// Cùng key với trang Lịch công tác (Reports)
const WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY = 'work_schedule_employee_overrides_v1'

const normalizeKeyText = (v) => {
  try {
    return String(v || '')
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  } catch (_) {
    return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase()
  }
}

/**
 * Fetch + normalize lịch công tác cho ngày hôm nay (đồng bộ Reports).
 * @param {{ backoffUntilRef?: { current: number } }} options
 * @returns {Promise<Array>}
 */
export async function fetchScheduleToday({ backoffUntilRef } = {}) {
  const today = dayjs().startOf('day')
  const todayStr = today.format('YYYY-MM-DD')
  let rawData = []

  // 1.1 PersonnelTask: Bảo trì + Sự cố
  try {
    const endpoint = '/personnel/tasks/'
    const baseParams = {
      exclude_from_execution_plan: 1,
      page_size: 100,
      cache_ttl: 120,
      active_on: todayStr,
      full: 1, // Cần daily_staffing để expand NV theo ngày
    }
    const paginationOpts = { pageSize: 100, maxPages: 10 }

    const [maintenanceTasks, incidentTasks] = await Promise.all([
      getAllPaginatedData(
        endpoint,
        { ...baseParams, work_type: 'maintenance' },
        paginationOpts,
      ).catch(() => []),
      getAllPaginatedData(
        endpoint,
        { ...baseParams, work_type: 'incident' },
        paginationOpts,
      ).catch(() => []),
    ])

    const personnelData = [...maintenanceTasks, ...incidentTasks].filter((task) => {
      if (!task) return false
      if (task.from_execution_plan) return false
      return task.work_type === 'maintenance' || task.work_type === 'incident'
    })

    rawData.push(...personnelData)
  } catch (err) {
    const backoff = computeBackoffUntilMs(err)
    if (backoff && backoffUntilRef) backoffUntilRef.current = backoff
    console.error('Error fetching personnel tasks:', err)
  }

  // 1.2 ConstructionWork
  try {
    const constructionData = await getAllPaginatedData(
      '/construction-works/',
      {
        'date_range[]': [todayStr, todayStr],
        cache_ttl: 120,
      },
      { pageSize: 50, maxPages: 20 },
    ).catch(() => [])

    const transformedConstructionData = (Array.isArray(constructionData)
      ? constructionData
      : []
    ).map((cw) => {
      const assignments = []
      if (cw.assignments && Array.isArray(cw.assignments) && cw.assignments.length > 0) {
        cw.assignments.forEach((a) => {
          if (a.user_id && a.user_name) {
            assignments.push({
              user_id: a.user_id,
              user_name: a.user_name,
              shift: a.shift || null,
            })
          }
        })
      }

      return {
        id: `construction_${cw.id}`,
        execution_date: cw.start_date,
        end_date: cw.end_date,
        incident_execution_datetime: cw.start_date,
        incident_end_datetime: cw.end_date,
        building_name: cw.building_name,
        system_type_name: cw.system || null,
        so_thu_tu_dot: null,
        assignments,
        daily_staffing: cw.daily_staffing || null,
        status: cw.status,
        work_type: 'construction',
        building: null,
        system_type_id: null,
        source: 'construction_work',
        leader_id: cw.leader_id || cw.leader,
        leader_name: cw.leader_name || null,
        construction_description: cw.description || null,
        overtime_dates: cw.overtime_dates || [],
        overtime_date_notes: cw.overtime_date_notes || {},
        excluded_dates: cw.excluded_dates || [],
        excluded_date_notes: cw.excluded_date_notes || {},
      }
    })

    rawData.push(...transformedConstructionData)
  } catch (error) {
    console.error('Error fetching construction works:', error)
  }

  // 1.3 Repairs "Sửa tại công trình"
  try {
    const repairParams = {
      repair_location: 'at_site',
      page: 1,
      page_size: 50,
      cache_ttl: 120,
    }
    const repairsResponse = await api
      .get('/repairs/', { params: repairParams, timeout: 30000 })
      .catch(() => ({ data: [] }))
    const repairsList = getResponseData(repairsResponse) || []

    const transformedRepairs = (Array.isArray(repairsList) ? repairsList : []).map((r) => {
      const ids = r.assigned_to_ids || []
      const names = r.assigned_to_names || []
      const assignments = ids.map((userId, i) => ({
        user_id: userId,
        user_name: names[i] || null,
        shift: null,
      }))
      const buildingName =
        r.building_name ||
        r.equipment?.building_name ||
        r.equipment?.building?.name ||
        null
      const rangeEnd = r.actual_return_date || r.expected_return_date || r.receive_date
      return {
        id: `repair_${r.id}`,
        execution_date: r.receive_date,
        end_date: rangeEnd,
        incident_execution_datetime: r.receive_date,
        incident_end_datetime: rangeEnd,
        building_name: buildingName,
        system_type_name:
          r.system_type_name ||
          r.equipment?.system_type_name ||
          r.equipment?.system_type?.name ||
          null,
        so_thu_tu_dot: null,
        repair_description: r.description || null,
        assignments,
        daily_staffing: r.daily_staffing || null,
        status: r.status,
        work_type: 'repair',
        building: null,
        building_id: r.equipment?.building || null,
        system_type_id: r.equipment?.system_type || null,
        source: 'repair',
        leader_name: r.leader_name || null,
        leader_id: r.leader || r.leader_id || null,
        overtime_dates: r.overtime_dates || [],
        overtime_date_notes: r.overtime_date_notes || {},
        excluded_dates: r.excluded_dates || [],
        excluded_date_notes: r.excluded_date_notes || {},
      }
    })

    rawData.push(...transformedRepairs)
  } catch (error) {
    console.error('Error fetching repairs:', error)
  }

  // 1.4 Project daily staffing
  try {
    const projectRows = await loadProjectScheduleTasks({
      params: {
        from: todayStr,
        to: todayStr,
      },
    })
    rawData.push(...projectRows)
  } catch (error) {
    console.error('Error fetching project schedule entries:', error)
  }

  if (!Array.isArray(rawData)) rawData = []

  // 2. Chuẩn hóa & expand
  const projectData = rawData.filter((task) => task.work_type === 'project' || task.source === 'project_task')
  const otherRaw = rawData.filter((task) => task.work_type !== 'project' && task.source !== 'project_task')
  const data = otherRaw.map((task) => {
    if (
      (task.work_type === 'incident' || task.work_type === 'maintenance') &&
      (task.execution_date || task.end_date)
    ) {
      return {
        ...task,
        incident_execution_datetime: task.execution_date,
        incident_end_datetime: task.end_date,
      }
    }
    return task
  })

  const expandedData = [...expandTasksByCalendarDay(data), ...projectData].filter((t) => t.status !== 'paused')

  // 3. Lọc theo ngày hiện tại
  const todayData = expandedData.filter((task) => {
    const src = task.execution_date || task.incident_execution_datetime || task.start_date || null
    if (!src) return false
    const d = dayjs(src)
    if (!d.isValid()) return false
    return d.startOf('day').isSame(dayjs(todayStr).startOf('day'), 'day')
  })

  // 4. Group theo Ngày + Công trình + Loại
  const groupedMap = new Map()

  todayData.forEach((task) => {
    const workType =
      task.work_type ||
      (task.source === 'construction_work'
        ? 'construction'
        : task.source === 'repair'
          ? 'repair'
          : task.source === 'project_task'
            ? 'project'
            : null)
    if (!workType) return

    let assignments = task.assignments || []
    if (assignments.length === 0 && task.employee && task.source === 'construction_work') {
      assignments = [
        {
          user_id: task.employee_id || task.employee,
          user_name: task.employee_name || null,
        },
      ]
    }
    if (!assignments.length) return

    const datePart = task.execution_date
      ? dayjs(task.execution_date).format('YYYY-MM-DD')
      : todayStr

    const buildingName = (task.building_name || '').trim()
    const buildingKey = task.building != null && task.building !== ''
      ? `id:${String(task.building)}`
      : task.building_id != null && task.building_id !== ''
        ? `id:${String(task.building_id)}`
        : `name:${normalizeKeyText(buildingName)}`
    const groupKey = `${datePart}|${buildingKey}|${workType || ''}`

    const leaderName = task?.leader_name || null
    const leaderId = task?.leader_id || task?.leader || null

    const taskStart = task.incident_execution_datetime || task.execution_date
    const taskEnd = task.incident_end_datetime || task.end_date

    const source =
      task.source === 'construction_work'
        ? 'construction_work'
        : task.source === 'repair'
          ? 'repair'
          : task.source === 'project_task'
            ? 'project_task'
            : 'personnel_task'
    const parsePrefixedId = (val, prefix) => {
      if (typeof val !== 'string') return null
      if (!val.startsWith(prefix)) return null
      const v = val.slice(prefix.length)
      return /^\d+$/.test(v) ? parseInt(v, 10) : null
    }
    const baseIdVal = task.original_task_id || task.id
    const sourceId =
      source === 'construction_work'
        ? parsePrefixedId(baseIdVal, 'construction_')
        : source === 'repair'
          ? parsePrefixedId(baseIdVal, 'repair_')
          : null
    const personnelTaskId =
      source === 'personnel_task'
        ? (() => {
            const v = baseIdVal
            if (typeof v === 'number') return v
            if (typeof v === 'string' && /^\d+$/.test(v)) return parseInt(v, 10)
            return null
          })()
        : null

    const taskRef = {
      source,
      source_id: sourceId,
      task_id: personnelTaskId,
      execution_date: datePart,
      building_name: buildingName,
      work_type: workType,
      status: task.status,
      system_type_name: task.system_type_name || null,
      task_name: workType === 'project' ? (task.task_name || null) : null,
      assignments,
      incident_execution_datetime: taskStart,
      incident_end_datetime: taskEnd,
    }

    if (!groupedMap.has(groupKey)) {
      const userNames =
        assignments.length > 0
          ? assignments.map((a) => ({
              user_id: a.user_id,
              user_name: a.user_name,
              shift: a.shift || null,
            }))
          : []

      groupedMap.set(groupKey, {
        id: groupKey,
        execution_date: datePart,
        end_date: task.end_date,
        incident_execution_datetime: taskStart,
        incident_end_datetime: taskEnd,
        building_name: buildingName,
        system_type_names: task.system_type_name ? [task.system_type_name] : [],
        task_name: workType === 'project' ? (task.task_name || null) : null,
        task_names: workType === 'project' && task.task_name ? [task.task_name] : [],
        so_thu_tu_dot: task.so_thu_tu_dot,
        so_thu_tu_dot_list: task.so_thu_tu_dot != null ? [task.so_thu_tu_dot] : [],
        incident_error_description:
          workType === 'incident' ? (task.incident_error_description || null) : null,
        repair_description:
          workType === 'repair' ? (task.repair_description || null) : null,
        construction_description:
          workType === 'construction' ? (task.construction_description || null) : null,
        user_names: userNames,
        status: task.status,
        work_type: workType,
        building_id: task.building || task.building_id,
        system_type_id: task.system_type_id || task.system_type,
        leader_name: leaderName,
        leader_id: leaderId,
        task_refs: [taskRef],
      })
    } else {
      const existing = groupedMap.get(groupKey)
      if (!Array.isArray(existing.task_refs)) existing.task_refs = []
      existing.task_refs.push(taskRef)

      assignments.forEach((a) => {
        const userId = a.user_id || a.user
        if (!userId) return
        const exists = existing.user_names.some((u) => u.user_id === userId)
        if (!exists) {
          existing.user_names.push({
            user_id: userId,
            user_name: a.user_name,
            shift: a.shift || null,
          })
        }
      })

      if (task.system_type_name) {
        const sysName = String(task.system_type_name).trim()
        if (sysName && !existing.system_type_names.includes(sysName)) {
          existing.system_type_names.push(sysName)
        }
      }

      if (task.so_thu_tu_dot != null) {
        if (!Array.isArray(existing.so_thu_tu_dot_list)) existing.so_thu_tu_dot_list = []
        if (!existing.so_thu_tu_dot_list.includes(task.so_thu_tu_dot)) {
          existing.so_thu_tu_dot_list.push(task.so_thu_tu_dot)
        }
        existing.so_thu_tu_dot = existing.so_thu_tu_dot_list.length === 1
          ? existing.so_thu_tu_dot_list[0]
          : null
      }

      if (leaderName && !existing.leader_name) {
        existing.leader_name = leaderName
        existing.leader_id = leaderId
      }

      if (
        workType === 'incident' &&
        !existing.incident_error_description &&
        task.incident_error_description
      ) {
        existing.incident_error_description = task.incident_error_description
      }

      if (
        workType === 'repair' &&
        !existing.repair_description &&
        task.repair_description
      ) {
        existing.repair_description = task.repair_description
      }

      if (
        workType === 'construction' &&
        !existing.construction_description &&
        task.construction_description
      ) {
        existing.construction_description = task.construction_description
      }

      if (workType === 'project' && task.task_name) {
        if (!Array.isArray(existing.task_names)) existing.task_names = []
        if (!existing.task_names.includes(task.task_name)) {
          existing.task_names.push(task.task_name)
        }
        if (!existing.task_name) existing.task_name = task.task_name
      }

      if (
        taskStart &&
        (!existing.incident_execution_datetime ||
          dayjs(taskStart).isBefore(existing.incident_execution_datetime))
      ) {
        existing.incident_execution_datetime = taskStart
      }
      if (
        taskEnd &&
        (!existing.incident_end_datetime ||
          dayjs(taskEnd).isAfter(existing.incident_end_datetime))
      ) {
        existing.incident_end_datetime = taskEnd
      }
    }
  })

  // 5. Chuẩn hóa, override nhân viên, sắp xếp
  let scheduleData = Array.from(groupedMap.values())
    .filter((item) => item && item.status !== 'paused')
    .map((item) => {
      const dots = Array.isArray(item.so_thu_tu_dot_list)
        ? [...new Set(item.so_thu_tu_dot_list)].sort((a, b) => (a ?? 0) - (b ?? 0))
        : (item.so_thu_tu_dot != null ? [item.so_thu_tu_dot] : [])
      return {
        ...item,
        so_thu_tu_dot_list: dots,
        so_thu_tu_dot: dots.length === 1 ? dots[0] : (dots.length ? null : item.so_thu_tu_dot ?? null),
        user_name:
          item.user_names.length > 0
            ? item.user_names.map((u) => u.user_name).join(', ')
            : null,
        user_names: item.user_names,
        user_ids: item.user_names.map((u) => u.user_id),
      }
    })

  try {
    const raw = localStorage.getItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY)
    const overrides = raw ? (() => { try { return JSON.parse(raw) } catch (_) { return {} } })() : {}
    if (overrides && typeof overrides === 'object' && Object.keys(overrides).length > 0) {
      scheduleData = scheduleData.map((item) => {
        const datePart = item.execution_date || ''
        const buildingName = String(item.building_name || '').trim()
        const buildingKey = item.building_id != null && item.building_id !== ''
          ? `id:${String(item.building_id)}`
          : `name:${normalizeKeyText(buildingName)}`
        const workType = item.work_type || ''
        const reportsStyleKey = `${datePart}|${buildingKey}|${workType}`
        const ov = overrides[reportsStyleKey]
        if (!ov) return item
        const user_names = Array.isArray(ov.user_names) ? ov.user_names : []
        const user_name = user_names.length > 0
          ? user_names.map((u) => u.user_name).filter(Boolean).join(', ')
          : null
        return {
          ...item,
          user_names,
          user_ids: user_names.map((u) => u.user_id),
          user_name,
        }
      })
    }
  } catch (_) {}

  scheduleData = scheduleData.sort((a, b) => {
    const dateA = a.incident_execution_datetime || a.execution_date
    const dateB = b.incident_execution_datetime || b.execution_date
    const timeA = dateA ? dayjs(dateA).valueOf() : 0
    const timeB = dateB ? dayjs(dateB).valueOf() : 0
    return timeB - timeA
  })

  return scheduleData
}
