import { TONE } from '../../theme'
import { toneTagColor } from '../../constants/statusTones'

/** Màu phân loại nguồn việc (không phải màu trạng thái). */
export const SOURCE_META = {
  construction: { label: 'Hạng mục nhỏ', color: 'var(--c-tx-08979c)', tint: 'var(--c-bg-e6fffb)' },
  maintenance: { label: 'Bảo trì', color: '#1677ff', tint: 'var(--app-tone-info-bg)' },
  incident: { label: 'Sự cố', color: 'var(--c-tx-cf1322)', tint: 'var(--app-tone-danger-bg)' },
  repair: { label: 'Sửa chữa', color: 'var(--c-tx-d46b08)', tint: 'var(--app-tone-warning-bg)' },
  project: { label: 'Dự án', color: '#722ed1', tint: 'var(--app-tone-accent-bg)' },
}

export const SOURCE_ORDER = ['incident', 'repair', 'maintenance', 'construction', 'project']

export function sourceMeta(type, fallbackLabel = '') {
  return SOURCE_META[type] || { label: fallbackLabel || type || 'Việc', color: TONE.info.color, tint: TONE.neutral.bg }
}

function toneMeta(label, tone) {
  const t = TONE[tone] || TONE.neutral
  return { label, tone, color: toneTagColor(tone), fg: t.color, bg: t.bg }
}

/** Trạng thái phần việc — màu theo ý nghĩa (constants/statusTones). */
export const STATUS_META = {
  assigned: toneMeta('Chờ thực hiện', 'warning'),
  in_progress: toneMeta('Đang làm', 'info'),
  done: toneMeta('Hoàn thành', 'success'),
  handed_over: toneMeta('Đã chuyển giao', 'accent'),
  cancelled: toneMeta('Đã hủy', 'neutral'),
}

export const PROJECT_STATUS_META = {
  planning: toneMeta('Lập kế hoạch', 'warning'),
  in_progress: toneMeta('Đang thực hiện', 'info'),
  pending_acceptance: toneMeta('Chờ nghiệm thu', 'accent'),
  accepted: toneMeta('Đã nghiệm thu', 'success'),
  closed: toneMeta('Đã đóng', 'neutral'),
  cancelled: toneMeta('Đã hủy', 'neutral'),
}

export function displayStatus(task) {
  if (task?.source_type === 'project' && PROJECT_STATUS_META[task.source_status]) {
    return PROJECT_STATUS_META[task.source_status]
  }
  return STATUS_META[task?.status] || toneMeta(task?.status || '', 'neutral')
}

export const STATUS_ACTIONS = [
  { value: 'assigned', label: 'Chờ thực hiện' },
  { value: 'in_progress', label: 'Đang làm' },
  { value: 'done', label: 'Hoàn thành' },
]

export const PROJECT_STATUS_ACTIONS = [
  { value: 'planning', label: 'Lập kế hoạch' },
  { value: 'in_progress', label: 'Đang thực hiện' },
  { value: 'pending_acceptance', label: 'Chờ nghiệm thu' },
]

export const ROLE_LABELS = {
  lead: 'Phụ trách',
  worker: 'Thực hiện',
  both: 'Phụ trách + Thực hiện',
}

export const PHOTO_PHASES = [
  { value: 'before', label: 'Trước' },
  { value: 'during', label: 'Đang làm' },
  { value: 'after', label: 'Sau' },
  { value: 'issue', label: 'Phát sinh' },
  { value: 'handover', label: 'Bàn giao' },
  { value: 'complete', label: 'Hoàn thành' },
]

/** Ảnh mở / đóng phiên OT: chỉ tạo qua phiên OT (in giờ máy chủ), không chọn được khi tải ảnh thường. */
export const OT_PHOTO_PHASES = [
  { value: 'ot_start', label: 'Bắt đầu OT' },
  { value: 'ot_end', label: 'Kết thúc OT' },
]

export const OT_CONFIRM_LABELS = {
  pending: { label: 'Chờ xác nhận', tone: 'warning' },
  agreed: { label: 'Đã xác nhận', tone: 'success' },
  disputed: { label: 'Báo không đúng', tone: 'danger' },
  auto_agreed: { label: 'Tự đồng ý', tone: 'success' },
}
export const OT_REVIEW_LABELS = {
  pending: { label: 'Chờ duyệt', tone: 'warning' },
  approved: { label: 'Đã duyệt', tone: 'success' },
  auto_approved: { label: 'Hoàn tất', tone: 'success' },
  rejected: { label: 'Từ chối', tone: 'danger' },
}

/** Trạng thái tổng hợp của phiếu OT (đặc tả OT 10.1) → tông màu. */
export const OT_SUMMARY_TONE = {
  pending_approval: 'warning',
  ready: 'info',
  active: 'info',
  awaiting_confirm: 'warning',
  manager_review: 'danger',
  complete: 'success',
  cancelled: 'neutral',
}

export const OPEN_STATUSES = 'assigned,in_progress'
export const CLOSED_STATUSES = 'done,handed_over'
export const ALL_STATUSES = 'assigned,in_progress,done,handed_over'

/** Cách xem trang. URL: ?view= */
export const VIEWS = [
  { value: 'today', label: 'Hôm nay' },
  { value: 'week', label: 'Theo tuần' },
  { value: 'list', label: 'Danh sách' },
  { value: 'closed', label: 'Đã kết thúc' },
]

/** Lọc trạng thái ở chế độ Danh sách. */
export const LIST_STATUS_OPTIONS = [
  { value: OPEN_STATUSES, label: 'Đang giữ' },
  { value: 'assigned', label: 'Chờ thực hiện' },
  { value: 'in_progress', label: 'Đang làm' },
  { value: 'done', label: 'Hoàn thành' },
  { value: 'handed_over', label: 'Đã chuyển giao' },
  { value: ALL_STATUSES, label: 'Tất cả' },
]

/** Lọc loại kết thúc ở chế độ Đã kết thúc. */
export const CLOSED_KIND_OPTIONS = [
  { value: CLOSED_STATUSES, label: 'Hoàn thành + chuyển giao' },
  { value: 'done', label: 'Hoàn thành' },
  { value: 'handed_over', label: 'Đã chuyển giao' },
]

/** Khoảng thời gian kết thúc (số ngày, 0 = tất cả). */
export const CLOSED_PERIOD_OPTIONS = [
  { value: 7, label: '7 ngày' },
  { value: 30, label: '30 ngày' },
  { value: 90, label: '90 ngày' },
  { value: 0, label: 'Tất cả' },
]

export const DEFAULT_CLOSED_PERIOD = 30

/** Số việc hiện trước trong mỗi cột loại của Đã kết thúc. */
export const DONE_JOBS = 8

export const DONE_COLUMN_ORDER = ['maintenance', 'incident', 'repair', 'construction', 'project']
