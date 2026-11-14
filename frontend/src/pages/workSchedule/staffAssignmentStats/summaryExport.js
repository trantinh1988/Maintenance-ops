import { message } from 'antd'
import dayjs from 'dayjs'
import {
  openStyledListReportPrint,
  exportStyledListExcel,
} from '../../../utils/listReportKit'
import {
  STAFF_STATS_DEPT_TABS,
  STAFF_STATS_ROLE_OPTIONS,
  STAFF_STATS_SOURCES,
  STAFF_STATS_SOURCE_LABELS,
} from './constants'
import { fmtKpi } from './kpiModel'

const num = (v) => Math.round((Number(v) || 0) * 100) / 100

// Chỉ số liệu thống kê — không kèm diễn giải từng phần / công thức (xem nút "Cách tính KPI" trên trang)
const COLUMNS = [
  { key: 'stt', label: 'STT', align: 'center', width: 5 },
  { key: 'employee_code', label: 'Mã NV', width: 9 },
  { key: 'full_name', label: 'Họ tên', width: 22 },
  ...STAFF_STATS_SOURCES.map((s) => ({
    key: `src_${s.value}`,
    label: s.label,
    align: 'center',
    width: 9,
  })),
  { key: 'lead_count', label: 'Phụ trách', align: 'center', width: 9 },
  { key: 'worker_count', label: 'Thực hiện', align: 'center', width: 9 },
  { key: 'total_assignments', label: 'Tổng việc', align: 'center', width: 8 },
  { key: 'attendance', label: 'Chuyên cần (ngày)', align: 'center', width: 11 },
  { key: 'idle_days', label: 'Ngày không việc', align: 'center', width: 9 },
  { key: 'leave_days', label: 'Nghỉ phép', align: 'center', width: 8 },
  { key: 'absent_days', label: 'Vắng', align: 'center', width: 7 },
  { key: 'worker_points', label: 'Công làm', align: 'center', width: 9 },
  { key: 'lead_points', label: 'Công PT', align: 'center', width: 8 },
  { key: 'due', label: 'Tiến độ', align: 'center', width: 8 },
  { key: 'ot_hours', label: 'Giờ OT', align: 'center', width: 8 },
  { key: 'ot_urgent', label: 'OT đột xuất', align: 'center', width: 9 },
  { key: 'ot_points', label: 'Điểm OT', align: 'center', width: 8 },
  { key: 'kpi_score', label: 'KPI', align: 'center', width: 7 },
  { key: 'kpi_grade', label: 'Xếp loại', align: 'center', width: 7 },
]

const PDF_HINT = 'Gợi ý: trong hộp thoại in, chọn máy in “Microsoft Print to PDF” / “Save as PDF” để lưu file PDF.'

function attendanceText(d) {
  if (!d || d.available_days == null) return '—'
  if (d.attendance_need != null) return `${num(d.attendance_present)}/${num(d.attendance_need)}`
  return d.attendance != null ? `${d.attendance}%` : '—'
}

function formatSourceList(sources) {
  if (!Array.isArray(sources) || !sources.length) return 'Tất cả'
  if (sources.length >= STAFF_STATS_SOURCES.length) return 'Tất cả'
  return sources.map((s) => STAFF_STATS_SOURCE_LABELS[s] || s).join(', ')
}

function formatRole(role) {
  return STAFF_STATS_ROLE_OPTIONS.find((o) => o.value === role)?.label || 'Tất cả'
}

function formatDept(departmentGroup) {
  return STAFF_STATS_DEPT_TABS.find((t) => t.key === departmentGroup)?.label || '—'
}

