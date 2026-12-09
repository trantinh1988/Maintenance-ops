/**
 * Báo cáo tổng hợp — logic thuần (không React): loại việc, mốc thời gian, dòng tóm tắt, cột bảng / xuất.
 * Số liệu do backend tính (`GET /api/work-report/`, services/work_report.py) — FE không tính lại.
 */
import dayjs from 'dayjs'

export const REPORT_KINDS = [
  { key: 'incident', label: 'Sự cố', unit: 'việc' },
  { key: 'repair', label: 'Sửa chữa', unit: 'phiếu' },
  { key: 'maintenance', label: 'Bảo trì', unit: 'đợt' },
  { key: 'construction', label: 'Hạng mục nhỏ', unit: 'hạng mục' },
  { key: 'project', label: 'Dự án', unit: 'dự án' },
]
export const KIND_LABEL = Object.fromEntries(REPORT_KINDS.map((k) => [k.key, k.label]))
export const ALL_KIND_KEYS = REPORT_KINDS.map((k) => k.key)

/** Mốc thêm cho nút Thời gian (ngoài mốc chung của FilterBar). */
export function extraPresets(today = dayjs()) {
  const t = today.startOf('day')
  const day = t.day() === 0 ? 7 : t.day()
  const weekStart = t.subtract(day - 1, 'day')
  const lastWeek = weekStart.subtract(7, 'day')
  const q = Math.floor(t.month() / 3)
  const qStart = t.month(q * 3).startOf('month')
  return [
    { key: 'last_week', label: 'Tuần trước', start: lastWeek, end: lastWeek.add(6, 'day') },
    { key: 'this_quarter', label: `Quý ${q + 1}`, start: qStart, end: qStart.add(2, 'month').endOf('month').startOf('day') },
    { key: 'this_year', label: `Năm ${t.year()}`, start: t.startOf('year'), end: t.endOf('year').startOf('day') },
  ]
}

export function defaultPeriod(today = dayjs()) {
  const t = today.startOf('day')
  return { start: t.startOf('month'), end: t.endOf('month').startOf('day') }
}

export function periodText(period) {
  if (!period) return ''
  const s = dayjs(period.start)
  const e = dayjs(period.end)
  if (s.isSame(e, 'day')) return s.format('DD/MM/YYYY')
  if (s.date() === 1 && s.isSame(e, 'month') && e.isSame(e.endOf('month'), 'day')) return `Tháng ${s.format('MM/YYYY')}`
  return `${s.format('DD/MM/YYYY')} – ${e.format('DD/MM/YYYY')}`
}

/** Tham số URL ↔ trạng thái trang */
export function parseKinds(raw) {
  const set = new Set(String(raw || '').split(',').filter((k) => ALL_KIND_KEYS.includes(k)))
  return set.size ? ALL_KIND_KEYS.filter((k) => set.has(k)) : [...ALL_KIND_KEYS]
}

export function parsePeriod(from, to) {
  const s = from ? dayjs(from) : null
  const e = to ? dayjs(to) : null
  if (!s?.isValid() || !e?.isValid()) return null
  return s.isAfter(e) ? { start: e, end: s } : { start: s, end: e }
}

export const fmtDate = (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '')
export const fmtDateTime = (v) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm') : '')
export const fmtNumber = (n) => (n == null ? '—' : Number(n).toLocaleString('vi-VN'))
export const fmtPercent = (n) => (n == null ? '—' : `${n}%`)
export function fmtVnd(n) {
  if (n == null) return '—'
  return `${Math.round(Number(n)).toLocaleString('vi-VN')} đ`
}

/** Bảng tóm tắt điều hành: một dòng / loại việc có trong báo cáo. */
export function summaryRows(data) {
  const blocks = data?.blocks || {}
  return (data?.kinds || []).map((kind) => {
    const b = blocks[kind]
    if (!b) return { key: kind, kind, label: KIND_LABEL[kind], noAccess: true }
    const s = b.summary || {}
    return {
      key: kind,
      kind,
      label: KIND_LABEL[kind],
      unit: s.unit,
      received: s.received,
      done: s.done,
      open: s.open,
      overdue: s.overdue,
      onTimeRate: s.on_time_rate,
      onTimeText: s.on_time_base ? `${s.on_time_rate}% (${s.on_time}/${s.on_time_base})` : '—',
    }
  })
}

