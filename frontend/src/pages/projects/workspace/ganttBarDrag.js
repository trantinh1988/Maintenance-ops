import dayjs from 'dayjs'
import { NODE_TYPES, isMetricFieldEditable } from './buildWbsTree'
import { getBarVariant, isMilestoneNode } from './ganttUtils'

export const finishDateApiField = (node) =>
  node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
    ? 'due_date'
    : 'planned_end_date'

/** Chỉ thanh công việc lá (không rollup/summary/phase) mới kéo được */
export const canDragGanttBar = (node, canEditNode) => {
  if (!node?.showGanttBar || !canEditNode?.(node)) return false
  if (!isMetricFieldEditable(node, 'startDate')) return false
  const variant = getBarVariant(node)
  return variant === 'task' || variant === 'milestone'
}

export const calcDurationDays = (startDate, finishDate) => {
  const start = dayjs(startDate).startOf('day')
  const end = dayjs(finishDate).startOf('day')
  return Math.max(end.diff(start, 'day') + 1, 1)
}

export const computeDraggedDates = (node, dragMode, dayDelta) => {
  const startRaw = node.startDate || node.finishDate
  const endRaw = node.finishDate || node.startDate
  if (!startRaw && !endRaw) return null

  let start = dayjs(startRaw).startOf('day')
  let end = dayjs(endRaw).startOf('day')
  const milestone = isMilestoneNode(node)

  if (dragMode === 'move') {
    start = start.add(dayDelta, 'day')
    end = end.add(dayDelta, 'day')
  } else if (dragMode === 'resize-start') {
    start = start.add(dayDelta, 'day')
    if (start.isAfter(end, 'day')) start = end
  } else if (dragMode === 'resize-end') {
    end = end.add(dayDelta, 'day')
    if (end.isBefore(start, 'day')) end = start
  }

  const startDate = start.format('YYYY-MM-DD')
  const finishDate = milestone ? startDate : end.format('YYYY-MM-DD')
  return { startDate, finishDate }
}

export const pxToDayDelta = (deltaPx, dayWidth) => {
  if (!dayWidth) return 0
  return Math.round(deltaPx / dayWidth)
}
