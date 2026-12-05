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

/** Kế hoạch chưa đủ để so tiến độ (backend `plan_coverage`, gắn vào `signals` của danh sách) */
export const planIncomplete = (project) => Boolean(project.signals?.plan_incomplete)

/** Tông thanh tiến độ: so thực tế với kế hoạch hôm nay */
export function progressTone(project) {
  const actual = project.overall_progress ?? 0
  const planned = project.planned_progress ?? 0
  if (actual >= 100) return 'success'
  if (project.status === 'planning' || !planned) return 'info'
  if (planIncomplete(project)) return 'info'
  if (actual < planned - 10) return 'danger'
  if (actual < planned - 5) return 'warning'
  return 'info'
}

export const toneColor = (tone) => (TONE[tone] || TONE.neutral).color

/**
 * Chữ tình hình tiến độ dưới thanh tiến độ — cùng luật tab Tổng quan
 * (backend project_overview._verdict: lệch quá 5 điểm = Chậm / Vượt).
 * Kế hoạch chưa đủ (`signals.plan_incomplete`) → «Kế hoạch chưa đủ», không kết luận Chậm / Vượt.
 * Trả { text, tone, hint? } hoặc null khi dự án đã xong / hủy.
 */
export function scheduleLabel(project) {
  if (FINISHED.includes(project.status)) return null
  const actual = project.overall_progress ?? 0
  const planned = project.planned_progress ?? 0
  if (actual >= 100) return { text: 'Đủ 100% — chờ nghiệm thu', tone: 'success' }
  if (project.status === 'planning') return { text: 'Chưa triển khai', tone: 'neutral' }
  // Cùng tab Tổng quan: kế hoạch mới có vài công việc đầu → % KH không đại diện cho cả dự án
  if (planIncomplete(project)) return { text: 'Kế hoạch chưa đủ', tone: 'warning', hint: project.signals.plan_label }
  const v = actual - planned
  if (v < -5) return { text: `Chậm ${-v}% so với KH`, tone: v <= -15 ? 'danger' : 'warning' }
  if (v > 5) return { text: `Vượt ${v}% so với KH`, tone: 'success' }
  return { text: 'Đúng tiến độ', tone: 'info' }
}

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')

/** Tên công trình chỉ hiện khi khác tên dự án */
export const buildingSubtitle = (project) =>
  project.building_name && norm(project.building_name) !== norm(project.name) ? project.building_name : null

/** Nhãn "Thời gian": dòng ngày + dòng còn lại / tổng số ngày */
export function dateRangeText(project, fmt) {
  const s = project.start_date ? fmt(project.start_date) : '—'
  const e = project.planned_end_date ? fmt(project.planned_end_date) : '—'
  return `${s} → ${e}`
}
