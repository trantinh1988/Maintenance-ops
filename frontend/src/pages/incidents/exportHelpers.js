import { message } from 'antd'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../../utils/reportLogo'
import {
  labelIncidentPriority,
  labelIncidentStatus,
} from '../../constants/incidentRepairLabels'
import { formatDateTime } from './utils'

const COMPANY_NAME = 'Công Ty TNHH TV TM DV Gia Bảo'
const HOTLINE = '028 6264 8569'

function mapIncidentRows(incidents) {
  return incidents.map((item, index) => [
    index + 1,
    item.reported_at ? dayjs(item.reported_at).format('DD/MM/YYYY HH:mm') : '',
    item.title || '',
    item.building_name || '',
    item.system_type_name || '',
    labelIncidentStatus(item.status),
    labelIncidentPriority(item.priority),
    item.error_description || '',
  ])
}

export function exportIncidentsListExcel(incidents = []) {
  if (!incidents.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }

  try {
    const headers = [
      'STT',
      'Thời gian báo',
      'Mã Sự Cố',
      'Công trình',
      'Hệ thống',
      'Trạng thái',
      'Mức độ',
      'Mô tả lỗi',
    ]
    const rows = mapIncidentRows(incidents)
    const csvContent = [
      `"${COMPANY_NAME}"`,
      `"Hotline: ${HOTLINE}"`,
      '"DANH SÁCH SỰ CỐ"',
      `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
      '',
      headers.join(','),
      ...rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')),
    ].join('\n')

    const blob = new Blob([`\ufeff${csvContent}`], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)
    link.setAttribute('href', url)
    link.setAttribute('download', `Danh_sach_su_co_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
    link.style.visibility = 'hidden'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    message.success('Xuất file Excel thành công!')
  } catch (error) {
    message.error('Lỗi khi xuất file Excel')
    console.error(error)
  }
}

export async function printIncidentsList(incidents = []) {
  if (!incidents.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }

  try {
    const printWindow = window.open('', '_blank')
    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName: COMPANY_NAME,
      hotline: HOTLINE,
      title: 'DANH SÁCH SỰ CỐ',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
    })

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Danh sách sự cố</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; font-size: 11px; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; font-size: 10px; white-space: nowrap; }
          th { background-color: #0958d9; color: white; font-weight: bold; }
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
              <th style="width: 5%;">STT</th>
              <th style="width: 12%;">Thời gian báo</th>
              <th style="width: 15%;">Mã Sự Cố</th>
              <th style="width: 12%;">Công trình</th>
              <th style="width: 10%;">Hệ thống</th>
              <th style="width: 10%;">Trạng thái</th>
              <th style="width: 8%;">Mức độ</th>
              <th style="width: 28%;">Mô tả lỗi</th>
            </tr>
          </thead>
          <tbody>
            ${incidents
              .map(
                (item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${item.reported_at ? formatDateTime(item.reported_at) : ''}</td>
                <td>${item.title || ''}</td>
                <td>${item.building_name || ''}</td>
                <td>${item.system_type_name || ''}</td>
                <td>${labelIncidentStatus(item.status)}</td>
                <td>${labelIncidentPriority(item.priority)}</td>
                <td>${(item.error_description || '').substring(0, 80)}${(item.error_description || '').length > 80 ? '...' : ''}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
        <div class="footer">
          <p>Trang 1 | Tổng số sự cố: ${incidents.length}</p>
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
