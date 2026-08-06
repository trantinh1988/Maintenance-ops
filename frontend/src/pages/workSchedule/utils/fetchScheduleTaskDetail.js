/**
 * Tải chi tiết task lịch công tác theo loại nguồn (work_type).
 * Trả về record chuẩn hoá cho ScheduleTaskDetailDrawer.
 */
import api from '../../../utils/api'

function firstLine(text) {
  if (!text) return ''
  return String(text).trim().split('\n')[0].trim()
}

function mapAssignments(list) {
  if (!Array.isArray(list)) return []
  return list
    .map((a) => ({
      user_id: a.user_id ?? a.user?.id ?? a.id,
      user_name: a.user_name || a.user?.full_name || a.full_name || a.name || '',
    }))
    .filter((a) => a.user_name)
}

function usersFromStaffingDays(days) {
  if (!Array.isArray(days)) return []
  const seen = new Set()
  const out = []
  days.forEach((day) => {
    const users = Array.isArray(day?.users) ? day.users : []
    users.forEach((u) => {
      const id = u.id ?? u.user_id
      const name = u.name || u.user_name || u.full_name || ''
      const key = id != null ? `id:${id}` : `n:${name}`
      if (!name || seen.has(key)) return
      seen.add(key)
      out.push({ user_id: id, user_name: name })
    })
  })
  return out
}

function resolveProjectId(task) {
  if (!task) return null
  if (typeof task.project === 'object' && task.project?.id != null) return task.project.id
  if (task.project_id != null) return task.project_id
  if (typeof task.project === 'number') return task.project
  return null
}

function resolveSystemTypeNames(source) {
  if (!source) return []
  if (Array.isArray(source.system_type_names) && source.system_type_names.length) {
    return source.system_type_names
      .map((name) => String(name || '').trim())
      .filter(Boolean)
  }
  if (source.system_type_name) {
    return [String(source.system_type_name).trim()].filter(Boolean)
  }
  return []
}

function resolveDotList(source) {
  if (!source) return []
  if (Array.isArray(source.so_thu_tu_dot_list) && source.so_thu_tu_dot_list.length) {
    return [...new Set(source.so_thu_tu_dot_list.filter((d) => d != null))]
      .sort((a, b) => (a ?? 0) - (b ?? 0))
  }
  if (source.so_thu_tu_dot != null) return [source.so_thu_tu_dot]
  return []
}

function applyScheduleAggregates(record, options = {}) {
  if (!record) return record
  const systems = Array.isArray(options.system_type_names) && options.system_type_names.length
    ? options.system_type_names.map((name) => String(name || '').trim()).filter(Boolean)
    : resolveSystemTypeNames(record)
  const dots = Array.isArray(options.so_thu_tu_dot_list) && options.so_thu_tu_dot_list.length
    ? [...new Set(options.so_thu_tu_dot_list.filter((d) => d != null))]
      .sort((a, b) => (a ?? 0) - (b ?? 0))
    : resolveDotList(record)

  return {
    ...record,
    system_type_names: systems,
    so_thu_tu_dot_list: dots,
    so_thu_tu_dot: dots.length === 1 ? dots[0] : (dots.length ? null : record.so_thu_tu_dot ?? null),
  }
}

function fromPersonnelTask(task, incident, workType) {
  const assignments = mapAssignments(task.assignments)
  const systems = resolveSystemTypeNames(task)
  const dots = resolveDotList(task)
  return {
    work_type: workType || task.work_type || 'maintenance',
    source: 'personnel_task',
    task_id: task.id,
    status: task.status,
    execution_date: task.execution_date,
    end_date: task.end_date,
    incident_execution_datetime: task.execution_date,
    incident_end_datetime: task.end_date,
    building_name: task.building_name || null,
    building_id: task.building_id || task.building || null,
    system_type_names: systems,
    so_thu_tu_dot: dots.length === 1 ? dots[0] : task.so_thu_tu_dot ?? null,
    so_thu_tu_dot_list: dots,
    leader_name: task.leader_name || null,
    leader_id: task.leader_id || null,
    user_names: assignments,
    description: task.description || null,
    // Sự cố gắn kèm
    incident_id: incident?.id ?? task.incident_id ?? null,
    incident_title: incident?.title ?? task.incident_title ?? null,
    incident_error_description:
      incident?.error_description ?? task.incident_error_description ?? null,
    incident_description: incident?.description ?? null,
    incident_root_cause: incident?.root_cause ?? null,
    incident_solution: incident?.solution ?? null,
    incident_status: incident?.status ?? null,
    incident_priority: incident?.priority ?? null,
    incident_reported_at: incident?.reported_at ?? null,
    incident_resolved_at: incident?.resolved_at ?? null,
  }
}

