/** Xuất Bảng OT tháng: Excel (sheet Tổng hợp + Chi tiết) và In / PDF. Dữ liệu từ overtimeBoardModel.viewBoard. */
import dayjs from 'dayjs'
import {
  DAY_KIND,
  ORIGIN,
  WORK_TYPE_LABEL,
  breakText,
  compCellsText,
  compOffText,
  flattenRows,
  hoursText,
  payLegend,
  periodText,
  travelNote,
} from './overtimeBoardModel'

const SUMMARY_HEADERS = [
  'STT', 'Nhân viên', 'Mã NV', 'OT thực hiện ngày thường (giờ)', 'OT thực hiện ngày nghỉ (giờ)', 'OT thực hiện ngày lễ (giờ)',
  'Giờ bù tối thiểu', 'Tổng giờ OT thực hiện', 'Trong đó đêm', 'Công nghỉ bù', 'Ngày nghỉ bù (← ngày OT)', 'Giờ OT dùng cho nghỉ bù',
  'OT còn lại ngày thường', 'OT còn lại ngày nghỉ', 'OT còn lại ngày lễ', 'Số lượt', 'Giờ di chuyển (×1)',
  'Chờ duyệt (chưa tính)',
]
const DETAIL_HEADERS = [
  'STT', 'Nhân viên', 'Ngày', 'Loại ngày', 'Việc', 'Công trình / việc', 'Khoản giờ', 'Nghỉ',
  'Giờ OT thực hiện', 'Đêm', 'Bù tối thiểu', 'Giờ di chuyển (×1)', 'Công nghỉ bù', 'Nghỉ bù cho ngày (giờ dùng)', 'Giờ dùng nghỉ bù', 'OT còn lại', 'Cách tính (hệ số / quy đổi)', 'Nguồn', 'Ghi chú',
]
const SUMMARY_NUMERIC = [3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17]
const DETAIL_NUMERIC = [8, 9, 10, 11, 12, 14, 15]

const num = (minutes) => (minutes ? Math.round((minutes / 60) * 100) / 100 : 0)

function summaryRows(employees) {
  return employees.map((item, index) => [
    index + 1,
    item.name,
    item.employee_code || '',
    num(item.totals.weekday),
    num(item.totals.rest_day),
    num(item.totals.holiday),
    num(item.totals.bonus),
    num(item.totals.ot),
    num(item.totals.night),
    item.totals.comp_days || 0,
    compCellsText(item.comp?.cells),
    num(item.totals.comp_used),
    num(item.totals.left_weekday),
    num(item.totals.left_rest_day),
    num(item.totals.left_holiday),
    item.totals.count,
    item.totals.travel ? num(item.totals.travel) : '',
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
    row.is_travel ? '' : num(row.ot_minutes),
    row.night_minutes ? num(row.night_minutes) : '',
    row.bonus_minutes ? num(row.bonus_minutes) : '',
    row.is_travel ? num(row.travel_minutes) : '',
    row.conversion?.comp_days || '',
    compOffText(row.comp_off),
    row.conversion?.comp_used ? num(row.conversion.comp_used) : '',
    row.conversion ? num(row.conversion.left.weekday + row.conversion.left.rest_day + row.conversion.left.holiday) : '',
    row.is_travel ? travelNote(row) : (row.conversion?.note || ''),
    row.origin === 'pending' ? 'Chờ duyệt — chưa tính' : (ORIGIN[row.origin]?.label || ''),
    row.note || '',
  ])
}

