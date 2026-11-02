/**
 * Logic thuần của trang danh sách Dự án (không gọi API, không JSX).
 */
import { TONE } from '../../../theme'
import { PROJECT_STATUS_OPTIONS, PROJECT_STATUS_TRANSITIONS, getOptionLabel } from '../constants'

const FINISHED = ['accepted', 'closed', 'cancelled']

export const statusTone = (status) =>
  PROJECT_STATUS_OPTIONS.find((o) => o.value === status)?.tone || 'neutral'

export const statusLabel = (status) => getOptionLabel(PROJECT_STATUS_OPTIONS, status)

/** Các bước đổi trạng thái được phép từ trạng thái hiện tại (khớp backend project_lifecycle) */
export const nextStatusOptions = (status) =>
  (PROJECT_STATUS_TRANSITIONS[status] || [])
    .map((value) => PROJECT_STATUS_OPTIONS.find((o) => o.value === value))
    .filter(Boolean)

/** Chuyển sang các trạng thái này luôn hỏi lại (đóng hồ sơ / mở lại / hủy) */
export const STATUS_CHANGE_CONFIRM = {
  accepted: 'Nghiệm thu dự án? Ngày nghiệm thu được ghi là hôm nay.',
  closed: 'Đóng dự án? Ngày đóng và ngày kết thúc thực tế được ghi là hôm nay.',
  cancelled: 'Hủy dự án này?',
  pending_acceptance: null,
}

/**
 * Nhãn "Còn lại" theo trạng thái: dự án xong/hủy không đếm ngày; quá hạn hiện số ngày trễ.
 * Trả { text, tone }.
 */
export function remainingLabel(project) {
  if (FINISHED.includes(project.status)) return { text: '—', tone: 'neutral' }
  if ((project.overall_progress ?? 0) >= 100) return { text: 'Đủ 100%', tone: 'success' }
  if (project.overdue_days > 0) return { text: `Quá ${project.overdue_days} ngày`, tone: 'danger' }
  const remaining = project.remaining_days
  if (remaining == null) return { text: '—', tone: 'neutral' }
  if (remaining === 0) return { text: 'Hôm nay', tone: 'warning' }
  return { text: `${remaining} ngày`, tone: remaining <= 7 ? 'warning' : 'neutral' }
}

/** Tông thanh tiến độ: so thực tế với kế hoạch hôm nay */
export function progressTone(project) {
  const actual = project.overall_progress ?? 0
  const planned = project.planned_progress ?? 0
  if (actual >= 100) return 'success'
  if (project.status === 'planning' || !planned) return 'info'
  if (actual < planned - 10) return 'danger'
  if (actual < planned - 5) return 'warning'
  return 'info'
}

export const toneColor = (tone) => (TONE[tone] || TONE.neutral).color
