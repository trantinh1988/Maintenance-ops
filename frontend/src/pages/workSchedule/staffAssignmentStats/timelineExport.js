import { message } from 'antd'
import dayjs from 'dayjs'
import {
  openStyledListReportPrint,
  exportStyledListExcel,
} from '../../../utils/listReportKit'
import { ROLE_LABELS, STAFF_STATS_SOURCE_LABELS } from './constants'

const COLUMNS = [
  { key: 'stt', label: 'STT', align: 'center', width: 8 },
  { key: 'date_range', label: 'Thời gian', width: 16 },
  { key: 'source', label: 'Nguồn', width: 14 },
  { key: 'site_name', label: 'Công trình / Site', width: 22 },
  { key: 'title', label: 'Hạng mục / Nội dung', width: 28 },
  { key: 'role', label: 'Vai trò', width: 16 },
  { key: 'status', label: 'Trạng thái', width: 12 },
]

function fmtRange(from, to) {
  const a = from ? dayjs(from).format('DD/MM/YYYY') : '—'
  const b = to ? dayjs(to).format('DD/MM/YYYY') : a
  return a === b ? a : `${a} – ${b}`
}

function buildTimelineRows(items = []) {
  return (items || []).map((row, index) => ({
    stt: index + 1,
    date_range: fmtRange(row.date_from, row.date_to),
    source: row.source_label || STAFF_STATS_SOURCE_LABELS[row.source] || row.source || '—',
    site_name: row.site_name || '—',
    title: row.title || '—',
    role: row.role_label || ROLE_LABELS[row.role] || row.role || '—',
    status: row.status_label || row.status || '—',
    statusKey: row.status_bucket,
    isLead: row.role === 'lead' || row.role === 'both',
  }))
}

function buildMeta({ employee, dateFrom, dateTo }) {
  const nameParts = [
    employee?.employee_code,
    employee?.full_name,
    employee?.department,
  ].filter(Boolean)
  return [
    { label: 'Nhân viên', value: nameParts.join(' · ') || '—' },
    {
      label: 'Khoảng thời gian',
      value: `${dayjs(dateFrom).format('DD/MM/YYYY')} – ${dayjs(dateTo).format('DD/MM/YYYY')}`,
    },
    { label: 'Ngày xuất', value: dayjs().format('DD/MM/YYYY HH:mm') },
  ]
}

function buildFilenameSuffix(employee) {
  const code = (employee?.employee_code || '').replace(/[^\w-]+/g, '')
  const name = (employee?.full_name || 'NV').replace(/\s+/g, '_')
  return code || name || 'NV'
}

async function runTimelinePrint(items, { employee, dateFrom, dateTo, mode = 'print' } = {}) {
  const rows = buildTimelineRows(items)
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  const result = await openStyledListReportPrint({
    title: 'NHẬT KÝ PHÂN CÔNG NHÂN SỰ',
    metaItems: buildMeta({ employee, dateFrom, dateTo }),
    columns: COLUMNS,
    rows,
    mode,
  })
  if (!result.ok) {
    if (result.reason === 'popup_blocked') {
      message.error('Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép pop-up.')
    } else {
      message.warning('Không có dữ liệu để xuất')
    }
    return result
  }
  if (mode === 'pdf') {
    message.success('Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF')
  } else {
    message.success(`Đang in ${result.count} dòng nhật ký`)
  }
  return result
}

export async function printStaffTimelineReport(items, options = {}) {
  return runTimelinePrint(items, { ...options, mode: 'print' })
}

export async function exportStaffTimelinePdf(items, options = {}) {
  return runTimelinePrint(items, { ...options, mode: 'pdf' })
}

export async function exportStaffTimelineExcel(items, { employee, dateFrom, dateTo } = {}) {
  const rows = buildTimelineRows(items)
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  try {
    const result = await exportStyledListExcel({
      title: 'NHẬT KÝ PHÂN CÔNG NHÂN SỰ',
      filenamePrefix: `NhatKyPhanCong_${buildFilenameSuffix(employee)}_`,
      metaItems: buildMeta({ employee, dateFrom, dateTo }),
      columns: COLUMNS,
      rows,
      boldKeys: ['title', 'site_name'],
      getCellFill: (row, col) => {
        if (col.key === 'role' && row.isLead) return 'FFFFF7E6'
        if (col.key === 'status' && row.statusKey === 'completed') return 'FFF6FFED'
        return null
      },
      sumLabel: `Tổng cộng (${rows.length} dòng)`,
    })
    message.success(`Đã xuất Excel ${result.count} dòng nhật ký`)
    return result
  } catch (error) {
    console.error(error)
    message.error('Lỗi khi xuất file Excel')
    return { ok: false }
  }
}
