import dayjs from 'dayjs'
import { message } from 'antd'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../../../utils/reportLogo'
import {
  getEmployeeNamesText,
  getConstructionStatusLabel,
  getConstructionTimelineProgress,
} from '../../../utils/constructionWorkDisplayUtils'

const DATE_FMT = 'DD/MM/YYYY HH:mm'

function formatDateLines(startDate, endDate, separator = '\n') {
  const start = startDate && dayjs(startDate).isValid() ? dayjs(startDate).format(DATE_FMT) : null
  const end = endDate && dayjs(endDate).isValid() ? dayjs(endDate).format(DATE_FMT) : null
  if (start && end) return `${start}${separator}${end}`
  if (start) return start
  if (end) return end
  return '-'
}

function formatTimelineLabel(item) {
  if (item.status === 'completed') return '100%'
  if (!item.start_date || !item.end_date) return '-'
  return `${getConstructionTimelineProgress(
    item.start_date,
    item.end_date,
    item.status,
    item.excluded_dates
  )}%`
}

function buildExportRows(constructionWorks, users, dateSeparator = '\n') {
  return constructionWorks.map((item, index) => [
    index + 1,
    item.name || '-',
    item.building_name || '-',
    item.system || '-',
    formatDateLines(item.start_date, item.end_date, dateSeparator),
    formatTimelineLabel(item),
    item.leader_name || '-',
    getEmployeeNamesText(item, users),
    getConstructionStatusLabel(item.status),
  ])
}

const EXPORT_HEADERS = [
  'STT',
  'Mã Công Trình',
  'Công trình',
  'Hệ thống',
  'Thời gian',
  'Timeline',
  'Người phụ trách',
  'Nhân viên',
  'Trạng thái',
]

export function exportConstructionWorkExcel(constructionWorks, users) {
  if (constructionWorks.length === 0) {
    message.warning('Không có dữ liệu để xuất')
    return
  }

  try {
    const rows = buildExportRows(constructionWorks, users, ' | ')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'

    const csvContent = [
      `"${companyName}"`,
      `"Hotline: ${hotline}"`,
      '"DANH SÁCH CÔNG VIỆC THI CÔNG"',
      `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
      '',
      EXPORT_HEADERS.join(','),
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

    const rowsHtml = constructionWorks
      .map((item, index) => {
        const timeHtml = formatDateLines(item.start_date, item.end_date, '<br/>')
        return `
          <tr>
            <td>${index + 1}</td>
            <td>${item.name || '-'}</td>
            <td>${item.building_name || '-'}</td>
            <td>${item.system || '-'}</td>
            <td class="date-cell">${timeHtml}</td>
            <td>${formatTimelineLabel(item)}</td>
            <td>${item.leader_name || '-'}</td>
            <td>${getEmployeeNamesText(item, users)}</td>
            <td>${getConstructionStatusLabel(item.status)}</td>
          </tr>
        `
      })
      .join('')

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Danh sách công việc thi công</title>
        <style>
          @page { margin: 15mm; size: landscape; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; font-size: 11px; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: fixed; }
          th, td { border: 1px solid #ddd; padding: 5px 4px; text-align: left; font-size: 9px; vertical-align: top; }
          th { background-color: #667eea; color: white; font-weight: bold; white-space: nowrap; }
          td { overflow: hidden; text-overflow: ellipsis; word-break: break-word; white-space: normal; }
          .date-cell { white-space: nowrap; line-height: 1.35; }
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
              <th style="width: 10%;">Mã Công Trình</th>
              <th style="width: 14%;">Công trình</th>
              <th style="width: 10%;">Hệ thống</th>
              <th style="width: 14%;">Thời gian</th>
              <th style="width: 7%;">Timeline</th>
              <th style="width: 12%;">Người phụ trách</th>
              <th style="width: 16%;">Nhân viên</th>
              <th style="width: 10%;">Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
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
