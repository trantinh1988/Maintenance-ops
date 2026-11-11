import { generateHeaderHTML } from '../../utils/reportLogo'
import {
  COMPANY_NAME,
  COMPANY_HOTLINE,
  escapeHtml,
  buildListReportHtml,
  openPrintHtml,
} from '../assignments/exportReportUtils'
import {
  EQUIPMENT_EXPORT_COLUMNS,
  buildEquipmentReportPayload,
} from './equipmentReportData'

const PRINT_COLUMNS = EQUIPMENT_EXPORT_COLUMNS.filter((c) => c.print)

const LOGO_LAYOUT_CSS = `
  .header-top { display: flex; align-items: center; margin-bottom: 8px; }
  .header .logo-container { flex-shrink: 0; margin-right: 16px; }
  .header .logo { max-width: 75px; max-height: 40px; object-fit: contain; display: block; }
  .header .header-info { flex: 1; text-align: left; }
  .header .header-content { text-align: center; }
`

const cellClass = (col) => {
  if (col.key === 'stt' || col.align === 'center') return 'num'
  return ''
}

const buildTableRowsHtml = (rows) => {
  const body = rows
    .map((row) => {
      const cells = PRINT_COLUMNS.map((col) => {
        const raw = row[col.key]
        const value = raw == null || raw === '' ? '—' : raw
        return `<td class="${cellClass(col)}">${escapeHtml(value)}</td>`
      }).join('')
      return `<tr>${cells}</tr>`
    })
    .join('')

  const totalQty = rows.reduce((sum, r) => sum + (r.quantity || 0), 0)
  const qtyIndex = PRINT_COLUMNS.findIndex((c) => c.key === 'quantity')
  const beforeQty = Math.max(qtyIndex, 0)
  const afterQty = PRINT_COLUMNS.length - beforeQty - 1

  const sumRow = `<tr style="font-weight:700">
    <td class="num" colspan="${beforeQty}">Tổng cộng (${rows.length} dòng)</td>
    <td class="num">${totalQty}</td>
    ${afterQty > 0 ? `<td colspan="${afterQty}"></td>` : ''}
  </tr>`

  return `${body}${sumRow}`
}

const buildSummaryExtraHtml = (summary) => {
  const statusRows = (summary.byStatus || [])
    .map(
      (s) =>
        `<tr><td>${escapeHtml(s.label)}</td><td class="num">${s.count}</td><td class="num">${s.quantity}</td></tr>`,
    )
    .join('')

  const systemRows = (summary.bySystem || [])
    .slice(0, 20)
    .map(
      (s) =>
        `<tr><td>${escapeHtml(s.name)}</td><td class="num">${s.count}</td><td class="num">${s.quantity}</td></tr>`,
    )
    .join('')

  const moreSystems =
    (summary.bySystem || []).length > 20
      ? `<div class="footnote">… và ${(summary.bySystem || []).length - 20} hệ thống khác (xem file Excel để đủ).</div>`
      : ''

  return `
    <div class="section-title">Tổng hợp theo tình trạng</div>
    <table class="data-table" style="table-layout:auto;width:auto;min-width:360px">
      <thead><tr><th>Tình trạng</th><th>Số dòng</th><th>Số lượng</th></tr></thead>
      <tbody>${statusRows || '<tr><td colspan="3" class="num">Không có dữ liệu</td></tr>'}</tbody>
    </table>
    <div class="section-title">Tổng hợp theo hệ thống</div>
    <table class="data-table" style="table-layout:auto;width:auto;min-width:420px">
      <thead><tr><th>Hệ thống</th><th>Số dòng</th><th>Số lượng</th></tr></thead>
      <tbody>${systemRows || '<tr><td colspan="3" class="num">Không có dữ liệu</td></tr>'}</tbody>
    </table>
    ${moreSystems}
  `
}

/** Bảng công trình × hệ thống (tab "Theo công trình") đặt trước phần chi tiết. */
const buildCoverageHtml = (coverage) => {
  if (!coverage?.body?.length) return ''
  const head = ['STT', 'Công trình', 'Khu vực', ...coverage.systems.map((s) => s.name), 'Tổng']
    .map((h) => `<th>${escapeHtml(h)}</th>`)
    .join('')
  const body = coverage.body
    .map((r, i) => {
      const cells = r.cells
        .map((c) =>
          c.kind === 'missing'
            ? '<td class="num" style="color:#cf1322;font-weight:600">Thiếu</td>'
            : `<td class="num">${escapeHtml(c.value === '' ? '' : c.value)}</td>`,
        )
        .join('')
      return `<tr><td class="num">${i + 1}</td><td><strong>${escapeHtml(r.buildingName)}</strong></td><td>${escapeHtml(
        r.zoneName,
      )}</td>${cells}<td class="num"><strong>${r.total}</strong></td></tr>`
    })
    .join('')
  const totals = coverage.systemTotals.map((v) => `<td class="num">${v}</td>`).join('')
  const sum = `<tr style="font-weight:700"><td class="num" colspan="3">Tổng cộng (${coverage.body.length} công trình)</td>${totals}<td class="num">${coverage.total}</td></tr>`
  return `
    <div class="section-title">Tổng hợp theo công trình</div>
    <table class="data-table" style="table-layout:auto">
      <thead><tr>${head}</tr></thead>
      <tbody>${body}${sum}</tbody>
    </table>
    <div class="footnote">"Thiếu" = hệ thống có HĐ bảo trì nhưng chưa khai báo thiết bị.</div>
  `
}

/**
 * @param {'print'|'pdf'} mode
 */
export const openEquipmentReportPrint = async ({
  items,
  resolveZoneCategory,
  filterLabels = {},
  scope = 'filtered',
  mode = 'print',
  coverage = null,
} = {}) => {
  const payload = buildEquipmentReportPayload({
    items,
    resolveZoneCategory,
    filterLabels,
    scope,
  })

  if (!payload.rows.length && !coverage?.body?.length) {
    return { ok: false, reason: 'empty' }
  }

  const reportTitle = coverage ? 'BÁO CÁO THIẾT BỊ THEO CÔNG TRÌNH' : 'BÁO CÁO DANH SÁCH THIẾT BỊ'
  const headerHtml = await generateHeaderHTML({
    companyName: COMPANY_NAME,
    hotline: COMPANY_HOTLINE,
    title: reportTitle,
    exportDate: payload.generatedAt.format('DD/MM/YYYY HH:mm'),
  })

  const html = buildListReportHtml({
    title: coverage ? 'Báo cáo Thiết bị theo công trình' : 'Báo cáo Danh sách Thiết bị',
    headerHtml,
    introHtml: buildCoverageHtml(coverage),
    metaItems: payload.metaItems,
    kpis: payload.kpis,
    tableHeaders: PRINT_COLUMNS.map((c) => c.label),
    tableRowsHtml: buildTableRowsHtml(payload.rows),
    extraHtml: buildSummaryExtraHtml(payload.summary),
    footnote:
      mode === 'pdf'
        ? 'Gợi ý: trong hộp thoại in, chọn máy in “Microsoft Print to PDF” / “Save as PDF” để lưu file PDF.'
        : 'Tài liệu in từ hệ thống Maintenance Ops.',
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
    quantity: payload.summary.totalQuantity,
  }
}
