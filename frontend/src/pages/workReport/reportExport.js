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
  SUMMARY_COLUMNS,
  blockFacts,
  formatRows,
  maintenanceSiteRows,
  periodText,
  progressRows,
  summaryRows,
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

function metaItems(data, period, userName) {
  return [
    { label: 'Kỳ báo cáo', value: periodText(period) },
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
  const summary = summaryRows(data).filter((r) => !r.noAccess)
  const parts = []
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
  parts.push(signatureHtml(userName))
  return openStyledListReportPrint({
    title: TITLE,
    metaItems: metaItems(data, period, userName),
    columns: SUMMARY_COLUMNS,
    rows: summary,
    tableTitle: 'Tóm tắt theo loại việc',
    extraHtml: parts.join(''),
    landscape: false,
    mode,
    footnote: 'Việc trong kỳ chia theo trạng thái tại lúc lập báo cáo. Đúng hạn = trên số việc hoàn thành trong kỳ có hạn để so.',
  })
}

/** Excel */
export async function exportWorkReportExcel({ data, period, userName }) {
  const summary = summaryRows(data).filter((r) => !r.noAccess)
  const sheets = [{
    name: 'Tóm tắt',
    tables: [
      { title: 'Tóm tắt theo loại việc', columns: SUMMARY_COLUMNS, rows: summary },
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
  return exportStyledSheetsExcel({
    title: `${TITLE} — ${periodText(period)}`,
    filenamePrefix: 'BaoCaoTongHop',
    metaItems: metaItems(data, period, userName),
    sheets,
  })
}
