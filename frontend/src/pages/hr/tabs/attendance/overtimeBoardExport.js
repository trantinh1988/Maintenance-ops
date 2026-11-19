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

const num = (minutes) => (minutes ? Math.round((minutes / 60) * 100) / 100 : 0)
const rateOf = (payRates) => String(payRates?.[0]?.weekday_rate ?? 1.5).replace('.', ',')

/**
 * Cột xuất = cùng bộ cột với bảng trên trang: «Trong đó đêm» chỉ khi tháng có Phụ cấp giờ đêm (show.night),
 * «Giờ bù tối thiểu» chỉ khi có phút bù (show.bonus). n = cột số (căn phải), w = độ rộng cột Excel.
 */
function summaryColumns(show, rate) {
  return [
    { h: 'STT', v: (item, index) => index + 1, n: true, w: 5 },
    { h: 'Nhân viên', v: (item) => item.name, w: 26 },
    { h: 'Mã NV', v: (item) => item.employee_code || '', w: 10 },
    { h: 'OT thực hiện ngày thường (giờ)', v: (item) => num(item.totals.weekday), n: true },
    { h: 'OT thực hiện ngày nghỉ (giờ)', v: (item) => num(item.totals.rest_day), n: true },
    { h: 'OT thực hiện ngày lễ (giờ)', v: (item) => num(item.totals.holiday), n: true },
    show.bonus ? { h: 'Giờ bù tối thiểu', v: (item) => num(item.totals.bonus), n: true } : null,
    { h: 'Tổng giờ OT thực hiện', v: (item) => num(item.totals.ot), n: true },
    show.night ? { h: 'Trong đó đêm', v: (item) => num(item.totals.night), n: true } : null,
    { h: 'Công nghỉ bù', v: (item) => item.totals.comp_days || 0, n: true },
    { h: 'Ngày nghỉ bù (← ngày OT)', v: (item) => compCellsText(item.comp?.cells), w: 30 },
    { h: 'Giờ OT dùng cho nghỉ bù', v: (item) => num(item.totals.comp_used), n: true },
    { h: 'OT còn lại ngày thường', v: (item) => num(item.totals.left_weekday), n: true },
    { h: 'OT còn lại ngày nghỉ', v: (item) => num(item.totals.left_rest_day), n: true },
    { h: 'OT còn lại ngày lễ', v: (item) => num(item.totals.left_holiday), n: true },
    { h: 'Giờ di chuyển thực tế (×1)', v: (item) => (item.totals.travel ? num(item.totals.travel) : ''), n: true },
    { h: `Di chuyển quy đổi (×${rate})`, v: (item) => (item.totals.travel ? num(item.totals.travel_equiv) : ''), n: true },
    { h: `Tổng tính lương ×${rate} (OT còn lại thường + di chuyển quy đổi)`, v: (item) => num(item.totals.paid_weekday), n: true, w: 16 },
    { h: 'Số lượt', v: (item) => item.totals.count, n: true },
    { h: 'Chờ duyệt (chưa tính)', v: (item) => (item.pending.ot ? num(item.pending.ot) : ''), n: true },
  ].filter(Boolean)
}

