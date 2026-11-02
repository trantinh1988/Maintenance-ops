/**
 * Phân tích "cần xử lý" của một dự án từ dữ liệu workspace đã tải (không gọi API).
 * Quy tắc quá hạn khớp backend `overdue_task_q`: quá hạn mà chưa hoàn thành,
 * không chờ rollup gắn status='overdue'.
 */
import dayjs from 'dayjs'
import { NODE_TYPES } from './workspace/buildWbsTree'

export const DUE_SOON_DAYS = 7

export const ATTENTION_GROUPS = [
  { key: 'overdue', label: 'Quá hạn', tone: 'danger', empty: 'Không có công việc quá hạn' },
  { key: 'dueSoon', label: `Đến hạn ${DUE_SOON_DAYS} ngày`, tone: 'warning', empty: `Không có công việc đến hạn trong ${DUE_SOON_DAYS} ngày` },
  { key: 'unassigned', label: 'Chưa phân công', tone: 'warning', empty: 'Mọi công việc đang mở đều đã có người' },
  { key: 'noDates', label: 'Thiếu ngày', tone: 'neutral', empty: 'Mọi công việc đang mở đều có ngày bắt đầu / hạn' },
]

const isDone = (t) => t.status === 'completed' || (t.progress_percent ?? 0) >= 100

/** Công việc "thực" — không có công việc con (cha chỉ là nhóm, tránh đếm hai lần) */
export function leafTasks(tasks = []) {
  const parentIds = new Set(tasks.map((t) => t.parent_task).filter(Boolean))
  return tasks.filter((t) => !parentIds.has(t.id))
}

/** Người có lịch theo ngày trên từng công việc + số người tại công trình hôm nay */
function staffingIndex(staffingPlan, todayKey) {
  const staffedTaskIds = new Set()
  const onsiteToday = new Set()
  ;(staffingPlan?.tasks || []).forEach((row) => {
    ;(row.days || []).forEach((day) => {
      const people = Array.isArray(day.assignments) && day.assignments.length
        ? day.assignments.map((a) => a.user_id ?? a.id)
        : day.user_ids || []
      if (!people.length) return
      staffedTaskIds.add(row.task_id)
      if (day.work_date === todayKey) people.forEach((uid) => uid != null && onsiteToday.add(uid))
    })
  })
  return { staffedTaskIds, onsiteToday }
}

const toRow = (task, today) => {
  const due = task.due_date ? dayjs(task.due_date) : null
  return {
    id: task.id,
    task,
    name: task.name,
    phaseName: task.phase_name,
    itemName: task.item_name,
    startDate: task.start_date,
    dueDate: task.due_date,
    progress: task.progress_percent ?? 0,
    status: task.status,
    daysLeft: due ? due.startOf('day').diff(today, 'day') : null,
    assignees: (task.assignments || []).map((a) => a.user_name).filter(Boolean),
  }
}

export function buildProjectInsights({ tasks = [], staffingPlan = null, wbsTree = [], today = dayjs() } = {}) {
  const day = dayjs(today).startOf('day')
  const todayKey = day.format('YYYY-MM-DD')
  const { staffedTaskIds, onsiteToday } = staffingIndex(staffingPlan, todayKey)
  const open = leafTasks(tasks).filter((t) => !isDone(t))

  const groups = { overdue: [], dueSoon: [], unassigned: [], noDates: [] }
  open.forEach((t) => {
    const row = toRow(t, day)
    if (t.status === 'overdue' || (row.daysLeft != null && row.daysLeft < 0)) groups.overdue.push(row)
    else if (row.daysLeft != null && row.daysLeft <= DUE_SOON_DAYS) groups.dueSoon.push(row)
    if (!(t.assignments || []).length && !staffedTaskIds.has(t.id)) groups.unassigned.push(row)
    if (!t.start_date || !t.due_date) groups.noDates.push(row)
  })
  groups.overdue.sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0))
  groups.dueSoon.sort((a, b) => a.daysLeft - b.daysLeft)
  const byStart = (a, b) => String(a.startDate || '9999').localeCompare(String(b.startDate || '9999'))
  groups.unassigned.sort(byStart)

  const nextDeadline = groups.dueSoon[0]
    || open
      .map((t) => toRow(t, day))
      .filter((r) => r.daysLeft != null && r.daysLeft >= 0)
      .sort((a, b) => a.daysLeft - b.daysLeft)[0]
    || null

  const root = wbsTree?.[0]
  const phaseVariance = (root?.children || [])
    .filter((n) => n.nodeType === NODE_TYPES.PHASE && n.entityId)
    .map((n) => ({
      id: n.entityId,
      name: n.name,
      actual: Math.round(n.progressPercent ?? 0),
      planned: Math.round(n.plannedProgress ?? 0),
      variance: Math.round((n.progressPercent ?? 0) - (n.plannedProgress ?? 0)),
      startDate: n.startDate,
      finishDate: n.finishDate,
      status: n.status,
      late: Boolean(n.finishDate && (n.progressPercent ?? 0) < 100 && dayjs(n.finishDate).isBefore(day, 'day')),
    }))

  return {
    groups,
    counts: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length])),
    openTasks: open.length,
    onsiteToday: onsiteToday.size,
    nextDeadline,
    phaseVariance,
  }
}

export function formatDaysLeft(days) {
  if (days == null) return '—'
  if (days < 0) return `Quá ${Math.abs(days)} ngày`
  if (days === 0) return 'Hôm nay'
  if (days === 1) return 'Ngày mai'
  return `Còn ${days} ngày`
}
