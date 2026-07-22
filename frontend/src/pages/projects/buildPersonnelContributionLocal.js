import { getOptionLabel, PROJECT_ROLE_OPTIONS } from './constants'
import {
  applyParticipationPercentFromProjectDays,
  sortPersonnelByRole,
} from './personnelEffort'
import {
  computeResourceSummaryFromStaffingPlan,
  computeResourceSummaryFromWbs,
} from './staffing/staffingUtils'
import { buildStaffingReportAggregates } from './report/staffingReportData'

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

const taskEndDate = (task) => task.completed_date || task.due_date || null

/** Ngày HT dự án = khoảng lịch từ ngày bắt đầu sớm nhất → ngày kết thúc muộn nhất. */
const projectWorkSpanDays = (tasks) => {
  const starts = []
  const ends = []
  tasks.forEach((task) => {
    if (task.start_date) starts.push(task.start_date)
    const end = taskEndDate(task)
    if (end) ends.push(end)
  })
  if (!starts.length || !ends.length) return 0
  const minStart = starts.reduce((a, b) => (a < b ? a : b))
  const maxEnd = ends.reduce((a, b) => (a > b ? a : b))
  return calcDurationDays(minStart, maxEnd) || 0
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

const buildStaffingIndex = (staffingPlan) => {
  const index = {}
  ;(staffingPlan?.tasks || []).forEach((taskRow) => {
    ;(taskRow.days || []).forEach((day) => {
      ;(day.user_ids || []).forEach((uid) => {
        if (!index[taskRow.task_id]) index[taskRow.task_id] = []
        index[taskRow.task_id].push({ user_id: uid, work_date: day.work_date })
      })
    })
  })
  return index
}

const userWorkDates = (taskId, userId, staffingIndex) => {
  const rows = staffingIndex[taskId] || []
  return [...new Set(rows.filter((r) => r.user_id === userId).map((r) => r.work_date))].sort()
}

const taskPersonDays = (taskId, staffingIndex) => (staffingIndex[taskId] || []).length

const userPlannedDays = (taskId, userId, staffingIndex, plannedTotal, assigneeCount, assigneeIndex) => {
  const dates = userWorkDates(taskId, userId, staffingIndex)
  if (dates.length) return dates.length
  return splitDays(plannedTotal, assigneeCount, assigneeIndex)
}

const userActualDays = (task, userId, staffingIndex, actualTotal, assigneeCount, assigneeIndex) => {
  const dates = userWorkDates(task.id, userId, staffingIndex)
  if (dates.length) {
    if (task.status !== 'completed') return 0
    const completed = task.completed_date
    if (completed) {
      return dates.filter((d) => d <= completed).length
    }
    return dates.length
  }
  if (actualTotal <= 0) return 0
  return splitDays(actualTotal, assigneeCount, assigneeIndex)
}

const weightedContribution = (weight, progress, userDays, taskPersonDaysCount, assigneeCount) => {
  const p = progress || 0
  if (taskPersonDaysCount > 0) {
    return Math.round((weight * p) / 100 * (userDays / taskPersonDaysCount))
  }
  const count = Math.max(assigneeCount, 1)
  return Math.round((weight * p) / 100 / count)
}

/** Gộp metadata team từ API vào kết quả tính từ Tab Phân công (nguồn lực theo ngày). */
export const mergeApiPersonnelMetadata = (local, apiResult) => {
  if (!local?.personnel || !apiResult?.personnel?.length) return local

  const apiByUser = Object.fromEntries(apiResult.personnel.map((p) => [p.user_id, p]))
  const mergedPersonnel = local.personnel.map((person) => {
    const apiPerson = apiByUser[person.user_id]
    if (!apiPerson) return person

    const merged = {
      ...person,
      assignment_id: apiPerson.assignment_id ?? person.assignment_id,
      project_role: apiPerson.project_role ?? person.project_role,
      project_role_label: apiPerson.project_role_label ?? person.project_role_label,
      role_source: apiPerson.role_source ?? person.role_source,
      workspace_only: apiPerson.workspace_only ?? person.workspace_only,
      assignment_status: apiPerson.assignment_status ?? person.assignment_status,
      project_joined_at: apiPerson.project_joined_at ?? person.project_joined_at,
      person_days: person.person_days ?? apiPerson.person_days,
    }

    if (person.tasks_count <= 0) {
      merged.participation_from = apiPerson.participation_from ?? person.participation_from
      merged.participation_to = apiPerson.participation_to ?? person.participation_to
    }

    return merged
  })

  const localUserIds = new Set(mergedPersonnel.map((p) => p.user_id))
  apiResult.personnel.forEach((apiPerson) => {
    if (!localUserIds.has(apiPerson.user_id)) {
      mergedPersonnel.push(apiPerson)
    }
  })

  const summary = {
    ...local.summary,
    total_planned_days:
      apiResult.summary?.total_planned_days ?? local.summary.total_planned_days,
    total_actual_days:
      apiResult.summary?.total_actual_days ?? local.summary.total_actual_days,
    total_tasks_assigned:
      apiResult.summary?.total_tasks_assigned ?? local.summary.total_tasks_assigned,
  }

  return {
    ...local,
    source: apiResult.source || local.source,
    summary,
    personnel: sortPersonnelByRole(
      applyParticipationPercentFromProjectDays(mergedPersonnel, summary.total_actual_days),
    ),
  }
}

export const buildPersonnelContributionLocal = ({
  project,
  assignments = [],
  tasks = [],
  users = [],
  staffingPlan = null,
  wbsTree = null,
}) => {
  const userMap = Object.fromEntries(users.map((u) => [u.id, u]))
  const assignmentByUser = Object.fromEntries(assignments.map((a) => [a.user, a]))
  const staffingIndex = buildStaffingIndex(staffingPlan)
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
      planned_days: 0,
      actual_days: 0,
      person_days: 0,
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
    const staffingRows = staffingIndex[task.id] || []
    if (!assignees.length && !staffingRows.length) return

    const assignmentByUserId = Object.fromEntries(assignees.map((a) => [a.user, a]))
    const participantIds = [
      ...new Set([
        ...assignees.map((a) => a.user),
        ...staffingRows.map((r) => r.user_id),
      ]),
    ].sort((a, b) => a - b)

    if (!participantIds.length) return

    totalAssignedTasks += 1
    const assigneeCount = participantIds.length
    const plannedTotal = taskPlannedDays(task)
    const actualTotal = taskActualDays(task)
    const weight = parseInt(task.weight, 10) || 0
    const taskPersonDaysCount = taskPersonDays(task.id, staffingIndex)
    const hasDaily = taskPersonDaysCount > 0

    participantIds.forEach((userId, assigneeIndex) => {
      const a = assignmentByUserId[userId]
      const person = ensurePerson(userId)
      if (!person) return

      const workDates = userWorkDates(task.id, userId, staffingIndex)
      const plannedShare = userPlannedDays(
        task.id,
        userId,
        staffingIndex,
        plannedTotal,
        assigneeCount,
        assigneeIndex,
      )
      const actualShare = userActualDays(
        task,
        userId,
        staffingIndex,
        actualTotal,
        assigneeCount,
        assigneeIndex,
      )
      const weighted = weightedContribution(
        weight,
        task.progress_percent || 0,
        plannedShare,
        taskPersonDaysCount,
        assigneeCount,
      )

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
        assigned_at: a?.assigned_at,
        started_at: a?.started_at,
        completed_at: a?.completed_at,
        planned_days: plannedShare,
        actual_days: actualShare,
        weighted_contribution: weighted,
        work_dates: workDates,
        staffing_source: hasDaily ? 'daily' : 'assignment',
      }
      person.tasks.push(taskRow)
      person.tasks_count += 1
      if (task.status === 'completed') person.tasks_completed += 1
      person.planned_days += plannedShare
      person.actual_days += actualShare
      person.weighted_contribution += weighted

      let from
      let to
      if (workDates.length) {
        from = workDates[0]
        to = workDates[workDates.length - 1]
      } else {
        from = task.start_date || a?.assigned_at
        to = task.completed_date || task.due_date
      }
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
    if (pa && !p.workspace_only && p.tasks_count <= 0) {
      if (pa.participation_from) {
        p.participation_from = pa.participation_from
      } else if (pa.assigned_at) {
        p.participation_from = pa.assigned_at.slice(0, 10)
      }
      if (pa.participation_to) {
        p.participation_to = pa.participation_to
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

  const staffingAggregates = staffingPlan ? buildStaffingReportAggregates(staffingPlan) : null
  if (staffingAggregates) {
    const personDaysByUser = Object.fromEntries(
      (staffingAggregates.userRows || []).map((row) => [row.user_id, row.person_days])
    )
    personnel.forEach((person) => {
      const personDays = personDaysByUser[person.user_id]
      if (personDays != null) {
        person.person_days = personDays
      } else {
        const uniqueDates = new Set()
        ;(person.tasks || []).forEach((t) => {
          ;(t.work_dates || []).forEach((d) => uniqueDates.add(d))
        })
        person.person_days = uniqueDates.size
      }
    })
  } else {
    personnel.forEach((person) => {
      const uniqueDates = new Set()
      ;(person.tasks || []).forEach((t) => {
        ;(t.work_dates || []).forEach((d) => uniqueDates.add(d))
      })
      person.person_days = uniqueDates.size
    })
  }

  const assignedTasks = tasks.filter((t) => {
    const hasAssignees = (t.assignments || []).length > 0
    const hasStaffing = (staffingIndex[t.id] || []).length > 0
    return hasAssignees || hasStaffing
  })
  const summaryPlanned =
    projectPlannedDays(project) ||
    assignedTasks.reduce((s, t) => s + taskPlannedDays(t), 0)
  const summaryActual = projectWorkSpanDays(assignedTasks)

  const scaledPersonnel = applyParticipationPercentFromProjectDays(personnel, summaryActual)
  const sortedPersonnel = sortPersonnelByRole(scaledPersonnel)

  const resourceSummary =
    computeResourceSummaryFromStaffingPlan(staffingPlan) ||
    (wbsTree?.length ? computeResourceSummaryFromWbs(wbsTree) : null) ||
    {}

  const summary = {
    total_personnel: sortedPersonnel.length,
    registered_count: sortedPersonnel.filter((p) => !p.workspace_only).length,
    workspace_only_count: sortedPersonnel.filter((p) => p.workspace_only).length,
    total_planned_days: summaryPlanned,
    total_actual_days: summaryActual,
    total_tasks_assigned: totalAssignedTasks,
    total_person_days:
      staffingAggregates?.total_person_days ?? resourceSummary?.total_person_days ?? 0,
    tasks_with_daily_staffing:
      staffingAggregates?.tasks_with_daily_staffing ??
      resourceSummary?.tasks_with_daily_staffing ??
      0,
    peak_headcount: staffingAggregates?.peak_headcount ?? resourceSummary?.peak_headcount ?? null,
    peak_date: staffingAggregates?.peak_date ?? resourceSummary?.peak_date ?? null,
  }

  return {
    project_id: project?.id,
    project_code: project?.code,
    project_name: project?.name,
    source: 'local',
    summary,
    personnel: sortedPersonnel,
  }
}