function detailColumns(show, rate) {
  return [
    { h: 'STT', v: (row, index) => index + 1, n: true, w: 5 },
    { h: 'Nhân viên', v: (row) => row.employee_name, w: 22 },
    { h: 'Ngày', v: (row) => (row.work_date ? dayjs(row.work_date).format('DD/MM/YYYY') : ''), w: 11 },
    { h: 'Loại ngày', v: (row) => DAY_KIND[row.day_kind]?.label || '', w: 11 },
    { h: 'Việc', v: (row) => WORK_TYPE_LABEL[row.work_type] || row.work_type_display || '', w: 12 },
    { h: 'Công trình / việc', v: (row) => row.building_name || '', w: 30 },
    { h: 'Khoản giờ', v: (row) => periodText(row), w: 12 },
    { h: 'Nghỉ', v: (row) => breakText(row.break_minutes), w: 7 },
    { h: 'Giờ OT thực hiện', v: (row) => (row.is_travel ? '' : num(row.ot_minutes)), n: true },
    show.night ? { h: 'Đêm', v: (row) => (row.night_minutes ? num(row.night_minutes) : ''), n: true, w: 7 } : null,
    show.bonus ? { h: 'Bù tối thiểu', v: (row) => (row.bonus_minutes ? num(row.bonus_minutes) : ''), n: true } : null,
    { h: 'Giờ di chuyển thực tế (×1)', v: (row) => (row.is_travel ? num(row.travel_minutes) : ''), n: true },
    { h: `Di chuyển quy đổi (×${rate})`, v: (row) => (row.is_travel ? num(row.travel_equiv_minutes) : ''), n: true },
    { h: 'Công nghỉ bù', v: (row) => row.conversion?.comp_days || '', n: true, w: 8 },
    { h: 'Nghỉ bù cho ngày (giờ dùng)', v: (row) => compOffText(row.comp_off), w: 22 },
    { h: 'Giờ dùng nghỉ bù', v: (row) => (row.conversion?.comp_used ? num(row.conversion.comp_used) : ''), n: true, w: 10 },
    {
      h: 'OT còn lại',
      v: (row) => (row.conversion ? num(row.conversion.left.weekday + row.conversion.left.rest_day + row.conversion.left.holiday) : ''),
      n: true,
      w: 10,
    },
    { h: 'Cách tính (hệ số / quy đổi)', v: (row) => (row.is_travel ? travelNote(row) : (row.conversion?.note || '')), w: 52 },
    { h: 'Nguồn', v: (row) => (row.origin === 'pending' ? 'Chờ duyệt — chưa tính' : (ORIGIN[row.origin]?.label || '')), w: 16 },
    { h: 'Ghi chú', v: (row) => row.note || '', w: 30 },
  ].filter(Boolean)
}

const tableOf = (columns, items) => ({
  headers: columns.map((column) => column.h),
  rows: items.map((item, index) => columns.map((column) => column.v(item, index))),
  numeric: columns.map((column, index) => (column.n ? index : -1)).filter((index) => index >= 0),
  widths: columns.map((column) => ({ wch: column.w || 12 })),
})

