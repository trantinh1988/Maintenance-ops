/** Xuất Bảng OT tháng: Excel (sheet Tổng hợp + Chi tiết) và In / PDF. Dữ liệu từ overtimeBoardModel.viewBoard. */
import dayjs from 'dayjs'
import {
  DAY_KIND,
  ORIGIN,
  WORK_TYPE_LABEL,
  breakText,
  flattenRows,
  hoursText,
  periodText,
} from './overtimeBoardModel'

const SUMMARY_HEADERS = ['STT', 'Nhân viên', 'Mã NV', 'Ngày thường', 'Ngày nghỉ', 'Ngày lễ', 'Tổng giờ OT', 'Trong đó đêm', 'Giờ bù tối thiểu', 'Số lượt', 'Chờ duyệt']
const DETAIL_HEADERS = ['STT', 'Nhân viên', 'Ngày', 'Loại ngày', 'Việc', 'Công trình / việc', 'Khoản giờ', 'Nghỉ', 'Giờ OT', 'Đêm', 'Bù tối thiểu', 'Nguồn', 'Ghi chú']
const SUMMARY_NUMERIC = [3, 4, 5, 6, 7, 8, 9, 10]
const DETAIL_NUMERIC = [8, 9, 10]

const num = (minutes) => (minutes ? Math.round((minutes / 60) * 100) / 100 : 0)

function summaryRows(employees) {
  return employees.map((item, index) => [
    index + 1,
    item.name,
    item.employee_code || '',
    num(item.totals.weekday),
    num(item.totals.rest_day),
    num(item.totals.holiday),
    num(item.totals.ot),
    num(item.totals.night),
    num(item.totals.bonus),
    item.totals.count,
    item.pending.ot ? num(item.pending.ot) : '',
  ])
}

function detailRows(employees) {
  return flattenRows(employees).map((row, index) => [
    index + 1,
    row.employee_name,
    row.work_date ? dayjs(row.work_date).format('DD/MM/YYYY') : '',
    DAY_KIND[row.day_kind]?.label || '',
    WORK_TYPE_LABEL[row.work_type] || row.work_type_display || '',
    row.building_name || '',
    periodText(row),
    breakText(row.break_minutes),
    num(row.ot_minutes),
    row.night_minutes ? num(row.night_minutes) : '',
    row.bonus_minutes ? num(row.bonus_minutes) : '',
    ORIGIN[row.origin]?.label || '',
    row.note || '',
  ])
}

function styleSheet(XLSX, ws, headers, bodyCount, numericCols) {
  const border = { style: 'thin', color: { rgb: 'D9D9D9' } }
  const cellBorder = { top: border, bottom: border, left: border, right: border }
  if (ws.A1) ws.A1.s = { font: { bold: true, sz: 13 }, alignment: { horizontal: 'center' } }
  if (ws.A2) ws.A2.s = { font: { sz: 9, color: { rgb: '666666' } }, alignment: { horizontal: 'center' } }
  headers.forEach((_, c) => {
    const addr = XLSX.utils.encode_cell({ r: 2, c })
    if (ws[addr]) {
      ws[addr].s = {
        font: { bold: true, sz: 9, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: '1677FF' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: cellBorder,
      }
    }
  })
  for (let r = 0; r < bodyCount; r += 1) {
    headers.forEach((_, c) => {
      const addr = XLSX.utils.encode_cell({ r: r + 3, c })
      if (!ws[addr]) return
      ws[addr].s = {
        font: { sz: 9 },
        fill: { fgColor: { rgb: r % 2 ? 'F5F7FA' : 'FFFFFF' } },
        alignment: { horizontal: numericCols.includes(c) ? 'right' : 'left', vertical: 'center', wrapText: true },
        border: cellBorder,
      }
    })
  }
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: headers.length - 1 } },
  ]
}

