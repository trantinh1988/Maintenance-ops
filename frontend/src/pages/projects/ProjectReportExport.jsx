import dayjs from 'dayjs'
import { message } from 'antd'
import api, { getResponseObject } from '../../utils/api'
import { generateHeaderHTML, getHeaderCSS } from '../../utils/reportLogo'

const COMPANY_NAME = 'Công Ty TNHH TV TM DV Gia Bảo'
const HOTLINE = '028 6264 8569'

const STATUS_LABELS = {
  planning: 'Lập kế hoạch',
  in_progress: 'Đang thực hiện',
  pending_acceptance: 'Chờ nghiệm thu',
  accepted: 'Đã nghiệm thu',
  closed: 'Đã đóng',
  cancelled: 'Đã hủy',
  pending: 'Chưa bắt đầu',
  completed: 'Hoàn thành',
  overdue: 'Quá hạn',
  on_hold: 'Tạm dừng',
}

const PRIORITY_LABELS = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
  urgent: 'Khẩn cấp',
}

const STATUS_COLORS = {
  planning: '#1890ff',
  in_progress: '#fa8c16',
  pending_acceptance: '#722ed1',
  accepted: '#52c41a',
  closed: '#8c8c8c',
  cancelled: '#ff4d4f',
  pending: '#8c8c8c',
  completed: '#52c41a',
  overdue: '#ff4d4f',
  on_hold: '#faad14',
}

