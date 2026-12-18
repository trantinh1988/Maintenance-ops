/**
 * Báo cáo tổng hợp — logic thuần (không React): loại việc, mốc thời gian, dòng tóm tắt, cột bảng / xuất.
 * Số liệu do backend tính (`GET /api/work-report/`, services/work_report.py) — FE không tính lại.
 */
import dayjs from 'dayjs'

export const REPORT_KINDS = [
  { key: 'incident', label: 'Sự cố', unit: 'sự cố' },
  { key: 'repair', label: 'Sửa chữa', unit: 'phiếu' },
  { key: 'maintenance', label: 'Bảo trì', unit: 'công trình' },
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

/** Kỳ chọn nhanh trên đầu trang (chủ app chốt 2026-12-10: thêm «Hôm nay» — việc tính tới lúc xem). */
export function quickPeriods(today = dayjs()) {
  const t = today.startOf('day')
  const day = t.day() === 0 ? 7 : t.day()
  const weekStart = t.subtract(day - 1, 'day')
  return [
    { key: 'today', label: 'Hôm nay', start: t, end: t },
    { key: 'week', label: 'Tuần này', start: weekStart, end: weekStart.add(6, 'day') },
    { key: 'month', label: 'Tháng này', start: t.startOf('month'), end: t.endOf('month').startOf('day') },
    { key: 'year', label: 'Năm nay', start: t.startOf('year'), end: t.endOf('year').startOf('day') },
  ]
}

export function quickKeyOf(period, today = dayjs()) {
  if (!period) return null
  const hit = quickPeriods(today).find((q) => dayjs(period.start).isSame(q.start, 'day') && dayjs(period.end).isSame(q.end, 'day'))
  return hit ? hit.key : null
}

export function defaultPeriod(today = dayjs()) {
  const t = today.startOf('day')
  return { start: t.startOf('month'), end: t.endOf('month').startOf('day') }
}

export function periodText(period) {
  if (!period) return ''
  const s = dayjs(period.start)
  const e = dayjs(period.end)
  if (s.isSame(e, 'day')) return s.isSame(dayjs(), 'day') ? `hôm nay ${s.format('DD/MM/YYYY')}` : s.format('DD/MM/YYYY')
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

/** Tiền gọn cho thẻ: 1.250.000 → «1,3 tr», 2.400.000.000 → «2,4 tỷ» */
export function fmtMoneyShort(n) {
  const v = Number(n || 0)
  if (v >= 1e9) return `${(v / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tỷ`
  if (v >= 1e6) return `${(v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`
  return `${Math.round(v).toLocaleString('vi-VN')} đ`
}

/** Bảng tóm tắt điều hành: một dòng / loại việc có trong báo cáo. */
export function summaryRows(data) {
  const blocks = data?.blocks || {}
  return (data?.kinds || []).map((kind) => {
    const b = blocks[kind]
    if (!b) return { key: kind, kind, label: KIND_LABEL[kind], noAccess: true }
    const s = b.summary || {}
    const st = s.status || {}
    return {
      key: kind,
      kind,
      label: KIND_LABEL[kind],
      unit: s.unit,
      total: st.total ?? 0,
      pending: st.pending ?? 0,
      doing: st.doing ?? 0,
      done: st.done ?? 0,
      overdue: st.overdue ?? 0,
      carried: st.carried ?? 0,
      newCount: st.new ?? 0,
      onTimeRate: s.on_time_rate,
      onTimeText: s.on_time_base ? `${s.on_time_rate}% (${s.on_time}/${s.on_time_base})` : '—',
      overdueUnplanned: s.overdue_unplanned_sites ?? null,
      prev: data?.previous?.summary?.[kind] || null,
    }
  })
}

/**
 * So kỳ trước: chênh lệch của một số (null = không có kỳ trước). `goodWhenUp`: true (Hoàn thành, Đúng hạn),
 * false (Quá hạn), null = trung tính (Tổng trong kỳ).
 */
export function compareDelta(cur, prev, goodWhenUp = null) {
  if (cur == null || prev == null) return null
  const diff = Number(cur) - Number(prev)
  let tone = 'neutral'
  if (diff && goodWhenUp != null) tone = (diff > 0) === goodWhenUp ? 'success' : 'danger'
  return { diff, prev, tone, text: diff === 0 ? '=' : `${diff > 0 ? '↑' : '↓'}${Math.abs(diff)}` }
}

/** Nhãn kỳ trước: «Tháng 11/2026» / «01/11/2026 – 10/11/2026 (cùng 10 ngày đầu)» */
export function previousText(data) {
  const p = data?.previous
  if (!p) return ''
  const text = periodText({ start: dayjs(p.from), end: dayjs(p.to) })
  return p.partial ? `${text} (cùng ${p.days} ngày đầu kỳ)` : text
}

/**
 * Bảng Tóm tắt khi xuất: thêm cột kỳ trước cho Tổng và Đúng hạn — hai số so được giữa hai kỳ.
 * (Hoàn thành / Quá hạn đếm theo trạng thái HIỆN TẠI: việc kỳ trước có thêm thời gian để xong nên so sẽ lệch.)
 */
export function summaryExportRows(data) {
  return summaryRows(data).filter((r) => !r.noAccess).map((r) => ({
    ...r,
    prevTotal: r.prev ? r.prev.total : '—',
    prevOnTime: r.prev?.on_time_rate == null ? '—' : `${r.prev.on_time_rate}%`,
  }))
}

export const SUMMARY_COMPARE_COLUMNS = [
  { key: 'prevTotal', label: 'Tổng kỳ trước', width: 12, align: 'center' },
  { key: 'prevOnTime', label: 'Đúng hạn kỳ trước', width: 13, align: 'center' },
]

// ---------------------------------------------------------------------------
// Tiến độ & đúng hạn theo kế hoạch gốc, nhân lực, nhận xét (GĐ2)
// ---------------------------------------------------------------------------

export const PLAN_HINT = 'Theo kế hoạch gốc (số ngày thực hiện đã chốt khi việc bắt đầu) — cùng luật điểm Tiến độ của KPI. '
  + 'Mỗi việc tính ở đúng một kỳ: ngày xong nếu xong trước hạn, không thì ngày hết số ngày dự kiến. '
  + 'Trễ khách quan = có lý do khách hàng, vật tư, thời tiết hoặc khác. Việc chưa có kế hoạch gốc (bắt đầu trước ngày áp dụng) không có ở đây.'

export function planRows(data) {
  const plan = data?.plan
  if (!plan) return []
  return Object.entries(plan.by_kind || {}).map(([kind, c]) => ({
    key: kind,
    kind,
    label: KIND_LABEL[kind],
    ...c,
    metText: c.finished ? `${c.met_rate}% (${c.met}/${c.finished})` : '—',
  }))
}

export const PLAN_COLUMNS = [
  { key: 'label', label: 'Loại việc', width: 16 },
  { key: 'total', label: 'Đến hạn trong kỳ', width: 12, align: 'center' },
  { key: 'early', label: 'Xong sớm', width: 10, align: 'center' },
  { key: 'on_time', label: 'Đúng hạn', width: 10, align: 'center' },
  { key: 'late_team', label: 'Trễ do đội', width: 11, align: 'center' },
  { key: 'late_excused', label: 'Trễ khách quan', width: 12, align: 'center' },
  { key: 'overdue', label: 'Đang quá hạn', width: 11, align: 'center' },
  { key: 'metText', label: 'Đạt hạn', width: 14, align: 'center' },
]

const lateText = (r) => {
  if (r.status === 'Đang quá hạn') return r.late_days ? `${r.late_days} ngày` : ''
  if (r.late_hours != null) return `${r.late_hours} giờ`
  return r.late_days ? `${r.late_days} ngày` : ''
}

export const PLAN_LATE_COLUMNS = [
  { key: 'kind_label', label: 'Loại', width: 13 },
  { key: 'title', label: 'Việc', width: 28 },
  { key: 'site', label: 'Công trình / dự án', width: 24 },
  { key: 'status', label: 'Kết quả', width: 13 },
  { key: 'days', label: 'Ngày KH → thực tế', width: 14, get: (r) => (r.planned_days != null ? `${r.planned_days} → ${r.actual_days ?? '…'}` : '') },
  { key: 'late', label: 'Trễ', width: 10, get: lateText },
  { key: 'reason', label: 'Lý do', width: 20 },
]

export const MANPOWER_HINT = 'Cùng nguồn Lịch công tác / Thống kê KPI: ngày công = ngày có tên trên lưới phân công (cả ngày 1, ca sáng / chiều 0,5) tới hôm nay; một người một ngày tối đa 1 công, làm nhiều việc cùng ngày thì chia theo ca. Dự án tính 1 việc / dự án.'

export const MANPOWER_KIND_COLUMNS = [
  { key: 'label', label: 'Loại việc', width: 16 },
  { key: 'days', label: 'Ngày công', width: 11, align: 'center', get: (r) => fmtNumber(r.days) },
  { key: 'share', label: '% ngày công', width: 11, align: 'center', get: (r) => fmtPercent(r.share) },
  { key: 'people', label: 'Số người làm', width: 11, align: 'center' },
  { key: 'jobs', label: 'Lượt việc', width: 10, align: 'center' },
]

export const MANPOWER_LEAD_COLUMNS = [
  { key: 'name', label: 'Người phụ trách', width: 24 },
  { key: 'lead_jobs', label: 'Việc phụ trách', width: 13, align: 'center' },
  { key: 'days', label: 'Ngày công làm', width: 13, align: 'center', get: (r) => fmtNumber(r.days) },
]

export const MANPOWER_DAYS_COLUMNS = [
  { key: 'name', label: 'Nhân viên', width: 24 },
  { key: 'days', label: 'Ngày công', width: 12, align: 'center', get: (r) => fmtNumber(r.days) },
  { key: 'work_jobs', label: 'Việc tham gia', width: 12, align: 'center' },
  { key: 'lead_jobs', label: 'Việc phụ trách', width: 12, align: 'center' },
]

// Bảng cá nhân theo đội (chủ app chốt 2026-12-18) — số lấy thẳng từ bộ tính trang KPI (`manpower.staff`),
// cùng tên cột trang Thống kê KPI: Phụ trách · Thực hiện · Chuyên cần · Công làm · KPI.
export const STAFF_HINT = 'Cùng số trang KPI (Lịch công tác → Thống kê KPI) cho cùng kỳ: Phụ trách / Thực hiện = số việc; '
  + 'Chuyên cần = ngày có mặt / phải có mặt; Công làm = ngày công × hệ số loại việc so với chuẩn 1 công / ngày, «+ PT» = công phụ trách; '
  + 'KPI 0–100 (quản lý không chấm). Khác «Ngày công» ở bảng trên (ngày thô, không hệ số).'
const fmtPair = (a, b) => (a == null ? '—' : `${fmtNumber(a)}${b ? ` / ${fmtNumber(b)}` : ''}`)
export const STAFF_COLUMNS = [
  { key: 'name', label: 'Nhân viên', width: 24 },
  { key: 'lead_jobs', label: 'Phụ trách', width: 10, align: 'center' },
  { key: 'work_jobs', label: 'Thực hiện', width: 10, align: 'center' },
  { key: 'present_days', label: 'Chuyên cần (ngày)', width: 15, align: 'center', get: (r) => fmtPair(r.present_days, r.need_days) },
  { key: 'worker_points', label: 'Công làm', width: 15, align: 'center', get: (r) => fmtPair(r.worker_points, r.output_target) },
  { key: 'lead_points', label: 'Công PT', width: 10, align: 'center', get: (r) => (r.lead_points ? fmtNumber(r.lead_points) : '') },
  { key: 'score', label: 'KPI', width: 10, align: 'center',
    get: (r) => (r.manager ? 'Quản lý' : r.score == null ? '—' : `${fmtNumber(r.score)}${r.grade ? ` · ${r.grade}` : ''}`) },
]
export const STAFF_TEAMS = [{ key: 'tech', label: 'Kỹ thuật' }, { key: 'external', label: 'Đội ngoài' }]

export const INSIGHT_TONE = { bad: 'danger', warn: 'warning', good: 'success', info: 'info' }

export const SUMMARY_HINTS = {
  compare: '↑ / ↓ chỉ so ở Tổng và Đúng hạn. Kỳ đang chạy so với cùng số ngày đầu của kỳ trước.',
  total: 'Việc của kỳ = việc mới trong kỳ + việc từ trước còn chưa xong lúc đầu kỳ (không tính đã hủy). Trạng thái tính tại CUỐI KỲ (kỳ đang chạy = hiện tại): Tổng = Lên lịch + Đang làm + Đã xong + Quá hạn, không chồng nhau. Bảo trì đếm công trình (đợt đến hạn tới cuối kỳ; đợt chưa tới hạn là «Sắp tới», không tính).',
  carried: 'Việc bắt đầu / báo từ trước kỳ mà tới đầu kỳ vẫn chưa xong (đã nằm trong Tổng).',
  pending: 'Chưa bắt đầu và chưa quá hạn. Sự cố gồm cả phiếu mới ghi nhận · Dự án = Lập kế hoạch · Bảo trì = công trình có đợt đã xếp lịch trên Điều phối nhưng chưa tới ngày làm (hoặc đến hạn đúng hôm nay, chưa điều phối).',
  doing: 'Đang làm và chưa quá hạn. Dự án gồm Đang thực hiện + Chờ nghiệm thu · Bảo trì = công trình có đợt đã tới ngày làm trên Điều phối, bắt đầu đúng hạn.',
  done: 'Xong tới cuối kỳ (Sửa chữa gồm cả Đã trả khách, Dự án = Đã nghiệm thu / Đã đóng, Bảo trì = công trình đã làm hết các đợt đã đến hạn).',
  overdue: 'Chưa xong tại cuối kỳ mà đã qua hạn — tách riêng, không nằm trong Lên lịch / Đang làm (Bảo trì: còn đợt đã qua hạn mà chưa điều phối, hoặc việc trên Điều phối bắt đầu sau hạn — cùng tab Quá hạn của Kế hoạch).',
  onTime: 'Tỉ lệ hoàn thành đúng hạn trên số việc hoàn thành trong kỳ có hạn để so (Bảo trì: công trình đã làm hết đợt, mọi đợt trong khung đợt theo HĐ).',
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
    { key: 'resolved_at', label: 'Hoàn thành lúc', width: 17, format: fmtDateTime },
    { key: 'timing', label: 'Đúng hạn', width: 11 },
  ],
  repair: [
    { key: 'code', label: 'Mã phiếu', width: 18 },
    { key: 'title', label: 'Nội dung', width: 28 },
    { key: 'site', label: 'Công trình / khách', width: 24 },
    { key: 'status', label: 'Trạng thái', width: 14 },
    { key: 'leader', label: 'Phụ trách', width: 18 },
    { key: 'receive_date', label: 'Bắt đầu', width: 12, format: fmtDate },
    { key: 'expected_return_date', label: 'Kết thúc dự kiến', width: 13, format: fmtDate },
    { key: 'done_at', label: 'Hoàn thành lúc', width: 13, format: fmtDate },
    { key: 'actual_cost', label: 'Thực thu', width: 14, align: 'right', format: (v) => (v == null ? '' : Math.round(v)) },
    { key: 'timing', label: 'Đúng hạn', width: 11 },
  ],
  maintenance: [
    { key: 'site', label: 'Công trình', width: 28 },
    { key: 'zone', label: 'Khu vực', width: 16 },
    { key: 'systems', label: 'Hệ thống', width: 24 },
    { key: 'progress', label: 'Đợt đã làm / đã đến hạn', width: 12, align: 'center' },
    { key: 'upcoming', label: 'Đợt sắp tới', width: 9, align: 'center', format: (v) => (v ? v : '') },
    { key: 'status', label: 'Trạng thái', width: 14 },
    { key: 'first_due', label: 'Đến hạn từ', width: 12, format: fmtDate },
    { key: 'last_done', label: 'Ngày làm gần nhất', width: 13, format: fmtDate },
    { key: 'leader', label: 'Phụ trách', width: 20 },
    { key: 'missing_report', label: 'Thiếu biên bản', width: 10, align: 'center', format: (v) => (v ? v : '') },
    { key: 'current', label: 'Tình trạng hiện tại', width: 14 },
    { key: 'timing', label: 'Đúng hạn', width: 11 },
    { key: 'note', label: 'Ghi chú', width: 30 },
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
    { key: 'behind', label: 'Chậm so KH (%)', width: 10, align: 'center', format: (v) => (v ? v : '') },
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

/** Chi tiết từng đợt Bảo trì (sheet riêng trong Excel). */
export const MAINT_ROUND_COLUMNS = [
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
  { key: 'task_start', label: 'Ngày làm trên Điều phối', width: 13, format: fmtDate },
  { key: 'late_note', label: 'Ghi chú', width: 26 },
]

/** Bảo trì trên trang / PDF: công trình quá hạn trước, rồi chưa xong, rồi đã xong, cuối cùng chỉ có đợt sắp tới. */
export function maintenanceSiteRows(rows) {
  const rank = (r) => (r.timing === 'Quá hạn' ? 0 : r.bucket === 'done' ? 2 : r.bucket === 'upcoming' ? 3 : 1)
  return [...(rows || [])].sort((a, b) => rank(a) - rank(b)
    || String(a.site || '').localeCompare(String(b.site || ''), 'vi'))
}

/** Dòng đã định dạng theo cột (Excel / PDF). */
export function formatRows(columns, rows) {
  return (rows || []).map((row) => Object.fromEntries(columns.map((c) => {
    if (c.get) return [c.key, c.get(row)]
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
  { key: 'site', label: 'Công trình / dự án', width: 28 },
  { key: 'title', label: 'Việc', width: 22 },
  { key: 'reason', label: 'Vấn đề', width: 36 },
  { key: 'leader', label: 'Phụ trách', width: 18 },
]

export const SUMMARY_COLUMNS = [
  { key: 'label', label: 'Loại việc', width: 16 },
  { key: 'total', label: 'Tổng', width: 9, align: 'center' },
  { key: 'carried', label: 'Từ trước', width: 10, align: 'center' },
  { key: 'pending', label: 'Lên lịch', width: 10, align: 'center' },
  { key: 'doing', label: 'Đang làm', width: 10, align: 'center' },
  { key: 'done', label: 'Đã xong', width: 10, align: 'center' },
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
        ['Hoàn thành trong kỳ', s.done],
        ['Một nửa số sự cố xử lý xong trong', b.median_hours == null ? '—' : `${fmtNumber(b.median_hours)} giờ`],
        ['Đúng hạn', s.on_time_base ? `${s.on_time_rate}%` : '—'],
        ['Hiện còn chưa xong (mọi thời điểm)', a.open],
        ['Trong đó quá hạn', a.overdue],
        ['Chưa có người phụ trách', a.unassigned],
        ['Hệ thống hỏng lặp lại (≥ 2 lần / 90 ngày)', a.repeat_pairs],
      ]
    case 'repair': {
      const out = [
        ['Bắt đầu trong kỳ', s.received],
        ['Hoàn thành trong kỳ', s.done],
        ['Một nửa số phiếu sửa xong trong', b.median_days == null ? '—' : fmtDuration(b.median_days)],
        ['Đúng hẹn', s.on_time_base ? `${s.on_time_rate}%` : '—'],
        ['Hiện còn chưa xong (mọi thời điểm)', a.open],
        ['Trong đó quá hẹn trả', a.overdue],
        ['Sửa xong, chờ trả khách', a.not_returned],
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
      const st = s.status || {}
      return [
        ['Công trình có đợt đã đến hạn', s.received ?? 0],
        ['Đợt đã đến hạn', `${p.due ?? 0} · đã làm ${p.done ?? 0} · trễ chưa làm ${p.late_open ?? 0}`],
        ['Đã xong (làm hết đợt đã đến hạn)', st.done],
        ['Đang làm (đợt đang thực hiện)', st.doing],
        ['Lên lịch', st.pending],
        ['Quá hạn (còn đợt trễ chưa làm)', st.overdue],
        ['Từ trước kỳ (chưa xong lúc đầu kỳ)', st.carried],
        ...(p.upcoming ? [['Sắp tới (đợt chưa tới hạn)', `${p.upcoming} đợt · ${s.upcoming_sites ?? 0} công trình chỉ có đợt sắp tới`]] : []),
        ['Hoàn thành đúng hạn', s.on_time_base ? `${s.on_time_rate}%` : '—'],
        ['Đợt đã làm chưa có biên bản', p.missing_report],
        ['Công trình quá hạn bảo trì (hiện tại)', `${c.overdue_buildings ?? 0} (${c.overdue_unplanned_buildings ?? 0} chưa xếp lịch)`],
        [`Công trình tới hạn ≤ ${c.due_days ?? 20} ngày`, c.due_buildings],
        // HĐ đã hết hạn còn đợt chưa làm (nhóm riêng, không cộng vào quá hạn)
        ...(c.owed_buildings
          ? [['HĐ hết hạn còn nợ đợt (hiện tại)', `${c.owed_buildings} công trình · ${c.owed_rounds ?? 0} đợt (${c.owed_unplanned_buildings ?? 0} chưa làm bù)`]]
          : []),
      ]
    }
    case 'construction': {
      const pr = b.progress || {}
      return [
        ...(b.steps || []).map((st) => [st.label, st.count]),
        ['Đang thi công đã báo % tiến độ', `${pr.updated ?? 0}/${pr.tracked ?? 0}`],
        ['Tiến độ trung bình (thực tế / kế hoạch)', pr.avg_percent == null ? '—' : `${pr.avg_percent}% / ${fmtPercent(pr.avg_planned)}`],
        [`Chậm hơn kế hoạch quá ${b.behind_points}%`, pr.behind],
        ['Quá hạn (hiện tại)', a.overdue],
        ['Chưa bắt đầu dù đã tới ngày', a.late_start],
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
        ['Tiến độ trung bình (thực tế / kế hoạch)', b.avg_percent == null ? '—' : `${b.avg_percent}% / ${fmtPercent(b.avg_planned)}`],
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

/**
 * 2–4 điểm chính rút gọn của một loại việc — cho thẻ trên trang và bảng «Điểm chính» của PDF / Excel tóm tắt.
 * tone: danger / warning khi cần chú ý (chỉ khi > 0), còn lại trung tính. Số lấy nguyên từ backend.
 */
/** Số ngày → «10 giờ» khi < 1 ngày, «2,5 ngày» khi từ 1 ngày. */
export function fmtDuration(days) {
  if (days == null) return '—'
  return days < 1 ? `${fmtNumber(Math.max(1, Math.round(days * 24)))} giờ` : `${fmtNumber(days)} ngày`
}

/** «Hiện còn N <đơn vị> chưa xong[, M <quá hạn>]» — tồn đọng mọi thời điểm, không chỉ trong kỳ. */
function stillOpen(open, unit, overdue, overdueLabel) {
  if (!open) return `Hiện không còn ${unit} nào chưa xong`
  return `Hiện còn ${open} ${unit} chưa xong${overdue ? `, ${overdue} ${overdueLabel}` : ''}`
}

export function keyFacts(kind, b) {
  if (!b) return []
  const a = b.attention || {}
  const out = []
  const add = (text, n, tone) => out.push({ text, tone: n ? tone : null })
  switch (kind) {
    case 'incident':
      if (b.median_hours != null) add(`Một nửa số sự cố xử lý xong trong ${fmtNumber(b.median_hours)} giờ`)
      add(stillOpen(a.open, 'sự cố', a.overdue, 'quá hạn'), a.overdue, 'danger')
      if (a.unassigned) add(`${a.unassigned} sự cố chưa có người phụ trách`, a.unassigned, 'warning')
      if (a.repeat_pairs) add(`${a.repeat_pairs} hệ thống hỏng lặp lại (≥ 2 lần / 90 ngày)`, a.repeat_pairs, 'warning')
      break
    case 'repair':
      if (b.median_days != null) add(`Một nửa số phiếu sửa xong trong ${fmtDuration(b.median_days)}`)
      add(stillOpen(a.open, 'phiếu', a.overdue, 'quá hẹn trả'), a.overdue, 'danger')
      if (a.not_returned) add(`${a.not_returned} phiếu sửa xong, chờ trả khách`, a.not_returned_overdue, 'warning')
      if (b.revenue) add(`Doanh thu trong kỳ ${fmtMoneyShort(b.revenue.total)}`)
      break
    case 'maintenance': {
      const p = b.period || {}
      const c = b.current || {}
      add(`Đã làm ${p.done ?? 0}/${p.due ?? 0} đợt đến hạn${p.late_open ? `, ${p.late_open} đợt trễ chưa làm` : ''}`,
        p.late_open, 'danger')
      if (p.upcoming) add(`Còn ${p.upcoming} đợt chưa tới hạn trong kỳ`)
      if (p.missing_report) add(`${p.missing_report} đợt đã làm chưa có biên bản`, p.missing_report, 'warning')
      if (c.overdue_buildings) {
        add(`Hiện có ${c.overdue_buildings} công trình quá hạn bảo trì`
          + (c.overdue_unplanned_buildings ? ` (${c.overdue_unplanned_buildings} chưa xếp lịch)` : ''),
        c.overdue_buildings, 'danger')
      }
      if (c.owed_buildings) add(`${c.owed_buildings} công trình hết hợp đồng còn nợ đợt`, c.owed_buildings, 'warning')
      break
    }
    case 'construction': {
      const pr = b.progress || {}
      if (pr.avg_percent != null) add(`Tiến độ trung bình ${pr.avg_percent}% (kế hoạch ${fmtPercent(pr.avg_planned)})`)
      if (pr.tracked) add(`${pr.updated ?? 0}/${pr.tracked} hạng mục đang thi công đã báo % tiến độ`, pr.not_updated, 'warning')
      if (pr.behind) add(`${pr.behind} hạng mục chậm hơn kế hoạch quá ${b.behind_points}%`, pr.behind, 'warning')
      if (a.late_start) add(`${a.late_start} hạng mục chưa bắt đầu dù đã tới ngày`, a.late_start, 'warning')
      break
    }
    case 'project': {
      const g = b.groups || {}
      const v = b.verdicts || {}
      if (b.avg_percent != null) add(`Tiến độ trung bình ${b.avg_percent}% (kế hoạch ${fmtPercent(b.avg_planned)})`)
      if (g.pending_acceptance) add(`${g.pending_acceptance} dự án chờ nghiệm thu`)
      if (v['Chậm']) add(`${v['Chậm']} dự án chậm tiến độ`, v['Chậm'], 'warning')
      if (a.overdue_tasks) add(`${a.overdue_tasks} dự án có công việc quá hạn`, a.overdue_tasks, 'warning')
      break
    }
    default:
      break
  }
  return out.slice(0, 4)
}

/** Bảng «Điểm chính theo loại việc» (PDF / Excel tóm tắt): một dòng / loại. */
export function keyFactRows(data) {
  return (data?.kinds || [])
    .filter((k) => data.blocks?.[k])
    .map((k) => ({ label: KIND_LABEL[k], facts: keyFacts(k, data.blocks[k]).map((f) => f.text).join(' · ') }))
}

export const KEY_FACT_COLUMNS = [
  { key: 'label', label: 'Loại việc', width: 16 },
  { key: 'facts', label: 'Điểm chính', width: 90 },
]

/** Số dòng cần chú ý theo loại (đã gom bảo trì theo công trình) */
export function attentionTotals(data) {
  const t = data?.attention_total || {}
  return REPORT_KINDS.filter((k) => t[k.key]).map((k) => ({ key: k.key, label: k.label, count: t[k.key] }))
}


// ---------------------------------------------------------------------------
// Bố cục trang (chủ app chốt 2026-12-17): thẻ điểm gọn, tab chi tiết = dải số chính → danh sách → «Thông tin thêm»
// ---------------------------------------------------------------------------

/** Các phần > 0 của thẻ điểm, quá hạn trước: [{key, label, count, tone}] */
export function scoreParts(row) {
  const parts = [
    { key: 'overdue', label: 'quá hạn', tone: 'danger' },
    { key: 'doing', label: 'đang làm', tone: 'info' },
    { key: 'pending', label: 'lên lịch', tone: 'neutral' },
    { key: 'done', label: 'đã xong', tone: 'success' },
  ]
  return parts.filter((p) => row[p.key]).map((p) => ({
    ...p,
    count: row[p.key],
    note: p.key === 'overdue' && row.overdueUnplanned ? `${row.overdueUnplanned} chưa điều phối` : '',
  }))
}

/**
 * Số trên trang chi tiết của một loại việc: `main` (≤ 5 số lớn, luôn hiện) + `more` (thu gọn).
 * Chỉ sắp xếp lại số backend trả, không tính lại. main: {label, value, tone, hint}.
 */
export function detailFacts(kind, b) {
  if (!b) return { main: [], more: [] }
  const s = b.summary || {}
  const a = b.attention || {}
  const rate = s.on_time_base ? `${s.on_time_rate}%` : '—'
  const t = (n, tone = 'danger') => (n ? tone : null)
  switch (kind) {
    case 'incident':
      return {
        main: [
          { label: 'Báo trong kỳ', value: fmtNumber(s.received) },
          { label: 'Xử lý xong trong kỳ', value: fmtNumber(s.done) },
          { label: 'Xử lý xong trong', value: b.median_hours == null ? '—' : `${fmtNumber(b.median_hours)} giờ`, hint: 'Một nửa số sự cố xử lý xong trong khoảng thời gian này (trung vị).' },
          { label: 'Đúng hạn', value: rate, hint: SUMMARY_HINTS.onTime },
        ],
        more: [
          ['Hiện còn chưa xong (mọi thời điểm)', a.open, t(a.overdue)],
          ['Trong đó quá hạn', a.overdue, t(a.overdue)],
          ['Chưa có người phụ trách', a.unassigned, t(a.unassigned, 'warning')],
          ['Hệ thống hỏng lặp lại (≥ 2 lần / 90 ngày)', a.repeat_pairs, t(a.repeat_pairs, 'warning')],
        ],
      }
    case 'repair': {
      const main = [
        { label: 'Bắt đầu trong kỳ', value: fmtNumber(s.received) },
        { label: 'Hoàn thành trong kỳ', value: fmtNumber(s.done) },
        { label: 'Sửa xong trong', value: fmtDuration(b.median_days), hint: 'Một nửa số phiếu sửa xong trong khoảng thời gian này (trung vị, chỉ phiếu có «Hoàn thành lúc»).' },
        { label: 'Đúng hẹn', value: rate, hint: SUMMARY_HINTS.onTime },
      ]
      if (b.revenue) main.push({ label: 'Doanh thu', value: fmtMoneyShort(b.revenue.total), hint: `Doanh thu ghi nhận trong kỳ: ${fmtVnd(b.revenue.total)}` })
      const more = [
        ['Hiện còn chưa xong (mọi thời điểm)', a.open, t(a.overdue)],
        ['Trong đó quá hẹn trả', a.overdue, t(a.overdue)],
        ['Sửa xong, chờ trả khách', a.not_returned, t(a.not_returned_overdue, 'warning')],
      ]
      if (b.revenue) {
        more.push(['Phiếu thu phí đang mở (dự kiến)', `${b.revenue.pipeline_count} · ${fmtVnd(b.revenue.pipeline_estimated)}`])
        more.push(['Phiếu thu phí chưa nhập giá', b.revenue.missing_cost, t(b.revenue.missing_cost, 'warning')])
      }
      return { main, more }
    }
    case 'maintenance': {
      const p = b.period || {}
      const c = b.current || {}
      const sched = p.late_scheduled || 0
      return {
        main: [
          { label: 'Đợt đã đến hạn', value: fmtNumber(p.due) },
          { label: 'Đã làm', value: fmtNumber(p.done) },
          {
            label: 'Đợt trễ chưa làm',
            value: fmtNumber(p.late_open),
            tone: t(p.late_open),
            sub: p.late_open ? `${p.late_open - sched} chưa điều phối · ${sched} đã xếp lịch` : '',
          },
          { label: 'Thiếu biên bản', value: fmtNumber(p.missing_report), tone: t(p.missing_report, 'warning') },
        ],
        more: [
          ['Đợt đã xếp lịch, chờ tới ngày làm', p.scheduled],
          ...(p.upcoming ? [['Đợt chưa tới hạn trong kỳ (Sắp tới)', p.upcoming]] : []),
          ['Hoàn thành đúng hạn', rate],
          ['Công trình quá hạn bảo trì (hiện tại)', `${c.overdue_buildings ?? 0} (${c.overdue_unplanned_buildings ?? 0} chưa xếp lịch)`, t(c.overdue_buildings)],
          [`Công trình tới hạn ≤ ${c.due_days ?? 20} ngày (hiện tại)`, c.due_buildings],
          ...(c.owed_buildings
            ? [['HĐ hết hạn còn nợ đợt (hiện tại)', `${c.owed_buildings} công trình · ${c.owed_rounds ?? 0} đợt (${c.owed_unplanned_buildings ?? 0} chưa làm bù)`, 'warning']]
            : []),
        ],
      }
    }
    case 'construction': {
      const pr = b.progress || {}
      return {
        main: [
          { label: 'Tiến độ trung bình', value: pr.avg_percent == null ? '—' : `${pr.avg_percent}%`, sub: pr.avg_planned == null ? '' : `kế hoạch ${pr.avg_planned}%`, hint: 'Trên các hạng mục đang thi công đã nhập % tiến độ.' },
          { label: 'Đã báo % tiến độ', value: `${pr.updated ?? 0}/${pr.tracked ?? 0}`, tone: t(pr.not_updated, 'warning') },
          { label: `Chậm quá ${b.behind_points ?? 5}%`, value: fmtNumber(pr.behind), tone: t(pr.behind, 'warning') },
          { label: 'Chưa bắt đầu dù đã tới ngày', value: fmtNumber(a.late_start), tone: t(a.late_start, 'warning') },
        ],
        more: [
          ...(b.steps || []).map((st) => [st.label, st.count]),
          ['Quá hạn (hiện tại)', a.overdue, t(a.overdue)],
          ['Đã chuyển bảo hành', b.warranty],
        ],
      }
    }
    case 'project': {
      const g = b.groups || {}
      const v = b.verdicts || {}
      return {
        main: [
          { label: 'Tiến độ trung bình', value: b.avg_percent == null ? '—' : `${b.avg_percent}%`, sub: b.avg_planned == null ? '' : `kế hoạch ${b.avg_planned}%` },
          { label: 'Chậm tiến độ', value: fmtNumber(v['Chậm'] || 0), tone: t(v['Chậm'], 'warning') },
          { label: 'Có công việc quá hạn', value: fmtNumber(a.overdue_tasks), tone: t(a.overdue_tasks, 'warning') },
          { label: 'Chờ nghiệm thu', value: fmtNumber(g.pending_acceptance) },
        ],
        more: [
          ['Lập kế hoạch', g.planning],
          ['Đang thực hiện', g.in_progress],
          ['Đã xong', g.done],
          ['Đúng / Vượt tiến độ', `${v['Đúng tiến độ'] || 0} / ${v['Vượt'] || 0}`],
          ['Kế hoạch chưa đủ', v['Kế hoạch chưa đủ'] || 0, t(v['Kế hoạch chưa đủ'], 'warning')],
          ['Quá hạn kết thúc', a.overdue, t(a.overdue)],
          ['Sắp hết hạn 14 ngày', a.ending_soon],
        ],
      }
    }
    default:
      return { main: [], more: [] }
  }
}

/** Nhóm của một dòng danh sách — cùng luật `_finish_block` (quá hạn tách khỏi Lên lịch / Đang làm). */
export function rowBucket(r) {
  const b = r.bucket || 'pending'
  return (b === 'pending' || b === 'doing') && r.overdue ? 'overdue' : b
}

export const LIST_FILTERS = [
  { key: 'overdue', label: 'Quá hạn' },
  { key: 'doing', label: 'Đang làm' },
  { key: 'pending', label: 'Lên lịch' },
  { key: 'done', label: 'Đã xong' },
  { key: 'upcoming', label: 'Sắp tới' },
  { key: 'all', label: 'Tất cả' },
]

/** Số dòng theo nhóm + nhóm mở mặc định (quá hạn → đang làm → lên lịch → tất cả). */
export function listCounts(rows) {
  const counts = { all: 0 }
  ;(rows || []).forEach((r) => {
    const b = rowBucket(r)
    if (b === 'cancelled') return
    counts[b] = (counts[b] || 0) + 1
    counts.all += 1
  })
  const first = ['overdue', 'doing', 'pending'].find((k) => counts[k]) || 'all'
  return { counts, first }
}

/** Dòng của nhóm đang chọn, sắp: quá hạn / chậm trước rồi theo tên. */
export function listRows(kind, rows, filter) {
  const list = (rows || []).filter((r) => {
    const b = rowBucket(r)
    if (b === 'cancelled') return false
    return filter === 'all' || b === filter
  })
  const rank = (r) => {
    const b = rowBucket(r)
    const order = { overdue: 0, doing: 1, pending: 2, done: 3, upcoming: 4 }[b] ?? 5
    const slow = (kind === 'construction' && r.behind) || (kind === 'project' && r.verdict === 'Chậm') ? 0 : 1
    return order * 2 + slow
  }
  return [...list].sort((a, b) => rank(a) - rank(b)
    || String(a.site || a.name || '').localeCompare(String(b.site || b.name || ''), 'vi'))
}
