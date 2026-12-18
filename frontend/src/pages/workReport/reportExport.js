/**
 * Xuất Báo cáo tổng hợp.
 *
 * - PDF / In = bản TÓM TẮT cho lãnh đạo đọc nhanh (1–2 trang A4 dọc, chủ app chốt 2026-12-10): Tóm tắt theo loại
 *   việc (+ kỳ trước) · Điểm chính · Nhận xét · Việc cần chú ý · Kế hoạch gốc (bảng tổng) · Nhân lực (theo loại)
 *   · ô ký. Không in danh sách từng việc — danh sách đầy đủ nằm trong Excel.
 * - Excel = sheet «Tóm tắt» (cùng nội dung PDF) + mỗi loại việc một sheet danh sách đầy đủ + Kế hoạch gốc + Nhân lực.
 * Chỉ gồm các loại việc đang chọn; dữ liệu = đúng bản đang hiện trên trang.
 */
import dayjs from 'dayjs'
import { buildDataTableHtml, exportStyledSheetsExcel, openStyledListReportPrint } from '../../utils/listReportKit'
import { escapeHtml } from '../assignments/exportReportUtils'
import {
  ATTENTION_COLUMNS,
  DETAIL_COLUMNS,
  KEY_FACT_COLUMNS,
  KIND_LABEL,
  MAINT_ROUND_COLUMNS,
  MANPOWER_KIND_COLUMNS,
  PLAN_COLUMNS,
  PLAN_LATE_COLUMNS,
  SUMMARY_COLUMNS,
  STAFF_COLUMNS,
  STAFF_TEAMS,
  SUMMARY_COMPARE_COLUMNS,
  attentionTotals,
  blockFacts,
  formatRows,
  keyFactRows,
  maintenanceSiteRows,
  periodText,
  planRows,
  previousText,
  summaryExportRows,
} from './reportModel'

const TITLE = 'BÁO CÁO TỔNG HỢP CÔNG VIỆC'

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
const insightColumns = [{ key: 'text', label: 'Nhận xét', width: 100 }]

function summaryColumns(data) {
  return data?.previous ? [...SUMMARY_COLUMNS, ...SUMMARY_COMPARE_COLUMNS] : SUMMARY_COLUMNS
}

function attentionTitle(data) {
  const totals = attentionTotals(data)
  const sum = totals.reduce((s, t) => s + t.count, 0)
  if (!sum) return 'Việc cần chú ý'
  const shown = (data?.attention || []).length
  const by = totals.map((t) => `${t.label} ${t.count}`).join(', ')
  return `Việc cần chú ý — ${sum} việc (${by})${shown < sum ? `, hiện ${shown} nặng nhất` : ''}`
}