/** Phiếu Sự cố là nguồn lịch (không còn lấy qua PersonnelTask). */
function fromIncidentTicket(inc) {
  const leaderId = inc.leader ?? inc.leader_id ?? null
  const ids = Array.isArray(inc.assigned_user_ids) ? inc.assigned_user_ids : []
  const names = Array.isArray(inc.assignee_names) ? inc.assignee_names : []
  const staffIds = ids.filter((uid) => leaderId == null || Number(uid) !== Number(leaderId))
  const user_names = staffIds.map((uid, i) => {
    const idx = ids.indexOf(uid)
    return {
      user_id: uid,
      user_name: (idx >= 0 ? names[idx] : null)
        || names[i]
        || `User #${uid}`,
    }
  }).filter((u) => u.user_name)

  // Fallback: daily_staffing flat rows
  if (!user_names.length && Array.isArray(inc.daily_staffing)) {
    const seen = new Set()
    inc.daily_staffing.forEach((row) => {
      const uid = row?.user_id
      if (uid == null || seen.has(uid)) return
      if (leaderId != null && Number(uid) === Number(leaderId)) return
      seen.add(uid)
      user_names.push({
        user_id: uid,
        user_name: row.user_name || `User #${uid}`,
      })
    })
  }

  return {
    work_type: 'incident',
    source: 'incident',
    task_id: inc.id,
    source_id: inc.id,
    status: inc.status,
    execution_date: inc.execution_start,
    end_date: inc.execution_end,
    incident_execution_datetime: inc.execution_start,
    incident_end_datetime: inc.execution_end,
    building_name: inc.building_name || null,
    building_id: inc.building || inc.building_id || null,
    system_type_names: inc.system_type_name ? [inc.system_type_name] : [],
    so_thu_tu_dot: null,
    leader_name: inc.leader_name || null,
    leader_id: leaderId,
    user_names,
    description: inc.title || null,
    incident_id: inc.id,
    incident_title: inc.title || null,
    incident_error_description: inc.error_description || null,
    incident_description: inc.description || null,
    incident_root_cause: inc.root_cause || null,
    incident_solution: inc.solution || null,
    incident_status: inc.status || null,
    incident_priority: inc.priority || null,
    incident_reported_at: inc.reported_at || null,
    incident_resolved_at: inc.resolved_at || null,
    linked_personnel_task_id: inc.linked_personnel_task_id || null,
  }
}

function fromConstruction(cw) {
  const ids = Array.isArray(cw.employee_ids) ? cw.employee_ids : []
  const names = Array.isArray(cw.employee_names) ? cw.employee_names : []
  const user_names = names.length
    ? names.map((n, i) => ({ user_id: ids[i], user_name: n }))
    : mapAssignments(cw.assignments)
  return {
    work_type: 'construction',
    source: 'construction_work',
    task_id: cw.id,
    status: cw.status,
    execution_date: cw.start_date,
    end_date: cw.end_date,
    building_name: cw.building_name || cw.name || null,
    system_type_names: [],
    leader_name: cw.leader_name || null,
    leader_id: cw.leader_id || cw.leader || null,
    user_names,
    construction_name: cw.name || null,
    construction_description: cw.description || null,
  }
}

function fromRepair(r, scheduleDay = null) {
  const ids = Array.isArray(r.assigned_to_ids) ? r.assigned_to_ids : []
  const names = Array.isArray(r.assigned_to_names) ? r.assigned_to_names : []
  const dayKey = scheduleDay
    ? String(scheduleDay).slice(0, 10)
    : null
  const dailyDays = r?.daily_staffing?.days
  let user_names = []
  if (Array.isArray(dailyDays) && dailyDays.length) {
    const dayRow = dayKey
      ? dailyDays.find((d) => String(d.work_date || '').slice(0, 10) === dayKey)
      : null
    const pick = dayRow || dailyDays.find((d) => (d.assignments || []).length || (d.user_ids || []).length)
    if (pick) {
      if (Array.isArray(pick.assignments) && pick.assignments.length) {
        user_names = pick.assignments.map((a) => ({
          user_id: a.user_id ?? a.id,
          user_name: a.name || '',
          shift: a.shift || null,
        }))
      } else if (Array.isArray(pick.users) && pick.users.length) {
        user_names = pick.users.map((u) => ({
          user_id: u.id,
          user_name: u.name || '',
          shift: u.shift || null,
        }))
      }
    }
  }
  if (!user_names.length && names.length) {
    user_names = names.map((n, i) => ({
      user_id: ids[i],
      user_name: typeof n === 'string' ? n : n?.full_name || '',
      shift: null,
    }))
  }
  const rangeEnd = r.actual_return_date || r.expected_return_date || r.receive_date
  return {
    work_type: 'repair',
    source: 'repair',
    task_id: r.id,
    status: r.status,
    execution_date: r.receive_date,
    end_date: rangeEnd,
    incident_execution_datetime: r.receive_date,
    incident_end_datetime: rangeEnd,
    building_name: r.building_name || null,
    system_type_names: r.system_type_name ? [r.system_type_name] : [],
    leader_name: r.leader_name || null,
    user_names,
    repair_code: firstLine(r.description) || r.equipment_name || `#${r.id}`,
    repair_description: r.description || null,
    equipment_name: r.equipment_name || null,
    serial_number: r.serial_number || null,
    warranty_status: r.warranty_status || null,
  }
}

