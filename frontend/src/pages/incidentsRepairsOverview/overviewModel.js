/**
 * Logic thuần cho Tổng quan Bảo trì & Sửa chữa: nhãn, định dạng, đường dẫn tới trang nguồn.
 * Số liệu do backend tính (services/incidents_repairs_overview.py); file này chỉ diễn giải.
 * Đường dẫn dùng cùng `?attention=` / `?need=` mà danh sách nguồn hiểu, nên bấm thẻ ra đúng số dòng.
 */
import dayjs from 'dayjs'
import { TONE } from '../../theme'

export const toneColor = (tone) => (TONE[tone] || TONE.neutral).color

export function formatVndCompact(value) {
  const n = Number(value) || 0
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(1).replace('.0', '')} tỷ`
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(1).replace('.0', '')} tr`
  return new Intl.NumberFormat('vi-VN').format(Math.round(n))
}

export function formatVnd(value) {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(value) || 0))} đ`
}

/** "+12%" / "−8%" so với kỳ trước; null khi kỳ trước = 0 */
export function changePercent(current, previous) {
  const cur = Number(current) || 0
  const prev = Number(previous) || 0
  if (prev <= 0) return null
  return Math.round(((cur - prev) / prev) * 100)
}

/** Giờ → "6,3 giờ" / "2,1 ngày" */
export function formatHours(hours) {
  if (hours == null) return '—'
  if (hours < 48) return `${String(hours).replace('.', ',')} giờ`
  return `${String(Math.round((hours / 24) * 10) / 10).replace('.', ',')} ngày`
}

/** Hạn còn lại / đã quá so với bây giờ: "Quá 3 giờ", "Còn 2 ngày" */
export function formatDeadline(iso) {
  if (!iso) return { text: 'Chưa hẹn', tone: 'neutral' }
  const diffH = dayjs(iso).diff(dayjs(), 'hour', true)
  const abs = Math.abs(diffH)
  const span = abs < 24 ? `${Math.max(1, Math.round(abs))} giờ` : `${Math.round(abs / 24)} ngày`
  if (diffH < 0) return { text: `Quá ${span}`, tone: 'danger' }
  if (diffH < 24) return { text: `Còn ${span}`, tone: 'warning' }
  return { text: `Còn ${span}`, tone: 'neutral' }
}

export function formatDueDays(days) {
  if (days == null) return '—'
  if (days < 0) return `Quá ${Math.abs(days)} ngày`
  if (days === 0) return 'Đến hạn hôm nay'
  return `Còn ${days} ngày`
}

export const periodLabel = (year, month) => (month ? `T${month}/${year}` : `Năm ${year}`)

function monthRange(year, month) {
  if (!year) return null
  const start = month ? dayjs(`${year}-${String(month).padStart(2, '0')}-01`) : dayjs(`${year}-01-01`)
  return {
    start_date: start.format('YYYY-MM-DD'),
    end_date: (month ? start.endOf('month') : start.endOf('year')).format('YYYY-MM-DD'),
  }
}

const withQuery = (path, query) => {
  const params = new URLSearchParams()
  Object.entries(query || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
  })
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

/** Gợi ý "Cần xử lý" (target + query từ backend) → trang nguồn */
export function insightPath(item) {
  if (item.target === 'maintenance') return withQuery('/assignments/add', item.query)
  if (item.target === 'incidents') return withQuery('/incidents', item.query)
  if (item.target === 'repairs') return withQuery('/repairs', item.query)
  return '/'
}

/** Danh sách nguồn theo kỳ đang xem (+ trạng thái) */
export function periodListPath(target, { year, month, status } = {}) {
  const range = monthRange(year, month)
  if (target === 'incidents') {
    return withQuery('/incidents', { view: 'list', operating_year: year, status, ...range })
  }
  if (target === 'repairs') return withQuery('/repairs', { operating_year: year, status, ...range })
  if (target === 'revenue') return withQuery('/repairs', { tab: 'revenue', operating_year: year, month })
  if (target === 'maintenance') {
    return withQuery('/assignments/add', { view: 'list', status, operating_year: year, ...range })
  }
  return '/'
}

export const incidentPath = (row) => `/incidents?id=${row.id}`
export const repairPath = (row) => `/repairs?id=${row.id}`

/** Mở form Điều phối đã điền sẵn công trình + hệ thống + đợt */
export const dispatchCreatePath = (row) => withQuery('/assignments/add', {
  create: 1,
  building: row.building_id,
  system_type: row.system_type_id,
  dot: row.dot,
})
