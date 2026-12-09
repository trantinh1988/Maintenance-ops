import dayjs from 'dayjs'
import { generateHeaderHTML } from './reportLogo'
import { downloadXlsxWorkbook } from './xlsxDownload'
import {
  COMPANY_NAME,
  COMPANY_HOTLINE,
  companyContactLine,
  escapeHtml,
  buildListReportHtml,
  openPrintHtml,
} from '../pages/assignments/exportReportUtils'

const LOGO_LAYOUT_CSS = `
  .header-top { display: flex; align-items: center; margin-bottom: 8px; }
  .header .logo-container { flex-shrink: 0; margin-right: 16px; }
  .header .logo { max-width: 75px; max-height: 40px; object-fit: contain; display: block; }
  .header .header-info { flex: 1; text-align: left; }
  .header .header-content { text-align: center; }
`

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

const cellClass = (col) => (col.key === 'stt' || col.align === 'center' || col.align === 'right' ? 'num' : '')

/** Một bảng dữ liệu có tiêu đề (HTML in / PDF) — dùng cho extraHtml khi báo cáo có nhiều bảng. */
export function buildDataTableHtml({ title, columns = [], rows = [] } = {}) {
  const head = columns.map((c) => `<th>${escapeHtml(c.label || c.title || c.key)}</th>`).join('')
  const body = rows
    .map((row) => `<tr>${columns
      .map((col) => {
        const raw = row[col.key]
        const value = raw == null || raw === '' ? '—' : raw
        const text = row._bold ? `<strong>${escapeHtml(value)}</strong>` : escapeHtml(value)
        return `<td class="${cellClass(col)}">${text}</td>`
      })
      .join('')}</tr>`)
    .join('')
  return `
    ${title ? `<div class="section-title">${escapeHtml(title)}</div>` : ''}
    <table class="data-table">
      <thead><tr>${head}</tr></thead>
      <tbody>${body || `<tr><td colspan="${columns.length || 1}" class="num">Không có dữ liệu</td></tr>`}</tbody>
    </table>`
}

export function buildSummaryTablesHtml(sections = []) {
  return sections
    .map((section) => {
      const rows = (section.groups || [])
        .map(
          (g) =>
            `<tr><td>${escapeHtml(g.name)}</td><td class="num">${g.count}</td>${
              g.amount != null ? `<td class="num">${escapeHtml(g.amount)}</td>` : ''
            }</tr>`,
        )
        .join('')
      const hasAmount = (section.groups || []).some((g) => g.amount != null)
      return `
        <div class="section-title">${escapeHtml(section.title)}</div>
        <table class="data-table" style="table-layout:auto;width:auto;min-width:280px">
          <thead>
            <tr>
              <th>${escapeHtml(section.groupLabel || 'Nhóm')}</th>
              <th>Số dòng</th>
              ${hasAmount ? `<th>${escapeHtml(section.amountLabel || 'Giá trị')}</th>` : ''}
            </tr>
          </thead>
          <tbody>${rows || '<tr><td colspan="3" class="num">Không có dữ liệu</td></tr>'}</tbody>
        </table>`
    })
    .join('')
}

/**
 * @param {'print'|'pdf'} mode
 */
export async function openStyledListReportPrint({
  title,
  metaItems = [],
  kpis = [],
  columns = [],
  rows = [],
  extraHtml = '',
  footnote,
  mode = 'print',
  landscape = true,
  tableTitle,
} = {}) {
  if (!rows.length) return { ok: false, reason: 'empty' }

  const headerHtml = await generateHeaderHTML({
    companyName: COMPANY_NAME,
    hotline: COMPANY_HOTLINE,
    title,
    exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
  })

  const tableRowsHtml = rows
    .map((row) => {
      const cells = columns
        .map((col) => {
          const raw = row[col.key]
          const value = raw == null || raw === '' ? '—' : raw
          return `<td class="${cellClass(col)}">${escapeHtml(value)}</td>`
        })
        .join('')
      return `<tr>${cells}</tr>`
    })
    .join('')

  const html = buildListReportHtml({
    title,
    headerHtml,
    metaItems,
    kpis,
    tableHeaders: columns.map((c) => c.label || c.title || c.key),
    tableRowsHtml,
    extraHtml,
    ...(tableTitle ? { tableTitle } : {}),
    footnote:
      footnote ||
      (mode === 'pdf'
        ? 'Gợi ý: trong hộp thoại in, chọn máy in “Microsoft Print to PDF” / “Save as PDF” để lưu file PDF.'
        : 'Tài liệu in từ hệ thống Maintenance Ops.'),
    landscape,
  }).replace('<style>', `<style>${LOGO_LAYOUT_CSS}`)

  const printWindow = openPrintHtml(html)
  if (!printWindow) return { ok: false, reason: 'popup_blocked' }
  return { ok: true, mode, count: rows.length }
}