function fromProjectTask(task, projectDetail, staffingUsers = []) {
  const project = projectDetail
    || (typeof task.project === 'object' && task.project ? task.project : {})
    || {}
  const assigns = staffingUsers.length
    ? staffingUsers
    : mapAssignments(task.assignments)
  const buildingName = (
    project.building_name
    || task.building_name
    || project.name
    || null
  )
  return {
    work_type: 'project',
    source: 'project_task',
    task_id: task.id,
    project_id: project.id || resolveProjectId(task),
    status: project.status || task.status,
    execution_date: task.start_date,
    end_date: task.due_date || task.end_date,
    building_name: buildingName,
    system_type_names: [],
    leader_name: project.project_manager_name || task.leader_name || null,
    user_names: assigns,
    task_names: task.name ? [task.name] : [],
    project_code: project.code || task.project_code || null,
    project_name: project.name || task.project_name || null,
    project_description: project.description || task.project_description || null,
  }
}

/**
 * @param {string} workType maintenance|incident|construction|repair|project
 * @param {number} taskId
 * @param {{
 *   date?: string,
 *   system_type_names?: string[],
 *   so_thu_tu_dot_list?: Array<number|string>,
 * }} [options]
 * — date: ngày lịch (YYYY-MM-DD) để lấy staffing NV đúng ngày
 * — system_type_names / so_thu_tu_dot_list: dữ liệu đã gộp từ dòng danh sách (nhiều hệ/đợt)
 */
export async function fetchScheduleTaskDetail(workType, taskId, options = {}) {
  const id = Number(taskId)
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Invalid task id')
  }
  const wt = workType || 'maintenance'
  const focusDate = options.date ? String(options.date).slice(0, 10) : ''

  let record = null

  if (wt === 'incident') {
    // Nguồn lịch sự cố = phiếu Incident (task_id trên lịch = incident.id).
    // Legacy FAB/cache có thể còn gửi PersonnelTask.id → resolve qua PT.incident_id.
    try {
      const { data: inc } = await api.get(`/incidents/${id}/`)
      record = fromIncidentTicket(inc)
    } catch (err) {
      if (err?.response?.status !== 404) throw err
    }

    if (!record) {
      try {
        const { data: task } = await api.get(`/personnel/tasks/${id}/`)
        if (!task || (task.work_type && task.work_type !== 'incident')) {
          throw new Error(`Incident #${id} not found`)
        }
        const incidentId = task.incident_id
        if (incidentId) {
          const { data: inc } = await api.get(`/incidents/${incidentId}/`)
          record = fromIncidentTicket(inc)
        } else {
          record = fromPersonnelTask(task, null, 'incident')
        }
      } catch (legacyErr) {
        if (legacyErr?.response?.status === 404) {
          throw new Error(`Incident #${id} not found`)
        }
        throw legacyErr
      }
    }
  } else if (wt === 'maintenance') {
    const { data: task } = await api.get(`/personnel/tasks/${id}/`)
    record = fromPersonnelTask(task, null, wt)
  } else if (wt === 'construction') {
    const { data } = await api.get(`/construction-works/${id}/`)
    record = fromConstruction(data)
  } else if (wt === 'repair') {
    const { data } = await api.get(`/repairs/${id}/`)
    record = fromRepair(data, focusDate || null)
  } else if (wt === 'project') {
    const { data: task } = await api.get(`/project-tasks/${id}/`)
    const projectId = resolveProjectId(task)
    let projectDetail = typeof task.project === 'object' && task.project?.code
      ? task.project
      : null
    if (projectId) {
      try {
        const { data } = await api.get(`/projects/${projectId}/`)
        projectDetail = data
      } catch {
        // giữ project_name từ task nếu có
      }
    }

    let staffingUsers = []
    try {
      const params = {}
      if (focusDate) {
        params.date_from = focusDate
        params.date_to = focusDate
      }
      const { data: staffing } = await api.get(`/project-tasks/${id}/daily_staffing/`, { params })
      staffingUsers = usersFromStaffingDays(staffing?.days)
      // Nếu lọc 1 ngày mà trống, lấy toàn bộ staffing của task
      if (!staffingUsers.length && focusDate) {
        const { data: allStaffing } = await api.get(`/project-tasks/${id}/daily_staffing/`)
        staffingUsers = usersFromStaffingDays(allStaffing?.days)
      }
    } catch {
      staffingUsers = []
    }

    record = fromProjectTask(task, projectDetail, staffingUsers)
  } else {
    throw new Error(`Unsupported work_type: ${wt}`)
  }

  return applyScheduleAggregates(record, options)
}
