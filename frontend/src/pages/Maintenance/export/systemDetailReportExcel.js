import dayjs from 'dayjs'
import { COMPANY_NAME, COMPANY_HOTLINE } from '../../assignments/exportReportUtils'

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

const statusFill = (label) => {
  const s = String(label || '')
  if (s.includes('Đã thực hiện') || s.includes('Hoàn thành') || s.includes('Hoạt động')) {
    return 'FFF6FFED'
  }
  if (s.includes('Chưa thực hiện') || s.includes('Lỗi') || s.includes('Hết hạn')) {
    return 'FFFFF1F0'
  }
  if (s.includes('Bảo trì') || s.includes('Đang')) return 'FFFFFBE6'
  if (s.includes('Ngừng')) return 'FFF5F5F5'
  return null
}

const safeFilenamePart = (value) =>
  String(value || 'HeThong')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .substring(0, 40) || 'HeThong'

const emptyRow = (message, colCount) => [
  dataCell(message, 0),
  ...Array.from({ length: colCount - 1 }, () => dataCell('', 0)),
]

const appendSheet = (XLSX, wb, sheetName, title, subtitle, buildBody) => {
  const metaLines = [
    [metaCell(COMPANY_NAME, { bold: true, sz: 13, color: 'FF1F4E79' })],
    [metaCell(`Hotline: ${COMPANY_HOTLINE}`)],
    [metaCell(title, { bold: true, sz: 12 })],
    ...(subtitle ? [[metaCell(subtitle)]] : []),
    [metaCell(`Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}`)],
    [],
  ]
  const { rows, cols, emptyMessageCols = 0 } = buildBody()
  const sheetData = [...metaLines, ...rows]
  const ws = XLSX.utils.aoa_to_sheet(sheetData)
  const lastCol = Math.max(cols.length - 1, 0)
  ws['!merges'] = Array.from({ length: metaLines.length - 1 }, (_, r) => ({
    s: { r, c: 0 },
    e: { r, c: lastCol },
  }))
  if (emptyMessageCols > 1) {
    ws['!merges'].push({
      s: { r: metaLines.length + 1, c: 0 },
      e: { r: metaLines.length + 1, c: emptyMessageCols - 1 },
    })
  }
  ws['!cols'] = cols
  XLSX.utils.book_append_sheet(wb, ws, sheetName.substring(0, 31))
}

/**
 * Xuất .xlsx chi tiết hệ thống (Công trình bảo trì → Chi tiết hệ thống).
 * Sheets: Thông tin, Thiết bị, Đợt bảo trì, Lịch sử.
 */
