import dayjs from 'dayjs'
import { message } from 'antd'
import api, { getResponseObject } from '../../utils/api'
import { loadLogoHTML } from '../../utils/reportLogo'

const COMPANY_NAME = 'Công Ty TNHH TV TM DV Gia Bảo'

/** CN = Chủ nhật, 2–7 = Thứ 2 → Thứ 7 (theo mẫu Excel) */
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

const flattenTasks = (tasksGrouped) => {
  const list = (tasksGrouped || []).flatMap((g) => g.tasks || [])
  return list.sort((a, b) => {
    const sa = a.start_date || a.due_date || '9999'
    const sb = b.start_date || b.due_date || '9999'
    if (sa !== sb) return sa.localeCompare(sb)
    return (a.name || '').localeCompare(b.name || '')
  })
}

/** Gom task từ API — ưu tiên tasks_flat, fallback tasks_grouped */
const getTasksForReport = (data) => {
  if (data.tasks_flat?.length) return data.tasks_flat
  return flattenTasks(data.tasks_grouped)
}

/** Tính khoảng thời gian hiển thị trên timeline */
const buildDateRange = (project, tasks, reportDate) => {
  let min = project.start_date ? dayjs(project.start_date) : null
  let max = project.planned_end_date ? dayjs(project.planned_end_date) : null

  tasks.forEach((t) => {
    if (t.start_date) {
      const s = dayjs(t.start_date)
      if (!min || s.isBefore(min)) min = s
    }
    if (t.due_date) {
      const e = dayjs(t.due_date)
      if (!max || e.isAfter(max)) max = e
    }
    if (t.completed_date) {
      const c = dayjs(t.completed_date)
      if (!max || c.isAfter(max)) max = c
    }
  })

  if (!min) min = reportDate.startOf('month')
  if (!max) max = min.add(30, 'day')

  min = min.startOf('day')
  max = max.add(3, 'day').startOf('day')

  if (max.diff(min, 'day') > 90) {
    max = min.add(90, 'day')
  }

  return { min, max }
}

