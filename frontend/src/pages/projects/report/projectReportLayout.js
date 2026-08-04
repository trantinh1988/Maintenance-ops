import dayjs from 'dayjs'
import { NODE_TYPES, formatWbsDisplayName } from '../workspace/buildWbsTree'
import { formatDisplayDate } from '../workspace/ganttUtils'
import { formatStaffingHeadcountLabel } from '../staffing/staffingUtils'
import { GANTT_COLORS, getGanttStatusColor, GANTT_BAR_LEVELS_NOTE } from '../workspace/ganttUtils'

export { GANTT_COLORS, GANTT_BAR_LEVELS_NOTE }

/** Viền đường găng — khớp bảng tiến độ. */
export const GANTT_CRITICAL_COLOR = '#DC2626'
export const REPORT_CRITICAL_MARK = '★'

export const REPORT_NAME_COL_LABEL = 'Tên công việc / Giai đoạn'
export const REPORT_WBS_COL_COUNT = 6

export const formatReportTaskName = (node, wbsNumberMap) => {
  const base = formatWbsDisplayName(node, wbsNumberMap)
  return node?.isCritical ? `${REPORT_CRITICAL_MARK} ${base}` : base
}

export const formatReportDurationDays = (node) => {
  const v = node.durationDays
  return v != null && v > 0 ? String(v) : '—'
}

export const formatReportStaffingCell = (node) => {
  const isTask = node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
  if (!isTask) return '—'
  return formatStaffingHeadcountLabel(node.staffingSummary) ?? '—'
}

export const formatReportProgressCell = (node) => {
  const pct = node.progressPercent ?? 0
  if (node.nodeType === NODE_TYPES.ITEM) {
    const hasTasks = node.taskCount != null ? node.taskCount > 0 : node.isRollup
    if (!hasTasks) return '—'
  }
  return `${pct}%`
}

/** Chiều rộng in khả dụng A4 ngang (~297mm − margin). */
export const PRINTABLE_WIDTH_PX = 1040

const DOW_LABELS = ['CN', '2', '3', '4', '5', '6', '7']

export const fmtShort = (d) => (d ? dayjs(d).format('D/M/YYYY') : '')
export const fmtDay = (d) => dayjs(d).format('DD')
export const getDow = (d) => DOW_LABELS[dayjs(d).day()]

const measureTextPx = (text, extraPx = 0) => {
  const t = String(text ?? '')
  const w = [...t].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 127 ? 9 : 7), extraPx + 10)
  return w
}

/** Cột WBS co theo nội dung — phần còn lại trang dành cho Gantt (khớp Workspace, không Còn lại/Trạng thái). */
export const calcWbsColumnWidths = (rows = [], wbsNumberMap) => {
  let nameW = measureTextPx(REPORT_NAME_COL_LABEL)
  let staffingW = measureTextPx('NS')
  let startW = measureTextPx('Bắt đầu')
  let finishW = measureTextPx('Kết thúc')
  let durationW = measureTextPx('Số ngày')
  let pctW = measureTextPx('% HT')

  rows.forEach((node) => {
    const indent = Math.max(0, node.depth ?? 0) * 10
    nameW = Math.max(nameW, measureTextPx(formatReportTaskName(node, wbsNumberMap), indent))
    staffingW = Math.max(staffingW, measureTextPx(formatReportStaffingCell(node)))
    startW = Math.max(startW, measureTextPx(formatDisplayDate(node.startDate)))
    finishW = Math.max(finishW, measureTextPx(formatDisplayDate(node.finishDate)))
    durationW = Math.max(durationW, measureTextPx(formatReportDurationDays(node)))
    pctW = Math.max(pctW, measureTextPx(formatReportProgressCell(node)))
  })

  return {
    name: Math.min(Math.max(nameW, 72), 280),
    staffing: Math.min(Math.max(staffingW, 28), 56),
    start: Math.max(startW, 58),
    finish: Math.max(finishW, 58),
    duration: Math.max(durationW, 36),
    pct: Math.max(pctW, 32),
  }
}

export const calcGanttDayWidth = (dayCount, wbsWidths) => {
  const wbsTotal = Object.values(wbsWidths).reduce((a, b) => a + b, 0)
  const available = Math.max(120, PRINTABLE_WIDTH_PX - wbsTotal)
  if (!dayCount) return 12
  return Math.max(6, Math.floor(available / dayCount))
}

