import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { fetchProjectStaffingPlan } from '../api/projectApi'

export const STAFFING_REPORT_MAX_DAYS = 366

/** Tải dữ liệu báo cáo nhân công từ staffing-plan API. */
export const loadStaffingReportData = async (
  projectId,
  { from, to, phaseId, itemId, taskId, userId } = {},
) => {
  const [plan, dashRes] = await Promise.all([
    fetchProjectStaffingPlan(projectId, { from, to, phaseId, itemId, taskId }),
    api.get(`/projects/${projectId}/dashboard/`),
  ])
  const dash = getResponseObject(dashRes)

  return {
    project: dash?.project || {},
    staffingPlan: plan,
    generatedAt: dayjs(),
    filters: { from, to, phaseId, itemId, taskId, userId },
    aggregates: buildStaffingReportAggregates(plan, { userId }),
  }
}

/** Chuẩn hóa user id — tránh trùng 5 vs "5" trong Set. */
const normalizeUserId = (uid) => {
  if (uid == null || uid === '') return null
  const n = Number(uid)
  return Number.isFinite(n) ? n : uid
}

/** Khóa gom cùng một người (trùng tên từ nhiều tài khoản). */
const normalizePersonKey = (name) =>
  String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()

const resolveDisplayName = (uid, dayUsers, userNameById) => {
  const id = normalizeUserId(uid)
  const fromDay = (dayUsers || []).find((u) => normalizeUserId(u.id) === id)
  const raw = fromDay?.name || userNameById[id] || `NS #${id}`
  return String(raw).trim().replace(/\s+/g, ' ')
}

const comparePersonNames = (a, b) => a.localeCompare(b, 'vi')

/** Số CV tối đa trong một ngày làm việc của nhân sự (khớp cột Số CV ở bảng theo ngày). */
const peakDailyTaskCount = (tasksByDate = {}) => {
  const counts = Object.values(tasksByDate).map((taskIds) => taskIds.size)
  return counts.length ? Math.max(...counts) : 0
}

const taskHasUser = (task, userId) => {
  if (!userId) return true
  const target = normalizeUserId(userId)
  return (task.days || []).some((d) =>
    (d.user_ids || []).some((uid) => normalizeUserId(uid) === target),
  )
}

