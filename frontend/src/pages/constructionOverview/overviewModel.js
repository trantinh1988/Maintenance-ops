/**
 * Logic thuần cho trang Tổng quan Quản lý công trình: nhãn, tông màu, đường dẫn.
 * Số liệu do backend tính (services/construction_overview.py); file này chỉ diễn giải.
 */
import { TONE } from '../../theme'

/** Sức khỏe dự án — thứ tự = mức cần xem trước */
export const HEALTH_META = {
  overdue: { label: 'Quá hạn', tone: 'danger', hint: 'Đã qua ngày kết thúc dự kiến nhưng chưa xong' },
  behind: { label: 'Chậm tiến độ', tone: 'danger', hint: 'Thực tế thấp hơn kế hoạch và có công việc quá hạn' },
  at_risk: { label: 'Có rủi ro', tone: 'warning', hint: 'Thực tế thấp hơn kế hoạch nhưng chưa có công việc quá hạn' },
  late_start: { label: 'Trễ khởi công', tone: 'warning', hint: 'Đã qua ngày bắt đầu nhưng vẫn Lập kế hoạch' },
  ready: { label: 'Cần nghiệm thu', tone: 'warning', hint: 'Đã đạt 100%, chưa gửi nghiệm thu' },
  acceptance: { label: 'Chờ nghiệm thu', tone: 'warning', hint: 'Đang chờ chủ đầu tư nghiệm thu' },
  on_track: { label: 'Đúng tiến độ', tone: 'success', hint: 'Thực tế bám sát hoặc vượt kế hoạch' },
  upcoming: { label: 'Sắp triển khai', tone: 'neutral', hint: 'Chưa tới ngày bắt đầu' },
}
export const HEALTH_ORDER = Object.keys(HEALTH_META)

export const toneColor = (tone) => (TONE[tone] || TONE.neutral).color

/** Trạng thái dự án → tông (phân bố trạng thái) */
export const PROJECT_STATUS_SEGMENTS = [
  { key: 'planning', label: 'Lập kế hoạch', tone: 'accent' },
  { key: 'in_progress', label: 'Đang thực hiện', tone: 'info' },
  { key: 'pending_acceptance', label: 'Chờ nghiệm thu', tone: 'warning' },
  { key: 'accepted', label: 'Đã nghiệm thu', tone: 'success' },
  { key: 'closed', label: 'Đã đóng', tone: 'neutral' },
  { key: 'cancelled', label: 'Đã hủy', tone: 'neutral' },
]

export const CONSTRUCTION_STATUS_SEGMENTS = [
  { key: 'pending', label: 'Chờ thực hiện', tone: 'warning' },
  { key: 'in_progress', label: 'Đang làm', tone: 'info' },
  { key: 'completed', label: 'Hoàn thành', tone: 'success' },
  { key: 'cancelled', label: 'Đã hủy', tone: 'neutral' },
]

export function formatDaysLeft(days) {
  if (days == null) return '—'
  if (days < 0) return `Quá ${Math.abs(days)} ngày`
  if (days === 0) return 'Hôm nay'
  if (days === 1) return 'Ngày mai'
  return `Còn ${days} ngày`
}

export function daysLeftTone(days) {
  if (days == null) return 'neutral'
  if (days < 0) return 'danger'
  if (days <= 3) return 'warning'
  return 'neutral'
}

export function formatPersonDays(value) {
  const n = Number(value) || 0
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

/**
 * Đường dẫn danh sách nguồn kèm kỳ đang xem — trang đích dùng cùng bộ lọc kỳ + ?due=
 * nên số trên Tổng quan khớp số dòng mở ra.
 */
export function buildListPath(target, query = {}, { year, month } = {}) {
  const params = new URLSearchParams()
  if (target === 'projects') {
    if (year) params.set('year', String(year))
  } else if (year) {
    params.set('operating_year', String(year))
  }
  if (month) params.set('month', String(month))
  Object.entries(query || {}).forEach(([k, v]) => {
    if (v != null && v !== '') params.set(k, String(v))
  })
  const base = target === 'projects' ? '/projects' : '/assignments/construction'
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

export function deadlinePath(item) {
  if (item.kind === 'construction') return `/assignments/construction?id=${item.id}`
  return `/projects/${item.project_id}`
}

export function sitePath(site) {
  if (site.kind === 'construction') return `/assignments/construction?id=${site.id}`
  return `/projects/${site.id}?tab=staffing`
}
