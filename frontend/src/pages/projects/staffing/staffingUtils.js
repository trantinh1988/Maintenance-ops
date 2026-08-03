import dayjs from 'dayjs'
import { NODE_TYPES } from '../workspace/buildWbsTree'

/** Nhãn tóm tắt NS trên WBS: một số nếu đều, `min–max` nếu thay đổi theo ngày. */
export const formatStaffingHeadcountLabel = (summary) => {
  if (!summary || summary.staffing_mode !== 'daily') return null

  const min = summary.min_headcount
  const max = summary.max_headcount
  if (min != null && max != null) {
    if (min === max) return `${min}`
    return `${min}–${max}`
  }

  const byDate = summary.by_date || {}
  const counts = Object.keys(byDate)
    .sort()
    .map((d) => byDate[d])
  if (!counts.length) return null
  const lo = Math.min(...counts)
  const hi = Math.max(...counts)
  if (lo === hi) return `${lo}`
  return `${lo}–${hi}`
}

export const formatStaffingTooltip = (summary) => {
  if (!summary || summary.staffing_mode !== 'daily') {
    return 'Chưa lập lịch nhân sự theo ngày — mở tab Phân công'
  }
  const parts = Object.entries(summary.by_date || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, n]) => `${dayjs(d).format('DD/MM')}: ${n} người`)
  const range =
    summary.min_headcount != null && summary.max_headcount != null
      ? `${summary.min_headcount}–${summary.max_headcount} người/ngày`
      : ''
  const total = summary.total_person_days
    ? ` · ${summary.total_person_days} ngày công`
    : ''
  return [range + total, ...parts].filter(Boolean).join('\n')
}

export const enumerateTaskDates = (startDate, finishDate) => {
  if (!startDate || !finishDate) return []
  const start = dayjs(startDate).startOf('day')
  const end = dayjs(finishDate).startOf('day')
  if (end.isBefore(start)) return []
  const dates = []
  let cur = start
  while (!cur.isAfter(end, 'day')) {
    dates.push(cur.format('YYYY-MM-DD'))
    cur = cur.add(1, 'day')
  }
  return dates
}

export const findWbsNodeByEntityId = (nodes, entityId, nodeTypes = null) => {
  if (entityId == null) return null
  const allowed = nodeTypes || [NODE_TYPES.TASK, NODE_TYPES.SUBTASK]
  let found = null
  const walk = (list) => {
    list.forEach((node) => {
      if (found) return
      if (allowed.includes(node.nodeType) && node.entityId === entityId) {
        found = node
        return
      }
      if (node.children?.length) walk(node.children)
    })
  }
  walk(nodes || [])
  return found
}

export const findFirstStaffingTask = (nodes) => {
  let found = null
  const walk = (list) => {
    list.forEach((node) => {
      if (found) return
      if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
        found = node
        return
      }
      if (node.children?.length) walk(node.children)
    })
  }
  walk(nodes || [])
  return found
}

export const buildStaffingAntTree = (nodes, wbsNumberMap) => {
  const walk = (node) => {
    const isTask = node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
    const prefix = wbsNumberMap?.get(node.key)
    const label = prefix ? `${prefix} ${node.name}` : node.name
    const entry = {
      key: node.key,
      title: label,
      selectable: isTask,
      disabled: !isTask,
      entityId: node.entityId,
      nodeType: node.nodeType,
    }
    if (node.children?.length) {
      entry.children = node.children.map(walk)
    }
    return entry
  }
  return (nodes || []).map(walk)
}

/** @deprecated Dùng gridToDaysPayload từ assignments/staffingUtils (có F/S/C). */
export { gridToDaysPayload } from '../../assignments/staffingUtils'

