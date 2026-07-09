import dayjs from 'dayjs'
import { message } from 'antd'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../../../utils/reportLogo'
import {
  formatDateRange,
  getEmployeeNamesText,
  getConstructionStatusLabel,
} from '../../../utils/constructionWorkDisplayUtils'

export function exportConstructionWorkExcel(constructionWorks, users) {
  if (constructionWorks.length === 0) {
    message.warning('Không có dữ liệu để xuất')
    return
  }

  try {
    const headers = [
      'STT',
      'Thời gian',
      'Tên công việc',
      'Công trình',
      'Hệ thống',
      'Người phụ trách',
      'Nhân viên',
      'Trạng thái',
    ]

    const rows = constructionWorks.map((item, index) => [
      index + 1,
      formatDateRange(item.start_date, item.end_date),
      item.name || '-',
      item.building_name || '-',
      item.system || '-',
      item.leader_name || '-',
      getEmployeeNamesText(item, users),
      getConstructionStatusLabel(item.status),
    ])

    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'

    const csvContent = [
      `"${companyName}"`,
      `"Hotline: ${hotline}"`,
      '"DANH SÁCH CÔNG VIỆC THI CÔNG"',
      `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
      '',
      headers.join(','),
      ...rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')),
    ].join('\n')

    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)
    link.setAttribute('href', url)
    link.setAttribute('download', `DanhSachCongViecThiCong_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
    link.style.visibility = 'hidden'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    message.success('Xuất file Excel thành công!')
  } catch (error) {
    message.error('Lỗi khi xuất file Excel')
    console.error(error)
  }
}

export async function exportConstructionWorkPDF(constructionWorks, users) {
  if (constructionWorks.length === 0) {
    message.warning('Không có dữ liệu để xuất')
    return
  }

  try {
    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'

    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'DANH SÁCH CÔNG VIỆC THI CÔNG',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
    })

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Danh sách công việc thi công</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; font-size: 11px; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; font-size: 10px; white-space: nowrap; }
          th { background-color: #667eea; color: white; font-weight: bold; }
          td { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 10px; padding: 10px 20px; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <table>
          <thead>
            <tr>
              <th style="width: 4%;">STT</th>
              <th style="width: 18%;">Thời gian</th>
              <th style="width: 14%;">Tên công việc</th>
              <th style="width: 12%;">Công trình</th>
              <th style="width: 10%;">Hệ thống</th>
              <th style="width: 10%;">Người phụ trách</th>
              <th style="width: 14%;">Nhân viên</th>
              <th style="width: 8%;">Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            ${constructionWorks
              .map(
                (item, index) => `
                <tr>
                  <td>${index + 1}</td>
                  <td>${formatDateRange(item.start_date, item.end_date)}</td>
                  <td>${item.name || '-'}</td>
                  <td>${item.building_name || '-'}</td>
                  <td>${item.system || '-'}</td>
                  <td>${item.leader_name || '-'}</td>
                  <td>${getEmployeeNamesText(item, users)}</td>
                  <td>${getConstructionStatusLabel(item.status)}</td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
        <div class="footer">
          <p>Trang 1 | Tổng số bản ghi: ${constructionWorks.length}</p>
        </div>
      </body>
      </html>
    `)

    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 250)
    message.success('Đang mở cửa sổ in PDF...')
  } catch (error) {
    message.error('Lỗi khi xuất file PDF')
    console.error(error)
  }
}
