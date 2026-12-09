/**
 * Xuất Báo cáo tổng hợp: PDF / In (mẫu công ty, A4 dọc) và Excel (sheet Tóm tắt + mỗi loại việc một sheet).
 * Chỉ gồm các loại việc đang chọn; dữ liệu = đúng bản đang hiện trên trang.
 */
import dayjs from 'dayjs'
import { buildDataTableHtml, exportStyledSheetsExcel, openStyledListReportPrint } from '../../utils/listReportKit'
import { escapeHtml } from '../assignments/exportReportUtils'
import {
  ATTENTION_COLUMNS,
  DETAIL_COLUMNS,
  KIND_LABEL,
  MAINT_ROUND_COLUMNS,
  MANPOWER_DAYS_COLUMNS,
  MANPOWER_KIND_COLUMNS,
  MANPOWER_LEAD_COLUMNS,
  PLAN_COLUMNS,
  PLAN_LATE_COLUMNS,
  SUMMARY_COLUMNS,
  SUMMARY_COMPARE_COLUMNS,
  blockFacts,
  formatRows,
  maintenanceSiteRows,
  periodText,
  planRows,
  previousText,
  progressRows,
  summaryExportRows,
} from './reportModel'

const TITLE = 'BÁO CÁO TỔNG HỢP CÔNG VIỆC'
const PDF_LIST_LIMIT = 30

const factColumns = [
  { key: 'label', label: 'Chỉ số', width: 36 },
  { key: 'value', label: 'Giá trị', width: 22, align: 'center' },
]
const factRows = (kind, block) => blockFacts(kind, block).map(([label, value]) => ({
  label,
  value: value == null ? 0 : value,
}))
const topColumns = [
  { key: 'name', label: 'Công trình', width: 32 },
  { key: 'count', label: 'Số việc', width: 10, align: 'center' },
]

const insightColumns = [{ key: 'text', label: 'Nhận xét', width: 90 }]

function summaryColumns(data) {
  return data?.previous ? [...SUMMARY_COLUMNS, ...SUMMARY_COMPARE_COLUMNS] : SUMMARY_COLUMNS
}

/** Bảng dùng chung cho PDF + Excel: nhận xét, kế hoạch gốc, nhân lực. */
function phase2Tables(data, { lateLimit } = {}) {
  const tables = []
  if (data?.insights?.length) {
    tables.push({ title: 'Nhận xét', columns: insightColumns, rows: data.insights })
  }
  const plan = data?.plan
  if (plan && planRows(data).some((r) => r.total)) {
    tables.push({ title: 'Tiến độ & đúng hạn theo kế hoạch gốc', columns: PLAN_COLUMNS,
      rows: formatRows(PLAN_COLUMNS, planRows(data)) })
    const late = plan.rows || []
    if (late.length) {
      const rows = lateLimit ? late.slice(0, lateLimit) : late
      tables.push({
        title: `Việc trễ / đang quá hạn theo kế hoạch gốc (${plan.late_total}${rows.length < plan.late_total ? `, hiện ${rows.length}` : ''})`,
        columns: PLAN_LATE_COLUMNS,
        rows: formatRows(PLAN_LATE_COLUMNS, rows),
      })
    }
  }
  const mp = data?.manpower
  if (mp) {
    tables.push({ title: `Nhân lực — ${mp.total_days} ngày công · ${mp.people} người`, columns: MANPOWER_KIND_COLUMNS,
      rows: formatRows(MANPOWER_KIND_COLUMNS, mp.by_kind) })
    if (mp.top_leads?.length) {
      tables.push({ title: 'Phụ trách nhiều việc nhất', columns: MANPOWER_LEAD_COLUMNS,
        rows: formatRows(MANPOWER_LEAD_COLUMNS, mp.top_leads) })
    }
    if (mp.top_days?.length) {
      tables.push({ title: 'Nhiều ngày công nhất', columns: MANPOWER_DAYS_COLUMNS,
        rows: formatRows(MANPOWER_DAYS_COLUMNS, mp.top_days) })
    }
  }
  return tables
}

function metaItems(data, period, userName) {
  return [
    { label: 'Kỳ báo cáo', value: periodText(period) },
    ...(data?.previous ? [{ label: 'So với', value: previousText(data) }] : []),
    { label: 'Loại việc', value: (data?.kinds || []).map((k) => KIND_LABEL[k]).join(', ') },
    { label: 'Người lập', value: userName || '' },
    { label: 'Ngày lập', value: dayjs().format('DD/MM/YYYY HH:mm') },
  ]
}

const signatureHtml = (userName) => `
  <table style="width:100%;margin-top:28px;border:none">
    <tr>
      <td style="width:50%;text-align:center;border:none"><strong>Người lập</strong><br/><em>(Ký, ghi rõ họ tên)</em><br/><br/><br/><br/>${escapeHtml(userName || '')}</td>
      <td style="width:50%;text-align:center;border:none"><strong>Duyệt</strong><br/><em>(Ký, ghi rõ họ tên)</em></td>
    </tr>
  </table>`

