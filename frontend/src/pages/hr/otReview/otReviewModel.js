import dayjs from 'dayjs'
import { foldText } from '../../../components/filters/filterBarModel'

/**
 * Duyệt OT — logic thuần (trang làm lại 2026-11-19).
 * API GET /hr/overtime-review/queue/ trả mỗi phiếu một dòng, `bucket` do backend tính (ticket_bucket):
 * mỗi phiếu đúng một nhóm → số trên thẻ = số dòng khi bấm thẻ.
 */

/** Thẻ trên trang: 3 nhóm phải làm + 2 nhóm theo dõi. */
export const BUCKETS = [
  { key: 'decide', label: 'Cần quyết định', tone: 'warning', hint: 'Xin OT trước khi làm — chờ đồng ý' },
  { key: 'review', label: 'Cần xem lại', tone: 'danger', hint: 'Có cờ, NV báo sai, thiếu ảnh — xem từng phiếu' },
  { key: 'ready', label: 'Sẵn sàng duyệt', tone: 'info', hint: 'Đã xong, không cờ, NV đã xác nhận' },
  { key: 'confirm', label: 'Chờ NV xác nhận', tone: 'neutral', hint: 'Đã xong, chờ nhân viên xác nhận giờ' },
  { key: 'active', label: 'Đang OT', tone: 'neutral', hint: 'Phiếu đang làm' },
]

const EXTRA_STATUSES = [
  { key: 'upcoming', label: 'Đã đồng ý, chưa bắt đầu' },
  { key: 'done', label: 'Đã duyệt xong' },
  { key: 'all', label: 'Tất cả' },
]

export const STATUS_OPTIONS = [...BUCKETS, ...EXTRA_STATUSES].map(({ key, label }) => ({ value: key, label }))

export const BUCKET_LABEL = Object.fromEntries([...BUCKETS, ...EXTRA_STATUSES].map((item) => [item.key, item.label]))

export const BUCKET_TONE = {
  decide: 'warning', review: 'danger', ready: 'info', confirm: 'neutral', active: 'info', upcoming: 'neutral', done: 'success',
}

/** ?filter= của trang cũ (link đã gửi / đã lưu) → nhóm mới. */
const LEGACY_FILTER = { flagged: 'review', awaiting: 'decide', pending: 'ready' }
const VALID = new Set([...BUCKETS, ...EXTRA_STATUSES].map((item) => item.key))

export const bucketFromParam = (value) => {
  const key = LEGACY_FILTER[value] || value
  return VALID.has(key) ? key : null
}

/** Mở trang không chỉ định nhóm → nhóm phải làm đầu tiên còn phiếu, không có thì Tất cả. */
export const defaultBucket = (counts) => ['decide', 'review', 'ready'].find((key) => (counts?.[key] || 0) > 0) || 'all'

