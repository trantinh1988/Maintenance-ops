import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../../utils/reportLogo'
import { computeStatus, getDisplayStatus, getWarrantyLabel } from './utils'

const COMPANY_NAME = 'Công Ty TNHH TV TM DV Gia Bảo'
const HOTLINE = '028 6264 8569'

function sortByName(projects) {
  return [...projects].sort((a, b) => {
    const nameA = (a.name || '').toLowerCase()
    const nameB = (b.name || '').toLowerCase()
    return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
  })
}

function buildTableRows(projects, useDisplayStatus = false) {
  return projects.map((item, index) => {
    const status = useDisplayStatus
      ? getDisplayStatus(item.start_date, item.end_date)
      : computeStatus(item.start_date, item.end_date)
    const warrantyLabel = getWarrantyLabel(item.warranty_months)
    return {
      index: index + 1,
      code: item.code || '',
      name: item.name || '',
      address: item.address || '',
      content: item.content || '',
      warrantyLabel,
      startDate: item.start_date ? dayjs(item.start_date).format('DD/MM/YYYY') : '',
      endDate: item.end_date ? dayjs(item.end_date).format('DD/MM/YYYY') : '',
      statusLabel: status.label,
    }
  })
}

export async function printWarrantyProjects(projects) {
  const sorted = sortByName(projects)
  const rows = buildTableRows(sorted)

  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    throw new Error('POPUP_BLOCKED')
  }

  const logoHtml = await loadLogoHTML()
  const headerHtml = await generateHeaderHTML({
    companyName: COMPANY_NAME,
    hotline: HOTLINE,
    title: 'DANH SÁCH CÔNG TRÌNH BẢO HÀNH',
    exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
  })

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Danh sách Công trình bảo hành</title>
      <meta charset="UTF-8" />
      <style>
        @page { margin: 20mm; }
        body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
        ${getHeaderCSS(!!logoHtml)}
        table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 12px; table-layout: auto; }
        th, td { border: 1px solid #ddd; padding: 8px; text-align: left; white-space: nowrap; }
        th { background-color: #667eea; color: white; }
        td { max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
        tr:nth-child(even) { background-color: #f9f9f9; }
      </style>
    </head>
    <body>
      ${headerHtml}
      <table>
        <thead>
          <tr>
            <th>STT</th>
            <th>Mã Công Trình</th>
            <th>Tên Công Trình</th>
            <th>Địa Chỉ</th>
            <th>Nội Dung</th>
            <th>Thời Gian BH</th>
            <th>Ngày Bắt Đầu</th>
            <th>Ngày Kết Thúc</th>
            <th>Trạng Thái</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (row) => `
            <tr>
              <td>${row.index}</td>
              <td>${row.code}</td>
              <td>${row.name}</td>
              <td>${row.address}</td>
              <td>${row.content ? String(row.content).replace(/\n/g, '<br/>') : ''}</td>
              <td>${row.warrantyLabel}</td>
              <td>${row.startDate}</td>
              <td>${row.endDate}</td>
              <td>${row.statusLabel}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </body>
    </html>
  `)
  printWindow.document.close()
  printWindow.focus()
  printWindow.print()
}

export function exportWarrantyProjectsCsv(projects) {
  const sorted = sortByName(projects)
  const rows = buildTableRows(sorted)
  const headers = [
    'STT',
    'Mã Công Trình',
    'Tên Công Trình',
    'Địa Chỉ',
    'Nội Dung',
    'Thời Gian Bảo Hành',
    'Ngày Bắt Đầu',
    'Ngày Kết Thúc',
    'Trạng Thái',
  ]

  const csvContent = [
    `"${COMPANY_NAME}"`,
    `"Hotline: ${HOTLINE}"`,
    '"BÁO CÁO DANH SÁCH CÔNG TRÌNH BẢO HÀNH"',
    `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
    '',
    headers.join(','),
    ...rows.map((row) =>
      [row.index, row.code, row.name, row.address, row.content, row.warrantyLabel, row.startDate, row.endDate, row.statusLabel]
        .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
        .join(',')
    ),
  ].join('\n')

  const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  const filename = `warranty_projects_${dayjs().format('YYYYMMDD_HHmmss')}.csv`
  link.setAttribute('href', url)
  link.setAttribute('download', filename)
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export async function exportWarrantyProjectsPdf(projects) {
  const sorted = sortByName(projects)
  const rows = buildTableRows(sorted)

  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    throw new Error('POPUP_BLOCKED')
  }

  const logoHtml = await loadLogoHTML()
  const headerHtml = await generateHeaderHTML({
    companyName: COMPANY_NAME,
    hotline: HOTLINE,
    title: 'BÁO CÁO DANH SÁCH CÔNG TRÌNH BẢO HÀNH',
    exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
  })

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Báo cáo Công trình Bảo hành</title>
      <meta charset="UTF-8" />
      <style>
        @page { margin: 20mm; }
        body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
        ${getHeaderCSS(!!logoHtml)}
        table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 11px; table-layout: auto; }
        th, td { border: 1px solid #ddd; padding: 6px; text-align: left; white-space: nowrap; }
        th { background-color: #667eea; color: white; }
        td { max-width: 280px; overflow: hidden; text-overflow: ellipsis; }
        tr:nth-child(even) { background-color: #f9f9f9; }
        .text-multiline { white-space: pre-wrap; word-wrap: break-word; }
      </style>
    </head>
    <body>
      ${headerHtml}
      <table>
        <thead>
          <tr>
            <th>STT</th>
            <th>Mã Công Trình</th>
            <th>Tên Công Trình</th>
            <th>Địa Chỉ</th>
            <th>Nội Dung</th>
            <th>Thời Gian BH</th>
            <th>Ngày Bắt Đầu</th>
            <th>Ngày Kết Thúc</th>
            <th>Trạng Thái</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (row) => `
            <tr>
              <td>${row.index}</td>
              <td>${row.code}</td>
              <td>${row.name}</td>
              <td>${row.address}</td>
              <td class="text-multiline">${row.content ? String(row.content).replace(/\n/g, '<br/>') : ''}</td>
              <td>${row.warrantyLabel}</td>
              <td>${row.startDate}</td>
              <td>${row.endDate}</td>
              <td>${row.statusLabel}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </body>
    </html>
  `)
  printWindow.document.close()
  printWindow.focus()
  printWindow.print()
}
