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
import {
  GRADE_LABEL,
  KPI_PARTS,
  LEAD_WEIGHTS,
  WORKER_WEIGHTS,
  fmtKpi,
  kpiBreakdownLines,
} from './kpiModel'

const COLUMNS = [
  { key: 'stt', label: 'STT', align: 'center', width: 6 },
  { key: 'employee_code', label: 'Mã NV', width: 10 },
  { key: 'full_name', label: 'Họ tên', width: 22 },
  { key: 'department', label: 'Phòng ban', width: 12 },
  { key: 'lead_count', label: 'CV Phụ trách', align: 'center', width: 10 },
  { key: 'worker_count', label: 'CV Thực hiện', align: 'center', width: 10 },
  { key: 'total_assignments', label: 'Tổng CV', align: 'center', width: 8 },
  { key: 'assigned_days', label: 'Ngày PC', align: 'center', width: 9 },
  ...STAFF_STATS_SOURCES.map((s) => ({
    key: `src_${s.value}`,
    label: s.label,
    align: 'center',
    width: 10,
  })),
  { key: 'kpi_score', label: 'KPI', align: 'center', width: 8 },
  { key: 'kpi_grade', label: 'Xếp loại', align: 'center', width: 8 },
  { key: 'kpi_note', label: 'Chi tiết KPI', align: 'left', width: 48 },
]

/** Mô tả công thức KPI — hiện trên In / PDF / Excel (khớp backend services/staff_kpi.py) */
const KPI_CALC_META = [
  {
    label: 'Cách tính KPI (0–100)',
    value: KPI_PARTS.map((part) => `${part.label} ${part.max}đ: ${part.explain}`).join(' | '),
  },
  {
    label: 'Hệ số thực hiện',
    value: WORKER_WEIGHTS.map(([label, w]) => `${label} ${w}`).join(' · '),
  },
  {
    label: 'Hệ số phụ trách',
    value: LEAD_WEIGHTS.map(([label, w]) => `${label} ${w}`).join(' · '),
  },
  {
    label: 'Xếp loại',
    value: Object.entries(GRADE_LABEL).map(([g, l]) => `${g} ${l}`).join(' · '),
  },
]

const KPI_CALC_FOOTNOTE = [
  'Cách tính điểm KPI: Σ [(điểm PT + điểm TH) × ngày phân công] (PT ×1.2, TH ×1.0).',
  'Ngày: chỉ ngày tick trên lưới (full=1 / am·pm=0.5; ngày trống 0/0 không tính); chưa có lưới → số ngày lịch clip.',
  'W_PT: Dự án 2.0 · Hạng mục nhỏ 1.5 · Sửa chữa 1.2 · Sự cố 0.85 · Bảo trì 0.7.',
  'W_TH: Sự cố 1.3 · Sửa chữa 1.15 · Dự án 1.1 · Hạng mục nhỏ 1.0 · Bảo trì 0.85.',
  'Dự án: Quản lý dự án = PT; PT và TH theo ngày lịch (cùng ngày, nhiều Công việc = 1 lần, trần 1.0).',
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
      assigned_days: Number(row.assigned_days || 0).toFixed(1),
    }
    STAFF_STATS_SOURCES.forEach(({ value }) => {
      out[`src_${value}`] = Number(row.by_source?.[value] || 0)
    })
    out.kpi_score = fmtKpi(row.kpi_score)
    out.kpi_grade = row.kpi_grade || '—'
    out.kpi_note = kpiBreakdownLines(row.kpi_detail).join(' · ')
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
        `Ngày PC: ${Number(metrics?.total_assigned_days || 0).toFixed(1)}`,
        `KPI trung bình: ${fmtKpi(metrics?.avg_kpi)}`,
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