/** PDF / In */
export async function printWorkReport({ data, period, userName, mode = 'print' }) {
  const summary = summaryExportRows(data)
  const parts = []
  const extra = phase2Tables(data, { lateLimit: PDF_LIST_LIMIT })
  const insight = extra.find((t) => t.title === 'Nhận xét')
  if (insight) parts.push(buildDataTableHtml(insight))
  if (data?.attention?.length) {
    parts.push(buildDataTableHtml({
      title: 'Việc cần lãnh đạo chú ý',
      columns: ATTENTION_COLUMNS,
      rows: data.attention,
    }))
  }
  ;(data?.kinds || []).forEach((kind) => {
    const block = data.blocks?.[kind]
    if (!block) return
    parts.push(buildDataTableHtml({ title: KIND_LABEL[kind], columns: factColumns, rows: factRows(kind, block) }))
    if (kind === 'construction' || kind === 'project') {
      const rows = progressRows(kind, block.rows)
      const columns = DETAIL_COLUMNS[kind].filter((c) => !['start_date', 'timing'].includes(c.key))
      parts.push(buildDataTableHtml({
        title: `${KIND_LABEL[kind]} đang ${kind === 'project' ? 'thực hiện' : 'thi công'} — tiến độ`
          + (rows.length > PDF_LIST_LIMIT ? ` (${PDF_LIST_LIMIT}/${rows.length}, đủ trong Excel)` : ''),
        columns,
        rows: formatRows(columns, rows.slice(0, PDF_LIST_LIMIT)),
      }))
    }
    if (kind === 'maintenance' && block.rows?.length) {
      const rows = maintenanceSiteRows(block.rows)
      const columns = DETAIL_COLUMNS.maintenance.filter((c) => !['zone', 'first_due', 'last_done'].includes(c.key))
      parts.push(buildDataTableHtml({
        title: 'Bảo trì theo công trình'
          + (rows.length > PDF_LIST_LIMIT ? ` (${PDF_LIST_LIMIT}/${rows.length}, đủ trong Excel)` : ''),
        columns,
        rows: formatRows(columns, rows.slice(0, PDF_LIST_LIMIT)),
      }))
    }
    if (block.top_sites?.length) {
      parts.push(buildDataTableHtml({
        title: `${KIND_LABEL[kind]} — công trình phát sinh nhiều nhất`,
        columns: topColumns,
        rows: block.top_sites,
      }))
    }
  })
  extra.filter((t) => t !== insight).forEach((t) => parts.push(buildDataTableHtml(t)))
  parts.push(signatureHtml(userName))
  return openStyledListReportPrint({
    title: TITLE,
    metaItems: metaItems(data, period, userName),
    columns: summaryColumns(data),
    rows: summary,
    tableTitle: 'Tóm tắt theo loại việc',
    extraHtml: parts.join(''),
    landscape: false,
    mode,
    footnote: 'Việc trong kỳ chia theo trạng thái tại lúc lập báo cáo. Đúng hạn = trên số việc hoàn thành trong kỳ có hạn để so. Kỳ trước = kỳ liền trước cùng độ dài. Kế hoạch gốc = số ngày thực hiện đã chốt khi việc bắt đầu (cùng luật KPI).',
  })
}

/** Excel */
export async function exportWorkReportExcel({ data, period, userName }) {
  const summary = summaryExportRows(data)
  const sheets = [{
    name: 'Tóm tắt',
    tables: [
      { title: 'Tóm tắt theo loại việc', columns: summaryColumns(data), rows: summary },
      ...phase2Tables(data).filter((t) => t.title === 'Nhận xét'),
      { title: 'Việc cần lãnh đạo chú ý', columns: ATTENTION_COLUMNS, rows: data?.attention || [],
        emptyText: 'Không có việc cần chú ý' },
    ],
  }]
  ;(data?.kinds || []).forEach((kind) => {
    const block = data.blocks?.[kind]
    if (!block) return
    const columns = DETAIL_COLUMNS[kind].filter((c) => c.key !== 'actual_cost' || block.revenue)
    const listRows = kind === 'maintenance' ? maintenanceSiteRows(block.rows) : block.rows
    const tables = [
      { title: `${KIND_LABEL[kind]} — chỉ số`, columns: factColumns, rows: factRows(kind, block) },
      { title: `${KIND_LABEL[kind]} — ${kind === 'maintenance' ? 'theo công trình' : 'danh sách trong kỳ'} (${(listRows || []).length})`,
        columns, rows: formatRows(columns, listRows), emptyText: 'Không có việc trong kỳ' },
    ]
    if (kind === 'maintenance' && block.round_rows?.length) {
      tables.push({ title: `Bảo trì — chi tiết từng đợt (${block.round_rows.length})`, columns: MAINT_ROUND_COLUMNS,
        rows: formatRows(MAINT_ROUND_COLUMNS, block.round_rows) })
    }
    if (block.top_sites?.length) {
      tables.splice(1, 0, { title: 'Công trình phát sinh nhiều nhất', columns: topColumns, rows: block.top_sites })
    }
    sheets.push({ name: KIND_LABEL[kind], tables })
  })
  const extra = phase2Tables(data).filter((t) => t.title !== 'Nhận xét')
  const planTables = extra.filter((t) => t.columns === PLAN_COLUMNS || t.columns === PLAN_LATE_COLUMNS)
  const mpTables = extra.filter((t) => !planTables.includes(t))
  if (planTables.length) sheets.push({ name: 'Kế hoạch gốc', tables: planTables })
  if (mpTables.length) sheets.push({ name: 'Nhân lực', tables: mpTables })
  return exportStyledSheetsExcel({
    title: `${TITLE} — ${periodText(period)}`,
    filenamePrefix: 'BaoCaoTongHop',
    metaItems: metaItems(data, period, userName),
    sheets,
  })
}
