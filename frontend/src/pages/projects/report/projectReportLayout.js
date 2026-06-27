import dayjs from 'dayjs'
import { NODE_TYPES } from '../workspace/buildWbsTree'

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

/** Cột WBS co theo nội dung — phần còn lại trang dành cho Gantt. */
export const calcWbsColumnWidths = (rows = []) => {
  let nameW = measureTextPx('Tên WBS')
  let ownerW = measureTextPx('Phụ trách')
  let startW = measureTextPx('Start')
  let finishW = measureTextPx('Finish')
  let pctW = measureTextPx('100%')

  rows.forEach((node) => {
    const indent = Math.max(0, node.depth ?? 0) * 10
    nameW = Math.max(nameW, measureTextPx(node.name, indent))
    ownerW = Math.max(ownerW, measureTextPx(node.assignees || '—'))
    startW = Math.max(startW, measureTextPx(fmtShort(node.startDate)))
    finishW = Math.max(finishW, measureTextPx(fmtShort(node.finishDate)))
    pctW = Math.max(pctW, measureTextPx(`${node.progressPercent ?? 0}%`))
  })

  return {
    name: Math.min(Math.max(nameW, 72), 280),
    owner: Math.min(Math.max(ownerW, 48), 140),
    start: Math.max(startW, 58),
    finish: Math.max(finishW, 58),
    pct: Math.max(pctW, 28),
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
  if (!node.startDate && !node.finishDate) return null

  const d = dayjs(day).startOf('day')
  const report = reportDate.startOf('day')
  const start = node.startDate ? dayjs(node.startDate).startOf('day') : null
  const finish = node.finishDate ? dayjs(node.finishDate).startOf('day') : null
  const isDone = node.status === 'completed'

  if (node.nodeType === NODE_TYPES.PHASE) {
    if (start && finish && !d.isBefore(start, 'day') && !d.isAfter(finish, 'day')) {
      return '#1A1A1A'
    }
    return null
  }

  if (!start && finish) {
    if (d.isSame(finish, 'day')) return '#1B4F8A'
  }
  if (!start || !finish) return null

  if (!d.isBefore(start, 'day') && !d.isAfter(finish, 'day')) {
    if (isDone) return '#1B4F8A'
    if (node.status === 'overdue' || finish.isBefore(report, 'day')) return '#C00000'
    return '#0078D4'
  }

  if (!isDone && finish.isBefore(report, 'day')) {
    const overdueStart = finish.add(1, 'day')
    if (!d.isBefore(overdueStart, 'day') && !d.isAfter(report, 'day')) {
      return '#C00000'
    }
  }

  return null
}

export const getGanttCellStyle = (day, node, reportDate) => {
  const fill = getGanttCellFill(day, node, reportDate)
  return fill ? `background:${fill};` : ''
}

export const getGanttWeekendBg = (day, hasFill) => {
  if (hasFill) return null
  const isWeekend = day.day() === 0 || day.day() === 6
  return isWeekend ? '#F5F5F5' : null
}

export const getGanttReportDayBg = (day, reportDate) =>
  day.isSame(reportDate, 'day') ? '#FFF2CC' : null

/** Excel: ARGB cho xlsx-js-style */
export const hexToExcelArgb = (hex) => {
  if (!hex) return null
  const h = hex.replace('#', '')
  return `FF${h.toUpperCase()}`
}

export const pxToExcelColWidth = (px) => Math.max(2, Math.round((px / 7) * 10) / 10)