export const otHours = (minutes) => {
  const text = ((minutes || 0) / 60).toFixed(1).replace('.', ',')
  return text.endsWith(',0') ? text.slice(0, -2) : text
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
export const dayText = (iso) => {
  const day = dayjs(iso)
  return day.isValid() ? `${WEEKDAY[day.day()]} ${day.format('DD/MM')}` : ''
}

export const clock = (iso, baseDay) => {
  if (!iso) return '—'
  const at = dayjs(iso)
  return baseDay && at.format('YYYY-MM-DD') !== baseDay ? at.format('HH:mm DD/MM') : at.format('HH:mm')
}

export const isPlanned = (ticket) => ticket.status === 'planned'
export const isOpen = (ticket) => ticket.status === 'open'
export const isClosed = (ticket) => ticket.status === 'closed' || ticket.status === 'auto_closed'
/** Phiếu chưa được duyệt (Chờ duyệt / Duyệt sau). */
export const undecided = (ticket) => ticket.approval === 'pending' || ticket.approval === 'post'

/** Khung giờ một dòng: dự kiến (chưa làm) hoặc thực tế. */
export const timeWindow = (ticket) => {
  if (isPlanned(ticket)) {
    const start = ticket.planned_start ? clock(ticket.planned_start) : 'chưa rõ giờ'
    return `Dự kiến ${start}${ticket.planned_end ? ` → ${clock(ticket.planned_end, ticket.work_date)}` : ''}`
  }
  return `${clock(ticket.started_at)} → ${isOpen(ticket) ? 'đang làm' : clock(ticket.ended_at, ticket.work_date)}`
}

export const memberTime = (row, ticket) => {
  if (isPlanned(ticket)) return '—'
  if (isOpen(ticket)) return `${clock(row.started_at)} → đang làm`
  return `${clock(row.started_at)} → ${clock(row.ended_at, ticket.work_date)}`
}

/** Phút theo loại của một người: "Thường 2 · đêm 1 · bù 1,5". */
export const breakdown = (row) => [
  row.weekday_minutes ? `Thường ${otHours(row.weekday_minutes)}` : '',
  row.rest_day_minutes ? `Nghỉ ${otHours(row.rest_day_minutes)}` : '',
  row.holiday_minutes ? `Lễ ${otHours(row.holiday_minutes)}` : '',
  row.night_minutes ? `đêm ${otHours(row.night_minutes)}` : '',
  row.bonus_minutes ? `bù ${otHours(row.bonus_minutes)}` : '',
].filter(Boolean).join(' · ')

const pendingRow = (row) => row.review_status === 'pending'

/** Phiếu tự đóng vì thiếu ảnh mà còn người chưa có giờ → phải «Ghi giờ cả phiếu» trước. */
export const missingKind = (ticket) => {
  if (ticket.status !== 'auto_closed') return ''
  const rows = ticket.members.filter((row) => !row.ot_minutes)
  if (rows.some((row) => row.flags?.includes('missing_start'))) return 'missing_start'
  if (rows.some((row) => row.flags?.includes('missing_end'))) return 'missing_end'
  return ''
}

export const isRetro = (ticket) => ticket.members.some((row) => row.flags?.includes('retro'))
const adjusted = (ticket) => ticket.members.some((row) => row.flags?.includes('adjusted'))

/** Id người duyệt được trong phiếu (chưa duyệt, không phải của chính mình). */
export const approvableIds = (ticket) => (isOpen(ticket)
  ? []
  : ticket.members.filter((row) => !row.is_own && (isPlanned(ticket) || pendingRow(row))).map((row) => row.id))

/** Chọn hàng loạt chỉ ở nhóm Sẵn sàng duyệt — phiếu có cờ phải mở xem từng phiếu. */
export const pickable = (ticket, canReview) => canReview && ticket.bucket === 'ready' && approvableIds(ticket).length > 0

/**
 * Nút chính theo bước của phiếu (chân khung chi tiết, nút trên dòng):
 *   decide  → Đồng ý OT (duyệt phiếu trước khi làm)
 *   thiếu ảnh / OT ghi sau chưa chỉnh giờ → Ghi giờ cả phiếu
 *   đã xong còn người chờ → Duyệt phiếu (ready) / Duyệt giờ N người (review, confirm)
 */
export function primaryAction(ticket, canReview) {
  if (!canReview) return null
  if (ticket.bucket === 'decide') {
    if (!approvableIds(ticket).length) return { key: 'own', label: 'Phiếu có bạn — người duyệt khác duyệt', disabled: true }
    return { key: 'approveTicket', label: 'Đồng ý OT', confirm: 'Mọi người trong phiếu được bắt đầu OT.' }
  }
  if (!isClosed(ticket) || !ticket.pending_count) return null
  if (missingKind(ticket) || (isRetro(ticket) && undecided(ticket) && !adjusted(ticket))) {
    return { key: 'adjustTicket', label: 'Ghi giờ cả phiếu' }
  }
  const ids = approvableIds(ticket)
  if (!ids.length) return { key: 'own', label: 'Giờ của bạn — người duyệt khác duyệt', disabled: true }
  const minutes = ticket.members.filter((row) => ids.includes(row.id)).reduce((sum, row) => sum + (row.ot_minutes || 0), 0)
  if (ticket.bucket === 'ready') {
    return { key: 'approve', label: 'Duyệt phiếu', ids, confirm: `Duyệt ${otHours(minutes)} giờ của ${ids.length} người vào Bảng OT.` }
  }
  const warn = ticket.bucket === 'confirm'
    ? 'Còn người chưa xác nhận giờ. '
    : (ticket.flag_labels.length ? `Phiếu có cờ: ${ticket.flag_labels.join('; ')}. ` : '')
  return {
    key: 'approve',
    label: `Duyệt giờ ${ids.length} người`,
    ids,
    confirm: `${warn}Duyệt ${otHours(minutes)} giờ vào Bảng OT.`,
  }
}

/** Thời gian chờ + tông: đỏ = đã / quá mốc chuyển cấp trên, cam = quá mốc nhắc lại; xin OT = sắp tới giờ làm. */
export function waitInfo(ticket, now = dayjs()) {
  if (ticket.bucket === 'decide') {
    if (!ticket.planned_start) return { text: 'chưa rõ giờ làm', tone: 'neutral' }
    const mins = dayjs(ticket.planned_start).diff(now, 'minute')
    if (mins <= 0) return { text: 'đã qua giờ dự kiến', tone: 'danger' }
    return { text: `làm sau ${durationText(mins)}`, tone: mins <= 120 ? 'warning' : 'neutral' }
  }
  if (!ticket.waiting_since) return null
  const text = `chờ ${durationText(now.diff(dayjs(ticket.waiting_since), 'minute'))}`
  if (ticket.escalated || (ticket.escalate_at && !now.isBefore(dayjs(ticket.escalate_at)))) {
    return { text, tone: 'danger', hint: 'Đã quá mốc chuyển cấp trên' }
  }
  if (ticket.remind_at && !now.isBefore(dayjs(ticket.remind_at))) {
    return { text, tone: 'warning', hint: `Chuyển cấp trên lúc ${dayjs(ticket.escalate_at).format('HH:mm DD/MM')}` }
  }
  return { text, tone: 'neutral' }
}

export const durationText = (minutes) => {
  const mins = Math.max(0, Math.round(minutes || 0))
  if (mins < 60) return `${mins} phút`
  if (mins < 48 * 60) return `${Math.floor(mins / 60)} giờ`
  return `${Math.floor(mins / 1440)} ngày`
}

/** Phiếu sẽ chuyển cấp trên trong `hours` giờ tới (chưa chuyển). */
export const escalatingSoon = (tickets, now = dayjs(), hours = 6) => tickets.filter((ticket) => (
  !ticket.escalated && ticket.escalate_at
  && dayjs(ticket.escalate_at).isAfter(now) && dayjs(ticket.escalate_at).diff(now, 'minute') <= hours * 60
))

/** Lọc ngoài nhóm: tìm (người, việc, phụ trách, lý do), loại OT, loại việc, phụ trách, gồm tồn tháng trước. */
export function applyFilters(tickets, { q = '', otSource = null, sourceType = null, lead = null, carryOver = true } = {}) {
  const needle = foldText(q).trim()
  return (tickets || []).filter((ticket) => {
    if (!carryOver && ticket.carry_over) return false
    if (otSource && ticket.ot_source !== otSource) return false
    if (sourceType && ticket.source_type !== sourceType) return false
    if (lead && ticket.lead_id !== lead) return false
    if (!needle) return true
    const hay = foldText([ticket.label, ticket.lead_name, ticket.reason, ...ticket.members.map((row) => row.name)].join(' '))
    return hay.includes(needle)
  })
}

export const countBuckets = (tickets) => {
  const counts = { all: tickets.length }
  tickets.forEach((ticket) => { counts[ticket.bucket] = (counts[ticket.bucket] || 0) + 1 })
  return counts
}

const BUCKET_ORDER = ['decide', 'review', 'ready', 'confirm', 'active', 'upcoming', 'done']
const ts = (iso) => (iso ? dayjs(iso).valueOf() : Number.POSITIVE_INFINITY)

/** Xếp: việc phải làm — chờ lâu nhất trước; xin OT — sắp tới giờ làm trước; còn lại ngày mới trước. */
export function sortTickets(tickets) {
  const rank = (ticket) => BUCKET_ORDER.indexOf(ticket.bucket)
  return [...tickets].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b)
    if (a.bucket === 'decide') return ts(a.planned_start) - ts(b.planned_start)
    if (['review', 'ready', 'confirm'].includes(a.bucket)) return ts(a.waiting_since) - ts(b.waiting_since)
    return String(b.work_date).localeCompare(String(a.work_date)) || b.id - a.id
  })
}

