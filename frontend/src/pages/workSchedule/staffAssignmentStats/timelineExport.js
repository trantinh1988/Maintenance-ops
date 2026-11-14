import { message } from 'antd'
import dayjs from 'dayjs'
import {
  buildDataTableHtml,
  exportStyledTablesExcel,
  openStyledListReportPrint,
} from '../../../utils/listReportKit'
import { GRADE_LABEL, fmtKpi, kpiPartRows, summarizeBySource } from './kpiModel'

/**
 * Xuất "Chi tiết KPI" của một nhân viên: chỉ 2 bảng — Điểm KPI và Tóm tắt theo loại việc
 * (không xuất danh sách từng việc).
 */

const num = (v) => String(Math.round((Number(v) || 0) * 100) / 100).replace('.', ',')

const KPI_COLUMNS = [
  { key: 'label', label: 'Phần', width: 18 },
  { key: 'short', label: 'Ý nghĩa', width: 22 },
  { key: 'figure', label: 'Số liệu', width: 48 },
  { key: 'score', label: 'Điểm', align: 'center', width: 10 },
  { key: 'max', label: 'Tối đa', align: 'center', width: 10 },
]

const SOURCE_COLUMNS = [
  { key: 'label', label: 'Loại việc', width: 18 },
  { key: 'jobs', label: 'Số việc', align: 'center', width: 10 },
  { key: 'lead', label: 'Phụ trách', align: 'center', width: 10 },
  { key: 'worker', label: 'Làm', align: 'center', width: 10 },
  { key: 'days', label: 'Ngày làm', align: 'center', width: 10 },
  { key: 'workerPts', label: 'Công làm', align: 'center', width: 10 },
  { key: 'leadPts', label: 'Công phụ trách', align: 'center', width: 12 },
  { key: 'due', label: 'Tiến độ', align: 'center', width: 10 },
  { key: 'done', label: 'Đã xong', align: 'center', width: 10 },
]

function buildKpiRows(employee) {
  const detail = employee?.kpi_detail
  if (detail?.manager) {
    return [
      ...kpiPartRows(detail).map((r) => ({ label: r.label, short: r.short, figure: r.figure, score: '—', max: '—' })),
      { _bold: true, label: 'Quản lý', short: 'Không chấm KPI', figure: 'Số liệu để tham khảo, không xếp loại', score: '—', max: '—' },
    ]
  }
  if (!detail || detail.too_short || employee?.kpi_score == null) {
    return [{
      label: 'Chưa chấm KPI',
      figure: detail?.too_short
        ? `Kỳ chỉ có ${detail.available_days} ngày công — cần ≥ ${detail.min_days || 5} ngày`
        : 'Kỳ chưa có ngày công',
    }]
  }
  const rows = kpiPartRows(detail).map((r) => ({
    label: r.bonus ? `${r.label} (điểm cộng)` : r.label,
    short: r.short,
    figure: r.figure,
    score: `${r.bonus ? '+' : ''}${num(r.score)}`,
    max: r.bonus ? `+${r.max}` : r.max,
  }))
  rows.push({
    _bold: true,
    label: 'Tổng KPI',
    short: employee.kpi_grade ? `Xếp loại ${employee.kpi_grade} · ${GRADE_LABEL[employee.kpi_grade]}` : '',
    figure: detail.raw_score > employee.kpi_score ? `Tổng ${num(detail.raw_score)}, giới hạn 100` : '',
    score: fmtKpi(employee.kpi_score),
    max: 100,
  })
  return rows
}

function buildSourceRows(items) {
  return summarizeBySource(items).map((r) => ({
    _bold: !!r.isTotal,
    label: r.label,
    jobs: r.jobs,
    lead: r.lead,
    worker: r.worker,
    days: num(r.days),
    workerPts: num(r.workerPts),
    leadPts: r.leadPts ? num(r.leadPts) : '—',
    due: r.due ? `${r.dueDone}/${r.due}` : '—',
    done: r.done,
  }))
}

function buildMeta({ employee, dateFrom, dateTo }) {
  const nameParts = [employee?.employee_code, employee?.full_name, employee?.department].filter(Boolean)
  return [
    { label: 'Nhân viên', value: nameParts.join(' · ') || '—' },
    {
      label: 'Khoảng thời gian',
      value: `${dayjs(dateFrom).format('DD/MM/YYYY')} – ${dayjs(dateTo).format('DD/MM/YYYY')}`,
    },
    {
      label: 'Điểm KPI',
      value: employee?.kpi_group === 'manager'
        ? 'Quản lý — không chấm KPI'
        : employee?.kpi_score == null
        ? 'Chưa chấm'
        : `${fmtKpi(employee.kpi_score)}/100${employee.kpi_grade ? ` · ${employee.kpi_grade} ${GRADE_LABEL[employee.kpi_grade]}` : ''}`,
    },
  ]
}

function buildFilenameSuffix(employee) {
  const code = (employee?.employee_code || '').replace(/[^\w-]+/g, '')
  const name = (employee?.full_name || 'NV').replace(/\s+/g, '_')
  return code || name || 'NV'
}

const TITLE = 'CHI TIẾT KPI NHÂN SỰ'

async function runPrint(items, { employee, dateFrom, dateTo, mode = 'print' } = {}) {
  const kpiRows = buildKpiRows(employee)
  const result = await openStyledListReportPrint({
    title: TITLE,
    metaItems: buildMeta({ employee, dateFrom, dateTo }),
    tableTitle: 'Điểm KPI',
    columns: KPI_COLUMNS,
    rows: kpiRows,
    extraHtml: buildDataTableHtml({
      title: 'Tóm tắt theo loại việc',
      columns: SOURCE_COLUMNS,
      rows: buildSourceRows(items),
    }),
    landscape: false,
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
  message.success(mode === 'pdf'
    ? 'Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF'
    : 'Đang in Chi tiết KPI')
  return result
}

export async function printStaffTimelineReport(items, options = {}) {
  return runPrint(items, { ...options, mode: 'print' })
}

export async function exportStaffTimelinePdf(items, options = {}) {
  return runPrint(items, { ...options, mode: 'pdf' })
}

export async function exportStaffTimelineExcel(items, { employee, dateFrom, dateTo } = {}) {
  try {
    const result = await exportStyledTablesExcel({
      title: TITLE,
      filenamePrefix: `ChiTietKPI_${buildFilenameSuffix(employee)}_`,
      sheetName: 'Chi tiết KPI',
      metaItems: buildMeta({ employee, dateFrom, dateTo }),
      tables: [
        { title: 'Điểm KPI', columns: KPI_COLUMNS, rows: buildKpiRows(employee) },
        { title: 'Tóm tắt theo loại việc', columns: SOURCE_COLUMNS, rows: buildSourceRows(items) },
      ],
    })
    message.success('Đã xuất Excel Chi tiết KPI')
    return result
  } catch (error) {
    console.error(error)
    message.error('Lỗi khi xuất file Excel')
    return { ok: false }
  }
}
