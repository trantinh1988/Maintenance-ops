import dayjs from 'dayjs'
import { message } from 'antd'
import api, { getResponseObject } from '../../utils/api'
import { loadLogoHTML } from '../../utils/reportLogo'
import { buildWbsTreeFromReport, flattenAllRows } from './workspace/buildWbsTree'
import { NODE_TYPES } from './workspace/buildWbsTree'

const COMPANY_NAME = 'Công Ty TNHH TV TM DV Gia Bảo'

const DOW_LABELS = ['CN', '2', '3', '4', '5', '6', '7']

const fmtShort = (d) => (d ? dayjs(d).format('D/M/YYYY') : '')
const fmtDay = (d) => dayjs(d).format('DD')
const getDow = (d) => DOW_LABELS[dayjs(d).day()]

const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const buildDateRange = (project, rows, reportDate) => {
  let min = project.start_date ? dayjs(project.start_date) : null
  let max = project.planned_end_date ? dayjs(project.planned_end_date) : null

  rows.forEach((node) => {
    if (node.startDate) {
      const s = dayjs(node.startDate)
      if (!min || s.isBefore(min)) min = s
    }
    if (node.finishDate) {
      const e = dayjs(node.finishDate)
      if (!max || e.isAfter(max)) max = e
    }
  })

  if (!min) min = reportDate.startOf('month')
  if (!max) max = min.add(30, 'day')

  // Căn về đầu tháng để thanh Gantt bắt đầu từ đầu tháng — gọn hơn
  min = min.startOf('month')
  // Căn về cuối tháng để kết thúc tại cuối tháng
  max = max.endOf('month').startOf('day')

  // Giới hạn tối đa 365 ngày để tránh bảng quá rộng; đủ cho dự án 1 năm
  const MAX_DAYS = 365
  if (max.diff(min, 'day') > MAX_DAYS) {
    max = min.add(MAX_DAYS, 'day')
  }

  return { min, max }
}

const buildTimelineDays = (min, max) => {
  const days = []
  let cur = min
  while (!cur.isAfter(max, 'day')) {
    days.push(cur)
    cur = cur.add(1, 'day')
  }
  return days
}

/** Nhóm các ngày theo tháng để tạo ô colspan tháng trên header */
const buildMonthSpans = (days) => {
  if (!days.length) return []
  const spans = []
  let curKey = days[0].format('YYYY-MM')
  let count = 0
  days.forEach((d) => {
    const key = d.format('YYYY-MM')
    if (key === curKey) {
      count += 1
    } else {
      spans.push({ label: dayjs(curKey + '-01').format('MM/YYYY'), count, key: curKey })
      curKey = key
      count = 1
    }
  })
  spans.push({ label: dayjs(curKey + '-01').format('MM/YYYY'), count, key: curKey })
  return spans
}

/** Chọn độ rộng ô Gantt theo số ngày trên timeline */
const calcCellWidth = (totalDays) => {
  if (totalDays <= 60) return 20
  if (totalDays <= 90) return 16
  if (totalDays <= 150) return 13
  if (totalDays <= 240) return 10
  return 8
}

const getGanttCellStyle = (day, node, reportDate) => {
  if (!node.showGanttBar) return ''
  if (!node.startDate && !node.finishDate) return ''

  const d = dayjs(day).startOf('day')
  const report = reportDate.startOf('day')
  const start = node.startDate ? dayjs(node.startDate).startOf('day') : null
  const finish = node.finishDate ? dayjs(node.finishDate).startOf('day') : null
  const isDone = node.status === 'completed'

  if (node.nodeType === NODE_TYPES.PHASE) {
    if (start && finish && !d.isBefore(start, 'day') && !d.isAfter(finish, 'day')) {
      return 'background:#1A1A1A;'
    }
    return ''
  }

  if (!start && finish) {
    if (d.isSame(finish, 'day')) return 'background:#1B4F8A;'
  }
  if (!start || !finish) return ''

  if (!d.isBefore(start, 'day') && !d.isAfter(finish, 'day')) {
    if (isDone) return 'background:#1B4F8A;'
    if (node.status === 'overdue' || finish.isBefore(report, 'day')) return 'background:#C00000;'
    if (d.isAfter(report, 'day')) return 'background:#0078D4;'
    return 'background:#0078D4;'
  }

  if (!isDone && finish.isBefore(report, 'day')) {
    const overdueStart = finish.add(1, 'day')
    if (!d.isBefore(overdueStart, 'day') && !d.isAfter(report, 'day')) {
      return 'background:#C00000;'
    }
  }

  return ''
}

