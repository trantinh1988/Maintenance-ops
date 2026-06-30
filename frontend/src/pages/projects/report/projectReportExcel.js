import dayjs from 'dayjs'
import { NODE_TYPES } from '../workspace/buildWbsTree'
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
  fmtShort,
  getDow,
  getGanttCellFill,
  getGanttReportDayBg,
  getGanttWeekendBg,
  hexToExcelArgb,
  pxToExcelColWidth,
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
  alignment: { horizontal: opts.align || 'left', vertical: 'center', wrapText: false },
  fill: opts.fill ? { patternType: 'solid', fgColor: { rgb: opts.fill } } : undefined,
  border: BORDER,
})

const ganttStyle = (fillHex) => {
  const rgb = hexToExcelArgb(fillHex)
  return {
    font: { sz: 8 },
    alignment: { horizontal: 'center', vertical: 'center' },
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

const buildGanttSheet = (ws, encodeCell, rows, timelineDays, reportDate, wbsWidths, cellW) => {
  const monthSpans = buildMonthSpans(timelineDays)
  const ganttStartCol = 5

  writeCell(ws, encodeCell, 0, 0, 'Tên WBS', headerStyle())
  writeCell(ws, encodeCell, 0, 1, 'Phụ trách', headerStyle())
  writeCell(ws, encodeCell, 0, 2, 'Start', headerStyle())
  writeCell(ws, encodeCell, 0, 3, 'Finish', headerStyle())
  writeCell(ws, encodeCell, 0, 4, '%', headerStyle())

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
      style.font = { bold: false, sz: 9, color: { rgb: 'FFC00000' } }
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
      `${indent}${node.name || ''}`,
      dataStyle({ bold: node.isSummary, fill: rowFill, align: 'left' }),
    )
    writeCell(ws, encodeCell, r, 1, node.assignees || '—', dataStyle({ fill: rowFill, align: 'center' }))
    writeCell(ws, encodeCell, r, 2, fmtShort(node.startDate), dataStyle({ fill: rowFill, align: 'center' }))
    writeCell(ws, encodeCell, r, 3, fmtShort(node.finishDate), dataStyle({ fill: rowFill, align: 'center' }))
    writeCell(
      ws,
      encodeCell,
      r,
      4,
      node.progressPercent ?? 0,
      dataStyle({ fill: rowFill, align: 'center' }),
    )

    timelineDays.forEach((d, i) => {
      const c = ganttStartCol + i
      const fill = getGanttCellFill(d, node, reportDate)
      const weekendBg = getGanttWeekendBg(d, fill)
      const bg = fill || weekendBg
      writeCell(ws, encodeCell, r, c, '', ganttStyle(bg))
    })
  })

  const lastRow = dataStartRow + Math.max(rows.length, 1) - 1
  const lastCol = ganttStartCol + timelineDays.length - 1
  ws['!ref'] = `${encodeCell({ r: 0, c: 0 })}:${encodeCell({ r: lastRow, c: lastCol })}`

  const merges = []
  for (let c = 0; c < 5; c += 1) {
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
    { wch: pxToExcelColWidth(wbsWidths.owner) },
    { wch: pxToExcelColWidth(wbsWidths.start) },
    { wch: pxToExcelColWidth(wbsWidths.finish) },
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
  { pageBreak = 'month', dateFrom, dateTo } = {},
) => {
  const XLSX = await import('xlsx-js-style')

  const { project, stats, rows } = data
  const reportDate = data.reportDate || data.generatedAt || dayjs()
  const { min, max, isCustomRange } = buildReportDateRange(project, rows, reportDate, {
    dateFrom,
    dateTo,
  })
  const allDays = buildTimelineDays(min, max)
  const pages = splitTimelinePages(allDays, pageBreak)
  const wbsWidths = calcWbsColumnWidths(rows)

  const p = project || {}
  const s = stats || {}
  const kpiRows = [
    {
      'Mã dự án': p.code,
      'Tên dự án': p.name,
      'Tiến độ TH': s.overall_progress ?? p.overall_progress ?? 0,
      'Tiến độ KH': s.planned_progress ?? p.planned_progress ?? 0,
      SPI: s.spi ?? '',
      'Task hoàn thành': s.tasks_completed ?? '',
      'Tổng task': s.tasks_total ?? '',
      'Ngày báo cáo': reportDate.format('YYYY-MM-DD'),
      'Timeline từ': min.format('YYYY-MM-DD'),
      'Timeline đến': max.format('YYYY-MM-DD'),
      'Timeline tùy chọn': isCustomRange ? 'Có' : 'Không (tự động)',
      'Xuất lúc': data.generatedAt?.format?.('YYYY-MM-DD HH:mm') || '',
      'Chia trang timeline': pageBreak,
      'Nguồn dữ liệu': 'GET /projects/{id}/wbs-tree/',
      'Phiên bản WBS': data.version ?? '',
    },
  ]

  const wb = XLSX.utils.book_new()
  const usedNames = new Set(['KPI'])

  pages.forEach((page) => {
    const cellW = calcGanttDayWidth(page.days.length, wbsWidths)
    const ws = {}
    buildGanttSheet(ws, XLSX.utils.encode_cell, rows, page.days, reportDate, wbsWidths, cellW)
    const sheetName = sanitizeSheetName(
      pages.length > 1 ? `Gantt ${page.label}` : 'Gantt',
      usedNames,
    )
    XLSX.utils.book_append_sheet(wb, ws, sheetName)
  })

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpiRows), 'KPI')

  const safeName = (filenameBase || p.code || 'project').replace(/[^\w\-]+/g, '_')
  XLSX.writeFile(
    wb,
    `${safeName}_Gantt_${data.generatedAt?.format?.('YYYYMMDD') || 'report'}.xlsx`,
  )
}