function buildSummaryRows(employees = []) {
  return (employees || []).map((row, index) => {
    const d = row.kpi_detail || {}
    const out = {
      stt: index + 1,
      employee_code: row.employee_code || '—',
      full_name: row.full_name || '—',
    }
    STAFF_STATS_SOURCES.forEach(({ value }) => {
      out[`src_${value}`] = Number(row.by_source?.[value] || 0)
    })
    Object.assign(out, {
      lead_count: Number(row.lead_count || 0),
      worker_count: Number(row.worker_count || 0),
      total_assignments: Number(row.total_assignments || 0),
      attendance: attendanceText(d),
      idle_days: num(d.idle_days),
      leave_days: num(d.leave_days),
      absent_days: num(d.absent_days),
      worker_points: num(d.worker_points),
      lead_points: num(d.lead_points),
      due: d.due_total ? `${d.due_done}/${d.due_total}` : '—',
      ot_hours: num(d.ot_hours),
      ot_urgent: num(d.ot_urgent_hours),
      ot_points: d.parts?.ot != null ? `+${d.parts.ot}` : '—',
      kpi_score: fmtKpi(row.kpi_score),
      kpi_grade: row.kpi_group === 'manager' ? 'Quản lý' : (row.kpi_grade || '—'),
    })
    return out
  })
}

function buildMeta({
  dateFrom,
  dateTo,
  departmentGroup,
  role,
  sources,
  metrics,
  employeesCount,
}) {
  return [
    {
      label: 'Khoảng thời gian',
      value: `${dayjs(dateFrom).format('DD/MM/YYYY')} – ${dayjs(dateTo).format('DD/MM/YYYY')}`,
    },
    { label: 'Nhóm', value: formatDept(departmentGroup) },
    { label: 'Vai trò', value: formatRole(role) },
    { label: 'Loại việc', value: formatSourceList(sources) },
    {
      label: 'Tổng quan',
      value: [
        `${employeesCount ?? 0} nhân viên`,
        `Tổng việc: ${Number(metrics?.total_assignments || 0)}`,
        `Công trình: ${Number(metrics?.distinct_sites || 0)}`,
        `KPI trung bình: ${fmtKpi(metrics?.avg_kpi)}`,
        ['A', 'B', 'C', 'D'].map((g) => `${g}: ${metrics?.grade_counts?.[g] ?? 0}`).join(' · '),
      ].join(' · '),
    },
    { label: 'Ngày xuất', value: dayjs().format('DD/MM/YYYY HH:mm') },
  ]
}

async function runSummaryPrint(employees, options = {}, mode = 'print') {
  const rows = buildSummaryRows(employees)
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  const result = await openStyledListReportPrint({
    title: 'THỐNG KÊ KPI NHÂN SỰ',
    metaItems: buildMeta({ ...options, employeesCount: rows.length }),
    columns: COLUMNS,
    rows,
    footnote: mode === 'pdf' ? PDF_HINT : undefined,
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
    message.success(`Đang in ${result.count} nhân viên`)
  }
  return result
}

export async function printStaffStatsSummary(employees, options = {}) {
  return runSummaryPrint(employees, options, 'print')
}

export async function exportStaffStatsSummaryPdf(employees, options = {}) {
  return runSummaryPrint(employees, options, 'pdf')
}

export async function exportStaffStatsSummaryExcel(employees, options = {}) {
  const rows = buildSummaryRows(employees)
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  try {
    const dept = formatDept(options.departmentGroup).replace(/\s+/g, '')
    const result = await exportStyledListExcel({
      title: 'THỐNG KÊ KPI NHÂN SỰ',
      filenamePrefix: `ThongKeKPI_${dept}_`,
      metaItems: buildMeta({ ...options, employeesCount: rows.length }),
      columns: COLUMNS,
      rows,
      boldKeys: ['full_name', 'employee_code'],
      sumLabel: `Tổng cộng (${rows.length} nhân viên)`,
    })
    message.success(`Đã xuất Excel ${result.count} nhân viên`)
    return result
  } catch (error) {
    console.error(error)
    message.error('Lỗi khi xuất file Excel')
    return { ok: false }
  }
}
