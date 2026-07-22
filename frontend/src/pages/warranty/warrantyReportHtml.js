import { generateHeaderHTML } from '../../utils/reportLogo'
import {
  COMPANY_NAME,
  COMPANY_HOTLINE,
  escapeHtml,
  buildListReportHtml,
  openPrintHtml,
} from '../assignments/exportReportUtils'
import { buildWarrantyReportPayload } from './warrantyReportData'

const LOGO_LAYOUT_CSS = `
  .header-top { display: flex; align-items: center; margin-bottom: 8px; }
  .header .logo-container { flex-shrink: 0; margin-right: 16px; }
  .header .logo { max-width: 75px; max-height: 40px; object-fit: contain; display: block; }
  .header .header-info { flex: 1; text-align: left; }
  .header .header-content { text-align: center; }
`

const cellClass = (col) => (col.key === 'stt' || col.align === 'center' ? 'num' : '')

const buildTableRowsHtml = (rows, columns) =>
  rows
    .map((row) => {
      const cells = columns
        .map((col) => {
          const raw = row[col.key]
          const value = raw == null || raw === '' ? '—' : raw
          return `<td class="${cellClass(col)}">${escapeHtml(value)}</td>`
        })
        .join('')
      return `<tr>${cells}</tr>`
    })
    .join('')

const buildSummaryExtraHtml = (summary) => {
  const statusRows = (summary.byStatus || [])
    .map(
      (s) =>
        `<tr><td>${escapeHtml(s.name)}</td><td class="num">${s.count}</td></tr>`,
    )
    .join('')

  const warrantyRows = (summary.byWarranty || [])
    .map(
      (s) =>
        `<tr><td>${escapeHtml(s.name)}</td><td class="num">${s.count}</td></tr>`,
    )
    .join('')

  return `
    <div class="section-title">Tổng hợp theo trạng thái</div>
    <table class="data-table" style="table-layout:auto;width:auto;min-width:280px">
      <thead><tr><th>Trạng thái</th><th>Số dòng</th></tr></thead>
      <tbody>${statusRows || '<tr><td colspan="2" class="num">Không có dữ liệu</td></tr>'}</tbody>
    </table>
    <div class="section-title">Tổng hợp theo thời gian bảo hành</div>
    <table class="data-table" style="table-layout:auto;width:auto;min-width:280px">
      <thead><tr><th>Thời gian BH</th><th>Số dòng</th></tr></thead>
      <tbody>${warrantyRows || '<tr><td colspan="2" class="num">Không có dữ liệu</td></tr>'}</tbody>
    </table>
  `
}

/**
 * @param {'print'|'pdf'} mode
 */
export const openWarrantyReportPrint = async ({
  items,
  filterLabels = {},
  mode = 'print',
} = {}) => {
  const payload = buildWarrantyReportPayload({ items, filterLabels })
  if (!payload.rows.length) {
    return { ok: false, reason: 'empty' }
  }

  const headerHtml = await generateHeaderHTML({
    companyName: COMPANY_NAME,
    hotline: COMPANY_HOTLINE,
    title: payload.title,
    exportDate: payload.generatedAt.format('DD/MM/YYYY HH:mm'),
  })

  const html = buildListReportHtml({
    title: payload.title,
    headerHtml,
    metaItems: payload.metaItems,
    kpis: payload.kpis,
    tableHeaders: payload.printColumns.map((c) => c.label),
    tableRowsHtml: buildTableRowsHtml(payload.rows, payload.printColumns),
    extraHtml: buildSummaryExtraHtml(payload.summary),
    footnote:
      mode === 'pdf'
        ? 'Gợi ý: trong hộp thoại in, chọn máy in “Microsoft Print to PDF” / “Save as PDF” để lưu file PDF.'
        : 'Tài liệu in từ hệ thống Maintenance Ops — Công trình bảo hành.',
    landscape: true,
  }).replace('<style>', `<style>${LOGO_LAYOUT_CSS}`)

  const printWindow = openPrintHtml(html)
  if (!printWindow) {
    return { ok: false, reason: 'popup_blocked' }
  }

  return {
    ok: true,
    mode,
    count: payload.rows.length,
  }
}
