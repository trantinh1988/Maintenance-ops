// Sự kiện & Thiệp mời — logic thuần (nhãn, chuyển form ↔ API, lọc khách). Backend: services/invite_events.py.
import dayjs from 'dayjs'
import { LAYOUTS } from '../../../invite/src/palettes.js'

export const STATE_META = {
  off: { label: 'Đang tắt', tone: 'neutral', hint: 'Link chưa hoạt động. Bật để khách mở được thiệp.' },
  upcoming: { label: 'Chưa tới ngày mở', tone: 'warning', hint: 'Khách mở link sẽ thấy «Thiệp sẽ mở vào…».' },
  open: { label: 'Đang mở', tone: 'success', hint: 'Khách mở được thiệp và xác nhận tham dự.' },
  ended: { label: 'Đã hết hiệu lực', tone: 'info', hint: 'Link chuyển thành trang cảm ơn.' },
}

export const GROUP_OPTIONS = [
  { value: 'internal', label: 'Nội bộ' },
  { value: 'customer', label: 'Khách hàng' },
  { value: 'partner', label: 'Đối tác' },
  { value: 'vip', label: 'VIP' },
]
export const GROUP_LABEL = Object.fromEntries(GROUP_OPTIONS.map((g) => [g.value, g.label]))
export const SALUTATION_OPTIONS = ['', 'Anh', 'Chị', 'Ông', 'Bà', 'Bạn', 'Em', 'Anh/Chị', 'Quý khách']
  .map((v) => ({ value: v, label: v || '(Không ghi)' }))
export const RSVP_META = {
  pending: { label: 'Chưa trả lời', tone: 'neutral' },
  yes: { label: 'Tham dự', tone: 'success' },
  no: { label: 'Không tham dự', tone: 'danger' },
}
export const EFFECT_OPTIONS = [
  { value: 'strong', label: 'Mạnh' },
  { value: 'soft', label: 'Nhẹ' },
  { value: 'off', label: 'Tắt' },
]
export const SHOW_OPTIONS = [
  { key: 'qr', label: 'Mã check-in (QR riêng của khách)' },
  { key: 'seat', label: 'Số bàn / xe & phòng của khách' },
  { key: 'countdown', label: 'Đếm ngược' },
  { key: 'program', label: 'Chương trình' },
  { key: 'itinerary', label: 'Hành trình nhiều ngày', block: 'itinerary' },
  { key: 'checklist', label: 'Đồ cần mang', block: 'checklist' },
  { key: 'milestones', label: 'Các mốc năm', block: 'milestones' },
  { key: 'stats', label: 'Số liệu «Nhìn lại một năm»', block: 'stats' },
  { key: 'map', label: 'Nút Chỉ đường' },
  { key: 'calendar', label: 'Nút Thêm vào lịch' },
]
// Khối nội dung mỗi mẫu dùng (ẩn ô nhập không dùng tới) — khai báo trong danh mục mẫu
export const LAYOUT_BLOCKS = Object.fromEntries(Object.entries(LAYOUTS).map(([k, v]) => [k, v.blocks || []]))

/** Ô «Đến» còn trống = giờ bắt đầu dòng kế tiếp; dòng cuối = `lastEnd` (giờ kết thúc sự kiện). */
export function fillProgramEnds(rows, lastEnd = '') {
  let filled = 0
  const out = rows.map((r, i) => {
    if (!r || (r.end || '').trim() || !(r.time || '').trim()) return r
    const next = i + 1 < rows.length ? (rows[i + 1]?.time || '').trim() : (lastEnd || '')
    if (!next || next === r.time.trim()) return r
    filled += 1
    return { ...r, end: next }
  })
  return { rows: out, filled }
}

const FOOD_LABEL = { normal: 'Bình thường', veg: 'Ăn chay' }

export function foldText(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
}

export function slugify(text) {
  return foldText(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

export function guestName(g) {
  return [g?.salutation, g?.name].filter(Boolean).join(' ')
}

export function rsvpSummary(g) {
  const a = g?.rsvp_answers || {}
  const parts = []
  if (a.plus) parts.push(`+${a.plus} người`)
  if (a.food && a.food !== 'normal') parts.push(FOOD_LABEL[a.food] || a.food)
  if (a.size) parts.push(`Áo ${a.size}`)
  if (a.pickup) parts.push(a.pickup)
  return parts.join(' · ')
}

const toDay = (v) => (v ? dayjs(v) : null)
const toIso = (v) => (v && dayjs(v).isValid() ? dayjs(v).toISOString() : null)

export function toFormValues(event) {
  return {
    ...event,
    start_at: toDay(event.start_at),
    end_at: toDay(event.end_at),
    valid_from: toDay(event.valid_from),
    valid_to: toDay(event.valid_to),
    rsvp_deadline: toDay(event.rsvp_deadline),
    content: { logo_size: 100, ...(event.content || {}) },
  }
}

export function fromFormValues(values) {
  const content = { ...(values.content || {}) }
  return {
    title: values.title,
    slug: values.slug,
    layout: values.layout,
    palette: values.palette,
    effects: values.effects,
    is_active: Boolean(values.is_active),
    start_at: toIso(values.start_at),
    end_at: toIso(values.end_at),
    valid_from: toIso(values.valid_from),
    valid_to: toIso(values.valid_to),
    rsvp_deadline: toIso(values.rsvp_deadline),
    venue: values.venue || '',
    address: values.address || '',
    map_url: values.map_url || '',
    dress_code: values.dress_code || '',
    background_dim: values.background_dim ?? 55,
    content,
  }
}

export const GUEST_FILTERS = [
  { key: 'all', label: 'Đã mời' },
  { key: 'viewed', label: 'Đã xem thiệp' },
  { key: 'yes', label: 'Tham dự' },
  { key: 'no', label: 'Không tham dự' },
  { key: 'pending', label: 'Chưa trả lời' },
  { key: 'checked', label: 'Đã check-in' },
]

export function guestStats(guests) {
  const s = { all: guests.length, viewed: 0, yes: 0, no: 0, pending: 0, checked: 0, people: 0 }
  guests.forEach((g) => {
    if (g.first_viewed_at) s.viewed += 1
    s[g.rsvp] = (s[g.rsvp] || 0) + 1
    if (g.checkin_at) s.checked += 1
    if (g.rsvp === 'yes') s.people += 1 + Number(g.rsvp_answers?.plus || 0)
  })
  return s
}

export function filterGuests(guests, { kpi = 'all', group = 'all', q = '' }) {
  const needle = foldText(q).trim()
  return guests.filter((g) => {
    if (group !== 'all' && g.group !== group) return false
    if (kpi === 'viewed' && !g.first_viewed_at) return false
    if (['yes', 'no', 'pending'].includes(kpi) && g.rsvp !== kpi) return false
    if (kpi === 'checked' && !g.checkin_at) return false
    if (needle && !foldText(`${g.name} ${g.title} ${g.company} ${g.phone} ${g.table_no}`).includes(needle)) return false
    return true
  })
}

export const fmtDateTime = (v) => (v ? dayjs(v).format('HH:mm DD/MM/YYYY') : '')