function buildAggSheetData(title, groups, { amountKey } = {}) {
  const hasAmount = !!(amountKey || (groups || []).some((g) => g.amount != null))
  const headers = hasAmount
    ? [headerCell('Nhóm'), headerCell('Số dòng'), headerCell('Giá trị')]
    : [headerCell('Nhóm'), headerCell('Số dòng')]
  const data = [
    [metaCell(title, { bold: true, sz: 12, color: 'FF1F4E79' })],
    [],
    headers,
    ...(groups || []).map((g, i) => {
      const base = [
        dataCell(g.name || '—', i),
        dataCell(g.count, i, { align: 'center' }),
      ]
      if (hasAmount) base.push(dataCell(g.amount ?? 0, i, { align: 'right' }))
      return base
    }),
  ]
  const totalCount = (groups || []).reduce((s, g) => s + (g.count || 0), 0)
  const totalAmount = (groups || []).reduce((s, g) => s + (Number(g.amount) || 0), 0)
  const sum = [
    dataCell('Tổng', groups?.length || 0, { bold: true, fill: 'FFE8F0FE' }),
    dataCell(totalCount, groups?.length || 0, { align: 'center', bold: true, fill: 'FFE8F0FE' }),
  ]
  if (hasAmount) {
    sum.push(
      dataCell(totalAmount, groups?.length || 0, {
        align: 'right',
        bold: true,
        fill: 'FFE8F0FE',
      }),
    )
  }
  data.push(sum)
  return {
    data,
    cols: hasAmount ? [{ wch: 28 }, { wch: 12 }, { wch: 16 }] : [{ wch: 28 }, { wch: 12 }],
  }
}

/**
 * Xuất .xlsx đa sheet: Danh sách + các sheet tổng hợp.
 */
export async function exportStyledListExcel({
  title,
  filenamePrefix = 'BaoCao',
  metaItems = [],
  columns = [],
  rows = [],
  summarySheets = [],
  getCellFill,
  boldKeys = [],
  sumLabel,
} = {}) {
  if (!rows.length) return { ok: false, reason: 'empty' }

  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()
  const colCount = columns.length

  const metaLines = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(companyContactLine())],
    [metaCell(title, { bold: true, sz: 12 })],
    ...metaItems.map((item) => [metaCell(`${item.label}: ${item.value}`)]),
    [],
  ]
  const headerRow = columns.map((col) => headerCell(col.label || col.title || col.key))
  const dataRows = rows.map((row, rowIndex) =>
    columns.map((col) =>
      dataCell(row[col.key] == null || row[col.key] === '' ? '—' : row[col.key], rowIndex, {
        align: col.align || 'left',
        fill: getCellFill?.(row, col) || undefined,
        bold: boldKeys.includes(col.key),
      }),
    ),
  )
  const sumRow = columns.map((_, i) => {
    if (i === 0) {
      return dataCell(sumLabel || `Tổng cộng (${rows.length} dòng)`, rows.length, {
        bold: true,
        fill: 'FFE8F0FE',
      })
    }
    return dataCell('', rows.length, { fill: 'FFE8F0FE' })
  })

  const sheetData = [...metaLines, headerRow, ...dataRows, sumRow]
  const metaRowCount = metaLines.length
  const wsList = XLSX.utils.aoa_to_sheet(sheetData)
  wsList['!merges'] = Array.from({ length: metaRowCount - 1 }, (_, r) => ({
    s: { r, c: 0 },
    e: { r, c: Math.max(colCount - 1, 0) },
  }))
  wsList['!cols'] = columns.map((c) => ({ wch: c.width || 14 }))
  wsList['!rows'] = [
    { hpt: 22 },
    ...Array.from({ length: metaRowCount - 2 }, () => ({ hpt: 16 })),
    { hpt: 8 },
    { hpt: 22 },
    ...rows.map(() => ({ hpt: 18 })),
    { hpt: 20 },
  ]
  XLSX.utils.book_append_sheet(wb, wsList, 'Danh sách')

  summarySheets.forEach((sheet, idx) => {
    const built = buildAggSheetData(sheet.title, sheet.groups)
    const ws = XLSX.utils.aoa_to_sheet(built.data)
    ws['!cols'] = built.cols
    const name = (sheet.sheetName || `TongHop${idx + 1}`).substring(0, 31)
    XLSX.utils.book_append_sheet(wb, ws, name)
  })

  const filename = `${filenamePrefix}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`
  await downloadXlsxWorkbook(XLSX, wb, filename)
  return { ok: true, filename, count: rows.length }
}