export async function exportSystemDetailExcel({
  systemDetail,
  formatDate,
  formatDateTime,
  getStatusText,
  getStatusLabel,
  getStatusLabelForExport,
} = {}) {
  if (!systemDetail) return { ok: false, reason: 'empty' }

  const XLSX = (await import('xlsx-js-style')).default
  const wb = XLSX.utils.book_new()

  const title = `CHI TIẾT HỆ THỐNG - ${systemDetail.system_name || systemDetail.system_code || ''}`
  const subtitle = systemDetail.building_name
    ? `Công trình: ${systemDetail.building_name}`
    : null

  const nextMaintenance =
    systemDetail.is_expired && systemDetail.plan_end_date
      ? `Hết hạn từ ngày ${formatDate(systemDetail.plan_end_date)}`
      : systemDetail.contract_batches_completed
        ? 'Đã hoàn thành'
        : formatDate(systemDetail.next_maintenance_date)

  appendSheet(XLSX, wb, 'Thông tin', title, subtitle, () => ({
    rows: [
      [headerCell('Trường'), headerCell('Giá trị')],
      ...[
        ['Tên hệ thống', systemDetail.system_name || ''],
        ['Mã hệ thống', systemDetail.system_code || ''],
        ['Công trình', systemDetail.building_name || ''],
        [
          'Chu kỳ bảo trì',
          systemDetail.maintenance_cycle_months
            ? `${systemDetail.maintenance_cycle_months} tháng`
            : 'Chưa thiết lập',
        ],
        ['Bảo trì gần nhất', formatDate(systemDetail.last_maintenance_date)],
        ['Bảo trì kế tiếp', nextMaintenance],
        ['Trạng thái bảo trì', getStatusText(systemDetail.maintenance_status)],
      ].map(([label, value], idx) => [
        dataCell(label, idx, { bold: true, fill: 'FFF5F7FA' }),
        dataCell(value, idx),
      ]),
    ],
    cols: [{ wch: 28 }, { wch: 48 }],
  }))

  appendSheet(XLSX, wb, 'Thiết bị', title, subtitle, () => {
    const equipment = systemDetail.equipment || []
    const header = [
      headerCell('STT'),
      headerCell('Tên thiết bị'),
      headerCell('Model'),
      headerCell('Số lượng'),
      headerCell('Trạng thái'),
    ]
    if (!equipment.length) {
      return {
        rows: [header, emptyRow('Không có thiết bị', 5)],
        cols: [{ wch: 6 }, { wch: 32 }, { wch: 20 }, { wch: 12 }, { wch: 16 }],
        emptyMessageCols: 5,
      }
    }
    const dataRows = equipment.map((eq, idx) => {
      const status = getStatusLabelForExport(eq.status)
      return [
        dataCell(idx + 1, idx, { align: 'center' }),
        dataCell(eq.name || '', idx),
        dataCell(eq.model || '', idx),
        dataCell(eq.quantity || 1, idx, { align: 'center' }),
        dataCell(status, idx, { align: 'center', fill: statusFill(status) || undefined }),
      ]
    })
    const totalQty = equipment.reduce((sum, eq) => sum + (eq.quantity || 1), 0)
    return {
      rows: [
        header,
        ...dataRows,
        [
          dataCell(`Tổng (${equipment.length} dòng)`, equipment.length, {
            bold: true,
            fill: 'FFE8F0FE',
          }),
          dataCell('', equipment.length, { fill: 'FFE8F0FE' }),
          dataCell('', equipment.length, { fill: 'FFE8F0FE' }),
          dataCell(totalQty, equipment.length, {
            bold: true,
            align: 'center',
            fill: 'FFE8F0FE',
          }),
          dataCell('', equipment.length, { fill: 'FFE8F0FE' }),
        ],
      ],
      cols: [{ wch: 6 }, { wch: 32 }, { wch: 20 }, { wch: 12 }, { wch: 16 }],
    }
  })

  appendSheet(XLSX, wb, 'Đợt bảo trì', title, subtitle, () => {
    const batches = systemDetail.maintenance_batches || []
    const header = [headerCell('Đợt'), headerCell('Ngày bắt đầu'), headerCell('Trạng thái')]
    if (!batches.length) {
      return {
        rows: [header, emptyRow('Chưa có đợt bảo trì', 3)],
        cols: [{ wch: 10 }, { wch: 18 }, { wch: 18 }],
        emptyMessageCols: 3,
      }
    }
    return {
      rows: [
        header,
        ...batches.map((batch, idx) => {
          const status = batch.is_completed ? 'Đã thực hiện' : 'Chưa thực hiện'
          return [
            dataCell(batch.so_thu_tu_dot ?? idx + 1, idx, { align: 'center' }),
            dataCell(
              batch.start_date != null ? formatDate(batch.start_date) : 'Chưa có ngày',
              idx,
              { align: 'center' },
            ),
            dataCell(status, idx, {
              align: 'center',
              fill: statusFill(status) || undefined,
            }),
          ]
        }),
      ],
      cols: [{ wch: 10 }, { wch: 18 }, { wch: 18 }],
    }
  })

  appendSheet(XLSX, wb, 'Lịch sử', title, subtitle, () => {
    const history = systemDetail.maintenance_history || []
    const header = [
      headerCell('Ngày bắt đầu'),
      headerCell('Ngày hoàn thành'),
      headerCell('Trạng thái'),
      headerCell('Người thực hiện'),
      headerCell('Mô tả công việc'),
      headerCell('Ngày tạo'),
    ]
    if (!history.length) {
      return {
        rows: [header, emptyRow('Chưa có lịch sử bảo trì', 6)],
        cols: [{ wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 28 }, { wch: 36 }, { wch: 16 }],
        emptyMessageCols: 6,
      }
    }
    return {
      rows: [
        header,
        ...history.map((item, idx) => {
          const personnelNames =
            item.personnel_list && item.personnel_list.length > 0
              ? item.personnel_list.map((p) => p.user_name).join(', ')
              : item.user_name || ''
          const status = getStatusLabel(item.status)
          return [
            dataCell(formatDate(item.start_date), idx, { align: 'center' }),
            dataCell(formatDate(item.completion_date), idx, { align: 'center' }),
            dataCell(status, idx, {
              align: 'center',
              fill: statusFill(status) || undefined,
            }),
            dataCell(personnelNames, idx),
            dataCell(item.work_description || '', idx),
            dataCell(formatDateTime(item.created_at), idx, { align: 'center' }),
          ]
        }),
      ],
      cols: [{ wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 28 }, { wch: 36 }, { wch: 16 }],
    }
  })

  const filename = `Chi_tiet_he_thong_${safeFilenamePart(
    systemDetail.system_code || systemDetail.system_name,
  )}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`
  XLSX.writeFile(wb, filename)
  return { ok: true, filename }
}
