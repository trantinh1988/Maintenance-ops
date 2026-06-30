import { getOptionLabel, PROJECT_ROLE_OPTIONS } from './constants'
import { scalePersonnelWeightedScores } from './personnelEffort'

const roleLabel = (role) => getOptionLabel(PROJECT_ROLE_OPTIONS, role) || role || '—'

const calcDurationDays = (start, end) => {
  if (!start || !end) return null
  const s = new Date(start)
  const e = new Date(end)
  return Math.max(Math.round((e - s) / 86400000) + 1, 1)
}

const taskPlannedDays = (task) => {
  const fromDates = calcDurationDays(task.start_date, task.due_date)
  if (fromDates) return fromDates
  const stored = parseInt(task.duration_days, 10)
  if (stored > 0) return stored
  return 1
}

const taskActualDays = (task) => {
  if (task.status !== 'completed') return 0
  if (task.start_date && task.completed_date) {
    return calcDurationDays(task.start_date, task.completed_date) || 0
  }
  if (task.start_date && task.due_date) {
    return calcDurationDays(task.start_date, task.due_date) || 0
  }
  const stored = parseInt(task.duration_days, 10)
  return stored > 0 ? stored : 0
}

const projectPlannedDays = (proj) => {
  const fromDates = calcDurationDays(proj?.start_date, proj?.planned_end_date)
  if (fromDates) return fromDates
  return 0
}

const splitDays = (totalDays, count, index) => {
  const total = Math.max(parseInt(totalDays, 10) || 0, 0)
  const n = Math.max(count, 1)
  const base = Math.floor(total / n)
  const remainder = total % n
  return base + (index < remainder ? 1 : 0)
}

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
      participation_from: pa?.participation_from ?? null,
      participation_to: pa?.participation_to ?? null,
      tasks_count: 0,
      tasks_completed: 0,
      planned_days: 0,
      actual_days: 0,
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

  let totalAssignedTasks = 0

  tasks.forEach((task) => {
    const assignees = task.assignments || []
    if (!assignees.length) return
    totalAssignedTasks += 1
    const count = assignees.length
    const plannedTotal = taskPlannedDays(task)
    const actualTotal = taskActualDays(task)
    const weight = parseInt(task.weight, 10) || 0
    const weighted = Math.round((weight * (task.progress_percent || 0)) / 100 / count)

    assignees.forEach((a, index) => {
      const person = ensurePerson(a.user)
      if (!person) return

      const plannedShare = splitDays(plannedTotal, count, index)
      const actualShare = actualTotal > 0 ? splitDays(actualTotal, count, index) : 0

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
        planned_days: plannedShare,
        actual_days: actualShare,
        weighted_contribution: weighted,
      }
      person.tasks.push(taskRow)
      person.tasks_count += 1
      if (task.status === 'completed') person.tasks_completed += 1
      person.planned_days += plannedShare
      person.actual_days += actualShare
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
    const pa = assignmentByUser[p.user_id]
    if (pa && !p.workspace_only) {
      const computedFrom = p.participation_from
      const computedTo = p.participation_to
      if (pa.participation_from) {
        p.participation_from = pa.participation_from
      } else if (!computedFrom && pa.assigned_at) {
        p.participation_from = pa.assigned_at.slice(0, 10)
      }
      if (pa.participation_to) {
        p.participation_to = pa.participation_to
      } else if (computedTo && !pa.participation_to) {
        p.participation_to = computedTo
      }
    }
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
          planned_days: 0,
          actual_days: 0,
        }
      }
      phaseMap[pk].tasks_count += 1
      if (t.status === 'completed') phaseMap[pk].tasks_completed += 1
      phaseMap[pk].planned_days += t.planned_days
      phaseMap[pk].actual_days += t.actual_days

      if (t.item_id) {
        if (!itemMap[t.item_id]) {
          itemMap[t.item_id] = {
            item_id: t.item_id,
            item_name: t.item_name,
            phase_id: t.phase_id,
            phase_name: t.phase_name,
            tasks_count: 0,
            tasks_completed: 0,
            planned_days: 0,
            actual_days: 0,
          }
        }
        itemMap[t.item_id].tasks_count += 1
        if (t.status === 'completed') itemMap[t.item_id].tasks_completed += 1
        itemMap[t.item_id].planned_days += t.planned_days
        itemMap[t.item_id].actual_days += t.actual_days
      }
    })
    return {
      ...p,
      weighted_contribution: Math.round(p.weighted_contribution),
      phases: Object.values(phaseMap),
      items: Object.values(itemMap),
    }
  })

  const scaledPersonnel = scalePersonnelWeightedScores(personnel, totalAssignedTasks)

  scaledPersonnel.sort((a, b) => a.name.localeCompare(b.name, 'vi'))

  const assignedTasks = tasks.filter((t) => (t.assignments || []).length > 0)
  const summaryPlanned =
    projectPlannedDays(project) ||
    assignedTasks.reduce((s, t) => s + taskPlannedDays(t), 0)
  const summaryActual = assignedTasks.reduce((s, t) => s + taskActualDays(t), 0)

  const summary = {
    total_personnel: scaledPersonnel.length,
    registered_count: scaledPersonnel.filter((p) => !p.workspace_only).length,
    workspace_only_count: scaledPersonnel.filter((p) => p.workspace_only).length,
    total_planned_days: summaryPlanned,
    total_actual_days: summaryActual,
    total_tasks_assigned: totalAssignedTasks,
  }

  return {
    project_id: project?.id,
    project_code: project?.code,
    project_name: project?.name,
    source: 'local',
    summary,
    personnel: scaledPersonnel,
  }
}