/** Màu ô Gantt theo mẫu Excel: xanh đậm (đã qua), xanh nhạt (tương lai), đỏ (trễ hạn) */
const getGanttCellStyle = (day, task, reportDate) => {
  if (!task.start_date && !task.due_date) return ''

  const d = dayjs(day).startOf('day')
  const report = reportDate.startOf('day')
  const start = task.start_date ? dayjs(task.start_date).startOf('day') : null
  const finish = task.due_date ? dayjs(task.due_date).startOf('day') : null
  const actualEnd = task.completed_date ? dayjs(task.completed_date).startOf('day') : null
  const isDone = task.status === 'completed' || !!actualEnd

  if (!start && finish) {
    if (d.isSame(finish, 'day')) return 'background:#2F5496;'
  }
  if (!start || !finish) return ''

  // Trong khoảng kế hoạch Start → Finish
  if (!d.isBefore(start, 'day') && !d.isAfter(finish, 'day')) {
    if (isDone && actualEnd && d.isAfter(actualEnd, 'day')) return ''
    if (d.isAfter(report, 'day')) return 'background:#BDD7EE;'
    return 'background:#2F5496;'
  }

  // Quá hạn: Finish < báo cáo, chưa hoàn thành → đỏ từ ngày sau Finish đến ngày báo cáo
  if (!isDone && finish.isBefore(report, 'day')) {
    const overdueStart = finish.add(1, 'day')
    if (!d.isBefore(overdueStart, 'day') && !d.isAfter(report, 'day')) {
      return 'background:#C00000;'
    }
  }

  return ''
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

const shortAssignees = (assignees) => {
  if (!assignees?.length) return ''
  return assignees
    .map((name) => {
      const parts = String(name).trim().split(/\s+/)
      if (parts.length === 1) return parts[0].charAt(0).toUpperCase()
      return parts[parts.length - 1].charAt(0).toUpperCase()
    })
    .join(', ')
}

export const exportProjectReport = async (projectId) => {
  const hide = message.loading('Đang tải dữ liệu báo cáo...', 0)
  try {
    const res = await api.get(`/projects/${projectId}/full-report/`)
    const data = getResponseObject(res)
    hide()

    const { project, tasks_grouped } = data
    const reportDate = dayjs()
    const tasks = getTasksForReport(data)
    const { min, max } = buildDateRange(project, tasks, reportDate)
    const timelineDays = buildTimelineDays(min, max)
    const reportDateStr = reportDate.format('D/M/YYYY')
    const projectStartStr = project.start_date ? fmtShort(project.start_date) : fmtShort(min)

    const logoHtml = await loadLogoHTML()
    const cellW = timelineDays.length > 60 ? 14 : timelineDays.length > 45 ? 16 : 20

    const dayHeaderCells = timelineDays
      .map((d) => {
        const isReportDay = d.isSame(reportDate, 'day')
        const bg = isReportDay ? '#FFF2CC' : '#D9E2F3'
        return `<th class="day-col" style="width:${cellW}px;min-width:${cellW}px;background:${bg};">${fmtDay(d)}</th>`
      })
      .join('')

    const dowHeaderCells = timelineDays
      .map((d) => {
        const isReportDay = d.isSame(reportDate, 'day')
        const bg = isReportDay ? '#FFF2CC' : '#D9E2F3'
        return `<th class="day-col" style="width:${cellW}px;min-width:${cellW}px;background:${bg};font-weight:normal;">${getDow(d)}</th>`
      })
      .join('')

    const taskRows = tasks.length
      ? tasks
          .map((task) => {
            const unit = task.phase_name || project.org_name || '—'
            const assignee = shortAssignees(task.assignees) || project.manager_name || '—'
            const taskLabel = task.item_name ? `${task.name} (${task.item_name})` : task.name

            const ganttCells = timelineDays
              .map((d) => {
                const style = getGanttCellStyle(d, task, reportDate)
                const isReportDay = d.isSame(reportDate, 'day')
                const border = isReportDay ? 'border-left:2px solid #BF9000;border-right:2px solid #BF9000;' : ''
                return `<td class="gantt-cell" style="${style}${border}"></td>`
              })
              .join('')

            return `<tr>
          <td class="col-project">${escapeHtml(project.name)}</td>
          <td class="col-unit">${escapeHtml(unit)}</td>
          <td class="col-owner">${escapeHtml(assignee)}</td>
          <td class="col-task">${escapeHtml(taskLabel)}</td>
          <td class="col-date">${fmtShort(task.start_date)}</td>
          <td class="col-date">${fmtShort(task.due_date)}</td>
          <td class="col-date">${fmtShort(task.completed_date)}</td>
          ${ganttCells}
        </tr>`
          })
          .join('')
      : `<tr>
        <td colspan="${7 + timelineDays.length}" style="text-align:center;padding:16px;color:#888;">
          Chưa có công việc — thêm task có ngày bắt đầu / hạn hoàn thành để hiển thị biểu đồ Gantt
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
      color: #000;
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
    }
    .report-meta {
      display: flex;
      gap: 32px;
      margin-bottom: 10px;
      font-size: 11px;
    }
    .report-meta span { font-weight: bold; }
    .legend {
      display: flex;
      gap: 16px;
      margin-bottom: 8px;
      font-size: 9px;
      align-items: center;
    }
    .legend-item { display: flex; align-items: center; gap: 4px; }
    .legend-box { width: 14px; height: 10px; border: 1px solid #999; }
    .scroll-wrap { overflow-x: auto; }
    table.gantt-table {
      border-collapse: collapse;
      width: max-content;
      min-width: 100%;
    }
    .gantt-table th, .gantt-table td {
      border: 1px solid #BFBFBF;
      padding: 3px 4px;
      vertical-align: middle;
      white-space: nowrap;
    }
    .gantt-table thead th {
      background: #D9E2F3;
      font-weight: bold;
      text-align: center;
      font-size: 9px;
    }
    .col-project { min-width: 90px; max-width: 120px; }
    .col-unit { min-width: 70px; }
    .col-owner { min-width: 50px; text-align: center; }
    .col-task { min-width: 140px; max-width: 200px; white-space: normal; }
    .col-date { min-width: 72px; text-align: center; font-size: 9px; }
    .gantt-cell {
      width: ${cellW}px;
      min-width: ${cellW}px;
      max-width: ${cellW}px;
      height: 22px;
      padding: 0 !important;
    }
    .day-col { padding: 2px 0 !important; }
    .footer-note {
      margin-top: 8px;
      font-size: 9px;
      color: #666;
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
      <div class="report-title">Quản lý danh sách kế hoạch công việc, chi tiết công việc thành phần</div>
      <div class="report-meta">
        <div><span>Ngày bắt đầu:</span> ${projectStartStr}</div>
        <div><span>Ngày báo cáo:</span> ${reportDateStr}</div>
        <div><span>Mã dự án:</span> ${escapeHtml(project.code)}</div>
        <div><span>QL dự án:</span> ${escapeHtml(project.manager_name || '—')}</div>
      </div>
    </div>
    ${logoHtml ? `<div class="logo">${logoHtml}</div>` : ''}
  </div>

  <div class="legend">
    <div class="legend-item"><div class="legend-box" style="background:#2F5496;"></div> Đã thực hiện / đến ngày báo cáo</div>
    <div class="legend-item"><div class="legend-box" style="background:#BDD7EE;"></div> Kế hoạch còn lại</div>
    <div class="legend-item"><div class="legend-box" style="background:#C00000;"></div> Quá hạn</div>
    <div class="legend-item"><div class="legend-box" style="background:#FFF2CC;border-color:#BF9000;"></div> Ngày báo cáo</div>
  </div>

  <div class="scroll-wrap">
    <table class="gantt-table">
      <thead>
        <tr>
          <th rowspan="2">Dự án</th>
          <th rowspan="2">Đơn vị</th>
          <th rowspan="2">Phụ<br>trách</th>
          <th rowspan="2">Danh sách công việc</th>
          <th rowspan="2">Start</th>
          <th rowspan="2">Finish</th>
          <th rowspan="2">End</th>
          ${dayHeaderCells}
        </tr>
        <tr>
          ${dowHeaderCells}
        </tr>
      </thead>
      <tbody>
        ${taskRows}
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
