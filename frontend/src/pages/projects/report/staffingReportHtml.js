import dayjs from 'dayjs'
import { COMPANY_NAME } from '../../../utils/companyInfo'


const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const fmtDate = (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—')

const REPORT_STYLES = `
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: Calibri, Arial, sans-serif; margin: 0; padding: 8px; font-size: 10px; color: #000; }
  .top-bar { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
  .report-title { font-size: 14px; font-weight: bold; margin-bottom: 6px; }
  .report-meta { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-bottom: 10px; font-size: 10px; }
  .report-meta span { font-weight: bold; }
  .summary-strip { display: flex; flex-wrap: wrap; gap: 12px 16px; margin-bottom: 10px; font-size: 10px; }
  .section-title { font-size: 11px; font-weight: bold; margin: 14px 0 6px; border-bottom: 1px solid #000; padding-bottom: 2px; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 12px; }
  th, td { border: 1px solid #000; padding: 4px 5px; vertical-align: top; }
  thead th { background: #f0f0f0; font-weight: bold; text-align: center; font-size: 9px; }
  .footer-note { margin-top: 12px; font-size: 9px; display: flex; justify-content: space-between; color: #333; }
  .note-box { font-size: 9px; color: #444; margin-top: 8px; padding: 6px; border: 1px solid #999; background: #fafafa; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`

const buildFilterNote = (filters) => {
  const parts = []
  if (filters?.from && filters?.to) {
    parts.push(`Khoảng: ${fmtDate(filters.from)} → ${fmtDate(filters.to)}`)
  }
  if (filters?.phaseId) parts.push(`Giai đoạn #${filters.phaseId}`)
  if (filters?.itemId) parts.push(`Hạng mục #${filters.itemId}`)
  if (filters?.taskId) parts.push(`Công việc #${filters.taskId}`)
  if (filters?.userId) parts.push(`Nhân sự #${filters.userId}`)
  return parts.length ? parts.join(' · ') : 'Toàn bộ dự án'
}

export const buildStaffingReportHtml = (data, { logoHtml = '' } = {}) => {
  const project = data.project || {}
  const agg = data.aggregates || {}
  const summary = data.staffingPlan?.summary || {}
  const generatedAt = data.generatedAt || dayjs()
  const filters = data.filters || {}

  const dailyRows = (agg.dailyRows || [])
    .map(
      (row) => `<tr>
        <td>${fmtDate(row.work_date)}</td>
        <td style="text-align:center">${row.headcount}</td>
        <td>${row.task_count}</td>
        <td>${escapeHtml(row.user_names.join(', '))}</td>
      </tr>`,
    )
    .join('')

  const userRows = (agg.userRows || [])
    .map(
      (row) => `<tr>
        <td>${escapeHtml(row.name)}</td>
        <td style="text-align:center">${row.person_days}</td>
        <td style="text-align:center">${row.task_count}</td>
      </tr>`,
    )
    .join('')

  const taskSections = (agg.taskRows || [])
    .map((task) => {
      const summaryLabel = task.staffing_summary
        ? `${task.staffing_summary.total_person_days} ngày công · ${task.staffing_summary.min_headcount}–${task.staffing_summary.max_headcount} NS/ngày`
        : ''
      const dayRows = (task.days || [])
        .map(
          (day) => `<tr>
            <td>${fmtDate(day.work_date)}</td>
            <td style="text-align:center">${day.headcount}</td>
            <td>${escapeHtml((day.users || []).map((u) => u.name).join(', '))}</td>
          </tr>`,
        )
        .join('')
      return `<div style="page-break-inside:avoid;margin-bottom:10px">
        <div style="font-weight:bold;margin-bottom:4px">
          ${escapeHtml(task.phase_name || '—')} / ${escapeHtml(task.item_name || '—')} — ${escapeHtml(task.name)}
          <span style="font-weight:normal;color:#444"> · ${summaryLabel}</span>
        </div>
        <table>
          <thead><tr><th>Ngày</th><th>Số NS</th><th>Nhân sự</th></tr></thead>
          <tbody>${dayRows || '<tr><td colspan="3" style="text-align:center">—</td></tr>'}</tbody>
        </table>
      </div>`
    })
    .join('')

  const peakLabel =
    agg.peak_headcount != null
      ? `${agg.peak_headcount}${agg.peak_date ? ` (${dayjs(agg.peak_date).format('DD/MM')})` : ''}`
      : '—'

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Báo cáo nhân công — ${escapeHtml(project.name)}</title>
  <style>${REPORT_STYLES}</style>
</head>
<body>
  <div class="top-bar">
    <div>
      <div class="report-title">Báo cáo phân công nhân công theo ngày</div>
      <div class="report-meta">
        <div><span>Dự án:</span> ${escapeHtml(project.name)} (${escapeHtml(project.code)})</div>
        <div><span>Phụ trách dự án:</span> ${escapeHtml(project.project_manager_name || '—')}</div>
        <div><span>Ngày báo cáo:</span> ${generatedAt.format('DD/MM/YYYY HH:mm')}</div>
        <div><span>Phạm vi:</span> ${escapeHtml(buildFilterNote(filters))}</div>
      </div>
      <div class="summary-strip">
        <div><span>CV có lịch NS:</span> ${agg.tasks_with_daily_staffing ?? summary.tasks_with_daily_staffing ?? 0}</div>
        <div><span>Tổng ngày công:</span> ${agg.total_person_days ?? summary.total_person_days ?? 0}</div>
        <div><span>Đỉnh nhân sự:</span> ${peakLabel}</div>
      </div>
    </div>
    ${logoHtml ? `<div class="logo">${logoHtml}</div>` : ''}
  </div>

  <div class="section-title">Tổng hợp theo ngày</div>
  <table>
    <thead>
      <tr><th>Ngày</th><th>Số NS</th><th>Số CV</th><th>Danh sách nhân sự</th></tr>
    </thead>
    <tbody>${dailyRows || '<tr><td colspan="4" style="text-align:center">Chưa có lịch phân công theo ngày</td></tr>'}</tbody>
  </table>

  <div class="section-title">Tổng hợp theo nhân sự</div>
  <table>
    <thead>
      <tr><th>Họ tên</th><th>Ngày công</th><th>Số CV</th></tr>
    </thead>
    <tbody>${userRows || '<tr><td colspan="3" style="text-align:center">—</td></tr>'}</tbody>
  </table>

  ${taskSections ? `<div class="section-title">Chi tiết theo công việc</div>${taskSections}` : ''}

  <div class="note-box">
    Số liệu lấy từ Tab Phân công (lịch nhân sự theo ngày trên từng công việc).
    Một ngày công = một người được phân công làm việc trong một ngày trên ít nhất một công việc trong phạm vi báo cáo.
    Số CV (theo nhân sự) = tổng số công việc trên tất cả các ngày tham gia (cộng Số CV từng ngày).
    Công việc chưa lập lịch phân công ngày không xuất hiện trong báo cáo này.
    Nếu chưa gán nhân sự trong phạm vi đã chọn, các bảng có thể trống — đây là trạng thái hợp lệ, không phải lỗi.
  </div>

  <div class="footer-note">
    <span>${escapeHtml(COMPANY_NAME)} · ${escapeHtml(project.name || '')}</span>
    <span>${generatedAt.format('DD/MM/YYYY HH:mm')}</span>
  </div>
</body>
</html>`
}

export const openStaffingReportPrintWindow = (html) => {
  const printWindow = window.open('', '_blank')
  printWindow.document.write(html)
  printWindow.document.close()
  setTimeout(() => printWindow.print(), 400)
}