const indentPx = (depth) => Math.max(0, depth) * 12

export const exportProjectReport = async (projectId) => {
  const hide = message.loading('Đang tải dữ liệu báo cáo...', 0)
  try {
    const res = await api.get(`/projects/${projectId}/full-report/`)
    const data = getResponseObject(res)
    hide()

    const { project } = data
    const reportDate = dayjs()
    const tree = buildWbsTreeFromReport(data)
    const rows = flattenAllRows(tree)
    const { min, max } = buildDateRange(project, rows, reportDate)
    const timelineDays = buildTimelineDays(min, max)
    const reportDateStr = reportDate.format('D/M/YYYY')
    const projectStartStr = project.start_date ? fmtShort(project.start_date) : fmtShort(min)

    const logoHtml = await loadLogoHTML()
    const cellW = calcCellWidth(timelineDays.length)
    const monthSpans = buildMonthSpans(timelineDays)

    // Hàng 1: Tháng (colspan = số ngày trong tháng)
    const monthHeaderCells = monthSpans
      .map(
        (m) =>
          `<th colspan="${m.count}" style="background:#D9E1F2;color:#000;border:1px solid #000;font-size:10px;font-weight:bold;text-align:center;">${m.label}</th>`,
      )
      .join('')

    // Hàng 2: Số ngày (DD)
    const dayHeaderCells = timelineDays
      .map((d) => {
        const isReportDay = d.isSame(reportDate, 'day')
        const bg = isReportDay ? '#FFF2CC' : '#F0F0F0'
        return `<th class="day-col" style="width:${cellW}px;min-width:${cellW}px;background:${bg};color:#000;border:1px solid #000;">${fmtDay(d)}</th>`
      })
      .join('')

    // Hàng 3: Thứ (CN, 2, 3, ...)
    const dowHeaderCells = timelineDays
      .map((d) => {
        const isReportDay = d.isSame(reportDate, 'day')
        const isWeekend = d.day() === 0 || d.day() === 6
        const bg = isReportDay ? '#FFF2CC' : isWeekend ? '#E8E8E8' : '#F0F0F0'
        return `<th class="day-col" style="width:${cellW}px;min-width:${cellW}px;background:${bg};font-weight:normal;color:${isWeekend ? '#C00000' : '#000'};border:1px solid #000;">${getDow(d)}</th>`
      })
      .join('')

    const wbsRows = rows.length
      ? rows
          .map((node) => {
            const ganttCells = timelineDays
              .map((d) => {
                const style = getGanttCellStyle(d, node, reportDate)
                const isReportDay = d.isSame(reportDate, 'day')
                const isWeekend = d.day() === 0 || d.day() === 6
                // Ô cuối tuần tô nền xám nhạt nếu không có màu Gantt
                const weekendBg = !style && isWeekend ? 'background:#F5F5F5;' : ''
                const todayBorder = isReportDay
                  ? 'border-left:2px solid #FF6600;border-right:2px solid #FF6600;'
                  : ''
                return `<td class="gantt-cell" style="${style}${weekendBg}${todayBorder}"></td>`
              })
              .join('')

            const nameStyle = node.isSummary ? 'font-weight:bold;' : ''
            // Nền hàng: Project = xanh nhạt, Phase = xám nhạt, Item = trắng xám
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
          Chưa có dữ liệu WBS — thêm giai đoạn, hạng mục và công việc có ngày bắt đầu / hạn hoàn thành
        </td>
      </tr>`

    const printWindow = window.open('', '_blank')
    printWindow.document.write(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Kế hoạch Gantt — ${escapeHtml(project.name)}</title>
  <style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; }
    body {
      font-family: Calibri, Arial, sans-serif;
      margin: 0;
      padding: 8px;
      font-size: 10px;
      color: #000000;
    }
    .top-bar {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: 8px;
    }
    .top-bar .logo img { max-height: 36px; }
    .report-title {
      font-size: 13px;
      font-weight: bold;
      margin-bottom: 6px;
      color: #000000;
    }
    .report-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 24px;
      margin-bottom: 10px;
      font-size: 11px;
      color: #000000;
    }
    .report-meta span { font-weight: bold; }
    .legend {
      display: flex;
      gap: 16px;
      margin-bottom: 8px;
      font-size: 9px;
      align-items: center;
      color: #000000;
    }
    .legend-item { display: flex; align-items: center; gap: 4px; }
    .legend-box { width: 14px; height: 10px; border: 1px solid #000; }
    .scroll-wrap { overflow-x: auto; }
    table.gantt-table {
      border-collapse: collapse;
      width: max-content;
      min-width: 100%;
    }
    .gantt-table th, .gantt-table td {
      border: 1px solid #000000;
      padding: 3px 4px;
      vertical-align: middle;
      white-space: nowrap;
      color: #000000;
    }
    .gantt-table thead th {
      background: #F0F0F0;
      font-weight: bold;
      text-align: center;
      font-size: 9px;
    }
    .col-name { min-width: 180px; max-width: 260px; white-space: normal; }
    .col-owner { min-width: 70px; text-align: center; }
    .col-date { min-width: 72px; text-align: center; font-size: 9px; }
    .col-pct { min-width: 40px; text-align: center; }
    .gantt-cell {
      width: ${cellW}px;
      min-width: ${cellW}px;
      max-width: ${cellW}px;
      height: 20px;
      padding: 0 !important;
    }
    .day-col { padding: 2px 0 !important; }
    .footer-note {
      margin-top: 8px;
      font-size: 9px;
      color: #000000;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .scroll-wrap { overflow: visible; }
    }
  </style>
</head>
<body>
  <div class="top-bar">
    <div>
      <div class="report-title">Kế hoạch công việc — WBS &amp; Gantt Schedule</div>
      <div class="report-meta">
        <div><span>Dự án:</span> ${escapeHtml(project.name)} (${escapeHtml(project.code)})</div>
        <div><span>Ngày bắt đầu:</span> ${projectStartStr}</div>
        <div><span>Ngày báo cáo:</span> ${reportDateStr}</div>
        <div><span>QL dự án:</span> ${escapeHtml(project.manager_name || '—')}</div>
      </div>
    </div>
    ${logoHtml ? `<div class="logo">${logoHtml}</div>` : ''}
  </div>

  <div class="legend">
    <div class="legend-item"><div class="legend-box" style="background:#1A1A1A;"></div> Giai đoạn</div>
    <div class="legend-item"><div class="legend-box" style="background:#1B4F8A;"></div> Hoàn thành</div>
    <div class="legend-item"><div class="legend-box" style="background:#0078D4;"></div> Đang làm / Kế hoạch</div>
    <div class="legend-item"><div class="legend-box" style="background:#C00000;"></div> Quá hạn</div>
    <div class="legend-item"><div class="legend-box" style="background:#FFF2CC;border-color:#FF6600;"></div> Ngày báo cáo</div>
  </div>

  <div class="scroll-wrap">
    <table class="gantt-table">
      <thead>
        <tr>
          <th rowspan="3">Tên WBS</th>
          <th rowspan="3">Phụ<br>trách</th>
          <th rowspan="3">Start</th>
          <th rowspan="3">Finish</th>
          <th rowspan="3">%</th>
          ${monthHeaderCells}
        </tr>
        <tr>
          ${dayHeaderCells}
        </tr>
        <tr>
          ${dowHeaderCells}
        </tr>
      </thead>
      <tbody>
        ${wbsRows}
      </tbody>
    </table>
  </div>

  <div class="footer-note">
    <span>${escapeHtml(COMPANY_NAME)} · ${escapeHtml(project.name)}</span>
    <span>Xuất lúc: ${reportDate.format('DD/MM/YYYY HH:mm')}</span>
  </div>
</body>
</html>`)

    printWindow.document.close()
    setTimeout(() => printWindow.print(), 400)
    message.success('Đang mở báo cáo Gantt...')
  } catch (err) {
    hide()
    message.error('Lỗi khi tải dữ liệu báo cáo')
    console.error('[ProjectReportExport]', err)
  }
}
