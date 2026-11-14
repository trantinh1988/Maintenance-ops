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
  groupRowsByBuilding,
} from './equipmentReportData'

const PRINT_COLUMNS = EQUIPMENT_EXPORT_COLUMNS.filter((c) => c.print)

const LOGO_LAYOUT_CSS = `
  .header-top { display: flex; align-items: center; margin-bottom: 8px; }
  .header .logo-container { flex-shrink: 0; margin-right: 16px; }
  .header .logo { max-width: 75px; max-height: 40px; object-fit: contain; display: block; }
  .header .header-info { flex: 1; text-align: left; }
  .header .header-content { text-align: center; }
  table.eq-main tr.eq-grp td { background: #f0f0f0; font-weight: 700; font-size: 10px; }
  table.eq-main tr.eq-grp td span { font-weight: 400; }
  table.eq-main tr.eq-grp { break-inside: avoid; page-break-after: avoid; }
  ${PRINT_COLUMNS.map((c, i) => (c.printWidth ? `table.eq-main th:nth-child(${i + 1}) { width: ${c.printWidth}; }` : '')).join(' ')}
  table.eq-main th:nth-child(1) { width: 5%; }
`

const cellClass = (col) => {
  if (col.key === 'stt' || col.align === 'center') return 'num'
  return ''
}

/** Thân bảng chính: mỗi công trình một dòng tiêu đề nhóm, STT chạy liên tục. */
const buildTableRowsHtml = (rows) => {
  const colCount = PRINT_COLUMNS.length
  const vn = (n) => Number(n || 0).toLocaleString('vi-VN')
  const body = groupRowsByBuilding(rows)
    .map((group) => {
      const head = `<tr class="eq-grp"><td colspan="${colCount}">${escapeHtml(group.name)}
        <span> — ${escapeHtml(group.zoneName || '—')} · ${group.rows.length} dòng · SL ${vn(group.quantity)}</span></td></tr>`
      const lines = group.rows
        .map((row) => {
          const cells = PRINT_COLUMNS.map((col) => {
            const raw = row[col.key]
            const value = raw == null || raw === '' ? '—' : raw
            const text = col.key === 'name' ? `<strong>${escapeHtml(value)}</strong>` : escapeHtml(value)
            return `<td class="${cellClass(col)}">${text}</td>`
          }).join('')
          return `<tr>${cells}</tr>`
        })
        .join('')
      return head + lines
    })
    .join('')

  const totalQty = rows.reduce((sum, r) => sum + (r.quantity || 0), 0)
  const qtyIndex = PRINT_COLUMNS.findIndex((c) => c.key === 'quantity')
  const beforeQty = Math.max(qtyIndex, 1)
  const afterQty = colCount - beforeQty - 1

  const sumRow = `<tr style="font-weight:700">
    <td colspan="${beforeQty}">Tổng cộng (${rows.length} dòng)</td>
    <td class="num">${vn(totalQty)}</td>
    ${afterQty > 0 ? `<td colspan="${afterQty}"></td>` : ''}
  </tr>`

  return `${body}${sumRow}`
}

const summaryTable = (title, headers, rowsHtml) => `
    <div class="section-title">${escapeHtml(title)}</div>
    <table class="data-table" style="table-layout:auto;width:auto;min-width:420px">
      <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="${headers.length}" class="num">Không có dữ liệu</td></tr>`}</tbody>
    </table>`

const buildSummaryExtraHtml = (summary) => {
  const pct = (q) => (summary.totalQuantity ? `${Math.round((q / summary.totalQuantity) * 1000) / 10}%` : '—')
  const statusRows = (summary.byStatus || [])
    .map((s) => `<tr><td>${escapeHtml(s.label)}</td><td class="num">${s.count}</td><td class="num">${s.quantity}</td><td class="num">${pct(s.quantity)}</td></tr>`)
    .join('')

  const systems = [...(summary.bySystem || [])].sort((a, b) => b.quantity - a.quantity)
  const systemRows = systems
    .slice(0, 20)
    .map((s) => `<tr><td>${escapeHtml(s.name)}</td><td class="num">${s.count}</td><td class="num">${s.quantity}</td><td class="num">${pct(s.quantity)}</td></tr>`)
    .join('')
  const moreSystems = systems.length > 20
    ? `<div class="footnote">… và ${systems.length - 20} hệ thống khác (xem file Excel để đủ).</div>`
    : ''

  return `
    ${summaryTable('Tổng hợp theo tình trạng', ['Tình trạng', 'Số dòng', 'Số lượng', 'Tỉ lệ SL'], statusRows)}
    ${summaryTable('Tổng hợp theo hệ thống', ['Hệ thống', 'Số dòng', 'Số lượng', 'Tỉ lệ SL'], systemRows)}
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
    tableTitle: 'Chi tiết theo công trình',
    tableHeaders: PRINT_COLUMNS.map((c) => c.label),
    tableRowsHtml: buildTableRowsHtml(payload.rows),
    extraHtml: buildSummaryExtraHtml(payload.summary),
    footnote:
      mode === 'pdf'
        ? 'Gợi ý: trong hộp thoại in, chọn máy in “Microsoft Print to PDF” / “Save as PDF” để lưu file PDF.'
        : 'Tài liệu in từ hệ thống Maintenance Ops.',
    landscape: true,
  })
    .replace('<style>', `<style>${LOGO_LAYOUT_CSS}`)
    // Bảng chính (không có style riêng) → class eq-main để đặt độ rộng cột / dòng nhóm
    .replace('<table class="data-table">', '<table class="data-table eq-main">')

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