/** Phần giải thích in kèm phiếu: hệ số / quy đổi của tháng + ý nghĩa các cột. */
function methodLines(payRates) {
  return [
    ...payLegend(payRates),
    'Giờ OT thực hiện: tính từ hết giờ hành chính (ngày thường 17:00, Thứ Bảy 16:00); ngày nghỉ / lễ tính cả khoảng; không tính nghỉ trưa. Chỉ gồm giờ đã duyệt.',
    'Công nghỉ bù: chỉ khi nhân viên nghỉ bù trên bảng chấm công (B = 1 công, BS / BC = 0,5 công). 1 công = 7,5 giờ hệ số 1 = 7,5 ÷ hệ số ngày thường giờ OT thực làm (7,5 ÷ 1,5 = 5 giờ), lấy từ giờ OT ngày thường đã duyệt của tháng, OT trước dùng trước. Không trừ phép. Không nghỉ bù = OT thường.',
    'OT còn lại = giờ OT thực làm còn lại sau khi trừ phần dùng cho nghỉ bù, mỗi cột giữ hệ số của loại ngày (thường / nghỉ / lễ). Kế toán tính tiền / công tác phí theo các cột này × hệ số.',
    'Công thức giờ OT dùng cho nghỉ bù = số công nghỉ bù × 7,5h (hệ số 1) ÷ hệ số ngày thường. Ví dụ OT 3,5h × hệ số 1,5, nghỉ bù BS (0,5 công): 0,5 × 7,5h = 3,75h ÷ 1,5 = 2,5h OT → còn lại 3,5h − 2,5h = 1h × hệ số 1,5. Nghỉ bù B (1 công): 1 × 7,5h ÷ 1,5 = 5h OT.',
    'Tổng giờ OT thực hiện = Giờ dùng cho nghỉ bù + OT còn lại (thường + nghỉ + lễ).',
    'Trong đó đêm (22:00–06:00) là một phần của giờ thực hiện, không cộng thêm. Dòng «Chờ duyệt» chỉ để đối chiếu, chưa tính.',
    'Giờ di chuyển (đi tới / về từ công trình): từ ảnh khởi hành tới ảnh đến nơi, chỉ phần ngoài giờ hành chính (ngày nghỉ / lễ tính cả khoảng), hệ số 1 mọi loại ngày, không phụ cấp đêm. Cột riêng — không nằm trong Tổng giờ OT, không quy đổi nghỉ bù.',
  ]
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
  totals.comp_days ? `${totals.comp_days} công nghỉ bù` : '',
  `OT còn lại ${hoursText(totals.left_weekday + totals.left_rest_day + totals.left_holiday, '0')} giờ`,
  totals.travel ? `di chuyển ${hoursText(totals.travel)} giờ (×1, ngoài tổng OT)` : '',
  pending.count ? `chờ duyệt ${hoursText(pending.ot, '0')} giờ (${pending.count} lượt, chưa cộng)` : '',
].filter(Boolean).join(' · ')

export async function exportBoardExcel({ employees, totals, pending, monthLabel, fileName, payRates, withMethod = true }) {
  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()
  const sub = subtitle(totals, pending)

  const summary = summaryRows(employees)
  const ws1 = XLSX.utils.aoa_to_sheet([[`TỔNG HỢP NGOÀI GIỜ (OT) THÁNG ${monthLabel}`], [sub], SUMMARY_HEADERS, ...summary])
  styleSheet(XLSX, ws1, SUMMARY_HEADERS, summary.length, SUMMARY_NUMERIC)
  ws1['!cols'] = [{ wch: 5 }, { wch: 26 }, { wch: 10 }, ...SUMMARY_HEADERS.slice(3).map((h) => ({ wch: h.startsWith('Ngày nghỉ bù') ? 30 : 12 }))]
  XLSX.utils.book_append_sheet(wb, ws1, 'Tổng hợp')

  const detail = detailRows(employees)
  const ws2 = XLSX.utils.aoa_to_sheet([[`CHI TIẾT NGOÀI GIỜ (OT) THÁNG ${monthLabel}`], [sub], DETAIL_HEADERS, ...detail])
  styleSheet(XLSX, ws2, DETAIL_HEADERS, detail.length, DETAIL_NUMERIC)
  ws2['!cols'] = [{ wch: 5 }, { wch: 22 }, { wch: 11 }, { wch: 11 }, { wch: 12 }, { wch: 30 }, { wch: 12 }, { wch: 7 },
    { wch: 9 }, { wch: 7 }, { wch: 9 }, { wch: 9 }, { wch: 8 }, { wch: 22 }, { wch: 10 }, { wch: 10 }, { wch: 52 }, { wch: 16 }, { wch: 30 }]
  XLSX.utils.book_append_sheet(wb, ws2, 'Chi tiết')

  if (withMethod) {
    const ws3 = XLSX.utils.aoa_to_sheet([[`CÁCH TÍNH OT THÁNG ${monthLabel}`], ...methodLines(payRates).map((line) => [line])])
    if (ws3.A1) ws3.A1.s = { font: { bold: true, sz: 12 } }
    ws3['!cols'] = [{ wch: 140 }]
    XLSX.utils.book_append_sheet(wb, ws3, 'Cách tính')
  }

  XLSX.writeFile(wb, fileName)
}

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const tableHtml = (headers, rows, numericCols) => `<table>
  <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows.length ? rows.map((row) => `<tr>${row.map((cell, c) => `<td${numericCols.includes(c) ? ' class="n"' : ''}>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${headers.length}" class="empty">Không có dữ liệu</td></tr>`}</tbody>
</table>`

export function printBoard({ employees, totals, pending, monthLabel, payRates, withMethod = true }) {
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
  .method { border: 1px solid #ddd; padding: 4px 8px; margin-bottom: 6px; }
  .method ul { margin: 2px 0 0; padding-left: 16px; }
  @page { size: A4 landscape; margin: 10mm; }
</style></head><body>
  <h2>Ngoài giờ (OT) tháng ${monthLabel}</h2>
  <p class="sub">${escapeHtml(subtitle(totals, pending))}</p>
  ${withMethod ? `<div class="method"><b>Cách tính</b><ul>${methodLines(payRates).map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul></div>` : ''}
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
