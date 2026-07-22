import { generateHeaderHTML } from '../../../utils/reportLogo'
import {
  COMPANY_NAME,
  COMPANY_HOTLINE,
  escapeHtml,
  buildListReportHtml,
  openPrintHtml,
} from '../../assignments/exportReportUtils'
import { buildMaintenanceReportPayload } from './maintenanceReportData'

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

const buildSummaryExtraHtml = (summary, kind) => {
  const statusRows = (summary.byStatus || [])
    .map(
      (s) =>
        `<tr><td>${escapeHtml(s.name)}</td><td class="num">${s.count}</td></tr>`,
    )
    .join('')

  const systemRows = (summary.bySystem || [])
    .slice(0, 15)
    .map(
      (s) =>
        `<tr><td>${escapeHtml(s.name)}</td><td class="num">${s.count}</td></tr>`,
    )
    .join('')

  const more =
    (summary.bySystem || []).length > 15
      ? `<div class="footnote">… và ${(summary.bySystem || []).length - 15} hệ thống khác (xem Excel để đủ).</div>`
      : ''

  const statusTitle =
    kind === 'plan' || kind === 'buildings' ? 'Tổng hợp theo trạng thái' : 'Tổng hợp theo nhóm'

  return `
    <div class="section-title">${statusTitle}</div>
    <table class="data-table" style="table-layout:auto;width:auto;min-width:280px">
      <thead><tr><th>Nhóm</th><th>Số dòng</th></tr></thead>
      <tbody>${statusRows || '<tr><td colspan="2" class="num">Không có dữ liệu</td></tr>'}</tbody>
    </table>
    <div class="section-title">Tổng hợp theo hệ thống</div>
    <table class="data-table" style="table-layout:auto;width:auto;min-width:320px">
      <thead><tr><th>Hệ thống</th><th>Số dòng</th></tr></thead>
      <tbody>${systemRows || '<tr><td colspan="2" class="num">Không có dữ liệu</td></tr>'}</tbody>
    </table>
    ${more}
  `
}

/**
 * @param {'print'|'pdf'} mode
 */
export const openMaintenanceReportPrint = async ({
  kind,
  items,
  filterLabels = {},
  activeContractKeys,
  isAllDotsBatchView = false,
  resolveCategoryName,
  resolveZoneName,
  mode = 'print',
} = {}) => {
  const payload = buildMaintenanceReportPayload({
    kind,
    items,
    filterLabels,
    activeContractKeys,
    isAllDotsBatchView,
    resolveCategoryName,
    resolveZoneName,
  })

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
    tableHeaders: payload.columns.map((c) => c.label),
    tableRowsHtml: buildTableRowsHtml(payload.rows, payload.columns),
    extraHtml: buildSummaryExtraHtml(payload.summary, kind),
    footnote:
      mode === 'pdf'
        ? 'Gợi ý: trong hộp thoại in, chọn máy in “Microsoft Print to PDF” / “Save as PDF” để lưu file PDF.'
        : 'Tài liệu in từ hệ thống Maintenance Ops — Kế hoạch bảo trì.',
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
    uniqueBuildings: payload.summary.uniqueBuildings,
  }
}
