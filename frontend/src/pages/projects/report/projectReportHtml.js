import dayjs from 'dayjs'
import { NODE_TYPES, buildWbsNumberMap } from '../workspace/buildWbsTree'
import { formatDisplayDate } from '../workspace/ganttUtils'
import {
  buildProjectReportKpis,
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
  formatReportDurationDays,
  formatReportProgressCell,
  formatReportStaffingCell,
  formatReportTaskName,
  getDow,
  getGanttCellFill,
  getGanttCellStaffingLabel,
  getGanttCellStyle,
  getGanttReportDayBg,
  getGanttWeekendBg,
  GANTT_BAR_LEVELS_NOTE,
  GANTT_CRITICAL_COLOR,
  REPORT_NAME_COL_LABEL,
  REPORT_WBS_COL_COUNT,
} from './projectReportLayout'
import { COMPANY_NAME } from '../../../utils/companyInfo'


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
    <col style="width:${wbsWidths.staffing}px">
    <col style="width:${wbsWidths.start}px">
    <col style="width:${wbsWidths.finish}px">
    <col style="width:${wbsWidths.duration}px">
    <col style="width:${wbsWidths.pct}px">
    ${timelineDays.map(() => `<col style="width:${cellW}px">`).join('')}
  </colgroup>`

const buildTableSection = (
  rows,
  timelineDays,
  reportDate,
  wbsWidths,
  cellW,
  wbsNumberMap,
  { showStaffingOnGantt = false } = {},
) => {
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
      return `<th class="day-col" style="background:${bg};font-weight:normal;color:${isWeekend ? '#DC2626' : '#000'};border:1px solid #000;">${getDow(d)}</th>`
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
              const staffingLabel = getGanttCellStaffingLabel(d, node, reportDate, {
                showStaffingOnGantt,
                cellWidthPx: cellW,
              })
              const nsHtml = staffingLabel
                ? `<span class="gantt-cell-ns">${escapeHtml(staffingLabel)}</span>`
                : ''
              return `<td class="gantt-cell" style="${style}${weekendStyle}${todayBorder}">${nsHtml}</td>`
            })
            .join('')

          const nameStyle = node.isSummary ? 'font-weight:bold;' : ''
          const criticalName = node.isCritical ? `color:${GANTT_CRITICAL_COLOR};` : ''
          let rowBg = ''
          if (node.nodeType === NODE_TYPES.PROJECT) rowBg = 'background:#D9E1F2;'
          else if (node.nodeType === NODE_TYPES.PHASE) rowBg = 'background:#F2F2F2;'
          else if (node.nodeType === NODE_TYPES.ITEM) rowBg = 'background:#FAFAFA;'
          const pad = indentPx(node.depth)

          return `<tr style="${rowBg}">
          <td class="col-name" style="padding-left:${8 + pad}px;${nameStyle}${criticalName}">${escapeHtml(formatReportTaskName(node, wbsNumberMap))}</td>
          <td class="col-staffing">${escapeHtml(formatReportStaffingCell(node))}</td>
          <td class="col-date">${formatDisplayDate(node.startDate)}</td>
          <td class="col-date">${formatDisplayDate(node.finishDate)}</td>
          <td class="col-duration">${escapeHtml(formatReportDurationDays(node))}</td>
          <td class="col-pct">${escapeHtml(formatReportProgressCell(node))}</td>
          ${ganttCells}
        </tr>`
        })
        .join('')
    : `<tr>
        <td colspan="${REPORT_WBS_COL_COUNT + timelineDays.length}" style="text-align:center;padding:16px;color:#000;">
          Chưa có dữ liệu WBS
        </td>
      </tr>`

  return `
    <table class="gantt-table">
      ${buildColgroup(wbsWidths, timelineDays, cellW)}
      <thead>
        <tr>
          <th rowspan="3">${escapeHtml(REPORT_NAME_COL_LABEL)}</th>
          <th rowspan="3">NS</th>
          <th rowspan="3">Bắt<br>đầu</th>
          <th rowspan="3">Kết<br>thúc</th>
          <th rowspan="3">Số<br>ngày</th>
          <th rowspan="3">% HT</th>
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
  .legend { display: flex; flex-wrap: wrap; gap: 12px 16px; margin-bottom: 4px; font-size: 9px; align-items: center; }
  .legend-note { margin-bottom: 8px; font-size: 9px; color: #444; font-style: italic; }
  .legend-item { display: flex; align-items: center; gap: 4px; }
  .legend-box { width: 14px; height: 10px; border: 1px solid #000; box-sizing: border-box; }
  .legend-box.legend-project { background: #0F4C81; border: 2px solid #0A3A6B; }
  .legend-box.legend-phase { background: #1A1A1A; }
  .legend-box.legend-pending { background: rgba(148,163,184,0.42); border: 1.5px dashed #64748B; }
  .legend-box.legend-in-progress { background: #2563EB; border-color: #1D4ED8; }
  .legend-box.legend-completed { background: #16A34A; border-color: #15803D; }
  .legend-box.legend-overdue {
    background: repeating-linear-gradient(-45deg,#DC2626,#DC2626 2px,#B91C1C 2px,#B91C1C 4px);
    border: 1px solid #991B1B;
  }
  .legend-box.legend-critical {
    background: #2563EB;
    box-shadow: inset 0 0 0 2px ${GANTT_CRITICAL_COLOR};
  }
  .report-page { page-break-after: always; }
  .report-page:last-child { page-break-after: auto; }
  .page-subtitle { font-size: 11px; font-weight: bold; margin: 6px 0; color: #333; }
  table.gantt-table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  .gantt-table th, .gantt-table td { border: 1px solid #000; padding: 3px 4px; vertical-align: middle; }
  .gantt-table thead th { background: #F0F0F0; font-weight: bold; text-align: center; font-size: 9px; white-space: nowrap; }
  .col-name { white-space: normal; word-wrap: break-word; overflow-wrap: anywhere; text-align: left; line-height: 1.25; }
  .col-staffing, .col-duration, .col-pct { white-space: nowrap; text-align: center; }
  .col-date { white-space: nowrap; text-align: center; font-size: 9px; }
  .gantt-cell { height: 20px; padding: 0 !important; overflow: hidden; text-align: center; vertical-align: middle; }
  .gantt-cell-ns {
    display: inline-block;
    font-size: 8px;
    font-weight: 800;
    color: #0f172a;
    line-height: 20px;
    text-shadow: -1px -1px 0 #fff, 1px -1px 0 #fff, -1px 1px 0 #fff, 1px 1px 0 #fff;
  }
  .day-col { padding: 2px 0 !important; }
  .footer-note { margin-top: 8px; font-size: 9px; display: flex; justify-content: space-between; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`

export const buildReportHtml = (
  data,
  { pageBreak = 'month', logoHtml = '', dateFrom, dateTo, showStaffingOnGantt = false } = {},
) => {
  const { project, stats, rows, wbsNumberMap: dataNumberMap, tree } = data
  const wbsNumberMap = dataNumberMap ?? buildWbsNumberMap(tree ?? [])
  const reportDate = data.reportDate || data.generatedAt || dayjs()
  const { min, max, isCustomRange } = buildReportDateRange(project, rows, reportDate, {
    dateFrom,
    dateTo,
  })
  const allDays = buildTimelineDays(min, max)
  const pages = splitTimelinePages(allDays, pageBreak)
  const wbsWidths = calcWbsColumnWidths(rows, wbsNumberMap)

  const reportDateStr = reportDate.format('D/M/YYYY')
  const projectStartStr = project.start_date ? fmtShort(project.start_date) : fmtShort(min)

  const kpis = buildProjectReportKpis(stats)
  const kpiStrip = kpis.length
    ? `<div class="kpi-strip">
        ${kpis.map((k) => `<div><span>${escapeHtml(k.label)}:</span> ${escapeHtml(k.value)}</div>`).join('')}
        <div><span>Nguồn:</span> Cây WBS + bảng điều khiển</div>
      </div>`
    : ''

  const pageSections = pages
    .map((page, idx) => {
      const cellW = calcGanttDayWidth(page.days.length, wbsWidths)
      const table = buildTableSection(rows, page.days, reportDate, wbsWidths, cellW, wbsNumberMap, {
        showStaffingOnGantt,
      })
      const subtitle =
        pages.length > 1
          ? `<div class="page-subtitle">Dòng thời gian: ${escapeHtml(page.label)} (${idx + 1}/${pages.length})</div>`
          : ''

      return `<div class="report-page">
        ${idx === 0 ? `
        <div class="top-bar">
          <div>
            <div class="report-title">Kế hoạch công việc — WBS &amp; lịch Gantt</div>
            <div class="report-meta">
              <div><span>Dự án:</span> ${escapeHtml(project.name)} (${escapeHtml(project.code)})</div>
              <div><span>Ngày bắt đầu:</span> ${projectStartStr}</div>
              <div><span>Ngày báo cáo:</span> ${reportDateStr}</div>
              <div><span>Dòng thời gian:</span> ${fmtShort(min)} — ${fmtShort(max)}${isCustomRange ? ' (tùy chọn)' : ''}</div>
              <div><span>Phụ trách dự án:</span> ${escapeHtml(project.manager_name || project.project_manager_name || '—')}</div>
            </div>
            ${kpiStrip}
          </div>
          ${logoHtml ? `<div class="logo">${logoHtml}</div>` : ''}
        </div>
        <div class="legend">
          <div class="legend-item"><div class="legend-box legend-project"></div> Dự án</div>
          <div class="legend-item"><div class="legend-box legend-phase"></div> Giai đoạn</div>
          <div class="legend-item"><div class="legend-box legend-pending"></div> Chưa bắt đầu</div>
          <div class="legend-item"><div class="legend-box legend-in-progress"></div> Đang làm</div>
          <div class="legend-item"><div class="legend-box legend-completed"></div> Hoàn thành</div>
          <div class="legend-item"><div class="legend-box legend-overdue"></div> Quá hạn</div>
          <div class="legend-item"><div class="legend-box legend-critical"></div> Đường găng (★)</div>
        </div>
        <div class="legend-note">${escapeHtml(GANTT_BAR_LEVELS_NOTE)}${
          showStaffingOnGantt
            ? ' Số NS trên bar công việc (ô ngày ≥14px).'
            : ''
        } Công việc đường găng đánh dấu ★ và viền đỏ trên thanh lịch.</div>` : subtitle}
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
