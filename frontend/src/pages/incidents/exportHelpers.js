import { message } from 'antd'
import dayjs from 'dayjs'
import {
  openStyledListReportPrint,
  exportStyledListExcel,
  exportStyledDetailExcel,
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
import { COMPANY_NAME, COMPANY_HOTLINE } from '../../utils/companyInfo'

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
    companyName: COMPANY_NAME,
    hotline: COMPANY_HOTLINE,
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

/** Xuất Excel phiếu sự cố — bố cục section giống In/PDF. */
export async function exportIncidentDetailExcel(incident) {
  if (!incident) return
  const handlerName = incident.leader_name || resolveIncidentHandlerName(incident) || '—'
  const assigneeNames = Array.isArray(incident.assignee_names)
    ? incident.assignee_names.filter(Boolean)
    : []
  const isCompleted = ['resolved', 'closed'].includes(incident.status)
  const executionRange = incident.execution_start
    ? `${formatDateTime(incident.execution_start)}${
      incident.execution_end ? ` — ${formatDateTime(incident.execution_end)}` : ''
    }`
    : '—'

  const sections = [
    {
      title: 'Thông tin chung',
      fields: [
        ['Mã Sự Cố', incident.title || `#${incident.id}`],
        ['Trạng thái', labelIncidentStatus(incident.status) || '—'],
        ['Mức độ', labelIncidentPriority(incident.priority) || '—'],
        ['Báo lúc', formatDateTime(incident.reported_at)],
      ],
    },
    {
      title: 'Thông tin sự cố',
      fields: [
        ['Công trình', incident.building_name || '—'],
        ['Hệ thống', incident.system_type_name || '—'],
        ['Địa chỉ', incident.address || '—'],
        ['Người liên hệ', incident.contact_person || '—'],
        ['Số điện thoại', incident.contact_phone || '—'],
        ['Mô tả lỗi', incident.error_description || '—'],
      ],
    },
    {
      title: 'Phân công thực hiện',
      fields: [
        ['Người phụ trách', handlerName],
        ['Nhân viên', assigneeNames.join(', ') || '—'],
        ['Thời gian thực hiện', executionRange],
      ],
    },
  ]

  if (isCompleted) {
    sections.push({
      title: 'Kết quả xử lý',
      fields: [
        ...(incident.root_cause
          ? [['Nguyên nhân', incident.root_cause]]
          : []),
        ['Giải pháp', incident.solution || '—'],
      ],
    })
  }

  sections.push({
    title: 'Chữ ký xác nhận',
    fields: [
      ['Người báo sự cố', ''],
      ['Người phụ trách', ''],
      ['Khách hàng xác nhận', ''],
    ],
  })

  try {
    const codeSafe = String(incident.title || incident.id || 'su_co')
      .replace(/[^\w\-]+/g, '_')
      .slice(0, 40)
    await exportStyledDetailExcel({
      title: `PHIẾU SỰ CỐ — ${incident.title || `#${incident.id}`}`,
      filenamePrefix: `Phieu_Su_Co_${codeSafe}`,
      sections,
      footnote:
        'Phiếu xuất từ hệ thống — không thay thế biên bản bàn giao pháp lý khi có yêu cầu riêng.',
    })
    message.success('Đã xuất Excel phiếu sự cố')
  } catch (error) {
    console.error(error)
    message.error('Lỗi khi xuất file Excel')
  }
}