const subtitle = (totals, pending) => [
  `Tổng ${hoursText(totals.ot, '0')} giờ OT`,
  `ngày thường ${hoursText(totals.weekday, '0')}`,
  `ngày nghỉ ${hoursText(totals.rest_day, '0')}`,
  `ngày lễ ${hoursText(totals.holiday, '0')}`,
  `trong đó đêm ${hoursText(totals.night, '0')}`,
  pending.count ? `chờ duyệt ${hoursText(pending.ot, '0')} giờ (${pending.count} lượt, chưa cộng)` : '',
].filter(Boolean).join(' · ')

export async function exportBoardExcel({ employees, totals, pending, monthLabel, fileName }) {
  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()
  const sub = subtitle(totals, pending)

  const summary = summaryRows(employees)
  const ws1 = XLSX.utils.aoa_to_sheet([[`TỔNG HỢP NGOÀI GIỜ (OT) THÁNG ${monthLabel}`], [sub], SUMMARY_HEADERS, ...summary])
  styleSheet(XLSX, ws1, SUMMARY_HEADERS, summary.length, SUMMARY_NUMERIC)
  ws1['!cols'] = [{ wch: 5 }, { wch: 26 }, { wch: 10 }, { wch: 11 }, { wch: 11 }, { wch: 10 }, { wch: 11 }, { wch: 11 }, { wch: 13 }, { wch: 8 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, ws1, 'Tổng hợp')

  const detail = detailRows(employees)
  const ws2 = XLSX.utils.aoa_to_sheet([[`CHI TIẾT NGOÀI GIỜ (OT) THÁNG ${monthLabel}`], [sub], DETAIL_HEADERS, ...detail])
  styleSheet(XLSX, ws2, DETAIL_HEADERS, detail.length, DETAIL_NUMERIC)
  ws2['!cols'] = [{ wch: 5 }, { wch: 22 }, { wch: 11 }, { wch: 11 }, { wch: 12 }, { wch: 30 }, { wch: 12 }, { wch: 7 }, { wch: 8 }, { wch: 7 }, { wch: 11 }, { wch: 13 }, { wch: 36 }]
  XLSX.utils.book_append_sheet(wb, ws2, 'Chi tiết')

  XLSX.writeFile(wb, fileName)
}

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const tableHtml = (headers, rows, numericCols) => `<table>
  <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows.length ? rows.map((row) => `<tr>${row.map((cell, c) => `<td${numericCols.includes(c) ? ' class="n"' : ''}>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${headers.length}" class="empty">Không có dữ liệu</td></tr>`}</tbody>
</table>`

export function printBoard({ employees, totals, pending, monthLabel }) {
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Ngoài giờ OT tháng ${monthLabel}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, sans-serif; font-size: 9px; margin: 0; padding: 8px; }
  h2 { text-align: center; font-size: 13px; margin: 0 0 3px; text-transform: uppercase; }
  h3 { font-size: 11px; margin: 14px 0 4px; }
  p.sub { text-align: center; color: #666; margin: 0 0 8px; }
  table { border-collapse: collapse; width: 100%; }
  th { color: #fff; background: #1677ff; padding: 4px; border: 1px solid #aaa; }
  td { border: 1px solid #ddd; padding: 3px 5px; vertical-align: top; }
  td.n { text-align: right; }
  td.empty { text-align: center; color: #888; padding: 12px; }
  @page { size: A4 landscape; margin: 10mm; }
</style></head><body>
  <h2>Ngoài giờ (OT) tháng ${monthLabel}</h2>
  <p class="sub">${escapeHtml(subtitle(totals, pending))}</p>
  <h3>Tổng hợp theo nhân viên</h3>
  ${tableHtml(SUMMARY_HEADERS, summaryRows(employees), SUMMARY_NUMERIC)}
  <h3>Chi tiết</h3>
  ${tableHtml(DETAIL_HEADERS, detailRows(employees), DETAIL_NUMERIC)}
  <script>window.onload = () => window.print()</script>
</body></html>`
  const win = window.open('', '_blank')
  if (!win) return false
  win.document.write(html)
  win.document.close()
  return true
}