/** Phần giải thích in kèm phiếu: hệ số / quy đổi của tháng + ý nghĩa các cột. */
function methodLines(payRates, show = {}) {
  const rate = rateOf(payRates)
  return [
    ...payLegend(payRates),
    'Giờ OT thực hiện: tính từ hết giờ hành chính (ngày thường 17:00, Thứ Bảy 16:00); ngày nghỉ / lễ tính cả khoảng; không tính nghỉ trưa. Chỉ gồm giờ đã duyệt.',
    'Công nghỉ bù: chỉ khi nhân viên nghỉ bù trên bảng chấm công (B = 1 công, BS / BC = 0,5 công). 1 công = 7,5 giờ hệ số 1 = 7,5 ÷ hệ số ngày thường giờ OT thực làm (7,5 ÷ 1,5 = 5 giờ), lấy từ giờ OT ngày thường đã duyệt của tháng, OT trước dùng trước. Không trừ phép. Không nghỉ bù = OT thường.',
    'OT còn lại = giờ OT thực làm còn lại sau khi trừ phần dùng cho nghỉ bù, mỗi cột giữ hệ số của loại ngày (thường / nghỉ / lễ). Kế toán tính tiền / công tác phí theo các cột này × hệ số.',
    'Công thức giờ OT dùng cho nghỉ bù = số công nghỉ bù × 7,5h (hệ số 1) ÷ hệ số ngày thường. Ví dụ OT 3,5h × hệ số 1,5, nghỉ bù BS (0,5 công): 0,5 × 7,5h = 3,75h ÷ 1,5 = 2,5h OT → còn lại 3,5h − 2,5h = 1h × hệ số 1,5. Nghỉ bù B (1 công): 1 × 7,5h ÷ 1,5 = 5h OT.',
    'Tổng giờ OT thực hiện = Giờ dùng cho nghỉ bù + OT còn lại (thường + nghỉ + lễ).',
    show.night ? 'Trong đó đêm (giờ trong khung đêm của Cài đặt OT) là một phần của giờ thực hiện, không cộng thêm — dùng để tính phụ cấp đêm.' : '',
    'Dòng «Chờ duyệt» chỉ để đối chiếu, chưa tính.',
    `Giờ di chuyển (đi tới / về từ công trình): từ ảnh khởi hành tới ảnh đến nơi, chỉ phần ngoài giờ hành chính (ngày nghỉ / lễ tính cả khoảng), hệ số 1 mọi loại ngày, không phụ cấp đêm. Không nằm trong Tổng giờ OT, không quy đổi nghỉ bù. Quy về hệ số ngày thường: giờ × 1 ÷ ${rate} (ví dụ 6h di chuyển = 4h ×${rate}).`,
    `Tổng tính lương ×${rate} = OT còn lại ngày thường + Di chuyển quy đổi. Giờ OT còn lại ngày nghỉ / ngày lễ tính riêng theo hệ số của cột đó.`,
  ].filter(Boolean)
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

const subtitle = (totals, pending, show = {}, rate = '1,5') => [
  `Tổng ${hoursText(totals.ot, '0')} giờ OT`,
  `ngày thường ${hoursText(totals.weekday, '0')}`,
  `ngày nghỉ ${hoursText(totals.rest_day, '0')}`,
  `ngày lễ ${hoursText(totals.holiday, '0')}`,
  show.night ? `trong đó đêm ${hoursText(totals.night, '0')}` : '',
  totals.comp_days ? `${totals.comp_days} công nghỉ bù` : '',
  `OT còn lại ${hoursText(totals.left_weekday + totals.left_rest_day + totals.left_holiday, '0')} giờ`,
  totals.travel ? `di chuyển ${hoursText(totals.travel)} giờ = ${hoursText(totals.travel_equiv, '0')} giờ ×${rate} (ngoài tổng OT)` : '',
  `tổng tính lương ×${rate}: ${hoursText(totals.paid_weekday, '0')} giờ`,
  pending.count ? `chờ duyệt ${hoursText(pending.ot, '0')} giờ (${pending.count} lượt, chưa cộng)` : '',
].filter(Boolean).join(' · ')

export async function exportBoardExcel({ employees, totals, pending, monthLabel, fileName, payRates, withMethod = true, show = {} }) {
  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()
  const rate = rateOf(payRates)
  const sub = subtitle(totals, pending, show, rate)

  const summary = tableOf(summaryColumns(show, rate), employees)
  const ws1 = XLSX.utils.aoa_to_sheet([[`TỔNG HỢP NGOÀI GIỜ (OT) THÁNG ${monthLabel}`], [sub], summary.headers, ...summary.rows])
  styleSheet(XLSX, ws1, summary.headers, summary.rows.length, summary.numeric)
  ws1['!cols'] = summary.widths
  XLSX.utils.book_append_sheet(wb, ws1, 'Tổng hợp')

  const detail = tableOf(detailColumns(show, rate), flattenRows(employees))
  const ws2 = XLSX.utils.aoa_to_sheet([[`CHI TIẾT NGOÀI GIỜ (OT) THÁNG ${monthLabel}`], [sub], detail.headers, ...detail.rows])
  styleSheet(XLSX, ws2, detail.headers, detail.rows.length, detail.numeric)
  ws2['!cols'] = detail.widths
  XLSX.utils.book_append_sheet(wb, ws2, 'Chi tiết')

  if (withMethod) {
    const ws3 = XLSX.utils.aoa_to_sheet([[`CÁCH TÍNH OT THÁNG ${monthLabel}`], ...methodLines(payRates, show).map((line) => [line])])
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

export function printBoard({ employees, totals, pending, monthLabel, payRates, withMethod = true, show = {} }) {
  const rate = rateOf(payRates)
  const summary = tableOf(summaryColumns(show, rate), employees)
  const detail = tableOf(detailColumns(show, rate), flattenRows(employees))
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
  <p class="sub">${escapeHtml(subtitle(totals, pending, show, rate))}</p>
  ${withMethod ? `<div class="method"><b>Cách tính</b><ul>${methodLines(payRates, show).map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul></div>` : ''}
  <h3>Tổng hợp theo nhân viên</h3>
  ${tableHtml(summary.headers, summary.rows, summary.numeric)}
  <h3>Chi tiết</h3>
  ${tableHtml(detail.headers, detail.rows, detail.numeric)}
  <script>window.onload = () => window.print()</script>
</body></html>`
  const win = window.open('', '_blank')
  if (!win) return false
  win.document.write(html)
  win.document.close()
  return true
}
