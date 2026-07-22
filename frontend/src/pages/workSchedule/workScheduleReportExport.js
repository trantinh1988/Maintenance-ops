import { message } from 'antd'
import {
  openStyledListReportPrint,
  exportStyledListExcel,
  buildSummaryTablesHtml,
} from '../../utils/listReportKit'
import {
  buildScheduleReportPayload,
  resolveScheduleFilterLabels,
} from './workScheduleReportData'

export { resolveScheduleFilterLabels, buildScheduleReportPayload }

async function runSchedulePrint(items, { filterLabels = {}, mode = 'print' } = {}) {
  const payload = buildScheduleReportPayload({ items, filterLabels })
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
    message.success(`Đang in ${result.count} dòng lịch công tác`)
  }
  return result
}

export async function printWorkScheduleReport(items, options = {}) {
  return runSchedulePrint(items, { ...options, mode: options.mode || 'print' })
}

export async function exportWorkSchedulePdf(items, options = {}) {
  return runSchedulePrint(items, { ...options, mode: 'pdf' })
}

export async function exportWorkScheduleExcel(items, { filterLabels = {}, filenameSuffix = '' } = {}) {
  const payload = buildScheduleReportPayload({ items, filterLabels })
  if (!payload.rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  try {
    const result = await exportStyledListExcel({
      title: payload.title,
      filenamePrefix: `${payload.filenamePrefix}${filenameSuffix || ''}`,
      metaItems: payload.metaItems,
      columns: payload.excelColumns,
      rows: payload.rows,
      summarySheets: payload.summarySheets,
      boldKeys: ['user_names', 'building_name'],
      getCellFill: (row, col) => {
        if (col.key === 'is_overtime' && row.isOvertime) return 'FFFFF7E6'
        if (col.key === 'status' && (row.statusKey === 'completed' || row.statusKey === 'done')) {
          return 'FFF6FFED'
        }
        return null
      },
      sumLabel: `Tổng cộng (${payload.rows.length} dòng)`,
    })
    message.success(`Đã xuất Excel ${result.count} dòng lịch công tác`)
    return result
  } catch (error) {
    message.error('Lỗi khi xuất file Excel')
    console.error(error)
    return { ok: false }
  }
}
