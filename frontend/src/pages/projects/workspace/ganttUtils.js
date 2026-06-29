import dayjs from 'dayjs'
import isoWeek from 'dayjs/plugin/isoWeek'
import { NODE_TYPES } from './buildWbsTree'
import { DEFAULT_GANTT_ZOOM, getDayWidth } from './ganttZoom'

dayjs.extend(isoWeek)

export { getDayWidth, DEFAULT_GANTT_ZOOM } from './ganttZoom'

/** @deprecated use getDayWidth(zoom) */
export const DAY_WIDTH = getDayWidth(DEFAULT_GANTT_ZOOM)

export const GANTT_COLORS = {
  phase: '#1A1A1A',
  completed: '#1B4F8A',
  inProgress: '#0078D4',
  planned: '#0078D4',
  overdue: '#C00000',
  today: '#FF6600',
  gridLine: '#CCCCCC',
  headerBg: '#F0F0F0',
}

export const TIMELINE_ROW_HEIGHT = 22
export const TIMELINE_HEADER_ROWS = 4
export const TIMELINE_HEADER_HEIGHT = TIMELINE_ROW_HEIGHT * TIMELINE_HEADER_ROWS

/** Compute timeline range — auto-fit to project/task dates (minimal padding). */
export const buildGanttRange = (project, treeNodes = []) => {
  let min = project?.start_date ? dayjs(project.start_date) : null
  let max = project?.planned_end_date ? dayjs(project.planned_end_date) : null

  const walk = (nodes) => {
    nodes.forEach((node) => {
      if (node.startDate) {
        const s = dayjs(node.startDate)
        if (!min || s.isBefore(min)) min = s
      }
      if (node.finishDate) {
        const e = dayjs(node.finishDate)
        if (!max || e.isAfter(max)) max = e
      }
      if (node.children?.length) walk(node.children)
    })
  }
  walk(treeNodes)

  if (!min) min = dayjs().startOf('month')
  if (!max) max = min.add(30, 'day')

  // Tight fit: small buffer only so Gantt aligns with real schedule window.
  min = min.startOf('day')
  max = max.startOf('day').add(1, 'day')

  const totalDays = Math.max(max.diff(min, 'day') + 1, 7)
  return { rangeStart: min, rangeEnd: min.add(totalDays - 1, 'day'), totalDays }
}

export const buildTimelineDays = (rangeStart, totalDays) => {
  const days = []
  for (let i = 0; i < totalDays; i++) {
    days.push(rangeStart.add(i, 'day'))
  }
  return days
}

/** Year spans for header row 1 */
export const buildYearSpans = (days) => {
  if (!days.length) return []
  const spans = []
  let current = days[0].format('YYYY')
  let count = 0
  days.forEach((d) => {
    const key = d.format('YYYY')
    if (key === current) {
      count += 1
    } else {
      spans.push({ label: current, count, key: current })
      current = key
      count = 1
    }
  })
  spans.push({ label: current, count, key: current })
  return spans
}

/** Month spans for header row 2 */
export const buildMonthSpans = (days) => {
  if (!days.length) return []
  const spans = []
  let current = days[0].format('YYYY-MM')
  let count = 0
  days.forEach((d) => {
    const key = d.format('YYYY-MM')
    if (key === current) {
      count += 1
    } else {
      spans.push({ label: dayjs(current + '-01').format('MM/YYYY'), count, key: current })
      current = key
      count = 1
    }
  })
  spans.push({ label: dayjs(current + '-01').format('MM/YYYY'), count, key: current })
  return spans
}

/** Week spans for header row 3 */
export const buildWeekSpans = (days) => {
  if (!days.length) return []
  const spans = []
  let currentWeek = days[0].isoWeek()
  let currentYear = days[0].isoWeekYear()
  let count = 0
  days.forEach((d) => {
    const w = d.isoWeek()
    const y = d.isoWeekYear()
    if (w === currentWeek && y === currentYear) {
      count += 1
    } else {
      spans.push({ label: `W${currentWeek}`, count, week: currentWeek, year: currentYear })
      currentWeek = w
      currentYear = y
      count = 1
    }
  })
  spans.push({ label: `W${currentWeek}`, count, week: currentWeek, year: currentYear })
  return spans
}

export const isWeekendDay = (d) => {
  const day = d.day()
  return day === 0 || day === 6
}

export const entityRefToNodeKey = (entityType, entityId) => {
  if (entityType === 'project') return `project-${entityId}`
  if (entityType === 'phase') return `phase-${entityId}`
  if (entityType === 'item') return `item-${entityId}`
  if (entityType === 'task' || entityType === 'subtask') return `task-${entityId}`
  return `${entityType}-${entityId}`
}

/**
 * Milestone: a true zero-duration event.
 *
 * Note: dates are inclusive (start==finish => 1 full day, not 0), so a
 * single-day task is NOT a milestone — it must render as a full 1-cell bar.
 * Only an explicit zero duration_days marks a milestone.
 */
