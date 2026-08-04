import dayjs from 'dayjs'
import isoWeek from 'dayjs/plugin/isoWeek'
import { NODE_TYPES } from './buildWbsTree'
import { DEFAULT_GANTT_ZOOM, getDayWidth } from './ganttZoom'

dayjs.extend(isoWeek)

export { getDayWidth, DEFAULT_GANTT_ZOOM } from './ganttZoom'

/** @deprecated use getDayWidth(zoom) */
export const DAY_WIDTH = getDayWidth(DEFAULT_GANTT_ZOOM)

export const GANTT_COLORS = {
  project: '#0F4C81',
  phase: '#1A1A1A',
  pending: '#94A3B8',
  inProgress: '#2563EB',
  completed: '#16A34A',
  overdue: '#DC2626',
  /** @deprecated use pending */
  planned: '#94A3B8',
  today: '#FF6600',
  gridLine: '#CCCCCC',
  headerBg: '#F0F0F0',
}

/** Mô tả cấp hiển thị thanh Gantt — Workspace + Xuất báo cáo. */
export const GANTT_BAR_LEVELS_NOTE =
  'Thanh Gantt: Dự án · Giai đoạn · Công việc (hạng mục chỉ hiển thị dòng WBS, không có thanh).'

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

  // Hiển thị thêm 1 ngày trước ngày bắt đầu và 1 ngày sau ngày kết thúc (VD: 28/6–4/7 → 27/6–5/7).
  min = min.startOf('day').subtract(1, 'day')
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
      spans.push({ label: `T${currentWeek}`, count, week: currentWeek, year: currentYear })
      currentWeek = w
      currentYear = y
      count = 1
    }
  })
  spans.push({ label: `T${currentWeek}`, count, week: currentWeek, year: currentYear })
  return spans
}

export const isWeekendDay = (d) => {
  const day = d.day()
  return day === 0 || day === 6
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
  if (node.nodeType === NODE_TYPES.PROJECT) return 'project'
  if (node.nodeType === NODE_TYPES.PHASE) return 'phase'
  if (node.nodeType === NODE_TYPES.ITEM) return 'item'
  if (node.isSummary || node.isRollup) return 'summary'
  return 'task'
}

export const GANTT_STATUS_COLOR_MAP = {
  phase: GANTT_COLORS.phase,
  completed: GANTT_COLORS.completed,
  overdue: GANTT_COLORS.overdue,
  in_progress: GANTT_COLORS.inProgress,
  pending: GANTT_COLORS.pending,
}

/** Overdue relative to a reference date (today in workspace, report date in exports). */
export const isOverdueAt = (node, asOf = dayjs()) => {
  if (node.status === 'completed') return false
  if (node.status === 'overdue') return true
  const ref = dayjs(asOf).startOf('day')
  if (node.finishDate && dayjs(node.finishDate).startOf('day').isBefore(ref, 'day')) return true
  return false
}

export const isOverdue = (node) => isOverdueAt(node, dayjs())

/** Semantic status key for Gantt bar styling (pending | in_progress | completed | overdue | phase). */
export const getBarStatusKeyAt = (node, asOf = dayjs()) => {
  const pct = Math.min(100, Math.max(0, node.progressPercent ?? 0))
  const isRollupNode =
    node.nodeType === NODE_TYPES.PROJECT ||
    node.nodeType === NODE_TYPES.PHASE ||
    node.nodeType === NODE_TYPES.ITEM ||
    node.isSummary ||
    node.isRollup

  if (isRollupNode) {
    if (node.status === 'completed' || pct >= 100) return 'completed'
    if (isOverdueAt(node, asOf)) return 'overdue'
    if (node.status === 'in_progress' || pct > 0) return 'in_progress'
    return 'pending'
  }

  if (node.status === 'completed' || pct >= 100) return 'completed'
  if (isOverdueAt(node, asOf)) return 'overdue'
  if (node.status === 'in_progress' || pct > 0) return 'in_progress'
  return 'pending'
}

export const getBarStatusKey = (node) => getBarStatusKeyAt(node, dayjs())

export const getGanttStatusColor = (node, asOf = dayjs()) => {
  const key = getBarStatusKeyAt(node, asOf)
  return GANTT_STATUS_COLOR_MAP[key] ?? GANTT_COLORS.pending
}

export const getBarColor = (node) => getGanttStatusColor(node, dayjs())