/** Các bảng của phần tóm tắt — dùng chung PDF và sheet «Tóm tắt» của Excel. */
function summaryTables(data) {
  const tables = []
  const facts = keyFactRows(data).filter((r) => r.facts)
  if (facts.length) tables.push({ title: 'Điểm chính theo loại việc', columns: KEY_FACT_COLUMNS, rows: facts })
  if (data?.insights?.length) tables.push({ title: 'Nhận xét', columns: insightColumns, rows: data.insights })
  tables.push({
    title: attentionTitle(data),
    columns: ATTENTION_COLUMNS,
    rows: data?.attention || [],
    emptyText: 'Không có việc quá hạn / chậm tiến độ',
  })
  const plan = data?.plan
  if (plan && planRows(data).some((r) => r.total)) {
    tables.push({ title: 'Tiến độ & đúng hạn theo kế hoạch gốc', columns: PLAN_COLUMNS,
      rows: formatRows(PLAN_COLUMNS, planRows(data)) })
  }
  const mp = data?.manpower
  if (mp) {
    tables.push({ title: `Nhân lực — ${mp.total_days} ngày công · ${mp.people} người`, columns: MANPOWER_KIND_COLUMNS,
      rows: formatRows(MANPOWER_KIND_COLUMNS, mp.by_kind) })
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
  <table style="width:100%;margin-top:28px;border:none;page-break-inside:avoid">
    <tr>
      <td style="width:50%;text-align:center;border:none"><strong>Người lập</strong><br/><em>(Ký, ghi rõ họ tên)</em><br/><br/><br/><br/>${escapeHtml(userName || '')}</td>
      <td style="width:50%;text-align:center;border:none"><strong>Duyệt</strong><br/><em>(Ký, ghi rõ họ tên)</em></td>
    </tr>
  </table>`

/** PDF / In — bản tóm tắt */
export async function printWorkReport({ data, period, userName, mode = 'print' }) {
  const parts = summaryTables(data).map((t) => buildDataTableHtml(t))
  parts.push(signatureHtml(userName))
  return openStyledListReportPrint({
    title: TITLE,
    metaItems: metaItems(data, period, userName),
    columns: summaryColumns(data),
    rows: summaryExportRows(data),
    tableTitle: 'Tóm tắt theo loại việc',
    extraHtml: parts.join(''),
    landscape: false,
    mode,
    footnote: 'Việc của kỳ = mới trong kỳ + việc từ trước chưa xong; trạng thái tính tại cuối kỳ, Tổng = Lên lịch + Đang làm + Đã xong + Quá hạn. '
      + 'Đúng hạn = trên số việc hoàn thành trong kỳ có hạn để so. '
      + 'Kỳ trước = kỳ liền trước cùng độ dài (kỳ đang chạy: cùng số ngày đầu kỳ). Danh sách từng việc: xem file Excel.',
  })
}

/** Excel — sheet Tóm tắt + danh sách đầy đủ */
export async function exportWorkReportExcel({ data, period, userName }) {
  const sheets = [{
    name: 'Tóm tắt',
    tables: [
      { title: 'Tóm tắt theo loại việc', columns: summaryColumns(data), rows: summaryExportRows(data) },
      ...summaryTables(data),
    ],
  }]
  ;(data?.kinds || []).forEach((kind) => {
    const block = data.blocks?.[kind]
    if (!block) return
    const columns = DETAIL_COLUMNS[kind].filter((c) => c.key !== 'actual_cost' || block.revenue)
    const listRows = kind === 'maintenance' ? maintenanceSiteRows(block.rows) : block.rows
    const tables = [
      { title: `${KIND_LABEL[kind]} — ${kind === 'maintenance' ? 'theo công trình' : 'danh sách trong kỳ'} (${(listRows || []).length}${block.rows_truncated ? ', đã cắt bớt' : ''})`,
        columns, rows: formatRows(columns, listRows), emptyText: 'Không có việc trong kỳ' },
    ]
    if (kind === 'maintenance' && block.round_rows?.length) {
      tables.push({ title: `Bảo trì — chi tiết từng đợt (${block.round_rows.length})`, columns: MAINT_ROUND_COLUMNS,
        rows: formatRows(MAINT_ROUND_COLUMNS, block.round_rows) })
    }
    tables.push({ title: `${KIND_LABEL[kind]} — chỉ số`, columns: factColumns, rows: factRows(kind, block) })
    if (block.top_sites?.length) {
      tables.push({ title: 'Công trình phát sinh nhiều nhất', columns: topColumns, rows: block.top_sites })
    }
    sheets.push({ name: KIND_LABEL[kind], tables })
  })
  const late = data?.plan?.rows || []
  if (late.length) {
    sheets.push({ name: 'Kế hoạch gốc', tables: [{
      title: `Việc trễ / đang quá hạn theo kế hoạch gốc (${data.plan.late_total}${late.length < data.plan.late_total ? `, hiện ${late.length}` : ''})`,
      columns: PLAN_LATE_COLUMNS,
      rows: formatRows(PLAN_LATE_COLUMNS, late),
    }] })
  }
  const mp = data?.manpower
  // Cá nhân theo đội — cùng số trang KPI (chủ app chốt 2026-12-18)
  const staffTables = STAFF_TEAMS
    .filter((t) => mp?.staff?.[t.key]?.length)
    .map((t) => ({ title: `${t.label} — ${mp.staff[t.key].length} người (cùng số trang KPI)`, columns: STAFF_COLUMNS,
      rows: formatRows(STAFF_COLUMNS, mp.staff[t.key]) }))
  if (mp && staffTables.length) {
    sheets.push({ name: 'Nhân lực', tables: [
      { title: 'Ngày công theo loại việc', columns: MANPOWER_KIND_COLUMNS, rows: formatRows(MANPOWER_KIND_COLUMNS, mp.by_kind) },
      ...staffTables,
    ] })
  }
  return exportStyledSheetsExcel({
    title: `${TITLE} — ${periodText(period)}`,
    filenamePrefix: 'BaoCaoTongHop',
    metaItems: metaItems(data, period, userName),
    sheets,
  })
}
