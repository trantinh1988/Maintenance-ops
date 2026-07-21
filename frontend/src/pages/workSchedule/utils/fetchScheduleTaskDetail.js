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

function fromPersonnelTask(task, incident, workType) {
  const assignments = mapAssignments(task.assignments)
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
    system_type_names: task.system_type_name ? [task.system_type_name] : [],
    so_thu_tu_dot: task.so_thu_tu_dot,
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

function fromRepair(r) {
  const ids = Array.isArray(r.assigned_to_ids) ? r.assigned_to_ids : []
  const names = Array.isArray(r.assigned_to_names) ? r.assigned_to_names : []
  const user_names = names.length
    ? names.map((n, i) => ({ user_id: ids[i], user_name: typeof n === 'string' ? n : n?.full_name || '' }))
    : []
  return {
    work_type: 'repair',
    source: 'repair',
    task_id: r.id,
    status: r.status,
    execution_date: r.receive_date,
    end_date: r.actual_return_date || r.expected_return_date,
    building_name: r.building_name || null,
    system_type_names: [],
    leader_name: null,
    user_names,
    repair_code: firstLine(r.description) || r.equipment_name || `#${r.id}`,
    repair_description: r.description || null,
    equipment_name: r.equipment_name || null,
    serial_number: r.serial_number || null,
    warranty_status: r.warranty_status || null,
  }
}

function fromProjectTask(task) {
  const project = task.project_detail || task.project || {}
  const assigns = mapAssignments(task.assignments)
  return {
    work_type: 'project',
    source: 'project_task',
    task_id: task.id,
    project_id: project.id || task.project_id || task.project,
    status: project.status || task.status,
    execution_date: task.start_date,
    end_date: task.due_date || task.end_date,
    building_name: project.building_name || null,
    system_type_names: [],
    leader_name: project.project_manager_name || null,
    user_names: assigns,
    task_names: task.name ? [task.name] : [],
    project_code: project.code || null,
    project_name: project.name || null,
    project_description: project.description || null,
  }
}

/**
 * @param {string} workType maintenance|incident|construction|repair|project
 * @param {number} taskId
 */
export async function fetchScheduleTaskDetail(workType, taskId) {
  const id = Number(taskId)
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Invalid task id')
  }
  const wt = workType || 'maintenance'

  if (wt === 'maintenance' || wt === 'incident') {
    const { data: task } = await api.get(`/personnel/tasks/${id}/`)
    let incident = null
    const incidentId = task?.incident_id
    if (wt === 'incident' && incidentId) {
      try {
        const res = await api.get(`/incidents/${incidentId}/`)
        incident = res?.data || null
      } catch {
        incident = null
      }
    }
    return fromPersonnelTask(task, incident, wt)
  }

  if (wt === 'construction') {
    const { data } = await api.get(`/construction-works/${id}/`)
    return fromConstruction(data)
  }

  if (wt === 'repair') {
    const { data } = await api.get(`/repairs/${id}/`)
    return fromRepair(data)
  }

  if (wt === 'project') {
    const { data } = await api.get(`/project-tasks/${id}/`)
    return fromProjectTask(data)
  }

  throw new Error(`Unsupported work_type: ${wt}`)
}