/** Gom KPI + bảng theo ngày / theo người / chi tiết CV. */
export const buildStaffingReportAggregates = (plan, { userId } = {}) => {
  const filterUserId = userId ? normalizeUserId(userId) : null
  const tasks = (plan?.tasks || []).filter(
    (t) => t.staffing_summary?.staffing_mode === 'daily' && taskHasUser(t, filterUserId),
  )

  const userNameById = {}
  const dailyMap = {}
  /** personKey -> aggregated person */
  const userMap = {}
  /** any user id -> canonical user id (sau khi gom theo tên) */
  const userIdToCanonical = {}

  tasks.forEach((task) => {
    const assigneeSet = new Set(
      (task.assignee_ids || [])
        .map((id) => normalizeUserId(id))
        .filter((id) => id != null),
    )
    const restrictToAssignees = assigneeSet.size > 0

    ;(task.days || []).forEach((day) => {
      ;(day.users || []).forEach((u) => {
        const id = normalizeUserId(u.id)
        if (id == null) return
        if (restrictToAssignees && !assigneeSet.has(id)) return
        if (u.name) userNameById[id] = String(u.name).trim().replace(/\s+/g, ' ')
      })
    })

    ;(task.days || []).forEach((day) => {
      const date = day.work_date
      if (!date) return

      const dayUsers = (day.user_ids || []).filter((uid) => {
        const id = normalizeUserId(uid)
        if (id == null) return false
        if (filterUserId && id !== filterUserId) return false
        if (restrictToAssignees && !assigneeSet.has(id)) return false
        return true
      })
      if (!dayUsers.length) return

      if (!dailyMap[date]) {
        dailyMap[date] = {
          work_date: date,
          people: new Map(),
          tasks: new Set(),
        }
      }
      const row = dailyMap[date]

      dayUsers.forEach((rawUid) => {
        const uid = normalizeUserId(rawUid)
        if (uid == null) return

        const displayName = resolveDisplayName(uid, day.users, userNameById)
        const personKey = normalizePersonKey(displayName)
        userNameById[uid] = displayName

        row.people.set(personKey, displayName)

        if (!userMap[personKey]) {
          userMap[personKey] = {
            user_id: uid,
            name: displayName,
            work_dates: new Set(),
            tasks_by_date: {},
          }
        }
        const person = userMap[personKey]
        if (uid < person.user_id) person.user_id = uid
        person.work_dates.add(date)
        if (!person.tasks_by_date[date]) person.tasks_by_date[date] = new Set()
        person.tasks_by_date[date].add(task.task_id)
        userIdToCanonical[uid] = person.user_id
      })
      row.tasks.add(task.task_id)
    })
  })

  const dailyRows = Object.values(dailyMap)
    .sort((a, b) => a.work_date.localeCompare(b.work_date))
    .map((row) => {
      const user_names = [...row.people.values()].sort(comparePersonNames)
      return {
        work_date: row.work_date,
        headcount: user_names.length,
        user_names,
        task_count: row.tasks.size,
      }
    })

  const userRows = Object.values(userMap)
    .map((u) => ({
      user_id: u.user_id,
      name: u.name,
      person_days: u.work_dates.size,
      task_count: peakDailyTaskCount(u.tasks_by_date),
    }))
    .sort((a, b) => b.person_days - a.person_days || comparePersonNames(a.name, b.name))

  let peakHeadcount = null
  let peakDate = null
  dailyRows.forEach((row) => {
    if (peakHeadcount == null || row.headcount > peakHeadcount) {
      peakHeadcount = row.headcount
      peakDate = row.work_date
    }
  })

  const totalPersonDays = userRows.reduce((s, u) => s + u.person_days, 0)

  return {
    tasks_with_daily_staffing: tasks.length,
    total_person_days: totalPersonDays,
    peak_headcount: peakHeadcount,
    peak_date: peakDate,
    dailyRows,
    userRows,
    taskRows: tasks,
    userNameById,
    userIdToCanonical,
  }
}

/** Ma trận người × ngày (số CV được phân công mỗi ngày). */
export const buildStaffingMatrix = (aggregates) => {
  const dates = (aggregates.dailyRows || []).map((r) => r.work_date)
  const userIds = (aggregates.userRows || []).map((r) => r.user_id)
  const matrix = {}
  const canonical = aggregates.userIdToCanonical || {}

  const toCanonical = (uid) => {
    const n = normalizeUserId(uid)
    return canonical[n] ?? canonical[uid] ?? n
  }

  userIds.forEach((uid) => {
    matrix[uid] = {}
    dates.forEach((d) => {
      matrix[uid][d] = 0
    })
  })

  ;(aggregates.taskRows || []).forEach((task) => {
    ;(task.days || []).forEach((day) => {
      const date = day.work_date
      if (!dates.includes(date)) return
      ;(day.user_ids || []).forEach((uid) => {
        const canon = toCanonical(uid)
        if (matrix[canon]) matrix[canon][date] = (matrix[canon][date] || 0) + 1
      })
    })
  })

  return { dates, userIds, matrix }
}

export const validateStaffingReportRange = (from, to) => {
  if (!from || !to) return { ok: true }
  const start = dayjs(from)
  const end = dayjs(to)
  if (end.isBefore(start, 'day')) {
    return { ok: false, message: 'Đến ngày phải sau từ ngày' }
  }
  const days = end.diff(start, 'day')
  if (days > STAFFING_REPORT_MAX_DAYS) {
    return { ok: false, message: `Khoảng ngày tối đa ${STAFFING_REPORT_MAX_DAYS} ngày` }
  }
  return { ok: true }
}
