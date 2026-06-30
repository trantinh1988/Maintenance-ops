import { message } from 'antd'
import { loadLogoHTML } from '../../utils/reportLogo'
import { loadProjectReportData } from './report/projectReportData'
import { buildReportHtml, openReportPrintWindow } from './report/projectReportHtml'
import { downloadProjectReportExcel } from './report/projectReportExcel'

/**
 * @deprecated Use ProjectReportExportModal — kept for quick export callers.
 */
export const exportProjectReportPdf = async (
  projectId,
  { pageBreak = 'month', asOf, dateFrom, dateTo } = {},
) => {
  const hide = message.loading('Đang tải dữ liệu báo cáo (wbs-tree)...', 0)
  try {
    const data = await loadProjectReportData(projectId, { asOf })
    hide()
    const logoHtml = await loadLogoHTML()
    const html = buildReportHtml(data, { pageBreak, logoHtml, dateFrom, dateTo })
    openReportPrintWindow(html)
    message.success('Đang mở báo cáo Gantt...')
  } catch (err) {
    hide()
    message.error('Lỗi khi tải dữ liệu báo cáo')
    console.error('[ProjectReportExport]', err)
  }
}

export const exportProjectReportExcel = async (
  projectId,
  { pageBreak = 'month', asOf, dateFrom, dateTo } = {},
) => {
  const hide = message.loading('Đang tạo Excel...', 0)
  try {
    const data = await loadProjectReportData(projectId, { asOf })
    hide()
    await downloadProjectReportExcel(data, data.project?.name, { pageBreak, dateFrom, dateTo })
    message.success('Đã tải file Excel')
  } catch (err) {
    hide()
    message.error('Lỗi khi xuất Excel')
    console.error('[ProjectReportExport]', err)
  }
}

/** Backward-compatible default: PDF multi-page by month */
export const exportProjectReport = (projectId) =>
  exportProjectReportPdf(projectId, { pageBreak: 'month' })

export { default as ProjectReportExportModal } from './report/ProjectReportExportModal'
