import { message } from 'antd'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../../utils/reportLogo'
import { REPAIR_PRINT_BASE_CSS, escapeHtml } from '../repairs/printStyles'
import { formatReturnDate, formatVnd, getRevenueTitle } from './utils'

export async function printRevenueReport(rows, { totalCost = 0, year } = {}) {
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  const printWindow = window.open('', '_blank')
  const logoHtml = await loadLogoHTML()
  const headerHtml = await generateHeaderHTML({
    companyName: 'Công Ty TNHH TV TM DV Gia Bảo',
    hotline: '028 6264 8569',
    title: 'BÁO CÁO DOANH THU SỬA CHỮA',
    subtitle: year ? `Năm vận hành ${year}` : undefined,
    exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
  })

  const bodyRows = rows
    .map((repair, index) => `
      <tr>
        <td class="center">${index + 1}</td>
        <td class="center">${formatReturnDate(repair.actual_return_date)}</td>
        <td>${escapeHtml(getRevenueTitle(repair))}</td>
        <td>${escapeHtml(repair.building_name || repair.equipment?.building?.name || '—')}</td>
        <td>${escapeHtml(repair.equipment_name || repair.equipment?.name || '—')}</td>
        <td class="right money">${escapeHtml(formatVnd(repair.actual_cost))}</td>
      </tr>`)
    .join('')

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Doanh thu sửa chữa</title>
        <meta charset="UTF-8">
        <style>
          ${getHeaderCSS(!!logoHtml)}
          ${REPAIR_PRINT_BASE_CSS}
          @page { size: A4 landscape; margin: 10mm; }
        </style>
      </head>
      <body>
        <div class="sheet" style="max-width:100%">
          ${headerHtml}
          <div class="meta-bar">
            <div class="meta-chip"><strong>Số phiếu:</strong> ${rows.length}</div>
            <div class="meta-chip"><strong>Tổng doanh thu:</strong> ${escapeHtml(formatVnd(totalCost))}</div>
          </div>
          <table class="list-table">
            <thead>
              <tr>
                <th class="center" style="width:40px">STT</th>
                <th class="center" style="width:90px">Ngày trả</th>
                <th>Nội dung</th>
                <th style="width:18%">Công trình</th>
                <th style="width:16%">Thiết bị</th>
                <th class="right" style="width:14%">Chi phí</th>
              </tr>
            </thead>
            <tbody>${bodyRows}</tbody>
          </table>
          <div class="total-bar">
            <span>Tổng cộng ${rows.length} phiếu</span>
            <span class="money">${escapeHtml(formatVnd(totalCost))}</span>
          </div>
          <div class="footnote">Chỉ gồm phiếu có chi phí thực tế và ngày trả — nguồn từ module Sửa chữa.</div>
        </div>
      </body>
    </html>`)
  printWindow.document.close()
  printWindow.print()
  message.success('Đang mở cửa sổ in')
}

export function exportRevenueExcel(rows, totalCost = 0) {
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  const headers = ['STT', 'Ngày trả', 'Nội dung', 'Công trình', 'Hệ thống', 'Thiết bị', 'Chi phí']
  const csvRows = rows.map((repair, index) => [
    index + 1,
    repair.actual_return_date ? dayjs(repair.actual_return_date).format('DD/MM/YYYY') : '',
    getRevenueTitle(repair),
    repair.building_name || repair.equipment?.building?.name || '',
    repair.system_type_name || repair.equipment?.system_type?.name || '',
    repair.equipment_name || repair.equipment?.name || '',
    Number(repair.actual_cost || 0),
  ])
  const sumRow = ['', '', '', '', '', 'Tổng chi phí', totalCost]
  const csvContent = [
    '\uFEFF',
    headers.map((h) => `"${h}"`).join(','),
    ...csvRows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')),
    sumRow.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','),
  ].join('\n')

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.setAttribute('href', url)
  link.setAttribute('download', `Doanh_thu_sua_chua_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
  message.success('Xuất file Excel thành công!')
}