/** Màu 2 lớp (track + fill) — công việc, hạng mục, giai đoạn, summary. */
export const getTaskGanttBarVisual = (statusKey, progress, variant = 'task') => {
  const pct = Math.min(100, Math.max(0, progress ?? 0))
  const key = statusKey || 'pending'

  if (key === 'completed') {
    const completedFill =
      variant === 'phase' ? '#1a1a1a' : variant === 'project' ? '#0a3a6b' : '#15803d'
    const completedTrack =
      variant === 'phase' ? '#1a1a1a' : variant === 'project' ? '#0f4c81' : '#16a34a'
    return {
      trackBackground: completedTrack,
      trackBorder:
        variant === 'phase' ? 'none' : variant === 'project' ? '3px solid #0a3a6b' : '1px solid #15803d',
      fillBackground: completedFill,
      fillWidth: 100,
      showFill: true,
    }
  }

  const fillWidth = pct
  const showFill = fillWidth > 0

  const fillColors = {
    pending: variant === 'phase' ? '#1a1a1a' : variant === 'project' ? '#64748b' : '#64748b',
    in_progress: variant === 'phase' ? '#1a1a1a' : variant === 'project' ? '#2563eb' : '#2563eb',
    overdue: variant === 'phase' ? '#991b1b' : variant === 'project' ? '#dc2626' : '#dc2626',
  }

  const trackColors = {
    pending:
      variant === 'project'
        ? '#dbeafe'
        : variant === 'phase'
          ? '#cbd5e1'
          : 'rgba(148, 163, 184, 0.35)',
    in_progress:
      variant === 'project'
        ? '#dbeafe'
        : variant === 'phase'
          ? '#94a3b8'
          : '#eff6ff',
    overdue:
      variant === 'project'
        ? '#fecaca'
        : variant === 'phase'
          ? '#fecaca'
          : 'repeating-linear-gradient(-45deg, rgba(254,226,226,0.9), rgba(254,226,226,0.9) 4px, rgba(254,202,202,0.9) 4px, rgba(254,202,202,0.9) 8px)',
  }

  const borderStyles = {
    pending:
      variant === 'project'
        ? '3px solid #0f4c81'
        : variant === 'phase'
          ? 'none'
          : '1.5px dashed #64748b',
    in_progress:
      variant === 'project'
        ? '3px solid #0f4c81'
        : variant === 'phase'
          ? 'none'
          : '1px solid #93c5fd',
    overdue:
      variant === 'project'
        ? '3px solid #991b1b'
        : variant === 'phase'
          ? 'none'
          : '2px solid #991b1b',
  }

  const rollupBorder =
    variant === 'project'
      ? borderStyles[key]
      : variant === 'item' || variant === 'summary'
        ? '2px solid #333333'
        : borderStyles[key]

  const rollupTrack =
    variant === 'project'
      ? trackColors[key]
      : variant === 'item'
        ? '#ececec'
        : variant === 'summary'
          ? '#e6e6e6'
          : trackColors[key]

  return {
    trackBackground: rollupTrack ?? trackColors.pending,
    trackBorder: rollupBorder ?? borderStyles.pending,
    fillBackground: fillColors[key] ?? fillColors.pending,
    fillWidth,
    showFill,
  }
}

/** Calculate bar position as percentage within timeline */
export const calcBarPosition = (node, rangeStart, totalDays) => {
  if (!node.showGanttBar) return null
  if (node.nodeType === NODE_TYPES.ITEM) return null
  const variant = getBarVariant(node)
  const startRaw = node.startDate || node.finishDate
  const endRaw = node.finishDate || node.startDate
  if (!startRaw && !endRaw) return null

  const start = dayjs(startRaw || endRaw).startOf('day')
  const end = dayjs(endRaw || startRaw).startOf('day')
  const range = dayjs(rangeStart).startOf('day')

  const color = getBarColor(node)
  const statusKey = getBarStatusKey(node)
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
      statusKey,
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
    statusKey,
    isPhase: node.nodeType === NODE_TYPES.PHASE,
    isOverdue: isOverdueBar,
    progress,
  }
}

/** Baseline bar position — reuses planned-bar geometry with baseline dates. */
export const calcBaselineBarPosition = (node, rangeStart, totalDays) => {
  if (!node?.baselineStart && !node?.baselineFinish) return null
  return calcBarPosition(
    {
      ...node,
      startDate: node.baselineStart || node.baselineFinish,
      finishDate: node.baselineFinish || node.baselineStart,
      showGanttBar: true,
    },
    rangeStart,
    totalDays,
  )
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
