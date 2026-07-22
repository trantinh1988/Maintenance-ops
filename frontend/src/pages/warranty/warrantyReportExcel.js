import dayjs from 'dayjs'
import { COMPANY_NAME, COMPANY_HOTLINE } from '../assignments/exportReportUtils'
import { buildWarrantyReportPayload } from './warrantyReportData'

const BORDER = {
  top: { style: 'thin', color: { rgb: 'FFD9D9D9' } },
  bottom: { style: 'thin', color: { rgb: 'FFD9D9D9' } },
  left: { style: 'thin', color: { rgb: 'FFD9D9D9' } },
  right: { style: 'thin', color: { rgb: 'FFD9D9D9' } },
}

const metaCell = (value, opts = {}) => ({
  v: value ?? '',
  t: typeof value === 'number' ? 'n' : 's',
  s: {
    font: {
      sz: opts.sz || 11,
      bold: !!opts.bold,
      color: opts.color ? { rgb: opts.color } : undefined,
    },
    alignment: { horizontal: 'left', vertical: 'center' },
  },
})

const headerCell = (value) => ({
  v: value ?? '',
  t: 's',
  s: {
    font: { sz: 10, bold: true, color: { rgb: 'FFFFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    fill: { patternType: 'solid', fgColor: { rgb: 'FF1F4E79' } },
    border: BORDER,
  },
})

const dataCell = (value, rowIndex, opts = {}) => ({
  v: value ?? '',
  t: typeof value === 'number' ? 'n' : 's',
  s: {
    font: { sz: 10, bold: !!opts.bold },
    alignment: {
      horizontal: opts.align || 'left',
      vertical: 'center',
      wrapText: true,
    },
    fill: {
      patternType: 'solid',
      fgColor: { rgb: opts.fill || (rowIndex % 2 === 0 ? 'FFFAFAFA' : 'FFFFFFFF') },
    },
    border: BORDER,
  },
})

const statusFill = (status) => {
  if (status === 'in_warranty') return 'FFF6FFED'
  if (status === 'expiring_soon') return 'FFFFF7E6'
  if (status === 'expired') return 'FFFFF1F0'
  if (status === 'not_started') return 'FFF5F5F5'
  return null
}

const buildListSheet = (payload) => {
  const columns = payload.excelColumns
  const colCount = columns.length
  const metaLines = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(`Hotline: ${COMPANY_HOTLINE}`)],
    [metaCell(payload.title, { bold: true, sz: 12 })],
    ...payload.metaItems.map((item) => [metaCell(`${item.label}: ${item.value}`)]),
    [],
  ]

  const headerRow = columns.map((col) => headerCell(col.label))
  const dataRows = payload.rows.map((row, rowIndex) =>
    columns.map((col) => {
      const fill = col.key === 'statusLabel' ? statusFill(row.status) : null
      return dataCell(row[col.key], rowIndex, {
        align: col.align || 'left',
        fill: fill || undefined,
        bold: col.key === 'name',
      })
    }),
  )

  const sumRow = columns.map((_, i) => {
    if (i === 0) {
      return dataCell(`Tổng cộng (${payload.rows.length} công trình)`, payload.rows.length, {
        bold: true,
        fill: 'FFE8F0FE',
      })
    }
    return dataCell('', payload.rows.length, { fill: 'FFE8F0FE' })
  })

  const sheetData = [...metaLines, headerRow, ...dataRows, sumRow]
  const metaRowCount = metaLines.length
  const merges = Array.from({ length: metaRowCount - 1 }, (_, r) => ({
    s: { r, c: 0 },
    e: { r, c: Math.max(colCount - 1, 0) },
  }))

  return {
    sheetData,
    merges,
    cols: columns.map((c) => ({ wch: c.width })),
    rows: [
      { hpt: 22 },
      ...Array.from({ length: metaRowCount - 2 }, () => ({ hpt: 16 })),
      { hpt: 8 },
      { hpt: 22 },
      ...payload.rows.map(() => ({ hpt: 18 })),
      { hpt: 20 },
    ],
  }
}

const buildAggSheet = (title, groups) => {
  const data = [
    [metaCell(title, { bold: true, sz: 12, color: 'FF1F4E79' })],
    [],
    [headerCell('Nhóm'), headerCell('Số dòng')],
    ...(groups || []).map((g, i) => [
      dataCell(g.name || '—', i),
      dataCell(g.count, i, { align: 'center' }),
    ]),
  ]
  const total = (groups || []).reduce((s, g) => s + (g.count || 0), 0)
  data.push([
    dataCell('Tổng', groups?.length || 0, { bold: true, fill: 'FFE8F0FE' }),
    dataCell(total, groups?.length || 0, { align: 'center', bold: true, fill: 'FFE8F0FE' }),
  ])
  return {
    data,
    cols: [{ wch: 28 }, { wch: 12 }],
  }
}

export const exportWarrantyExcel = async ({ items, filterLabels = {} } = {}) => {
  const payload = buildWarrantyReportPayload({ items, filterLabels })
  if (!payload.rows.length) {
    return { ok: false, reason: 'empty' }
  }

  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()

  const list = buildListSheet(payload)
  const wsList = XLSX.utils.aoa_to_sheet(list.sheetData)
  wsList['!merges'] = list.merges
  wsList['!cols'] = list.cols
  wsList['!rows'] = list.rows
  XLSX.utils.book_append_sheet(wb, wsList, 'Danh sách')

  const statusSheet = buildAggSheet('Tổng hợp theo trạng thái', payload.summary.byStatus)
  const wsStatus = XLSX.utils.aoa_to_sheet(statusSheet.data)
  wsStatus['!cols'] = statusSheet.cols
  XLSX.utils.book_append_sheet(wb, wsStatus, 'Theo trạng thái')

  const warrantySheet = buildAggSheet('Tổng hợp theo thời gian BH', payload.summary.byWarranty)
  const wsWarranty = XLSX.utils.aoa_to_sheet(warrantySheet.data)
  wsWarranty['!cols'] = warrantySheet.cols
  XLSX.utils.book_append_sheet(wb, wsWarranty, 'Theo thời gian BH')

  const filename = `CongTrinhBaoHanh_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`
  XLSX.writeFile(wb, filename)

  return {
    ok: true,
    filename,
    count: payload.rows.length,
  }
}
