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
  getGanttCellStyle,
  getGanttReportDayBg,
  getGanttWeekendBg,
} from './projectReportLayout'

const COMPANY_NAME = 'Công Ty TNHH TV TM DV Gia Bảo'

const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const indentPx = (depth) => Math.max(0, depth) * 12

const buildColgroup = (wbsWidths, timelineDays, cellW) => `
  <colgroup>
    <col style="width:${wbsWidths.name}px">
    <col style="width:${wbsWidths.owner}px">
    <col style="width:${wbsWidths.start}px">
    <col style="width:${wbsWidths.finish}px">
    <col style="width:${wbsWidths.pct}px">
    ${timelineDays.map(() => `<col style="width:${cellW}px">`).join('')}
  </colgroup>`

const buildTableSection = (rows, timelineDays, reportDate, wbsWidths, cellW) => {
  const monthSpans = buildMonthSpans(timelineDays)

  const monthHeaderCells = monthSpans
    .map(
      (m) =>
        `<th colspan="${m.count}" style="background:#D9E1F2;color:#000;border:1px solid #000;font-size:10px;font-weight:bold;text-align:center;">${m.label}</th>`,
    )
    .join('')

  const dayHeaderCells = timelineDays
    .map((d) => {
      const reportBg = getGanttReportDayBg(d, reportDate)
      const bg = reportBg || '#F0F0F0'
      return `<th class="day-col" style="background:${bg};color:#000;border:1px solid #000;">${fmtDay(d)}</th>`
    })
    .join('')

  const dowHeaderCells = timelineDays
    .map((d) => {
      const reportBg = getGanttReportDayBg(d, reportDate)
      const isWeekend = d.day() === 0 || d.day() === 6
      const bg = reportBg || (isWeekend ? '#E8E8E8' : '#F0F0F0')
      return `<th class="day-col" style="background:${bg};font-weight:normal;color:${isWeekend ? '#C00000' : '#000'};border:1px solid #000;">${getDow(d)}</th>`
    })
    .join('')

  const wbsRows = rows.length
    ? rows
        .map((node) => {
          const ganttCells = timelineDays
            .map((d) => {
              const style = getGanttCellStyle(d, node, reportDate)
              const fill = getGanttCellFill(d, node, reportDate)
              const weekendBg = getGanttWeekendBg(d, fill)
              const weekendStyle = weekendBg ? `background:${weekendBg};` : ''
              const isReportDay = d.isSame(reportDate, 'day')
              const todayBorder = isReportDay
                ? 'border-left:2px solid #FF6600;border-right:2px solid #FF6600;'
                : ''
              return `<td class="gantt-cell" style="${style}${weekendStyle}${todayBorder}"></td>`
            })
            .join('')

          const nameStyle = node.isSummary ? 'font-weight:bold;' : ''
          let rowBg = ''
          if (node.nodeType === NODE_TYPES.PROJECT) rowBg = 'background:#D9E1F2;'
          else if (node.nodeType === NODE_TYPES.PHASE) rowBg = 'background:#F2F2F2;'
          else if (node.nodeType === NODE_TYPES.ITEM) rowBg = 'background:#FAFAFA;'
          const pad = indentPx(node.depth)

          return `<tr style="${rowBg}">
          <td class="col-name" style="padding-left:${8 + pad}px;${nameStyle}">${escapeHtml(node.name)}</td>
          <td class="col-owner">${escapeHtml(node.assignees || '—')}</td>
          <td class="col-date">${fmtShort(node.startDate)}</td>
          <td class="col-date">${fmtShort(node.finishDate)}</td>
          <td class="col-pct">${node.progressPercent ?? 0}%</td>
          ${ganttCells}
        </tr>`
        })
        .join('')
    : `<tr>
        <td colspan="${5 + timelineDays.length}" style="text-align:center;padding:16px;color:#000;">
          Chưa có dữ liệu WBS
        </td>
      </tr>`

  return `
    <table class="gantt-table">
      ${buildColgroup(wbsWidths, timelineDays, cellW)}
      <thead>
        <tr>
          <th rowspan="3">Tên WBS</th>
          <th rowspan="3">Phụ<br>trách</th>
          <th rowspan="3">Start</th>
          <th rowspan="3">Finish</th>
          <th rowspan="3">%</th>
          ${monthHeaderCells}
        </tr>
        <tr>${dayHeaderCells}</tr>
        <tr>${dowHeaderCells}</tr>
      </thead>
      <tbody>${wbsRows}</tbody>
    </table>`
}

