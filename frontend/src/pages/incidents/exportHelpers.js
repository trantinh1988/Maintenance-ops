import { message } from 'antd'
import {
  openStyledListReportPrint,
  exportStyledListExcel,
  buildSummaryTablesHtml,
} from '../../utils/listReportKit'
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