export const SUMMARY_HINTS = {
  received: 'Phát sinh trong kỳ: Sự cố = báo trong kỳ · Sửa chữa = bắt đầu trong kỳ · Bảo trì = đợt đến hạn trong kỳ · Hạng mục nhỏ / Dự án = bắt đầu trong kỳ.',
  done: 'Xong trong kỳ: Sự cố / Sửa chữa / Hạng mục nhỏ = hoàn thành trong kỳ · Bảo trì = đợt đến hạn trong kỳ đã làm · Dự án = nghiệm thu trong kỳ.',
  open: 'Đang mở = tồn đọng hiện tại, mọi thời điểm (Bảo trì: đợt của kỳ chưa xong).',
  overdue: 'Quá hạn hiện tại, cùng luật trang nguồn (Bảo trì: đợt của kỳ đã qua ngày đến hạn mà chưa làm).',
  onTime: 'Tỉ lệ việc xong đúng hạn trên số việc xong có hạn để so.',
}

/** Màu cảnh báo cho số «Quá hạn» / «Chậm» */
export const toneForCount = (n, tone = 'danger') => (n ? tone : 'neutral')

// ---------------------------------------------------------------------------
// Cột danh sách (bảng trên trang + Excel). `get` = giá trị hiển thị.
// ---------------------------------------------------------------------------

export const DETAIL_COLUMNS = {
  incident: [
    { key: 'code', label: 'Mã sự cố', width: 16 },
    { key: 'site', label: 'Công trình', width: 28 },
    { key: 'system', label: 'Hệ thống', width: 16 },
    { key: 'priority', label: 'Mức độ', width: 12 },
    { key: 'status', label: 'Trạng thái', width: 14 },
    { key: 'leader', label: 'Phụ trách', width: 18 },
    { key: 'reported_at', label: 'Báo lúc', width: 17, format: fmtDateTime },
    { key: 'deadline', label: 'Hạn xử lý', width: 17, format: fmtDateTime },
    { key: 'resolved_at', label: 'Xong lúc', width: 17, format: fmtDateTime },
    { key: 'timing', label: 'Đúng hạn', width: 11 },
  ],
  repair: [
    { key: 'code', label: 'Mã phiếu', width: 18 },
    { key: 'title', label: 'Nội dung', width: 28 },
    { key: 'site', label: 'Công trình / khách', width: 24 },
    { key: 'status', label: 'Trạng thái', width: 14 },
    { key: 'leader', label: 'Phụ trách', width: 18 },
    { key: 'receive_date', label: 'Bắt đầu', width: 12, format: fmtDate },
    { key: 'expected_return_date', label: 'Hẹn xong', width: 12, format: fmtDate },
    { key: 'done_at', label: 'Xong', width: 12, format: fmtDate },
    { key: 'actual_cost', label: 'Thực thu', width: 14, align: 'right', format: (v) => (v == null ? '' : Math.round(v)) },
    { key: 'timing', label: 'Đúng hạn', width: 11 },
  ],
  maintenance: [
    { key: 'site', label: 'Công trình', width: 28 },
    { key: 'zone', label: 'Khu vực', width: 16 },
    { key: 'system', label: 'Hệ thống', width: 18 },
    { key: 'dot', label: 'Đợt', width: 6, align: 'center' },
    { key: 'due_date', label: 'Đến hạn', width: 12, format: fmtDate },
    { key: 'done_date', label: 'Ngày làm', width: 12, format: fmtDate },
    { key: 'status', label: 'Trạng thái', width: 14 },
    { key: 'leader', label: 'Phụ trách', width: 18 },
    { key: 'report', label: 'Biên bản', width: 10 },
    { key: 'timing', label: 'Đúng hạn', width: 13 },
  ],
  construction: [
    { key: 'name', label: 'Hạng mục', width: 26 },
    { key: 'site', label: 'Công trình', width: 24 },
    { key: 'leader', label: 'Phụ trách', width: 18 },
    { key: 'start_date', label: 'Bắt đầu', width: 12, format: fmtDate },
    { key: 'end_date', label: 'Kết thúc', width: 12, format: fmtDate },
    { key: 'step_label', label: 'Bước', width: 14 },
    { key: 'percent', label: '% thực tế', width: 10, align: 'center', format: (v) => (v == null ? 'Chưa cập nhật' : `${v}%`) },
    { key: 'planned', label: '% KH tới hôm nay', width: 12, align: 'center', format: (v) => (v == null ? '' : `${v}%`) },
    { key: 'behind', label: 'Chậm (điểm)', width: 10, align: 'center', format: (v) => (v ? v : '') },
    { key: 'timing', label: 'Đúng hạn', width: 11 },
  ],
  project: [
    { key: 'code', label: 'Mã dự án', width: 14 },
    { key: 'name', label: 'Dự án', width: 28 },
    { key: 'status', label: 'Trạng thái', width: 15 },
    { key: 'manager', label: 'Phụ trách', width: 18 },
    { key: 'start_date', label: 'Bắt đầu', width: 12, format: fmtDate },
    { key: 'planned_end_date', label: 'Kết thúc dự kiến', width: 13, format: fmtDate },
    { key: 'percent', label: '% thực tế', width: 10, align: 'center', format: (v) => `${v ?? 0}%` },
    { key: 'planned', label: '% KH tới hôm nay', width: 12, align: 'center', format: (v) => (v == null ? '' : `${v}%`) },
    { key: 'verdict', label: 'Tiến độ', width: 16 },
    { key: 'overdue_tasks', label: 'Công việc quá hạn', width: 11, align: 'center' },
    { key: 'timing', label: 'Đúng hạn', width: 11 },
  ],
}

