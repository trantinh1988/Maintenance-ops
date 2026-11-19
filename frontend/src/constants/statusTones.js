import { TONE } from '../theme'

/**
 * Một ý nghĩa = một màu ở mọi trang (tông khai báo ở src/theme TONE):
 *   danger  — cần xử lý ngay: sự cố mới ghi nhận, quá hạn, khẩn cấp, lỗi
 *   warning — đang chờ: chờ thực hiện, sắp tới hạn
 *   info    — đang làm
 *   success — hoàn thành / đạt
 *   neutral — đã đóng, đã trả, đã hủy, không hoạt động
 */
export const WORK_STATUS_TONE = {
  // Sự cố
  open: 'danger',
  pending: 'warning',
  transferred: 'warning',
  resolved: 'success',
  // Sửa chữa
  received: 'warning',
  completed: 'success',
  returned: 'neutral',
  // Chung
  in_progress: 'info',
  // Việc Dự án trong ngày (services/project_day_display.py)
  pending_acceptance: 'warning',
  done: 'success',
  closed: 'neutral',
  cancelled: 'neutral',
  // Kế hoạch bảo trì (chưa làm nhưng chưa tới hạn → xám; tới hạn mới tô cam)
  planned: 'neutral',
  due: 'warning',
  overdue: 'danger',
}

export const PRIORITY_TONE = {
  low: 'neutral',
  medium: 'warning',
  high: 'danger',
  urgent: 'danger',
}

const TONE_TAG_COLOR = {
  neutral: 'default',
  info: 'processing',
  success: 'success',
  warning: 'warning',
  danger: 'error',
  accent: 'purple',
}

/** Màu antd <Tag color> theo trạng thái công việc */
export const workStatusTagColor = (status) => TONE_TAG_COLOR[WORK_STATUS_TONE[status] || 'neutral']

/** Màu antd <Tag color> theo mức ưu tiên */
export const priorityTagColor = (priority) => TONE_TAG_COLOR[PRIORITY_TONE[priority] || 'neutral']

export const toneTagColor = (tone) => TONE_TAG_COLOR[tone] || 'default'

/** Mã màu (hex) theo trạng thái công việc — cho biểu đồ / thẻ số liệu */
export const workStatusColor = (status) => (TONE[WORK_STATUS_TONE[status]] || TONE.neutral).color
