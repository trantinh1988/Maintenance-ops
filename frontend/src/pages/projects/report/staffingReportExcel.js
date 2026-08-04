import dayjs from 'dayjs'
import { buildStaffingMatrix } from './staffingReportData'

const BORDER = {
  top: { style: 'thin', color: { rgb: 'FF000000' } },
  bottom: { style: 'thin', color: { rgb: 'FF000000' } },
  left: { style: 'thin', color: { rgb: 'FF000000' } },
  right: { style: 'thin', color: { rgb: 'FF000000' } },
}

const headerStyle = (bg = 'FFF0F0F0') => ({
  font: { bold: true, sz: 9 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  fill: { patternType: 'solid', fgColor: { rgb: bg } },
  border: BORDER,
})

const dataStyle = (opts = {}) => ({
  font: { sz: 9, bold: opts.bold || false },
  alignment: {
    horizontal: opts.align || 'left',
    vertical: 'center',
    wrapText: opts.wrapText ?? false,
  },
  fill: opts.fill ? { patternType: 'solid', fgColor: { rgb: opts.fill } } : undefined,
  border: BORDER,
})

const writeCell = (ws, encodeCell, r, c, value, style) => {
  const ref = encodeCell({ r, c })
  const cell = { v: value ?? '', t: typeof value === 'number' ? 'n' : 's' }
  if (style) cell.s = style
  ws[ref] = cell
}

const fmtDate = (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '')

const buildSummarySheet = (ws, encodeCell, data) => {
  const project = data.project || {}
  const agg = data.aggregates || {}
  const summary = data.staffingPlan?.summary || {}

  writeCell(ws, encodeCell, 0, 0, 'Báo cáo phân công nhân công', dataStyle({ bold: true }))
  writeCell(ws, encodeCell, 1, 0, 'Dự án', headerStyle())
  writeCell(ws, encodeCell, 1, 1, `${project.name || ''} (${project.code || ''})`, dataStyle())
  writeCell(ws, encodeCell, 2, 0, 'Ngày báo cáo', headerStyle())
  writeCell(ws, encodeCell, 2, 1, (data.generatedAt || dayjs()).format('DD/MM/YYYY HH:mm'), dataStyle())
  writeCell(ws, encodeCell, 3, 0, 'CV có lịch NS', headerStyle())
  writeCell(
    ws,
    encodeCell,
    3,
    1,
    agg.tasks_with_daily_staffing ?? summary.tasks_with_daily_staffing ?? 0,
    dataStyle({ align: 'center' }),
  )
  writeCell(ws, encodeCell, 4, 0, 'Tổng ngày công', headerStyle())
  writeCell(
    ws,
    encodeCell,
    4,
    1,
    agg.total_person_days ?? summary.total_person_days ?? 0,
    dataStyle({ align: 'center' }),
  )
  writeCell(ws, encodeCell, 5, 0, 'Đỉnh nhân sự', headerStyle())
  writeCell(
    ws,
    encodeCell,
    5,
    1,
    agg.peak_headcount != null
      ? `${agg.peak_headcount}${agg.peak_date ? ` (${dayjs(agg.peak_date).format('DD/MM')})` : ''}`
      : '—',
    dataStyle(),
  )
  writeCell(ws, encodeCell, 7, 0, 'Ghi chú', headerStyle())
  writeCell(
    ws,
    encodeCell,
    7,
    1,
    'Chưa gán nhân sự / chưa lập lịch ngày → bảng chi tiết có thể trống (hợp lệ).',
    dataStyle({ wrapText: true }),
  )

  ws['!cols'] = [{ wch: 18 }, { wch: 56 }]
}

const buildDailySheet = (ws, encodeCell, agg) => {
  writeCell(ws, encodeCell, 0, 0, 'Ngày', headerStyle())
  writeCell(ws, encodeCell, 0, 1, 'Số NS', headerStyle())
  writeCell(ws, encodeCell, 0, 2, 'Số CV', headerStyle())
  writeCell(ws, encodeCell, 0, 3, 'Danh sách nhân sự', headerStyle())

  ;(agg.dailyRows || []).forEach((row, i) => {
    const r = i + 1
    writeCell(ws, encodeCell, r, 0, fmtDate(row.work_date), dataStyle())
    writeCell(ws, encodeCell, r, 1, row.headcount, dataStyle({ align: 'center' }))
    writeCell(ws, encodeCell, r, 2, row.task_count, dataStyle({ align: 'center' }))
    writeCell(ws, encodeCell, r, 3, (row.user_names || []).join(', '), dataStyle({ wrapText: true }))
  })

  ws['!cols'] = [{ wch: 12 }, { wch: 8 }, { wch: 8 }, { wch: 50 }]
}

const buildUserSheet = (ws, encodeCell, agg) => {
  writeCell(ws, encodeCell, 0, 0, 'Họ tên', headerStyle())
  writeCell(ws, encodeCell, 0, 1, 'Ngày công', headerStyle())
  writeCell(ws, encodeCell, 0, 2, 'Số CV', headerStyle())

  ;(agg.userRows || []).forEach((row, i) => {
    const r = i + 1
    writeCell(ws, encodeCell, r, 0, row.name, dataStyle())
    writeCell(ws, encodeCell, r, 1, row.person_days, dataStyle({ align: 'center' }))
    writeCell(ws, encodeCell, r, 2, row.task_count, dataStyle({ align: 'center' }))
  })

  ws['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 10 }]
}

const buildTaskSheet = (ws, encodeCell, agg) => {
  writeCell(ws, encodeCell, 0, 0, 'Giai đoạn', headerStyle())
  writeCell(ws, encodeCell, 0, 1, 'Hạng mục', headerStyle())
  writeCell(ws, encodeCell, 0, 2, 'Công việc', headerStyle())
  writeCell(ws, encodeCell, 0, 3, 'Ngày', headerStyle())
  writeCell(ws, encodeCell, 0, 4, 'Số NS', headerStyle())
  writeCell(ws, encodeCell, 0, 5, 'Nhân sự', headerStyle())

  let r = 1
  ;(agg.taskRows || []).forEach((task) => {
    ;(task.days || []).forEach((day) => {
      writeCell(ws, encodeCell, r, 0, task.phase_name || '—', dataStyle())
      writeCell(ws, encodeCell, r, 1, task.item_name || '—', dataStyle())
      writeCell(ws, encodeCell, r, 2, task.name, dataStyle())
      writeCell(ws, encodeCell, r, 3, fmtDate(day.work_date), dataStyle())
      writeCell(ws, encodeCell, r, 4, day.headcount, dataStyle({ align: 'center' }))
      writeCell(
        ws,
        encodeCell,
        r,
        5,
        (day.users || []).map((u) => u.name).join(', '),
        dataStyle({ wrapText: true }),
      )
      r += 1
    })
  })

  ws['!cols'] = [{ wch: 16 }, { wch: 16 }, { wch: 28 }, { wch: 12 }, { wch: 8 }, { wch: 40 }]
}

const buildMatrixSheet = (ws, encodeCell, agg) => {
  const { dates, userIds, matrix } = buildStaffingMatrix(agg)
  const nameById = Object.fromEntries((agg.userRows || []).map((u) => [u.user_id, u.name]))

  writeCell(ws, encodeCell, 0, 0, 'Nhân sự', headerStyle())
  dates.forEach((d, i) => {
    writeCell(ws, encodeCell, 0, i + 1, dayjs(d).format('DD/MM'), headerStyle('FFD9E1F2'))
  })

  userIds.forEach((uid, rowIdx) => {
    const r = rowIdx + 1
    writeCell(ws, encodeCell, r, 0, nameById[uid] || `NS #${uid}`, dataStyle())
    dates.forEach((d, colIdx) => {
      const val = matrix[uid]?.[d] || 0
      writeCell(
        ws,
        encodeCell,
        r,
        colIdx + 1,
        val > 0 ? val : '',
        dataStyle({ align: 'center', fill: val > 0 ? 'FFE6F4FF' : undefined }),
      )
    })
  })

  const cols = [{ wch: 22 }, ...dates.map(() => ({ wch: 6 }))]
  ws['!cols'] = cols
}

/** Excel export — Tổng hợp, theo ngày, theo NS, chi tiết CV, ma trận. */
export const downloadStaffingReportExcel = async (data, filenameBase) => {
  const XLSX = await import('xlsx-js-style')
  const agg = data.aggregates || {}
  const wb = XLSX.utils.book_new()

  const sheets = [
    ['Tổng hợp', (ws) => buildSummarySheet(ws, XLSX.utils.encode_cell, data)],
    ['Theo ngày', (ws) => buildDailySheet(ws, XLSX.utils.encode_cell, agg)],
    ['Theo nhân sự', (ws) => buildUserSheet(ws, XLSX.utils.encode_cell, agg)],
    ['Chi tiết CV', (ws) => buildTaskSheet(ws, XLSX.utils.encode_cell, agg)],
    ['Ma trận', (ws) => buildMatrixSheet(ws, XLSX.utils.encode_cell, agg)],
  ]

  sheets.forEach(([name, build]) => {
    const ws = {}
    build(ws)
    XLSX.utils.book_append_sheet(wb, ws, name)
  })

  const p = data.project || {}
  const safeName = (filenameBase || p.code || 'project').replace(/[^\w\-]+/g, '_')
  XLSX.writeFile(
    wb,
    `${safeName}_NhanCong_${(data.generatedAt || dayjs()).format('YYYYMMDD')}.xlsx`,
  )
}