/** Tổng hợp KPI nguồn lực từ staffing-plan API (Tab Phân công / nhân công). */
export const computeResourceSummaryFromStaffingPlan = (plan) => {
  if (!plan) return null
  if (plan.summary?.total_person_days != null) return plan.summary

  const dailyTotals = {}
  let tasksWithDaily = 0
  const dailyUserSets = {}
  let totalPersonDays = 0

  ;(plan.tasks || []).forEach((task) => {
    let summary = task.staffing_summary
    if (!summary || summary.staffing_mode !== 'daily') {
      const dayRows = task.days || []
      if (!dayRows.some((d) => (d.user_ids || []).length || (d.assignments || []).length)) return
      summary = { staffing_mode: 'daily' }
    }

    if (summary.staffing_mode !== 'daily') return
    tasksWithDaily += 1
    if (summary.total_person_days != null) {
      totalPersonDays += Number(summary.total_person_days) || 0
    }
    ;(task.days || []).forEach((day) => {
      if (!day.work_date) return
      if (!dailyUserSets[day.work_date]) dailyUserSets[day.work_date] = new Set()
      ;(day.user_ids || []).forEach((uid) => dailyUserSets[day.work_date].add(uid))
      if (day.person_days != null && summary.total_person_days == null) {
        totalPersonDays += Number(day.person_days) || 0
      }
    })
  })

  Object.entries(dailyUserSets).forEach(([d, users]) => {
    dailyTotals[d] = users.size
  })
  if (!totalPersonDays) {
    totalPersonDays = Object.values(dailyUserSets).reduce((s, users) => s + users.size, 0)
  }

  let peakHeadcount = null
  let peakDate = null
  Object.entries(dailyTotals).forEach(([d, count]) => {
    if (peakHeadcount == null || count > peakHeadcount) {
      peakHeadcount = count
      peakDate = d
    }
  })

  return {
    total_person_days: Math.round(totalPersonDays * 100) / 100,
    tasks_with_daily_staffing: tasksWithDaily,
    peak_headcount: peakHeadcount,
    peak_date: peakDate,
    daily_totals: dailyTotals,
  }
}

/** Tổng hợp KPI nguồn lực từ cây WBS (fallback khi chưa có staffing-plan API). */
export const computeResourceSummaryFromWbs = (nodes) => {
  const dailyTotals = {}
  let totalPersonDays = 0
  let tasksWithDaily = 0

  const walk = (list) => {
    list.forEach((node) => {
      const summary = node.staffingSummary
      if (summary?.staffing_mode === 'daily') {
        tasksWithDaily += 1
        totalPersonDays += summary.total_person_days || 0
        Object.entries(summary.by_date || {}).forEach(([d, count]) => {
          dailyTotals[d] = (dailyTotals[d] || 0) + count
        })
      }
      if (node.children?.length) walk(node.children)
    })
  }
  walk(nodes || [])

  let peakHeadcount = null
  let peakDate = null
  Object.entries(dailyTotals).forEach(([d, count]) => {
    if (peakHeadcount == null || count > peakHeadcount) {
      peakHeadcount = count
      peakDate = d
    }
  })

  return {
    total_person_days: totalPersonDays,
    tasks_with_daily_staffing: tasksWithDaily,
    peak_headcount: peakHeadcount,
    peak_date: peakDate,
    daily_totals: dailyTotals,
  }
}

/** Tính khối lượng còn lại (ngày công) theo user từ staffing-plan. */
export const computeWorkloadByUserFromStaffingPlan = (staffingPlan, tasks = [], todayStr) => {
  const today = todayStr || dayjs().format('YYYY-MM-DD')
  const completedIds = new Set(
    (tasks || []).filter((t) => t.status === 'completed').map((t) => t.id)
  )
  const counts = {}
  const datesByUser = {}

  ;(staffingPlan?.tasks || []).forEach((taskRow) => {
    if (completedIds.has(taskRow.task_id)) return
    ;(taskRow.days || []).forEach((day) => {
      if (!day.work_date || day.work_date < today) return
      const items = Array.isArray(day.assignments) && day.assignments.length
        ? day.assignments
        : (day.user_ids || []).map((uid) => ({ user_id: uid, shift: 'full' }))
      items.forEach((item) => {
        const uid = item.user_id ?? item.id
        if (uid == null) return
        const shift = item.shift || 'full'
        const w = shift === 'am' || shift === 'pm' ? 0.5 : 1
        counts[uid] = Math.round(((counts[uid] || 0) + w) * 100) / 100
        if (!datesByUser[uid]) datesByUser[uid] = new Set()
        datesByUser[uid].add(day.work_date)
      })
    })
  })

  return counts
}

export const formatWorkDatesShort = (dates = [], max = 5) => {
  if (!dates?.length) return '—'
  const sorted = [...dates].sort()
  const labels = sorted.slice(0, max).map((d) => dayjs(d).format('DD/MM'))
  if (sorted.length > max) labels.push(`+${sorted.length - max}`)
  return labels.join(', ')
}