const fmt = (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—')

const progressBar = (pct) => {
  const p = Math.min(100, Math.max(0, pct || 0))
  const color = p >= 70 ? '#52c41a' : p >= 40 ? '#fa8c16' : '#ff4d4f'
  return `
    <div style="display:flex;align-items:center;gap:6px;">
      <div style="flex:1;height:8px;background:#f0f0f0;border-radius:4px;overflow:hidden;">
        <div style="width:${p}%;height:100%;background:${color};border-radius:4px;"></div>
      </div>
      <span style="font-size:10px;white-space:nowrap;">${p}%</span>
    </div>`
}

export const exportProjectReport = async (projectId, projectName) => {
  const hide = message.loading('Đang tải dữ liệu báo cáo...', 0)
  try {
    const res = await api.get(`/projects/${projectId}/full-report/`)
    const data = getResponseObject(res)
    hide()

    const { project, kpi, phases, tasks_grouped, assignments, generated_at } = data

    const headerHtml = await generateHeaderHTML({
      companyName: COMPANY_NAME,
      hotline: HOTLINE,
      title: 'BÁO CÁO TIẾN ĐỘ DỰ ÁN',
      subtitle: `${project.code} — ${project.name}`,
      exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
    })

    // --- Phases + Items section ---
    const phasesHtml = phases.map((ph) => {
      const itemsRows = ph.items.map((it) => `
        <tr>
          <td style="padding-left:24px;color:#555;">${it.name}</td>
          <td style="text-align:center;">
            <span style="background:${STATUS_COLORS[it.status] || '#8c8c8c'};color:#fff;padding:1px 6px;border-radius:3px;font-size:9px;">
              ${STATUS_LABELS[it.status] || it.status}
            </span>
          </td>
          <td>${progressBar(it.progress_percent)}</td>
          <td>${fmt(it.start_date)}</td>
          <td>${fmt(it.planned_end_date)}</td>
        </tr>`).join('')

      return `
        <tr style="background:#f5f5f5;">
          <td><strong>${ph.name}</strong> ${ph.weight ? `<span style="color:#888;font-size:9px;">(trọng số ${ph.weight}%)</span>` : ''}</td>
          <td style="text-align:center;">
            <span style="background:${STATUS_COLORS[ph.status] || '#8c8c8c'};color:#fff;padding:1px 6px;border-radius:3px;font-size:9px;">
              ${STATUS_LABELS[ph.status] || ph.status}
            </span>
          </td>
          <td>${progressBar(ph.progress_percent)}</td>
          <td>${fmt(ph.start_date)}</td>
          <td>${fmt(ph.planned_end_date)}</td>
        </tr>
        ${itemsRows}`
    }).join('')

    // --- Tasks grouped ---
    const tasksHtml = (tasks_grouped || []).map((grp) => {
      if (!grp.tasks || grp.tasks.length === 0) return ''
      const rows = grp.tasks.map((t, i) => `
        <tr>
          <td style="text-align:center;">${i + 1}</td>
          <td>${t.name}</td>
          <td>${t.phase_name || '—'}</td>
          <td style="text-align:center;">
            <span style="background:${PRIORITY_LABELS[t.priority] ? (t.priority === 'urgent' ? '#ff4d4f' : t.priority === 'high' ? '#fa8c16' : '#1890ff') : '#8c8c8c'};color:#fff;padding:1px 5px;border-radius:3px;font-size:9px;">
              ${PRIORITY_LABELS[t.priority] || t.priority}
            </span>
          </td>
          <td>${fmt(t.due_date)}</td>
          <td>${fmt(t.completed_date)}</td>
          <td>${(t.assignees || []).join(', ') || '—'}</td>
        </tr>`).join('')

      const grpColor = STATUS_COLORS[grp.status] || '#8c8c8c'
      return `
        <tr style="background:#fafafa;">
          <td colspan="7" style="font-weight:bold;padding:8px 6px;border-left:3px solid ${grpColor};">
            ${grp.label} (${grp.tasks.length})
          </td>
        </tr>
        ${rows}`
    }).join('')

    // --- Assignments ---
    const assignmentsHtml = (assignments || []).map((a, i) => `
      <tr>
        <td style="text-align:center;">${i + 1}</td>
        <td>${a.user_name}</td>
        <td>${a.role_label || '—'}</td>
        <td style="text-align:center;">${a.task_count}</td>
        <td>${a.assigned_at ? dayjs(a.assigned_at).format('DD/MM/YYYY') : '—'}</td>
      </tr>`).join('')

    const printWindow = window.open('', '_blank')
    printWindow.document.write(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Báo cáo dự án — ${project.name}</title>
  <style>
    @page { margin: 15mm 15mm 20mm 15mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; margin: 0; padding: 0; font-size: 11px; color: #333; }
    ${getHeaderCSS(true)}
    .section { margin-bottom: 20px; }
    .section-title {
      font-size: 13px; font-weight: bold; color: #667eea;
      border-bottom: 2px solid #667eea; padding-bottom: 4px; margin-bottom: 10px;
    }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; }
    .info-item { display: flex; gap: 6px; }
    .info-label { font-weight: bold; min-width: 120px; color: #555; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
    .kpi-card { border: 1px solid #e8e8e8; border-radius: 6px; padding: 10px; text-align: center; }
    .kpi-value { font-size: 22px; font-weight: bold; color: #667eea; }
    .kpi-label { font-size: 10px; color: #888; margin-top: 2px; }
    .kpi-danger .kpi-value { color: #ff4d4f; }
    .kpi-success .kpi-value { color: #52c41a; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 4px; }
    th { background: #667eea; color: white; padding: 6px; font-size: 10px; text-align: left; }
    td { border: 1px solid #e8e8e8; padding: 5px 6px; font-size: 10px; vertical-align: middle; }
    tr:nth-child(even) td { background: #fafafa; }
    .sign-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; margin-top: 30px; }
    .sign-box { border: 1px solid #ddd; border-radius: 4px; padding: 12px; text-align: center; }
    .sign-title { font-weight: bold; margin-bottom: 60px; }
    .sign-name { border-top: 1px solid #999; padding-top: 4px; font-size: 10px; color: #888; }
    @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  </style>
</head>
<body>
  ${headerHtml}

  <!-- THÔNG TIN CHUNG -->
  <div class="section">
    <div class="section-title">I. THÔNG TIN CHUNG</div>
    <div class="info-grid">
      <div class="info-item"><span class="info-label">Mã dự án:</span><span>${project.code}</span></div>
      <div class="info-item"><span class="info-label">Trạng thái:</span>
        <span style="background:${STATUS_COLORS[project.status] || '#8c8c8c'};color:#fff;padding:1px 8px;border-radius:10px;font-size:10px;">
          ${STATUS_LABELS[project.status] || project.status}
        </span>
      </div>
      <div class="info-item"><span class="info-label">Công trình LQ:</span><span>${project.building_name || '—'}</span></div>
      <div class="info-item"><span class="info-label">Quản lý dự án:</span><span>${project.manager_name || '—'}</span></div>
      <div class="info-item"><span class="info-label">Ngày bắt đầu:</span><span>${fmt(project.start_date)}</span></div>
      <div class="info-item"><span class="info-label">Kết thúc dự kiến:</span><span>${fmt(project.planned_end_date)}</span></div>
      ${project.actual_end_date ? `<div class="info-item"><span class="info-label">Kết thúc thực tế:</span><span>${fmt(project.actual_end_date)}</span></div>` : ''}
      ${project.days_remaining !== null ? `<div class="info-item"><span class="info-label">Ngày còn lại:</span><span style="color:${project.days_remaining <= 7 ? '#ff4d4f' : '#333'};font-weight:bold;">${project.days_remaining} ngày</span></div>` : ''}
      ${project.work_scope ? `<div class="info-item" style="grid-column:1/-1;"><span class="info-label">Phạm vi công việc:</span><span>${project.work_scope}</span></div>` : ''}
      ${project.description ? `<div class="info-item" style="grid-column:1/-1;"><span class="info-label">Mô tả:</span><span>${project.description}</span></div>` : ''}
    </div>
  </div>

  <!-- KPI -->
  <div class="section">
    <div class="section-title">II. CHỈ SỐ TIẾN ĐỘ</div>
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-value">${project.overall_progress}%</div>
        <div class="kpi-label">Tiến độ tổng thể</div>
      </div>
      <div class="kpi-card ${kpi.tasks_overdue > 0 ? 'kpi-danger' : ''}">
        <div class="kpi-value">${kpi.tasks_overdue}</div>
        <div class="kpi-label">Task trễ hạn</div>
      </div>
      <div class="kpi-card kpi-success">
        <div class="kpi-value">${kpi.tasks_completed}/${kpi.tasks_total}</div>
        <div class="kpi-label">Task hoàn thành</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${kpi.completion_rate}%</div>
        <div class="kpi-label">Tỷ lệ hoàn thành</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${kpi.phases_completed}/${kpi.phases_total}</div>
        <div class="kpi-label">Giai đoạn hoàn thành</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${kpi.tasks_in_progress}</div>
        <div class="kpi-label">Task đang thực hiện</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${assignments.length}</div>
        <div class="kpi-label">Nhân sự tham gia</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">${project.days_remaining !== null ? project.days_remaining : '—'}</div>
        <div class="kpi-label">Ngày còn lại</div>
      </div>
    </div>
  </div>

  <!-- GIAI ĐOẠN & HẠNG MỤC -->
  ${phases && phases.length > 0 ? `
  <div class="section">
    <div class="section-title">III. GIAI ĐOẠN & HẠNG MỤC</div>
    <table>
      <thead>
        <tr>
          <th style="width:35%;">Giai đoạn / Hạng mục</th>
          <th style="width:15%;text-align:center;">Trạng thái</th>
          <th style="width:20%;">Tiến độ</th>
          <th style="width:15%;">Ngày BĐ</th>
          <th style="width:15%;">Ngày KT DK</th>
        </tr>
      </thead>
      <tbody>
        ${phasesHtml}
      </tbody>
    </table>
  </div>` : ''}

  <!-- DANH SÁCH CÔNG VIỆC -->
  ${tasks_grouped && tasks_grouped.length > 0 ? `
  <div class="section">
    <div class="section-title">IV. DANH SÁCH CÔNG VIỆC</div>
    <table>
      <thead>
        <tr>
          <th style="width:5%;text-align:center;">STT</th>
          <th style="width:28%;">Tên công việc</th>
          <th style="width:18%;">Giai đoạn</th>
          <th style="width:10%;text-align:center;">Ưu tiên</th>
          <th style="width:12%;">Hạn HT</th>
          <th style="width:12%;">Ngày HT</th>
          <th style="width:15%;">Người thực hiện</th>
        </tr>
      </thead>
      <tbody>
        ${tasksHtml}
      </tbody>
    </table>
  </div>` : ''}

  <!-- NHÂN SỰ -->
  ${assignments && assignments.length > 0 ? `
  <div class="section">
    <div class="section-title">V. NHÂN SỰ DỰ ÁN</div>
    <table>
      <thead>
        <tr>
          <th style="width:5%;text-align:center;">STT</th>
          <th style="width:35%;">Họ và tên</th>
          <th style="width:25%;">Vai trò</th>
          <th style="width:15%;text-align:center;">Số công việc</th>
          <th style="width:20%;">Ngày tham gia</th>
        </tr>
      </thead>
      <tbody>
        ${assignmentsHtml}
      </tbody>
    </table>
  </div>` : ''}

  <!-- CHỮ KÝ -->
  <div class="section">
    <div class="section-title">VI. XÁC NHẬN & CHỮ KÝ</div>
    <div class="sign-grid">
      <div class="sign-box">
        <div class="sign-title">Người lập báo cáo</div>
        <div class="sign-name">${project.manager_name || '...........................'}</div>
      </div>
      <div class="sign-box">
        <div class="sign-title">Đại diện chủ đầu tư</div>
        <div class="sign-name">...</div>
      </div>
      <div class="sign-box">
        <div class="sign-title">Đại diện nhà thầu</div>
        <div class="sign-name">...</div>
      </div>
    </div>
    <p style="text-align:right;font-size:10px;color:#888;margin-top:16px;">
      Ngày xuất báo cáo: ${dayjs().format('DD/MM/YYYY HH:mm')} &nbsp;|&nbsp; Người xuất: ${project.manager_name || ''}
    </p>
  </div>

</body>
</html>`)

    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 300)
    message.success('Đang mở cửa sổ in báo cáo...')
  } catch (err) {
    hide()
    message.error('Lỗi khi tải dữ liệu báo cáo')
    console.error('[ProjectReportExport]', err)
  }
}
