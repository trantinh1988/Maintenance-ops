import dayjs from 'dayjs'
import { NODE_TYPES, buildWbsNumberMap, formatWbsDisplayName } from '../workspace/buildWbsTree'
import { formatDisplayDate } from '../workspace/ganttUtils'
import {
  buildReportDateRange,
  buildTimelineDays,
  splitTimelinePages,
} from './projectReportData'
import {
  buildMonthSpans,
  calcGanttDayWidth,
  calcWbsColumnWidths,
  fmtDay,
  formatReportDurationDays,
  formatReportProgressCell,
  formatReportStaffingCell,
  getDow,
  getGanttCellFill,
  getGanttCellStaffingLabel,
  getGanttReportDayBg,
  getGanttWeekendBg,
  GANTT_COLORS,
  hexToExcelArgb,
  pxToExcelColWidth,
  REPORT_NAME_COL_LABEL,
  REPORT_WBS_COL_COUNT,
} from './projectReportLayout'

const BORDER = {
  top: { style: 'thin', color: { rgb: 'FF000000' } },
  bottom: { style: 'thin', color: { rgb: 'FF000000' } },
  left: { style: 'thin', color: { rgb: 'FF000000' } },
  right: { style: 'thin', color: { rgb: 'FF000000' } },
}

const headerStyle = (bg = 'FFF0F0F0') => ({
  font: { bold: true, sz: 9 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  fill: { patternType: 'solid', fgColor: { rgb: bg } },
  border: BORDER,
})

const dataStyle = (opts = {}) => ({
  font: { sz: 9, bold: opts.bold || false },
  alignment: {
    horizontal: opts.align || 'left',
    vertical: 'center',
    wrapText: opts.wrapText ?? false,
  },
  fill: opts.fill ? { patternType: 'solid', fgColor: { rgb: opts.fill } } : undefined,
  border: BORDER,
})

const ganttStyle = (fillHex, { staffing = false } = {}) => {
  const baseFont = staffing
    ? { sz: 8, bold: true, color: { rgb: 'FF0F172A' } }
    : { sz: 8 }
  const alignment = { horizontal: 'center', vertical: 'center' }

  if (fillHex === GANTT_COLORS.overdue) {
    return {
      font: baseFont,
      alignment,
      fill: {
        patternType: 'darkUp',
        fgColor: { rgb: hexToExcelArgb('#DC2626') },
        bgColor: { rgb: hexToExcelArgb('#B91C1C') },
      },
      border: BORDER,
    }
  }

  if (fillHex === GANTT_COLORS.pending) {
    return {
      font: baseFont,
      alignment,
      fill: { patternType: 'solid', fgColor: { rgb: hexToExcelArgb('#CBD5E1') } },
      border: BORDER,
    }
  }

  const rgb = hexToExcelArgb(fillHex)
  return {
    font: baseFont,
    alignment,
    fill: rgb ? { patternType: 'solid', fgColor: { rgb } } : undefined,
    border: BORDER,
  }
}

const writeCell = (ws, encodeCell, r, c, value, style) => {
  const ref = encodeCell({ r, c })
  const cell = { v: value ?? '', t: typeof value === 'number' ? 'n' : 's' }
  if (style) cell.s = style
  ws[ref] = cell
}

const rowBgForNode = (node) => {
  if (node.nodeType === NODE_TYPES.PROJECT) return 'FFD9E1F2'
  if (node.nodeType === NODE_TYPES.PHASE) return 'FFF2F2F2'
  if (node.nodeType === NODE_TYPES.ITEM) return 'FFFAFAFA'
  return null
}

const buildGanttSheet = (
  ws,
  encodeCell,
  rows,
  timelineDays,
  reportDate,
  wbsWidths,
  cellW,
  wbsNumberMap,
  { showStaffingOnGantt = false } = {},
) => {
  const monthSpans = buildMonthSpans(timelineDays)
  const ganttStartCol = REPORT_WBS_COL_COUNT

  writeCell(ws, encodeCell, 0, 0, REPORT_NAME_COL_LABEL, headerStyle())
  writeCell(ws, encodeCell, 0, 1, 'NS', headerStyle())
  writeCell(ws, encodeCell, 0, 2, 'Bắt đầu', headerStyle())
  writeCell(ws, encodeCell, 0, 3, 'Kết thúc', headerStyle())
  writeCell(ws, encodeCell, 0, 4, 'Số ngày', headerStyle())
  writeCell(ws, encodeCell, 0, 5, '% HT', headerStyle())

  let col = ganttStartCol
  monthSpans.forEach((m) => {
    writeCell(ws, encodeCell, 0, col, m.label, headerStyle('FFD9E1F2'))
    col += m.count
  })

  timelineDays.forEach((d, i) => {
    const c = ganttStartCol + i
    const reportBg = getGanttReportDayBg(d, reportDate)
    writeCell(
      ws,
      encodeCell,
      1,
      c,
      fmtDay(d),
      headerStyle(reportBg ? hexToExcelArgb(reportBg) : 'FFF0F0F0'),
    )
  })

  timelineDays.forEach((d, i) => {
    const c = ganttStartCol + i
    const reportBg = getGanttReportDayBg(d, reportDate)
    const isWeekend = d.day() === 0 || d.day() === 6
    const bg = reportBg || (isWeekend ? '#E8E8E8' : '#F0F0F0')
    const style = headerStyle(hexToExcelArgb(bg))
    if (isWeekend && !reportBg) {
      style.font = { bold: false, sz: 9, color: { rgb: 'FFDC2626' } }
    }
    writeCell(ws, encodeCell, 2, c, getDow(d), style)
  })

  const dataStartRow = 3
  rows.forEach((node, rowIdx) => {
    const r = dataStartRow + rowIdx
    const rowFill = rowBgForNode(node)
    const indent = '  '.repeat(Math.max(0, node.depth ?? 0))
    writeCell(
      ws,
      encodeCell,
      r,
      0,
      `${indent}${formatWbsDisplayName(node, wbsNumberMap)}`,
      dataStyle({ bold: node.isSummary, fill: rowFill, align: 'left', wrapText: true }),
    )
    writeCell(
      ws,
      encodeCell,
      r,
      1,
      formatReportStaffingCell(node),
      dataStyle({ fill: rowFill, align: 'center' }),
    )
    writeCell(
      ws,
      encodeCell,
      r,
      2,
      formatDisplayDate(node.startDate),
      dataStyle({ fill: rowFill, align: 'center' }),
    )
    writeCell(
      ws,
      encodeCell,
      r,
      3,
      formatDisplayDate(node.finishDate),
      dataStyle({ fill: rowFill, align: 'center' }),
    )
    writeCell(
      ws,
      encodeCell,
      r,
      4,
      formatReportDurationDays(node),
      dataStyle({ fill: rowFill, align: 'center' }),
    )
    writeCell(
      ws,
      encodeCell,
      r,
      5,
      formatReportProgressCell(node),
      dataStyle({ fill: rowFill, align: 'center' }),
    )

    timelineDays.forEach((d, i) => {
      const c = ganttStartCol + i
      const fill = getGanttCellFill(d, node, reportDate)
      const weekendBg = getGanttWeekendBg(d, fill)
      const bg = fill || weekendBg
      const staffingLabel = getGanttCellStaffingLabel(d, node, reportDate, {
        showStaffingOnGantt,
        cellWidthPx: cellW,
      })
      const cellValue = staffingLabel ?? ''
      writeCell(
        ws,
        encodeCell,
        r,
        c,
        cellValue,
        ganttStyle(bg, { staffing: Boolean(staffingLabel) }),
      )
    })
  })

  const lastRow = dataStartRow + Math.max(rows.length, 1) - 1
  const lastCol = ganttStartCol + timelineDays.length - 1
  ws['!ref'] = `${encodeCell({ r: 0, c: 0 })}:${encodeCell({ r: lastRow, c: lastCol })}`

  const merges = []
  for (let c = 0; c < REPORT_WBS_COL_COUNT; c += 1) {
    merges.push({ s: { r: 0, c }, e: { r: 2, c } })
  }
  let mergeCol = ganttStartCol
  monthSpans.forEach((m) => {
    if (m.count > 1) {
      merges.push({ s: { r: 0, c: mergeCol }, e: { r: 0, c: mergeCol + m.count - 1 } })
    }
    mergeCol += m.count
  })
  ws['!merges'] = merges

  ws['!cols'] = [
    { wch: pxToExcelColWidth(wbsWidths.name) },
    { wch: pxToExcelColWidth(wbsWidths.staffing) },
    { wch: pxToExcelColWidth(wbsWidths.start) },
    { wch: pxToExcelColWidth(wbsWidths.finish) },
    { wch: pxToExcelColWidth(wbsWidths.duration) },
    { wch: pxToExcelColWidth(wbsWidths.pct) },
    ...timelineDays.map(() => ({ wch: pxToExcelColWidth(cellW) })),
  ]

  ws['!rows'] = [{ hpt: 18 }, { hpt: 16 }, { hpt: 16 }]
}

const sanitizeSheetName = (name, used) => {
  let base = String(name || 'Gantt')
    .replace(/[\\/?*[\]:]/g, '-')
    .slice(0, 28)
  let candidate = base
  let n = 1
  while (used.has(candidate)) {
    candidate = `${base.slice(0, 24)}_${n}`
    n += 1
  }
  used.add(candidate)
  return candidate
}

/** Excel export — layout WBS + Gantt giống PDF (màu, header 3 hàng). */
export const downloadProjectReportExcel = async (
  data,
  filenameBase,
  { pageBreak = 'month', dateFrom, dateTo, showStaffingOnGantt = false } = {},
) => {
  const XLSX = await import('xlsx-js-style')

  const { project, rows, wbsNumberMap: dataNumberMap, tree } = data
  const wbsNumberMap = dataNumberMap ?? buildWbsNumberMap(tree ?? [])
  const reportDate = data.reportDate || data.generatedAt || dayjs()
  const { min, max } = buildReportDateRange(project, rows, reportDate, {
    dateFrom,
    dateTo,
  })
  const allDays = buildTimelineDays(min, max)
  const pages = splitTimelinePages(allDays, pageBreak)
  const wbsWidths = calcWbsColumnWidths(rows, wbsNumberMap)

  const p = project || {}

  const wb = XLSX.utils.book_new()
  const usedNames = new Set()

  pages.forEach((page) => {
    const cellW = calcGanttDayWidth(page.days.length, wbsWidths)
    const ws = {}
    buildGanttSheet(
      ws,
      XLSX.utils.encode_cell,
      rows,
      page.days,
      reportDate,
      wbsWidths,
      cellW,
      wbsNumberMap,
      { showStaffingOnGantt },
    )
    const sheetName = sanitizeSheetName(
      pages.length > 1 ? `Gantt ${page.label}` : 'Gantt',
      usedNames,
    )
    XLSX.utils.book_append_sheet(wb, ws, sheetName)
  })

  const safeName = (filenameBase || p.code || 'project').replace(/[^\w\-]+/g, '_')
  XLSX.writeFile(
    wb,
    `${safeName}_Gantt_${data.generatedAt?.format?.('YYYYMMDD') || 'report'}.xlsx`,
  )
}