function buildTablesSheet(XLSX, { title, metaItems = [], tables = [] }) {
  const colCount = Math.max(1, ...tables.map((t) => (t.columns || []).length))
  const data = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(companyContactLine())],
    [metaCell(title, { bold: true, sz: 12 })],
    ...metaItems.map((item) => [metaCell(`${item.label}: ${item.value}`)]),
    [],
  ]
  const merges = Array.from({ length: data.length - 1 }, (_, r) => ({ s: { r, c: 0 }, e: { r, c: colCount - 1 } }))
  const widths = Array.from({ length: colCount }, () => 10)

  tables.forEach((table) => {
    const columns = table.columns || []
    merges.push({ s: { r: data.length, c: 0 }, e: { r: data.length, c: colCount - 1 } })
    data.push([metaCell(table.title || '', { bold: true, sz: 12, color: 'FF1F4E79' })])
    data.push(columns.map((col) => headerCell(col.label || col.title || col.key)))
    ;(table.rows || []).forEach((row, rowIndex) => {
      data.push(columns.map((col) => dataCell(
        row[col.key] == null || row[col.key] === '' ? '—' : row[col.key],
        rowIndex,
        { align: col.align || 'left', bold: !!row._bold, fill: row._bold ? 'FFE8F0FE' : undefined },
      )))
    })
    if (!(table.rows || []).length && table.emptyText) data.push([dataCell(table.emptyText, 0)])
    data.push([])
    columns.forEach((col, i) => { widths[i] = Math.max(widths[i], col.width || 12) })
  })

  const ws = XLSX.utils.aoa_to_sheet(data)
  ws['!merges'] = merges
  ws['!cols'] = widths.map((wch) => ({ wch }))
  return ws
}

/**
 * Xuất .xlsx một sheet gồm nhiều bảng xếp chồng, mỗi bảng có tiêu đề riêng.
 * tables: [{ title, columns: [{key, label, align, width}], rows: [{..., _bold}] }]
 */
export async function exportStyledTablesExcel({
  title,
  filenamePrefix = 'BaoCao',
  sheetName = 'Báo cáo',
  metaItems = [],
  tables = [],
} = {}) {
  return exportStyledSheetsExcel({ title, filenamePrefix, metaItems, sheets: [{ name: sheetName, tables }] })
}

/**
 * Xuất .xlsx nhiều sheet, mỗi sheet nhiều bảng xếp chồng (cùng kiểu exportStyledTablesExcel).
 * sheets: [{ name, title?, tables }]
 */
export async function exportStyledSheetsExcel({
  title,
  filenamePrefix = 'BaoCao',
  metaItems = [],
  sheets = [],
} = {}) {
  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()
  const used = new Set()
  sheets.forEach((sheet, idx) => {
    const ws = buildTablesSheet(XLSX, { title: sheet.title || title, metaItems, tables: sheet.tables || [] })
    let name = String(sheet.name || `Sheet${idx + 1}`).replace(/[\\/?*[\]:]/g, ' ').substring(0, 31)
    while (used.has(name)) name = `${name.substring(0, 28)} ${idx + 1}`
    used.add(name)
    XLSX.utils.book_append_sheet(wb, ws, name)
  })
  const filename = `${filenamePrefix}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`
  await downloadXlsxWorkbook(XLSX, wb, filename)
  return { ok: true, filename }
}

/**
 * Xuất .xlsx chi tiết (modal): sheet "Chi tiết" (label|value theo section)
 * + optional sheet "Ngày công" khi có dailyRows.
 */
