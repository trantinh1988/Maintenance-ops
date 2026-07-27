import { message } from 'antd'
import dayjs from 'dayjs'
import {
  openStyledListReportPrint,
  exportStyledListExcel,
  buildSummaryTablesHtml,
} from '../../utils/listReportKit'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../../utils/reportLogo'
import {
  labelIncidentPriority,
  labelIncidentStatus,
} from '../../constants/incidentRepairLabels'
import { REPAIR_PRINT_BASE_CSS, escapeHtml } from '../repairs/printStyles'
import { formatDateTime, resolveIncidentHandlerName } from './utils'
import {
  buildIncidentReportPayload,
  resolveIncidentFilterLabels,
} from './incidentReportData'

export { resolveIncidentFilterLabels }

async function runIncidentPrint(incidents = [], { filterLabels = {}, mode = 'print' } = {}) {
  const payload = buildIncidentReportPayload({ items: incidents, filterLabels })
  if (!payload.rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  const result = await openStyledListReportPrint({
    title: payload.title,
    metaItems: payload.metaItems,
    kpis: payload.kpis,
    columns: payload.printColumns,
    rows: payload.rows,
    extraHtml: buildSummaryTablesHtml(payload.summarySections),
    mode,
  })
  if (!result.ok) {
    if (result.reason === 'popup_blocked') {
      message.error('Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép pop-up.')
    } else {
      message.warning('Không có dữ liệu để xuất')
    }
    return result
  }
  if (mode === 'pdf') {
    message.success('Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF')
  } else {
    message.success(`Đang in ${result.count} sự cố`)
  }
  return result
}

/** @deprecated name kept for compatibility — opens print dialog */
export async function printIncidentsList(incidents = [], options = {}) {
  return runIncidentPrint(incidents, { ...options, mode: options.mode || 'print' })
}

export async function exportIncidentsListPdf(incidents = [], options = {}) {
  return runIncidentPrint(incidents, { ...options, mode: 'pdf' })
}

export async function exportIncidentsListExcel(incidents = [], { filterLabels = {} } = {}) {
  const payload = buildIncidentReportPayload({ items: incidents, filterLabels })
  if (!payload.rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  try {
    const result = await exportStyledListExcel({
      title: payload.title,
      filenamePrefix: payload.filenamePrefix,
      metaItems: payload.metaItems,
      columns: payload.excelColumns,
      rows: payload.rows,
      summarySheets: payload.summarySheets,
      boldKeys: ['title'],
      getCellFill: (row, col) => {
        if (col.key !== 'statusLabel') return null
        if (row.status === 'open') return 'FFFFF1F0'
        if (row.status === 'in_progress') return 'FFE6F4FF'
        if (row.status === 'pending' || row.status === 'transferred') return 'FFFFF7E6'
        if (row.status === 'resolved' || row.status === 'closed') return 'FFF6FFED'
        return null
      },
      sumLabel: `Tổng cộng (${payload.rows.length} sự cố)`,
    })
    message.success(`Đã xuất Excel ${result.count} sự cố`)
    return result
  } catch (error) {
    message.error('Lỗi khi xuất file Excel')
    console.error(error)
    return { ok: false }
  }
}

/** In phiếu sự cố đơn lẻ — dùng chung cho In / Xuất PDF (chọn "Lưu dưới dạng PDF" trong hộp thoại in). */
export async function printIncidentDetail(incident) {
  if (!incident) return
  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    message.error('Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép pop-up.')
    return
  }

  const logoHtml = await loadLogoHTML()
  const headerHtml = await generateHeaderHTML({
    companyName: 'Công Ty TNHH TV TM DV Gia Bảo',
    hotline: '028 6264 8569',
    title: 'PHIẾU SỰ CỐ',
    subtitle: incident.title || `Mã #${incident.id}`,
    exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
  })

  const handlerName = incident.leader_name || resolveIncidentHandlerName(incident) || '-'
  const assigneeNames = Array.isArray(incident.assignee_names) ? incident.assignee_names : []
  const isCompleted = ['resolved', 'closed'].includes(incident.status)

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Phiếu sự cố ${escapeHtml(incident.title || `#${incident.id}`)}</title>
        <meta charset="UTF-8">
        <style>
          ${getHeaderCSS(!!logoHtml)}
          ${REPAIR_PRINT_BASE_CSS}
        </style>
      </head>
      <body>
        <div class="sheet">
          ${headerHtml}
          <div class="meta-bar">
            <div class="meta-chip"><strong>Mã Sự Cố:</strong> ${escapeHtml(incident.title || `#${incident.id}`)}</div>
            <div class="meta-chip"><strong>Trạng thái:</strong>
              <span class="status-pill">${escapeHtml(labelIncidentStatus(incident.status))}</span>
            </div>
            <div class="meta-chip"><strong>Mức độ:</strong> ${escapeHtml(labelIncidentPriority(incident.priority))}</div>
            <div class="meta-chip"><strong>Báo lúc:</strong> ${escapeHtml(formatDateTime(incident.reported_at))}</div>
          </div>

          <div class="section">
            <div class="section-head">Thông tin sự cố</div>
            <div class="section-body">
              <div class="grid-2">
                <div>
                  <span class="field-label">Công trình</span>
                  <div class="field-value">${escapeHtml(incident.building_name || '-')}</div>
                </div>
                <div>
                  <span class="field-label">Hệ thống</span>
                  <div class="field-value">${escapeHtml(incident.system_type_name || '-')}</div>
                </div>
                <div>
                  <span class="field-label">Địa chỉ</span>
                  <div class="field-value">${escapeHtml(incident.address || '-')}</div>
                </div>
                <div>
                  <span class="field-label">Người liên hệ</span>
                  <div class="field-value">${escapeHtml(incident.contact_person || '-')}</div>
                </div>
                <div>
                  <span class="field-label">Số điện thoại</span>
                  <div class="field-value">${escapeHtml(incident.contact_phone || '-')}</div>
                </div>
              </div>
              <div style="margin-top:10px">
                <span class="field-label">Mô tả lỗi</span>
                <div class="field-value muted">${escapeHtml(incident.error_description || '-')}</div>
              </div>
            </div>
          </div>

          <div class="section">
            <div class="section-head">Phân công thực hiện</div>
            <div class="section-body">
              <table class="kv-table">
                <tr>
                  <th>Người phụ trách</th>
                  <td>${escapeHtml(handlerName)}</td>
                </tr>
                <tr>
                  <th>Nhân viên</th>
                  <td>${escapeHtml(assigneeNames.join(', ') || '-')}</td>
                </tr>
                <tr>
                  <th>Thời gian thực hiện</th>
                  <td>${escapeHtml(formatDateTime(incident.execution_start))}${incident.execution_end ? ` — ${escapeHtml(formatDateTime(incident.execution_end))}` : ''}</td>
                </tr>
              </table>
            </div>
          </div>

          ${isCompleted ? `
          <div class="section">
            <div class="section-head">Kết quả xử lý</div>
            <div class="section-body">
              ${incident.root_cause ? `
              <div style="margin-bottom:10px">
                <span class="field-label">Nguyên nhân</span>
                <div class="field-value muted">${escapeHtml(incident.root_cause)}</div>
              </div>` : ''}
              <span class="field-label">Giải pháp</span>
              <div class="field-value muted">${escapeHtml(incident.solution || '-')}</div>
            </div>
          </div>` : ''}

          <div class="sign-row">
            <div class="sign-box">
              <div class="role">Người báo sự cố</div>
              <div class="line">Ký, họ tên</div>
            </div>
            <div class="sign-box">
              <div class="role">Người phụ trách</div>
              <div class="line">Ký, họ tên</div>
            </div>
            <div class="sign-box">
              <div class="role">Khách hàng xác nhận</div>
              <div class="line">Ký, họ tên</div>
            </div>
          </div>
          <div class="footnote">Phiếu in từ hệ thống — không thay thế biên bản bàn giao pháp lý khi có yêu cầu riêng.</div>
        </div>
      </body>
    </html>`)
  printWindow.document.close()
  printWindow.print()
  message.success('Đang mở cửa sổ in')
}

/** Xuất Excel (CSV) nhanh cho 1 phiếu sự cố. */
export async function exportIncidentDetailExcel(incident) {
  if (!incident) return
  const handlerName = incident.leader_name || resolveIncidentHandlerName(incident) || ''
  const assigneeNames = Array.isArray(incident.assignee_names) ? incident.assignee_names : []
  const headers = [
    'Mã Sự Cố', 'Công trình', 'Địa chỉ', 'Hệ thống', 'Mô tả lỗi',
    'Người liên hệ', 'Số điện thoại', 'Người phụ trách', 'Nhân viên',
    'Thời gian bắt đầu', 'Thời gian kết thúc', 'Trạng thái', 'Mức độ',
    'Nguyên nhân', 'Giải pháp',
  ]
  const row = [
    incident.title || `#${incident.id}`,
    incident.building_name || '',
    incident.address || '',
    incident.system_type_name || '',
    incident.error_description || '',
    incident.contact_person || '',
    incident.contact_phone || '',
    handlerName,
    assigneeNames.join(', '),
    incident.execution_start ? dayjs(incident.execution_start).format('DD/MM/YYYY HH:mm') : '',
    incident.execution_end ? dayjs(incident.execution_end).format('DD/MM/YYYY HH:mm') : '',
    labelIncidentStatus(incident.status),
    labelIncidentPriority(incident.priority),
    incident.root_cause || '',
    incident.solution || '',
  ]
  const csvContent = [
    '"CHI TIẾT SỰ CỐ"',
    headers.join(','),
    row.map((cell) => `"${String(cell).replace(/"/g, '""').replace(/\n/g, ' ')}"`).join(','),
  ].join('\n')
  const blob = new Blob([`\ufeff${csvContent}`], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.setAttribute('href', url)
  link.setAttribute(
    'download',
    `Chi_tiet_su_co_${incident.id}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`,
  )
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  message.success('Xuất file Excel thành công!')
}
