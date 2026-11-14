import dayjs from 'dayjs'
import { COMPANY_NAME, companyContactLine } from '../assignments/exportReportUtils'
import { downloadXlsxWorkbook } from '../../utils/xlsxDownload'
import {
  EQUIPMENT_EXPORT_COLUMNS,
  buildEquipmentReportPayload,
} from './equipmentReportData'

const EXCEL_COLUMNS = EQUIPMENT_EXPORT_COLUMNS.filter((c) => c.excel)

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
  if (status === 'active') return 'FFF6FFED'
  if (status === 'error') return 'FFFFF1F0'
  if (status === 'inactive') return 'FFF5F5F5'
  if (status === 'maintenance') return 'FFFFFBE6'
  if (status === 'warranty') return 'FFE6FFFB'
  return null
}

const SUM_FILL = 'FFE8F0FE'

const buildListSheetData = (payload) => {
  const colCount = EXCEL_COLUMNS.length
  const metaLines = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(companyContactLine())],
    [metaCell('BÁO CÁO DANH SÁCH THIẾT BỊ', { bold: true, sz: 12 })],
    ...payload.metaItems.map((item) => [metaCell(`${item.label}: ${item.value}`)]),
    [],
  ]

  const headerRow = EXCEL_COLUMNS.map((col) => headerCell(col.label))
  const dataRows = payload.rows.map((row, rowIndex) => {
    const fill = statusFill(row.status)
    return EXCEL_COLUMNS.map((col) => {
      const raw = row[col.key]
      // Ô trống thật (không ghi "—") để lọc / sắp xếp trong Excel dễ hơn
      const value = raw === '—' ? '' : raw
      return dataCell(value, rowIndex, {
        align: col.align || 'left',
        fill: col.key === 'statusLabel' && fill ? fill : undefined,
        bold: col.key === 'name',
      })
    })
  })

  const qtyIndex = EXCEL_COLUMNS.findIndex((c) => c.key === 'quantity')
  const n = payload.rows.length
  const sumRow = EXCEL_COLUMNS.map((col, i) => {
    if (i === 0) return dataCell(`Tổng cộng (${n} dòng)`, n, { bold: true, fill: SUM_FILL })
    if (i === qtyIndex) {
      return dataCell(payload.summary.totalQuantity, n, { align: 'center', bold: true, fill: SUM_FILL })
    }
    return dataCell('', n, { fill: SUM_FILL })
  })

  const sheetData = [...metaLines, headerRow, ...dataRows, sumRow]
  const metaRowCount = metaLines.length
  const merges = [
    ...Array.from({ length: metaRowCount - 1 }, (_, r) => ({ s: { r, c: 0 }, e: { r, c: colCount - 1 } })),
    // "Tổng cộng" chiếm các cột trước SL
    ...(qtyIndex > 1
      ? [{ s: { r: sheetData.length - 1, c: 0 }, e: { r: sheetData.length - 1, c: qtyIndex - 1 } }]
      : []),
  ]

  return {
    sheetData,
    merges,
    headerRow: metaRowCount,
    lastDataRow: metaRowCount + n,
    colCount,
    cols: EXCEL_COLUMNS.map((c) => ({ wch: c.width })),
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

/** Một sheet "Tổng hợp": 3 bảng xếp chồng — tình trạng, hệ thống, công trình. */
const buildSummarySheet = (payload) => {
  const { summary } = payload
  const COLS = 5
  const data = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell('TỔNG HỢP THIẾT BỊ', { bold: true, sz: 12 })],
    ...payload.metaItems.map((item) => [metaCell(`${item.label}: ${item.value}`)]),
    [],
  ]
  const merges = Array.from({ length: data.length - 1 }, (_, r) => ({ s: { r, c: 0 }, e: { r, c: COLS - 1 } }))

  const table = (title, headers, rows, totals) => {
    merges.push({ s: { r: data.length, c: 0 }, e: { r: data.length, c: COLS - 1 } })
    data.push([metaCell(title, { bold: true, sz: 12, color: 'FF1F4E79' })])
    data.push(headers.map(headerCell))
    rows.forEach((cells, i) => {
      data.push(cells.map((v, c) => dataCell(v, i, { align: c === 0 || (c === 1 && headers.length > 4) ? 'left' : 'center' })))
    })
    if (totals) {
      data.push(totals.map((v, c) => dataCell(v, rows.length, { bold: true, fill: SUM_FILL, align: c === 0 ? 'left' : 'center' })))
    }
    data.push([])
  }

  const pct = (q) => (summary.totalQuantity ? `${Math.round((q / summary.totalQuantity) * 1000) / 10}%` : '')

  table(
    'Theo tình trạng',
    ['Tình trạng', 'Số dòng', 'Số lượng', 'Tỉ lệ SL'],
    summary.byStatus.map((s) => [s.label, s.count, s.quantity, pct(s.quantity)]),
    ['Tổng', summary.totalRows, summary.totalQuantity, '100%'],
  )
  table(
    'Theo hệ thống',
    ['Hệ thống', 'Số dòng', 'Số lượng', 'Tỉ lệ SL'],
    [...summary.bySystem]
      .sort((a, b) => b.quantity - a.quantity)
      .map((g) => [g.name, g.count, g.quantity, pct(g.quantity)]),
    ['Tổng', summary.totalRows, summary.totalQuantity, '100%'],
  )
  table(
    'Theo công trình',
    ['Công trình', 'Khu vực', 'Số dòng', 'Số lượng', 'Lỗi / bảo trì'],
    summary.byBuilding.map((g) => [g.name, g.zoneName, g.count, g.quantity, g.attention || '']),
    [
      `Tổng (${summary.byBuilding.length} công trình)`,
      '',
      summary.totalRows,
      summary.totalQuantity,
      summary.byBuilding.reduce((s, g) => s + (g.attention || 0), 0) || '',
    ],
  )

  return { data, merges, cols: [{ wch: 34 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 14 }] }
}

