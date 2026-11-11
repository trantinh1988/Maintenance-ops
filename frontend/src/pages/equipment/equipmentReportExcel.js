import dayjs from 'dayjs'
import { COMPANY_NAME, COMPANY_HOTLINE } from '../assignments/exportReportUtils'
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

const buildListSheetData = (payload) => {
  const colCount = EXCEL_COLUMNS.length
  const metaLines = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(`Hotline: ${COMPANY_HOTLINE}`)],
    [metaCell('BÁO CÁO DANH SÁCH THIẾT BỊ', { bold: true, sz: 12 })],
    ...payload.metaItems.map((item) => [metaCell(`${item.label}: ${item.value}`)]),
    [],
  ]

  const headerRow = EXCEL_COLUMNS.map((col) => headerCell(col.label))
  const dataRows = payload.rows.map((row, rowIndex) => {
    const fill = statusFill(row.status)
    return EXCEL_COLUMNS.map((col) => {
      const value = row[col.key]
      return dataCell(value, rowIndex, {
        align: col.align || 'left',
        fill: col.key === 'statusLabel' && fill ? fill : undefined,
        bold: col.key === 'name',
      })
    })
  })

  const qtyIndex = EXCEL_COLUMNS.findIndex((c) => c.key === 'quantity')
  const sumRow = EXCEL_COLUMNS.map((col, i) => {
    if (i === 0) {
      return dataCell(`Tổng cộng (${payload.rows.length} dòng)`, payload.rows.length, {
        bold: true,
        fill: 'FFE8F0FE',
      })
    }
    if (i === qtyIndex) {
      return dataCell(payload.summary.totalQuantity, payload.rows.length, {
        align: 'center',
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
    e: { r, c: colCount - 1 },
  }))

  return {
    sheetData,
    merges,
    metaRowCount,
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

const buildAggSheet = (title, groups) => {
  const data = [
    [metaCell(title, { bold: true, sz: 12, color: 'FF1F4E79' })],
    [],
    [headerCell('Nhóm'), headerCell('Số dòng'), headerCell('Số lượng')],
    ...(groups || []).map((g, i) => [
      dataCell(g.name || g.label || '—', i),
      dataCell(g.count, i, { align: 'center' }),
      dataCell(g.quantity, i, { align: 'center' }),
    ]),
  ]
  const totalCount = (groups || []).reduce((s, g) => s + (g.count || 0), 0)
  const totalQty = (groups || []).reduce((s, g) => s + (g.quantity || 0), 0)
  data.push([
    dataCell('Tổng', groups?.length || 0, { bold: true, fill: 'FFE8F0FE' }),
    dataCell(totalCount, groups?.length || 0, { align: 'center', bold: true, fill: 'FFE8F0FE' }),
    dataCell(totalQty, groups?.length || 0, { align: 'center', bold: true, fill: 'FFE8F0FE' }),
  ])
  return {
    data,
    cols: [{ wch: 28 }, { wch: 12 }, { wch: 12 }],
  }
}

/** Sheet "Tổng hợp công trình": công trình × hệ thống (số lượng / "Thiếu"). */
const buildCoverageSheet = (payload, coverage) => {
  const headers = ['STT', 'Công trình', 'Khu vực', ...coverage.systems.map((s) => s.name), 'Tổng', 'Hệ thống thiếu thiết bị']
  const colCount = headers.length
  const metaLines = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(`Hotline: ${COMPANY_HOTLINE}`)],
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

  const list = buildListSheetData(payload)
  const wsList = XLSX.utils.aoa_to_sheet(list.sheetData)
  wsList['!merges'] = list.merges
  wsList['!cols'] = list.cols
  wsList['!rows'] = list.rows
  XLSX.utils.book_append_sheet(wb, wsList, 'Danh sách')

  const statusSheet = buildAggSheet('Tổng hợp theo tình trạng', payload.summary.byStatus)
  const wsStatus = XLSX.utils.aoa_to_sheet(statusSheet.data)
  wsStatus['!cols'] = statusSheet.cols
  XLSX.utils.book_append_sheet(wb, wsStatus, 'Theo tình trạng')

  const systemSheet = buildAggSheet('Tổng hợp theo hệ thống', payload.summary.bySystem)
  const wsSystem = XLSX.utils.aoa_to_sheet(systemSheet.data)
  wsSystem['!cols'] = systemSheet.cols
  XLSX.utils.book_append_sheet(wb, wsSystem, 'Theo hệ thống')

  const zoneSheet = buildAggSheet('Tổng hợp theo khu vực', payload.summary.byZone)
  const wsZone = XLSX.utils.aoa_to_sheet(zoneSheet.data)
  wsZone['!cols'] = zoneSheet.cols
  XLSX.utils.book_append_sheet(wb, wsZone, 'Theo khu vực')

  const filename = `${coverage ? 'ThietBiTheoCongTrinh' : 'DanhSachThietBi'}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`
  XLSX.writeFile(wb, filename)

  return {
    ok: true,
    filename,
    count: payload.rows.length,
    quantity: payload.summary.totalQuantity,
  }
}