export const buildMonthSpans = (days) => {
  if (!days.length) return []
  const spans = []
  let curKey = days[0].format('YYYY-MM')
  let count = 0
  days.forEach((d) => {
    const key = d.format('YYYY-MM')
    if (key === curKey) {
      count += 1
    } else {
      spans.push({ label: dayjs(`${curKey}-01`).format('MM/YYYY'), count, key: curKey })
      curKey = key
      count = 1
    }
  })
  spans.push({ label: dayjs(`${curKey}-01`).format('MM/YYYY'), count, key: curKey })
  return spans
}

/** Màu nền ô Gantt — dùng chung PDF + Excel. Trả về #RRGGBB hoặc null. */
export const getGanttCellFill = (day, node, reportDate) => {
  if (!node.showGanttBar) return null
  if (node.nodeType === NODE_TYPES.ITEM) return null
  if (!node.startDate && !node.finishDate) return null

  const d = dayjs(day).startOf('day')
  const report = reportDate.startOf('day')
  const start = node.startDate ? dayjs(node.startDate).startOf('day') : null
  const finish = node.finishDate ? dayjs(node.finishDate).startOf('day') : null

  if (node.nodeType === NODE_TYPES.PROJECT) {
    if (start && finish && !d.isBefore(start, 'day') && !d.isAfter(finish, 'day')) {
      return GANTT_COLORS.project
    }
    return null
  }

  if (node.nodeType === NODE_TYPES.PHASE) {
    if (start && finish && !d.isBefore(start, 'day') && !d.isAfter(finish, 'day')) {
      return GANTT_COLORS.phase
    }
    return null
  }

  if (!start && finish) {
    if (d.isSame(finish, 'day')) return getGanttStatusColor(node, reportDate)
  }
  if (!start || !finish) return null

  if (!d.isBefore(start, 'day') && !d.isAfter(finish, 'day')) {
    return getGanttStatusColor(node, reportDate)
  }

  if (node.status !== 'completed' && finish.isBefore(report, 'day')) {
    const overdueStart = finish.add(1, 'day')
    if (!d.isBefore(overdueStart, 'day') && !d.isAfter(report, 'day')) {
      return GANTT_COLORS.overdue
    }
  }

  return null
}

/** Inline style cho ô Gantt PDF — pattern khớp workspace (pending nhạt, overdue sọc, đường găng). */
export const getGanttCellStyle = (day, node, reportDate) => {
  const fill = getGanttCellFill(day, node, reportDate)
  if (!fill) return ''
  let bg = `background:${fill};`
  if (fill === GANTT_COLORS.overdue) {
    bg = 'background:repeating-linear-gradient(-45deg,#DC2626,#DC2626 2px,#B91C1C 2px,#B91C1C 4px);'
  } else if (fill === GANTT_COLORS.pending) {
    bg = 'background:rgba(148,163,184,0.42);'
  }
  if (node?.isCritical) {
    return `${bg}box-shadow:inset 0 0 0 2px ${GANTT_CRITICAL_COLOR};`
  }
  return bg
}

export const getGanttWeekendBg = (day, hasFill) => {
  if (hasFill) return null
  const isWeekend = day.day() === 0 || day.day() === 6
  return isWeekend ? '#F5F5F5' : null
}

export const getGanttReportDayBg = (day, reportDate) =>
  day.isSame(reportDate, 'day') ? '#FFF2CC' : null

/** Min width (px) of a day column to print headcount on task bars (≈ Workspace zoom Ngày). */
export const GANTT_REPORT_STAFFING_MIN_CELL_PX = 14

const isStaffingTaskNode = (node) =>
  node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK

/**
 * Số NS trong ô ngày trên bar task — chỉ khi bật tùy chọn và cột đủ rộng.
 * Trả về chuỗi số hoặc null.
 */
export const getGanttCellStaffingLabel = (
  day,
  node,
  reportDate,
  { showStaffingOnGantt = false, cellWidthPx = 0 } = {},
) => {
  if (!showStaffingOnGantt) return null
  if (!cellWidthPx || cellWidthPx < GANTT_REPORT_STAFFING_MIN_CELL_PX) return null
  if (!isStaffingTaskNode(node)) return null

  const summary = node.staffingSummary
  if (!summary || summary.staffing_mode !== 'daily') return null

  const fill = getGanttCellFill(day, node, reportDate)
  if (!fill) return null

  const dateStr = dayjs(day).format('YYYY-MM-DD')
  const count = summary.by_date?.[dateStr]
  if (count == null) return null

  return String(count)
}

/** Excel: ARGB cho xlsx-js-style */
export const hexToExcelArgb = (hex) => {
  if (!hex) return null
  const h = hex.replace('#', '')
  return `FF${h.toUpperCase()}`
}

export const pxToExcelColWidth = (px) => Math.max(2, Math.round((px / 7) * 10) / 10)
