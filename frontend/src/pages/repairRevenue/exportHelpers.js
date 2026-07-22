import { message } from 'antd'
import {
  openStyledListReportPrint,
  exportStyledListExcel,
  buildSummaryTablesHtml,
} from '../../utils/listReportKit'
import {
  buildRevenueReportPayload,
  resolveRevenueFilterLabels,
} from './revenueReportData'

export { resolveRevenueFilterLabels }

async function runRevenuePrint(rows, { totalCost = 0, filterLabels = {}, mode = 'print' } = {}) {
  const payload = buildRevenueReportPayload({ items: rows, filterLabels, totalCost })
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
    footnote:
      mode === 'pdf'
        ? 'Gợi ý: chọn “Lưu dưới dạng PDF”. Chỉ gồm phiếu có chi phí thực tế và ngày trả.'
        : 'Chỉ gồm phiếu có chi phí thực tế và ngày trả — nguồn từ module Sửa chữa.',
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
    message.success(`Đang in ${result.count} phiếu doanh thu`)
  }
  return result
}

export async function printRevenueReport(rows, options = {}) {
  const filterLabels =
    options.filterLabels ||
    resolveRevenueFilterLabels({
      filters: options.filters,
      operatingYear: options.year,
      totalCost: options.totalCost,
    })
  return runRevenuePrint(rows, {
    totalCost: options.totalCost,
    filterLabels,
    mode: options.mode || 'print',
  })
}

export async function exportRevenuePdf(rows, options = {}) {
  return printRevenueReport(rows, { ...options, mode: 'pdf' })
}

export async function exportRevenueExcel(rows, totalCost = 0, options = {}) {
  const filterLabels =
    options.filterLabels ||
    resolveRevenueFilterLabels({
      filters: options.filters,
      operatingYear: options.year,
      totalCost,
    })
  const payload = buildRevenueReportPayload({ items: rows, filterLabels, totalCost })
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
      sumLabel: `Tổng cộng (${payload.rows.length} phiếu · ${filterLabels.totalCost || ''})`,
    })
    message.success(`Đã xuất Excel ${result.count} phiếu doanh thu`)
    return result
  } catch (error) {
    message.error('Lỗi khi xuất file Excel')
    console.error(error)
    return { ok: false }
  }
}
