import { getOptionLabel, PROJECT_ROLE_OPTIONS } from './constants'

const roleLabel = (role) => getOptionLabel(PROJECT_ROLE_OPTIONS, role) || role || '—'

const taskPlannedEffort = (task) => {
  const effort = parseFloat(task.planned_effort)
  if (effort > 0) return effort
  const start = task.start_date ? new Date(task.start_date) : null
  const end = task.due_date ? new Date(task.due_date) : null
  let days = parseInt(task.duration_days, 10)
  if (!days && start && end) {
    days = Math.max(Math.round((end - start) / 86400000) + 1, 1)
  }
  return Math.max(days || 1, 1) * 8
}

const splitEffort = (total, count) =>
  Math.round((total / Math.max(count, 1)) * 100) / 100

/** Fallback khi API personnel-contribution chưa sẵn sàng — dùng tasks/assignments đã load ở ProjectDetail */
export const buildPersonnelContributionLocal = ({
  project,
  assignments = [],
  tasks = [],
  users = [],
}) => {
  const userMap = Object.fromEntries(users.map((u) => [u.id, u]))
  const assignmentByUser = Object.fromEntries(assignments.map((a) => [a.user, a]))
  const personnelMap = {}

  const ensurePerson = (userId) => {
    if (personnelMap[userId]) return personnelMap[userId]
    const user = userMap[userId]
    if (!user) return null
    const pa = assignmentByUser[userId]
    let role = pa?.role
    let roleSource = 'registered'
    let workspaceOnly = false

    if (project?.project_manager === userId && !pa) {
      role = 'manager'
      roleSource = 'project_manager'
    } else if (!pa) {
      role = role || 'technician'
      roleSource = 'workspace_only'
      workspaceOnly = true
    }

    personnelMap[userId] = {
      user_id: userId,
      name: user.full_name || user.username,
      username: user.username,
      project_role: role,
      project_role_label: roleLabel(role),
      role_source: roleSource,
      assignment_id: pa?.id ?? null,
      assignment_status: pa?.status ?? null,
      project_joined_at: pa?.assigned_at ?? null,
      participation_from: null,
      participation_to: null,
      tasks_count: 0,
      tasks_completed: 0,
      planned_effort_hours: 0,
      actual_effort_hours: 0,
      weighted_contribution: 0,
      workspace_only: workspaceOnly,
      tasks: [],
      phases: [],
      items: [],
    }
    return personnelMap[userId]
  }

  assignments.forEach((a) => ensurePerson(a.user))
  if (project?.project_manager) ensurePerson(project.project_manager)

  tasks.forEach((task) => {
    const assignees = task.assignments || []
    if (!assignees.length) return
    const count = assignees.length
    const plannedShare = splitEffort(taskPlannedEffort(task), count)
    const actualTotal = parseFloat(task.actual_effort) || 0
    const actualShare = actualTotal > 0 ? splitEffort(actualTotal, count) : 0
    const weight = parseInt(task.weight, 10) || 0
    const weighted = Math.round((weight * (task.progress_percent || 0)) / 100 / count * 100) / 100

    assignees.forEach((a) => {
      const person = ensurePerson(a.user)
      if (!person) return

      const taskRow = {
        task_id: task.id,
        task_name: task.name,
        phase_id: task.phase,
        phase_name: task.phase_name || '—',
        item_id: task.item,
        item_name: task.item_name || '—',
        status: task.status,
        progress_percent: task.progress_percent || 0,
        weight,
        start_date: task.start_date,
        due_date: task.due_date,
        completed_date: task.completed_date,
        assigned_at: a.assigned_at,
        started_at: a.started_at,
        completed_at: a.completed_at,
        planned_effort_hours: plannedShare,
        actual_effort_hours: actualShare,
        weighted_contribution: weighted,
      }
      person.tasks.push(taskRow)
      person.tasks_count += 1
      if (task.status === 'completed') person.tasks_completed += 1
      person.planned_effort_hours += plannedShare
      person.actual_effort_hours += actualShare
      person.weighted_contribution += weighted

      const from = task.start_date || a.assigned_at
      const to = task.completed_date || task.due_date
      if (from && (!person.participation_from || from < person.participation_from)) {
        person.participation_from = from
      }
      if (to && (!person.participation_to || to > person.participation_to)) {
        person.participation_to = to
      }
    })
  })

  const personnel = Object.values(personnelMap).map((p) => {
    const phaseMap = {}
    const itemMap = {}
    p.tasks.forEach((t) => {
      const pk = t.phase_id || 0
      if (!phaseMap[pk]) {
        phaseMap[pk] = {
          phase_id: t.phase_id,
          phase_name: t.phase_name,
          tasks_count: 0,
          tasks_completed: 0,
          planned_effort_hours: 0,
          actual_effort_hours: 0,
        }
      }
      phaseMap[pk].tasks_count += 1
      if (t.status === 'completed') phaseMap[pk].tasks_completed += 1
      phaseMap[pk].planned_effort_hours += t.planned_effort_hours
      phaseMap[pk].actual_effort_hours += t.actual_effort_hours

      if (t.item_id) {
        if (!itemMap[t.item_id]) {
          itemMap[t.item_id] = {
            item_id: t.item_id,
            item_name: t.item_name,
            phase_id: t.phase_id,
            phase_name: t.phase_name,
            tasks_count: 0,
            tasks_completed: 0,
            planned_effort_hours: 0,
            actual_effort_hours: 0,
          }
        }
        itemMap[t.item_id].tasks_count += 1
        if (t.status === 'completed') itemMap[t.item_id].tasks_completed += 1
        itemMap[t.item_id].planned_effort_hours += t.planned_effort_hours
        itemMap[t.item_id].actual_effort_hours += t.actual_effort_hours
      }
    })
    return {
      ...p,
      planned_effort_hours: Math.round(p.planned_effort_hours * 100) / 100,
      actual_effort_hours: Math.round(p.actual_effort_hours * 100) / 100,
      weighted_contribution: Math.round(p.weighted_contribution * 100) / 100,
      phases: Object.values(phaseMap),
      items: Object.values(itemMap),
    }
  })

  personnel.sort((a, b) => a.name.localeCompare(b.name, 'vi'))

  const summary = {
    total_personnel: personnel.length,
    registered_count: personnel.filter((p) => !p.workspace_only).length,
    workspace_only_count: personnel.filter((p) => p.workspace_only).length,
    total_planned_effort_hours: Math.round(
      personnel.reduce((s, p) => s + p.planned_effort_hours, 0) * 100,
    ) / 100,
    total_actual_effort_hours: Math.round(
      personnel.reduce((s, p) => s + p.actual_effort_hours, 0) * 100,
    ) / 100,
    total_tasks_assigned: personnel.reduce((s, p) => s + p.tasks_count, 0),
  }

  return {
    project_id: project?.id,
    project_code: project?.code,
    project_name: project?.name,
    source: 'local',
    summary,
    personnel,
  }
}
