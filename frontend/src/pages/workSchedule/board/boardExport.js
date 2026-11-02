/** Xuất Lịch công tác (Excel / PDF / In): mỗi dòng = một người trên một việc trong một ngày. */
import { message } from 'antd'
import dayjs from 'dayjs'
import { exportStyledListExcel, openStyledListReportPrint } from '../../../utils/listReportKit'
import { exportColumns, exportRows, fmtHours, TEAMS } from './boardModel'

const meta = (board, team, stats, filterText) => [
  { label: 'Đội', value: TEAMS[team]?.label || team },
  {
    label: 'Khoảng ngày',
    value: `${dayjs(board.date_from).format('DD/MM/YYYY')} – ${dayjs(board.date_to).format('DD/MM/YYYY')}`,
  },
  ...(filterText ? [{ label: 'Bộ lọc', value: filterText }] : []),
  { label: 'Số việc / người', value: `${stats.jobs} việc · ${stats.people} người · ${String(stats.personDays).replace('.', ',')} công` },
  ...(TEAMS[team]?.hasOt ? [{ label: 'OT', value: `${fmtHours(stats.otHours)} giờ` }] : []),
]

const byPerson = (rows) => {
  const map = new Map()
  rows.forEach((r) => {
    const key = r.full_name
    const cur = map.get(key) || { name: r.employee_code ? `${r.full_name} [${r.employee_code}]` : r.full_name, count: 0 }
    cur.count += 1
    map.set(key, cur)
  })
  return [...map.values()].sort((a, b) => b.count - a.count)
}

export async function exportBoard(mode, { board, team, stats, filterText }) {
  const rows = exportRows(board, { team })
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  const title = `LỊCH CÔNG TÁC — ${(TEAMS[team]?.label || '').toUpperCase()}`
  const columns = exportColumns(team)
  const metaItems = meta(board, team, stats, filterText)
  if (mode === 'excel') {
    await exportStyledListExcel({
      title,
      filenamePrefix: `LichCongTac_${team === 'external' ? 'DoiNgoai' : 'KyThuat'}`,
      metaItems,
      columns,
      rows,
      summarySheets: [{ title: 'Số dòng lịch theo nhân viên', sheetName: 'TheoNhanVien', groups: byPerson(rows) }],
      boldKeys: ['full_name'],
      sumLabel: `Tổng cộng (${rows.length} dòng)`,
    })
    message.success(`Đã xuất Excel ${rows.length} dòng`)
    return
  }
  const result = await openStyledListReportPrint({
    title,
    metaItems,
    columns,
    rows,
    mode: mode === 'pdf' ? 'pdf' : 'print',
  })
  if (!result.ok && result.reason === 'popup_blocked') {
    message.error('Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép pop-up.')
  } else if (mode === 'pdf' && result.ok) {
    message.success('Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF')
  }
}
