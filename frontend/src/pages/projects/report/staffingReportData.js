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

const taskHasUser = (task, userId) => {
  if (!userId) return true
  return (task.days || []).some((d) => (d.user_ids || []).includes(userId))
}

/** Tổng số CV trên tất cả ngày tham gia của nhân sự (cộng Số CV từng ngày). */
const totalTaskCountAcrossWorkDates = (tasksByDate = {}) =>
  Object.values(tasksByDate).reduce((sum, taskIds) => sum + taskIds.size, 0)

/** Gom KPI + bảng theo ngày / theo người / chi tiết CV. */
export const buildStaffingReportAggregates = (plan, { userId } = {}) => {
  const tasks = (plan?.tasks || []).filter(
    (t) => t.staffing_summary?.staffing_mode === 'daily' && taskHasUser(t, userId),
  )

  const userNameById = {}
  const dailyMap = {}
  const userMap = {}

  tasks.forEach((task) => {
    ;(task.days || []).forEach((day) => {
      const date = day.work_date
      if (!date) return

      const dayUsers = (day.user_ids || []).filter((uid) => !userId || uid === userId)
      if (!dayUsers.length) return

      if (!dailyMap[date]) {
        dailyMap[date] = { work_date: date, headcount: 0, user_ids: new Set(), tasks: new Set() }
      }
      const row = dailyMap[date]
      dayUsers.forEach((uid) => {
        row.user_ids.add(uid)
        row.headcount = row.user_ids.size

        const fromApi = (day.users || []).find((u) => u.id === uid)
        if (!userMap[uid]) {
          userMap[uid] = {
            user_id: uid,
            name: fromApi?.name || `NS #${uid}`,
            work_dates: new Set(),
            tasks_by_date: {},
          }
        }
        userMap[uid].work_dates.add(date)
        if (!userMap[uid].tasks_by_date[date]) {
          userMap[uid].tasks_by_date[date] = new Set()
        }
        userMap[uid].tasks_by_date[date].add(task.task_id)
        if (fromApi?.name) userNameById[uid] = fromApi.name
        else if (!userNameById[uid]) userNameById[uid] = userMap[uid].name
      })
      row.tasks.add(task.task_id)
    })

    ;(task.days || []).forEach((day) => {
      ;(day.users || []).forEach((u) => {
        if (u.id) userNameById[u.id] = u.name || userNameById[u.id]
      })
    })
  })

  const dailyRows = Object.values(dailyMap)
    .sort((a, b) => a.work_date.localeCompare(b.work_date))
    .map((row) => ({
      work_date: row.work_date,
      headcount: row.headcount,
      user_names: [...row.user_ids].map((id) => userNameById[id] || `NS #${id}`).sort(),
      task_count: row.tasks.size,
    }))

  const userRows = Object.values(userMap)
    .map((u) => ({
      user_id: u.user_id,
      name: userNameById[u.user_id] || u.name,
      person_days: u.work_dates.size,
      task_count: totalTaskCountAcrossWorkDates(u.tasks_by_date),
    }))
    .sort((a, b) => b.person_days - a.person_days || a.name.localeCompare(b.name, 'vi'))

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
  }
}

/** Ma trận người × ngày (1 = có phân công ít nhất 1 CV trong phạm vi). */
export const buildStaffingMatrix = (aggregates) => {
  const dates = (aggregates.dailyRows || []).map((r) => r.work_date)
  const userIds = (aggregates.userRows || []).map((r) => r.user_id)
  const matrix = {}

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
        if (matrix[uid]) matrix[uid][date] = (matrix[uid][date] || 0) + 1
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