/** Sheet "Tổng hợp công trình": công trình × hệ thống (số lượng / "Thiếu"). */
const buildCoverageSheet = (payload, coverage) => {
  const headers = ['STT', 'Công trình', 'Khu vực', ...coverage.systems.map((s) => s.name), 'Tổng', 'Hệ thống thiếu thiết bị']
  const colCount = headers.length
  const metaLines = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(companyContactLine())],
    [metaCell('TỔNG HỢP THIẾT BỊ THEO CÔNG TRÌNH', { bold: true, sz: 12 })],
    ...payload.metaItems.map((item) => [metaCell(`${item.label}: ${item.value}`)]),
    [metaCell('"Thiếu" = hệ thống có HĐ bảo trì nhưng chưa khai báo thiết bị.', { color: 'FF8C8C8C' })],
    [],
  ]
  const body = coverage.body.map((r, i) => [
    dataCell(i + 1, i, { align: 'center' }),
    dataCell(r.buildingName, i, { bold: true }),
    dataCell(r.zoneName, i),
    ...r.cells.map((c) =>
      dataCell(c.value, i, {
        align: 'center',
        fill: c.kind === 'missing' ? 'FFFFF1F0' : undefined,
      }),
    ),
    dataCell(r.total, i, { align: 'center', bold: true }),
    dataCell(r.missing, i, { fill: r.missing ? 'FFFFF1F0' : undefined }),
  ])
  const n = coverage.body.length
  const totalRow = [
    dataCell(`Tổng cộng (${n} công trình)`, n, { bold: true, fill: 'FFE8F0FE' }),
    dataCell('', n, { fill: 'FFE8F0FE' }),
    dataCell('', n, { fill: 'FFE8F0FE' }),
    ...coverage.systemTotals.map((v) => dataCell(v, n, { align: 'center', bold: true, fill: 'FFE8F0FE' })),
    dataCell(coverage.total, n, { align: 'center', bold: true, fill: 'FFE8F0FE' }),
    dataCell(
      coverage.missingBuildings ? `${coverage.missingBuildings} công trình thiếu` : '',
      n,
      { bold: true, fill: 'FFE8F0FE' },
    ),
  ]
  const sheetData = [...metaLines, headers.map(headerCell), ...body, totalRow]
  const metaRowCount = metaLines.length
  const merges = [
    ...Array.from({ length: metaRowCount - 1 }, (_, r) => ({ s: { r, c: 0 }, e: { r, c: colCount - 1 } })),
    { s: { r: sheetData.length - 1, c: 0 }, e: { r: sheetData.length - 1, c: 2 } },
  ]
  return {
    sheetData,
    merges,
    cols: [{ wch: 6 }, { wch: 30 }, { wch: 18 }, ...coverage.systems.map(() => ({ wch: 12 })), { wch: 10 }, { wch: 30 }],
  }
}

/**
 * Xuất file Excel thật (.xlsx) — sheet danh sách + các sheet tổng hợp.
 */
export const exportEquipmentExcel = async ({
  items,
  resolveZoneCategory,
  filterLabels = {},
  scope = 'filtered',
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

  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()

  if (coverage?.body?.length) {
    const cov = buildCoverageSheet(payload, coverage)
    const wsCov = XLSX.utils.aoa_to_sheet(cov.sheetData)
    wsCov['!merges'] = cov.merges
    wsCov['!cols'] = cov.cols
    XLSX.utils.book_append_sheet(wb, wsCov, 'Tổng hợp công trình')
  }

  if (payload.rows.length) {
    const list = buildListSheetData(payload)
    const wsList = XLSX.utils.aoa_to_sheet(list.sheetData)
    wsList['!merges'] = list.merges
    wsList['!cols'] = list.cols
    wsList['!rows'] = list.rows
    // Bộ lọc trên hàng tiêu đề
    wsList['!autofilter'] = {
      ref: XLSX.utils.encode_range({ s: { r: list.headerRow, c: 0 }, e: { r: list.lastDataRow, c: list.colCount - 1 } }),
    }
    XLSX.utils.book_append_sheet(wb, wsList, 'Danh sách')

    const sum = buildSummarySheet(payload)
    const wsSum = XLSX.utils.aoa_to_sheet(sum.data)
    wsSum['!merges'] = sum.merges
    wsSum['!cols'] = sum.cols
    XLSX.utils.book_append_sheet(wb, wsSum, 'Tổng hợp')
  }

  const filename = `${coverage ? 'ThietBiTheoCongTrinh' : 'DanhSachThietBi'}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`
  await downloadXlsxWorkbook(XLSX, wb, filename)

  return {
    ok: true,
    filename,
    count: payload.rows.length,
    quantity: payload.summary.totalQuantity,
  }
}
