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

const COLUMNS = [
  { key: 'stt', label: 'STT', align: 'center', width: 6 },
  { key: 'employee_code', label: 'Mã NV', width: 10 },
  { key: 'full_name', label: 'Họ tên', width: 22 },
  { key: 'department', label: 'Phòng ban', width: 12 },
  { key: 'lead_count', label: 'CV Phụ trách', align: 'center', width: 10 },
  { key: 'worker_count', label: 'CV Thực hiện', align: 'center', width: 10 },
  { key: 'total_assignments', label: 'Tổng CV', align: 'center', width: 8 },
  ...STAFF_STATS_SOURCES.map((s) => ({
    key: `src_${s.value}`,
    label: s.label,
    align: 'center',
    width: 10,
  })),
  { key: 'kpi_score', label: 'Điểm KPI', align: 'center', width: 10 },
]

/** Mô tả công thức KPI — hiện trên In / PDF / Excel */
const KPI_CALC_META = [
  {
    label: 'Cách tính KPI',
    value:
      'Điểm KPI = tổng (hệ số nguồn W × hệ số vai trò R) theo từng lượt công việc đã đếm trong bảng thống kê (cùng khoảng lọc).',
  },
  {
    label: 'Hệ số nguồn (W)',
    value:
      'Sự cố 1.5 · Sửa chữa 1.3 · Dự án 1.2 · Hạng mục nhỏ 1.0 · Bảo trì 0.9',
  },
  {
    label: 'Hệ số vai trò (R)',
    value:
      'Chỉ Thực hiện 1.0 · Chỉ Phụ trách 1.2 · Vừa PT vừa TH trên cùng CV 1.35',
  },
  {
    label: 'Riêng Dự án',
    value:
      'Phụ trách tính 1 lần / dự án (1.2 × 1.2 = 1.44) khi lead có mặt trên lưới Phân công; Thực hiện tính theo từng Công việc (1.2 × 1.0). Không nhân điểm PT theo số Công việc.',
  },
]

const KPI_CALC_FOOTNOTE = [
  'Cách tính điểm KPI: Điểm = Σ (W × R) theo lượt CV đã thống kê.',
  'W — Sự cố 1.5, Sửa chữa 1.3, Dự án 1.2, Hạng mục nhỏ 1.0, Bảo trì 0.9.',
  'R — TH 1.0, PT 1.2, Both (cùng CV) 1.35.',
  'Dự án: PT 1.44 / dự án (lead có trên lưới Phân công); TH 1.2 / Công việc. Không nhân PT theo số Công việc.',
].join(' ')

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
    const out = {
      stt: index + 1,
      employee_code: row.employee_code || '—',
      full_name: row.full_name || '—',
      department: row.department || '—',
      lead_count: Number(row.lead_count || 0),
      worker_count: Number(row.worker_count || 0),
      total_assignments: Number(row.total_assignments || 0),
    }
    STAFF_STATS_SOURCES.forEach(({ value }) => {
      out[`src_${value}`] = Number(row.by_source?.[value] || 0)
    })
    out.kpi_score = Number(row.kpi_score || 0).toFixed(2)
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
}) {
  return [
    {
      label: 'Khoảng thời gian',
      value: `${dayjs(dateFrom).format('DD/MM/YYYY')} – ${dayjs(dateTo).format('DD/MM/YYYY')}`,
    },
    { label: 'Nhóm', value: formatDept(departmentGroup) },
    { label: 'Vai trò', value: formatRole(role) },
    { label: 'Nguồn', value: formatSourceList(sources) },
    {
      label: 'Tổng quan',
      value: [
        `Tổng lượt: ${Number(metrics?.total_assignments || 0)}`,
        `Phụ trách: ${Number(metrics?.lead_count || 0)}`,
        `Thực hiện: ${Number(metrics?.worker_count || 0)}`,
        `Site: ${Number(metrics?.distinct_sites || 0)}`,
        `KPI: ${Number(metrics?.total_kpi || 0).toFixed(2)}`,
      ].join(' · '),
    },
    ...KPI_CALC_META,
    { label: 'Ngày xuất', value: dayjs().format('DD/MM/YYYY HH:mm') },
  ]
}

function buildPrintFootnote(mode) {
  if (mode === 'pdf') {
    return `${KPI_CALC_FOOTNOTE} Gợi ý: trong hộp thoại in, chọn máy in “Microsoft Print to PDF” / “Save as PDF” để lưu file PDF.`
  }
  return KPI_CALC_FOOTNOTE
}

async function runSummaryPrint(employees, options = {}, mode = 'print') {
  const rows = buildSummaryRows(employees)
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  const result = await openStyledListReportPrint({
    title: 'THỐNG KÊ PHÂN CÔNG NHÂN SỰ',
    metaItems: buildMeta(options),
    columns: COLUMNS,
    rows,
    footnote: buildPrintFootnote(mode),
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
      title: 'THỐNG KÊ PHÂN CÔNG NHÂN SỰ',
      filenamePrefix: `ThongKePhanCong_${dept}_`,
      metaItems: buildMeta(options),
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