export async function exportStyledDetailExcel({
  title,
  filenamePrefix = 'ChiTiet',
  sections = [],
  footnote = null,
  dailyRows = null,
} = {}) {
  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()

  const metaLines = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(companyContactLine())],
    [metaCell(title, { bold: true, sz: 12 })],
    [metaCell(`Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}`)],
    [],
  ]

  const body = []
  ;(sections || []).forEach((section) => {
    body.push([
      headerCell(section.title || ''),
      headerCell(''),
    ])
    ;(section.fields || []).forEach((field, idx) => {
      const [label, value] = Array.isArray(field) ? field : [field?.label, field?.value]
      body.push([
        dataCell(label ?? '', idx, { bold: true, fill: 'FFF5F7FA' }),
        dataCell(value ?? '', idx),
      ])
    })
    body.push([])
  })

  if (footnote) {
    body.push([metaCell(footnote)])
  }

  const sheetData = [...metaLines, ...body]
  const wsDetail = XLSX.utils.aoa_to_sheet(sheetData)
  const metaRowCount = metaLines.length
  wsDetail['!merges'] = [
    ...Array.from({ length: metaRowCount - 1 }, (_, r) => ({
      s: { r, c: 0 },
      e: { r, c: 1 },
    })),
    ...(() => {
      const merges = []
      let r = metaRowCount
      ;(sections || []).forEach((section) => {
        merges.push({ s: { r, c: 0 }, e: { r, c: 1 } })
        r += 1 + (section.fields?.length || 0) + 1
      })
      return merges
    })(),
  ]
  wsDetail['!cols'] = [{ wch: 28 }, { wch: 72 }]
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Chi tiết')

  if (dailyRows != null) {
    const dailyMeta = [
      [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
      [metaCell('CHI TIẾT NGÀY CÔNG', { bold: true, sz: 12 })],
      [metaCell(`Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}`)],
      [],
    ]
    const dailyHeader = [
      headerCell('Ngày'),
      headerCell('Nhân sự'),
      headerCell('Số NS'),
      headerCell('Hệ số'),
      headerCell('Ngày công'),
    ]
    const rows = (dailyRows || []).length
      ? dailyRows.map((row, rowIndex) => [
          dataCell(row.dateLabel || row.shortLabel || row.workDate || '', rowIndex, {
            align: 'center',
          }),
          dataCell(row.names || '', rowIndex),
          dataCell(row.headcount ?? '', rowIndex, { align: 'center' }),
          dataCell(row.weight ?? '', rowIndex, { align: 'center' }),
          dataCell(row.personDays ?? '', rowIndex, { align: 'center' }),
        ])
      : [
          [
            dataCell('Chưa có lịch phân công theo ngày', 0),
            dataCell('', 0),
            dataCell('', 0),
            dataCell('', 0),
            dataCell('', 0),
          ],
        ]

    const dailySheet = [...dailyMeta, dailyHeader, ...rows]
    const wsDaily = XLSX.utils.aoa_to_sheet(dailySheet)
    wsDaily['!merges'] = Array.from({ length: dailyMeta.length - 1 }, (_, r) => ({
      s: { r, c: 0 },
      e: { r, c: 4 },
    }))
    if (!(dailyRows || []).length) {
      wsDaily['!merges'].push({
        s: { r: dailyMeta.length + 1, c: 0 },
        e: { r: dailyMeta.length + 1, c: 4 },
      })
    }
    wsDaily['!cols'] = [{ wch: 14 }, { wch: 48 }, { wch: 10 }, { wch: 10 }, { wch: 12 }]
    XLSX.utils.book_append_sheet(wb, wsDaily, 'Ngày công')
  }

  const filename = `${filenamePrefix}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`
  await downloadXlsxWorkbook(XLSX, wb, filename)
  return { ok: true, filename }
}

export function buildFilterMetaFromLabels(labels = {}, orderedKeys = []) {
  const items = []
  const push = (label, value) => {
    if (value != null && value !== '') items.push({ label, value: String(value) })
  }
  if (orderedKeys.length) {
    orderedKeys.forEach(({ key, label }) => push(label, labels[key]))
  } else {
    Object.entries(labels).forEach(([key, value]) => {
      if (key === 'generatedAt') return
      push(key, value)
    })
  }
  push('Ngày xuất', (labels.generatedAt || dayjs()).format('DD/MM/YYYY HH:mm'))
  return items
}

export function groupRowsBy(rows, keyFn) {
  const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true })
  const map = new Map()
  ;(rows || []).forEach((row) => {
    const key = keyFn(row) || '—'
    const prev = map.get(key) || { name: key, count: 0, amount: 0 }
    prev.count += 1
    if (row._amount != null) prev.amount += Number(row._amount) || 0
    map.set(key, prev)
  })
  return Array.from(map.values()).sort((a, b) => collator.compare(a.name, b.name))
}