export const isMilestoneNode = (node) => {
  if (!node?.showGanttBar || node.isSummary) return false
  const start = node.startDate || node.finishDate
  const finish = node.finishDate || node.startDate
  if (!start && !finish) return false
  if (node.durationDays === 0) return true
  return false
}

export const getBarVariant = (node) => {
  if (isMilestoneNode(node)) return 'milestone'
  if (node.nodeType === NODE_TYPES.PHASE) return 'phase'
  if (node.isSummary || node.isRollup) return 'summary'
  return 'task'
}

export const getBarColor = (node) => {
  if (node.nodeType === NODE_TYPES.PHASE) return GANTT_COLORS.phase
  if (node.status === 'completed') return GANTT_COLORS.completed
  if (node.status === 'overdue') return GANTT_COLORS.overdue
  if (node.status === 'in_progress') return GANTT_COLORS.inProgress
  return GANTT_COLORS.planned
}

export const isOverdue = (node) => {
  if (node.status === 'completed') return false
  if (node.status === 'overdue') return true
  if (node.finishDate && dayjs(node.finishDate).isBefore(dayjs(), 'day')) return true
  return false
}

/** Calculate bar position as percentage within timeline */
export const calcBarPosition = (node, rangeStart, totalDays) => {
  if (!node.showGanttBar) return null
  const variant = getBarVariant(node)
  const startRaw = node.startDate || node.finishDate
  const endRaw = node.finishDate || node.startDate
  if (!startRaw && !endRaw) return null

  const start = dayjs(startRaw || endRaw).startOf('day')
  const end = dayjs(endRaw || startRaw).startOf('day')
  const range = dayjs(rangeStart).startOf('day')

  const color = getBarColor(node)
  const isOverdueBar = isOverdue(node)
  const progress = Math.min(100, Math.max(0, node.progressPercent ?? 0))

  if (variant === 'milestone') {
    const date = dayjs(endRaw || startRaw).startOf('day')
    const offset = date.diff(range, 'day')
    if (offset < 0 || offset >= totalDays) return null
    const center = ((offset + 0.5) / totalDays) * 100
    return {
      variant,
      center,
      left: center,
      width: 0,
      color,
      isOverdue: isOverdueBar,
      progress,
    }
  }

  const startOffset = start.diff(range, 'day')
  const duration = Math.max(end.diff(start, 'day') + 1, 1)

  const left = (startOffset / totalDays) * 100
  const width = (duration / totalDays) * 100

  if (left + width < 0 || left > 100) return null

  return {
    variant,
    left: Math.max(left, 0),
    width: Math.min(width, 100 - Math.max(left, 0)),
    color,
    isPhase: node.nodeType === NODE_TYPES.PHASE,
    isOverdue: isOverdueBar,
    progress,
    isCritical: node.isCritical ?? false,
  }
}

/** Baseline comparison bar (ghost) from baselineStart / baselineFinish */
export const calcBaselineBarPosition = (node, rangeStart, totalDays) => {
  const startRaw = node.baselineStart
  const endRaw = node.baselineFinish || node.baselineStart
  if (!startRaw && !endRaw) return null
  if (!node.showGanttBar && !node.isSummary) return null

  const start = dayjs(startRaw || endRaw).startOf('day')
  const end = dayjs(endRaw || startRaw).startOf('day')
  const range = dayjs(rangeStart).startOf('day')

  const startOffset = start.diff(range, 'day')
  const duration = Math.max(end.diff(start, 'day') + 1, 1)
  const left = (startOffset / totalDays) * 100
  const width = (duration / totalDays) * 100
  if (left + width < 0 || left > 100) return null

  return {
    left: Math.max(left, 0),
    width: Math.min(width, 100 - Math.max(left, 0)),
  }
}

/** Pixel X for dependency connector (finish edge or milestone center). */
export const calcBarFinishPx = (node, rangeStart, totalDays, chartWidth) => {
  const bar = calcBarPosition(node, rangeStart, totalDays)
  if (!bar) return null
  if (bar.variant === 'milestone') {
    return (bar.center / 100) * chartWidth
  }
  return ((bar.left + bar.width) / 100) * chartWidth
}

export const calcBarStartPx = (node, rangeStart, totalDays, chartWidth) => {
  const bar = calcBarPosition(node, rangeStart, totalDays)
  if (!bar) return null
  if (bar.variant === 'milestone') {
    return (bar.center / 100) * chartWidth
  }
  return (bar.left / 100) * chartWidth
}

/** Today marker position as percentage */
export const calcTodayPosition = (rangeStart, totalDays) => {
  const today = dayjs().startOf('day')
  const range = dayjs(rangeStart).startOf('day')
  const offset = today.diff(range, 'day')
  if (offset < 0 || offset >= totalDays) return null
  return ((offset + 0.5) / totalDays) * 100
}

export const formatDisplayDate = (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—')