const REPORT_STYLES = `
  @page { size: A4 landscape; margin: 8mm; }
  * { box-sizing: border-box; }
  body { font-family: Calibri, Arial, sans-serif; margin: 0; padding: 8px; font-size: 10px; color: #000; }
  .top-bar { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 8px; }
  .top-bar .logo img { max-height: 36px; }
  .report-title { font-size: 13px; font-weight: bold; margin-bottom: 6px; }
  .report-meta { display: flex; flex-wrap: wrap; gap: 16px 24px; margin-bottom: 8px; font-size: 11px; }
  .report-meta span { font-weight: bold; }
  .kpi-strip { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-bottom: 8px; font-size: 10px; }
  .legend { display: flex; gap: 16px; margin-bottom: 8px; font-size: 9px; align-items: center; }
  .legend-item { display: flex; align-items: center; gap: 4px; }
  .legend-box { width: 14px; height: 10px; border: 1px solid #000; }
  .report-page { page-break-after: always; }
  .report-page:last-child { page-break-after: auto; }
  .page-subtitle { font-size: 11px; font-weight: bold; margin: 6px 0; color: #333; }
  table.gantt-table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  .gantt-table th, .gantt-table td { border: 1px solid #000; padding: 3px 4px; vertical-align: middle; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .gantt-table thead th { background: #F0F0F0; font-weight: bold; text-align: center; font-size: 9px; }
  .col-name { white-space: nowrap; text-align: left; }
  .col-owner { text-align: center; }
  .col-date { text-align: center; font-size: 9px; }
  .col-pct { text-align: center; }
  .gantt-cell { height: 20px; padding: 0 !important; overflow: hidden; }
  .day-col { padding: 2px 0 !important; }
  .footer-note { margin-top: 8px; font-size: 9px; display: flex; justify-content: space-between; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`

export const buildReportHtml = (
  data,
  { pageBreak = 'month', logoHtml = '', dateFrom, dateTo } = {},
) => {
  const { project, stats, rows } = data
  const reportDate = data.reportDate || data.generatedAt || dayjs()
  const { min, max, isCustomRange } = buildReportDateRange(project, rows, reportDate, {
    dateFrom,
    dateTo,
  })
  const allDays = buildTimelineDays(min, max)
  const pages = splitTimelinePages(allDays, pageBreak)
  const wbsWidths = calcWbsColumnWidths(rows)

  const reportDateStr = reportDate.format('D/M/YYYY')
  const projectStartStr = project.start_date ? fmtShort(project.start_date) : fmtShort(min)

  const kpiStrip = stats
    ? `<div class="kpi-strip">
        <div><span>Tiến độ:</span> ${stats.overall_progress ?? 0}%</div>
        <div><span>KH:</span> ${stats.planned_progress ?? 0}%</div>
        <div><span>SPI:</span> ${stats.spi ?? '—'}</div>
        <div><span>Task:</span> ${stats.tasks_completed ?? 0}/${stats.tasks_total ?? 0}</div>
        <div><span>Nguồn:</span> wbs-tree API</div>
      </div>`
    : ''

  const pageSections = pages
    .map((page, idx) => {
      const cellW = calcGanttDayWidth(page.days.length, wbsWidths)
      const table = buildTableSection(rows, page.days, reportDate, wbsWidths, cellW)
      const subtitle =
        pages.length > 1
          ? `<div class="page-subtitle">Timeline: ${escapeHtml(page.label)} (${idx + 1}/${pages.length})</div>`
          : ''

      return `<div class="report-page">
        ${idx === 0 ? `
        <div class="top-bar">
          <div>
            <div class="report-title">Kế hoạch công việc — WBS &amp; Gantt Schedule</div>
            <div class="report-meta">
              <div><span>Dự án:</span> ${escapeHtml(project.name)} (${escapeHtml(project.code)})</div>
              <div><span>Ngày bắt đầu:</span> ${projectStartStr}</div>
              <div><span>Ngày báo cáo:</span> ${reportDateStr}</div>
              <div><span>Timeline:</span> ${fmtShort(min)} — ${fmtShort(max)}${isCustomRange ? ' (tùy chọn)' : ''}</div>
              <div><span>QL dự án:</span> ${escapeHtml(project.manager_name || project.project_manager_name || '—')}</div>
            </div>
            ${kpiStrip}
          </div>
          ${logoHtml ? `<div class="logo">${logoHtml}</div>` : ''}
        </div>
        <div class="legend">
          <div class="legend-item"><div class="legend-box" style="background:#1A1A1A;"></div> Giai đoạn</div>
          <div class="legend-item"><div class="legend-box" style="background:#1B4F8A;"></div> Hoàn thành</div>
          <div class="legend-item"><div class="legend-box" style="background:#0078D4;"></div> Đang làm / KH</div>
          <div class="legend-item"><div class="legend-box" style="background:#C00000;"></div> Quá hạn</div>
        </div>` : subtitle}
        ${table}
        <div class="footer-note">
          <span>${escapeHtml(COMPANY_NAME)} · ${escapeHtml(project.name)}</span>
          <span>Trang ${idx + 1}/${pages.length} · ${reportDate.format('DD/MM/YYYY HH:mm')}</span>
        </div>
      </div>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Kế hoạch Gantt — ${escapeHtml(project.name)}</title>
  <style>${REPORT_STYLES}</style>
</head>
<body>${pageSections}</body>
</html>`
}

export const openReportPrintWindow = (html) => {
  const printWindow = window.open('', '_blank')
  printWindow.document.write(html)
  printWindow.document.close()
  setTimeout(() => printWindow.print(), 400)
}
