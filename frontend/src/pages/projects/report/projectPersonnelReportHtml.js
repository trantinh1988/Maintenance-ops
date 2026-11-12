import dayjs from 'dayjs'
import {
  formatActualDays,
  formatDaysWithUnit,
  formatPersonDays,
  readActualDays,
  readSummaryActualDays,
  formatWeightedContribution,
  PERSONNEL_DAY_LABELS,
  PERSONNEL_DAY_TOOLTIPS,
} from '../personnelEffort'
import { formatWorkDatesShort } from '../staffing/staffingUtils'
import { COMPANY_NAME } from '../../../utils/companyInfo'


const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const fmtDate = (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—')
const fmtDateTime = (d) => (d ? dayjs(d).format('DD/MM/YYYY HH:mm') : '—')

const REPORT_STYLES = `
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Calibri, Arial, sans-serif; margin: 0; padding: 8px; font-size: 10px; color: #000; }
  .top-bar { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
  .report-title { font-size: 14px; font-weight: bold; margin-bottom: 6px; }
  .report-meta { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-bottom: 10px; font-size: 10px; }
  .report-meta span { font-weight: bold; }
  .summary-strip { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 10px; font-size: 10px; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 12px; }
  th, td { border: 1px solid #000; padding: 4px 5px; vertical-align: top; }
  thead th { background: #f0f0f0; font-weight: bold; text-align: center; font-size: 9px; }
  .person-section { page-break-inside: avoid; margin-top: 14px; }
  .person-header { font-size: 11px; font-weight: bold; margin-bottom: 4px; border-bottom: 1px solid #000; padding-bottom: 2px; }
  .footer-note { margin-top: 12px; font-size: 9px; display: flex; justify-content: space-between; color: #333; }
  .note-box { font-size: 9px; color: #444; margin-top: 8px; padding: 6px; border: 1px solid #999; background: #fafafa; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`

const fmtWorkDates = (t) => {
  if (t.staffing_source === 'daily' && t.work_dates?.length) {
    return formatWorkDatesShort(t.work_dates, 8)
  }
  return '—'
}

const fmtTaskPersonDays = (t) =>
  t.staffing_source === 'daily' ? formatPersonDays(t.planned_days) : '—'

export const buildPersonnelReportHtml = (data, { logoHtml = '' } = {}) => {
  const project = data.project || {}
  const summary = data.summary || {}
  const personnel = data.personnel || []
  const generatedAt = data.generated_at ? dayjs(data.generated_at) : dayjs()

  const summaryRows = personnel
    .map(
      (p) => `<tr>
        <td>${escapeHtml(p.name)}</td>
        <td>${escapeHtml(p.project_role_label || p.project_role || '—')}</td>
        <td>${fmtDate(p.participation_from || p.project_joined_at)}</td>
        <td>${fmtDate(p.participation_to)}</td>
        <td style="text-align:center">${p.tasks_completed}/${p.tasks_count}</td>
        <td style="text-align:right">${formatPersonDays(p.person_days)}</td>
        <td style="text-align:right">${formatActualDays(p.actual_days ?? readActualDays(p))}</td>
        <td style="text-align:right">${formatWeightedContribution(p.weighted_contribution)}</td>
      </tr>`,
    )
    .join('')

  const detailSections = personnel
    .filter((p) => p.tasks?.length)
    .map((p) => {
      const taskRows = p.tasks
        .map(
          (t) => `<tr>
            <td>${escapeHtml(t.phase_name)}</td>
            <td>${escapeHtml(t.item_name)}</td>
            <td>${escapeHtml(t.task_name)}</td>
            <td>${fmtDate(t.start_date)}</td>
            <td>${fmtDate(t.completed_date || t.due_date)}</td>
            <td>${fmtWorkDates(t)}</td>
            <td style="text-align:right">${fmtTaskPersonDays(t)}</td>
            <td style="text-align:right">${formatActualDays(t.actual_days ?? readActualDays(t))}</td>
            <td style="text-align:center">${t.progress_percent}%</td>
          </tr>`,
        )
        .join('')
      return `<div class="person-section">
        <div class="person-header">${escapeHtml(p.name)} — ${escapeHtml(p.project_role_label || '')} · ${p.tasks_count} CV · ${formatPersonDays(p.person_days) !== '—' ? `${formatPersonDays(p.person_days)} ngày công` : '—'}</div>
        <table>
          <thead>
            <tr>
              <th>Giai đoạn</th><th>Hạng mục</th><th>Công việc</th>
              <th>Bắt đầu</th><th>Kết thúc</th><th>Ngày tham gia</th><th>${PERSONNEL_DAY_LABELS.staffingPersonDays}</th><th>${PERSONNEL_DAY_LABELS.taskWorkDays}</th><th>TT%</th>
            </tr>
          </thead>
          <tbody>${taskRows}</tbody>
        </table>
      </div>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Báo cáo nhân sự — ${escapeHtml(project.name || data.project_name)}</title>
  <style>${REPORT_STYLES}</style>
</head>
<body>
  <div class="top-bar">
    <div>
      <div class="report-title">Báo cáo nhân sự &amp; đóng góp công việc</div>
      <div class="report-meta">
        <div><span>Dự án:</span> ${escapeHtml(project.name || data.project_name)} (${escapeHtml(project.code || data.project_code)})</div>
        <div><span>QL dự án:</span> ${escapeHtml(project.project_manager_name || '—')}</div>
        <div><span>Ngày báo cáo:</span> ${generatedAt.format('DD/MM/YYYY HH:mm')}</div>
        <div><span>Đến ngày:</span> ${fmtDate(data.as_of)}</div>
      </div>
      <div class="summary-strip">
        <div><span>Tổng nhân sự:</span> ${summary.total_personnel ?? personnel.length}</div>
        <div><span>Nhóm đăng ký:</span> ${summary.registered_count ?? '—'}</div>
        <div><span>Chỉ bảng tiến độ:</span> ${summary.workspace_only_count ?? '—'}</div>
        <div><span>Tổng ngày TH:</span> ${formatDaysWithUnit(readSummaryActualDays(summary), { actual: true })}</div>
        ${summary.total_person_days > 0 ? `<div><span>Tổng ngày công:</span> ${summary.total_person_days}</div>` : ''}
        ${summary.peak_headcount != null ? `<div><span>Đỉnh NS:</span> ${summary.peak_headcount}${summary.peak_date ? ` (${dayjs(summary.peak_date).format('DD/MM')})` : ''}</div>` : ''}
      </div>
    </div>
    ${logoHtml ? `<div class="logo">${logoHtml}</div>` : ''}
  </div>

  <table>
    <thead>
      <tr>
        <th>Họ tên</th><th>Vai trò</th><th>Từ</th><th>Đến</th>
        <th>CV HT/Tổng</th><th>${PERSONNEL_DAY_LABELS.staffingPersonDays}</th><th>${PERSONNEL_DAY_LABELS.taskWorkDays}</th><th>% Tham Gia</th>
      </tr>
    </thead>
    <tbody>${summaryRows || '<tr><td colspan="8" style="text-align:center">Không có dữ liệu</td></tr>'}</tbody>
  </table>

  <div class="note-box">
    ${PERSONNEL_DAY_TOOLTIPS.staffingPersonDays}
    ${PERSONNEL_DAY_TOOLTIPS.taskWorkDays}
    ${PERSONNEL_DAY_TOOLTIPS.projectActualDays}
    % Tham gia = (ngày tham gia NS / Ngày HT dự án) × 100.
    Ưu tiên Ngày công; không có thì dùng khoảng Tham gia từ → Đến.
  </div>

  ${detailSections ? `<div style="margin-top:16px;font-weight:bold;font-size:11px">Chi tiết theo nhân sự</div>${detailSections}` : ''}

  <div class="footer-note">
    <span>${escapeHtml(COMPANY_NAME)} · ${escapeHtml(project.name || data.project_name || '')}</span>
    <span>${generatedAt.format('DD/MM/YYYY HH:mm')}</span>
  </div>
</body>
</html>`
}

export const openPersonnelReportPrintWindow = (html) => {
  const printWindow = window.open('', '_blank')
  printWindow.document.write(html)
  printWindow.document.close()
  setTimeout(() => printWindow.print(), 400)
}