/** Dòng đã định dạng theo cột (Excel / PDF). */
export function formatRows(columns, rows) {
  return (rows || []).map((row) => Object.fromEntries(columns.map((c) => {
    const raw = row[c.key]
    return [c.key, c.format ? c.format(raw, row) : raw]
  })))
}

/** Danh sách hiện trên trang cho Hạng mục nhỏ / Dự án: chỉ việc đang thi công / đang thực hiện, chậm trước. */
export function progressRows(kind, rows) {
  const list = (rows || []).filter((r) => (kind === 'construction'
    ? r.step === 2
    : ['Đang thực hiện', 'Chờ nghiệm thu'].includes(r.status)))
  const score = (r) => {
    if (r.timing === 'Quá hạn') return 0
    if (kind === 'construction') return r.behind ? 1 : r.percent == null ? 2 : 3
    return r.verdict === 'Chậm' ? 1 : r.verdict === 'Kế hoạch chưa đủ' ? 2 : 3
  }
  return [...list].sort((a, b) => score(a) - score(b)
    || ((b.behind || 0) - (a.behind || 0))
    || String(a.name || '').localeCompare(String(b.name || ''), 'vi'))
}

export const ATTENTION_COLUMNS = [
  { key: 'kind_label', label: 'Loại', width: 13 },
  { key: 'title', label: 'Việc', width: 22 },
  { key: 'site', label: 'Công trình', width: 28 },
  { key: 'reason', label: 'Vấn đề', width: 34 },
  { key: 'leader', label: 'Phụ trách', width: 18 },
]

export const SUMMARY_COLUMNS = [
  { key: 'label', label: 'Loại việc', width: 16 },
  { key: 'received', label: 'Phát sinh', width: 11, align: 'center' },
  { key: 'done', label: 'Xong', width: 10, align: 'center' },
  { key: 'open', label: 'Đang mở', width: 10, align: 'center' },
  { key: 'overdue', label: 'Quá hạn', width: 10, align: 'center' },
  { key: 'onTimeText', label: 'Đúng hạn', width: 14, align: 'center' },
]

