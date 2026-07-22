/**
 * Compatibility layer — export logic lives in warrantyReport*.js
 */
import { resolveWarrantyFilterLabels } from './warrantyReportData'
import { openWarrantyReportPrint } from './warrantyReportHtml'
import { exportWarrantyExcel } from './warrantyReportExcel'

export async function printWarrantyProjects(projects, options = {}) {
  const filterLabels =
    options.filterLabels ||
    resolveWarrantyFilterLabels({
      filters: options.filters,
      kpiFilter: options.kpiFilter,
    })
  const result = await openWarrantyReportPrint({
    items: projects,
    filterLabels,
    mode: 'print',
  })
  if (!result.ok) {
    if (result.reason === 'popup_blocked') throw new Error('POPUP_BLOCKED')
    throw new Error('EMPTY')
  }
  return result
}

export async function exportWarrantyProjectsPdf(projects, options = {}) {
  const filterLabels =
    options.filterLabels ||
    resolveWarrantyFilterLabels({
      filters: options.filters,
      kpiFilter: options.kpiFilter,
    })
  const result = await openWarrantyReportPrint({
    items: projects,
    filterLabels,
    mode: 'pdf',
  })
  if (!result.ok) {
    if (result.reason === 'popup_blocked') throw new Error('POPUP_BLOCKED')
    throw new Error('EMPTY')
  }
  return result
}

/** Xuất Excel thật (.xlsx). Giữ tên hàm cũ để tương thích. */
export async function exportWarrantyProjectsCsv(projects, options = {}) {
  const filterLabels =
    options.filterLabels ||
    resolveWarrantyFilterLabels({
      filters: options.filters,
      kpiFilter: options.kpiFilter,
    })
  const result = await exportWarrantyExcel({
    items: projects,
    filterLabels,
  })
  if (!result.ok) throw new Error('EMPTY')
  return result
}

export { exportWarrantyExcel, openWarrantyReportPrint, resolveWarrantyFilterLabels }