export function visibleTickets(tickets, bucket) {
  const list = bucket === 'all' ? tickets : tickets.filter((ticket) => ticket.bucket === bucket)
  return sortTickets(list)
}

/** Phiếu mở tiếp sau khi duyệt xong `id` (phiếu đó sẽ rời nhóm): phiếu kế tiếp, hết thì phiếu trước. */
export function nextTicketId(list, id) {
  const index = list.findIndex((ticket) => ticket.id === id)
  if (index < 0) return list[0]?.id ?? null
  return list[index + 1]?.id ?? list[index - 1]?.id ?? null
}

/** Tùy chọn chip lọc lấy từ dữ liệu đang có. */
export function filterOptions(tickets) {
  const uniq = (pairs) => [...new Map(pairs.filter(([value]) => value != null && value !== '')).entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => String(a.label).localeCompare(String(b.label), 'vi'))
  return {
    otSource: uniq(tickets.map((ticket) => [ticket.ot_source, ticket.ot_source_label])),
    lead: uniq(tickets.map((ticket) => [ticket.lead_id, ticket.lead_name])),
    names: [...new Set(tickets.flatMap((ticket) => ticket.members.map((row) => row.name)))],
  }
}

export const EMPTY_TEXT = {
  decide: 'Không có phiếu xin OT nào chờ đồng ý',
  review: 'Không có phiếu nào cần xem lại',
  ready: 'Không còn phiếu nào chờ duyệt',
  confirm: 'Không có phiếu nào chờ nhân viên xác nhận',
  active: 'Không có ai đang OT',
  upcoming: 'Không có phiếu đã đồng ý chưa bắt đầu',
  done: 'Chưa có phiếu nào duyệt xong',
  all: 'Không có phiếu OT nào',
}