/** Dòng chỉ số chính của từng khối — dùng chung cho thẻ trên trang và bảng chỉ số trong PDF / Excel. */
export function blockFacts(kind, b) {
  if (!b) return []
  const s = b.summary || {}
  const a = b.attention || {}
  switch (kind) {
    case 'incident':
      return [
        ['Báo trong kỳ', s.received],
        ['Xử lý xong trong kỳ', s.done],
        ['Thời gian xử lý trung bình (trung vị)', b.median_hours == null ? '—' : `${b.median_hours} giờ`],
        ['Đúng hạn', s.on_time_base ? `${s.on_time_rate}%` : '—'],
        ['Đang mở (hiện tại)', a.open],
        ['Quá hạn (hiện tại)', a.overdue],
        ['Chưa phân công', a.unassigned],
        ['Hệ thống lặp lại sự cố', a.repeat_pairs],
      ]
    case 'repair': {
      const out = [
        ['Bắt đầu trong kỳ', s.received],
        ['Hoàn thành trong kỳ', s.done],
        ['Thời gian sửa trung bình', b.avg_days == null ? '—' : `${b.avg_days} ngày`],
        ['Đúng hẹn', s.on_time_base ? `${s.on_time_rate}%` : '—'],
        ['Đang mở (hiện tại)', a.open],
        ['Quá hẹn (hiện tại)', a.overdue],
        ['Xong chờ trả khách', a.not_returned],
      ]
      if (b.revenue) {
        out.push(['Doanh thu ghi nhận trong kỳ', fmtVnd(b.revenue.total)])
        out.push(['Phiếu thu phí đang mở (dự kiến)', `${b.revenue.pipeline_count} · ${fmtVnd(b.revenue.pipeline_estimated)}`])
        out.push(['Phiếu thu phí chưa nhập giá', b.revenue.missing_cost])
      }
      return out
    }
    case 'maintenance': {
      const p = b.period || {}
      const c = b.current || {}
      return [
        ['Đợt đến hạn trong kỳ', `${p.total ?? 0} (${p.buildings ?? 0} công trình)`],
        ['Đã làm', p.done],
        ['Đang làm', p.in_progress],
        ['Trễ chưa làm', p.late_open],
        ['Làm đúng hạn', s.on_time_base ? `${s.on_time_rate}%` : '—'],
        ['Đợt xong thiếu biên bản', p.missing_report],
        ['Công trình quá hạn (hiện tại)', `${c.overdue_buildings ?? 0} (${c.overdue_unplanned_buildings ?? 0} chưa điều phối)`],
        [`Công trình tới hạn ≤ ${c.due_days ?? 20} ngày`, c.due_buildings],
      ]
    }
    case 'construction': {
      const pr = b.progress || {}
      return [
        ...(b.steps || []).map((st) => [st.label, st.count]),
        ['Đang thi công đã cập nhật %', `${pr.updated ?? 0}/${pr.tracked ?? 0}`],
        ['% trung bình (thực tế / KH)', pr.avg_percent == null ? '—' : `${pr.avg_percent}% / ${fmtPercent(pr.avg_planned)}`],
        [`Chậm > ${b.behind_points} điểm`, pr.behind],
        ['Quá hạn (hiện tại)', a.overdue],
        ['Trễ bắt đầu', a.late_start],
        ['Đã chuyển bảo hành', b.warranty],
      ]
    }
    case 'project': {
      const g = b.groups || {}
      const v = b.verdicts || {}
      return [
        ['Lập kế hoạch', g.planning],
        ['Đang thực hiện', g.in_progress],
        ['Chờ nghiệm thu', g.pending_acceptance],
        ['Đã xong', g.done],
        ['% trung bình (thực tế / KH)', b.avg_percent == null ? '—' : `${b.avg_percent}% / ${fmtPercent(b.avg_planned)}`],
        ['Chậm / Đúng / Vượt tiến độ', `${v['Chậm'] || 0} / ${v['Đúng tiến độ'] || 0} / ${v['Vượt'] || 0}`],
        ['Kế hoạch chưa đủ', v['Kế hoạch chưa đủ'] || 0],
        ['Quá hạn kết thúc', a.overdue],
        ['Có công việc quá hạn', a.overdue_tasks],
        ['Sắp hết hạn 14 ngày', a.ending_soon],
      ]
    }
    default:
      return []
  }
}
