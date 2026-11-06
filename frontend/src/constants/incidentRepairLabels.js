import { priorityTagColor, workStatusTagColor } from './statusTones'

export const INCIDENT_STATUS_LABELS = {
  open: 'Ghi nhận',
  pending: 'Chờ thực hiện',
  in_progress: 'Đang làm',
  resolved: 'Hoàn thành',
  closed: 'Đã đóng',
  transferred: 'Chờ thực hiện', // legacy
}

// Màu lấy từ bảng tông chung (constants/statusTones.js) — đồng bộ với Sửa chữa / Bảo trì
export const INCIDENT_STATUS_COLORS = Object.fromEntries(
  ['open', 'pending', 'in_progress', 'resolved', 'closed', 'transferred'].map((s) => [s, workStatusTagColor(s)])
)

/** Trạng thái chọn được ở bước Phân công */
export const INCIDENT_ASSIGN_STATUS_OPTIONS = [
  { value: 'pending', label: 'Chờ thực hiện — chưa bắt đầu' },
  { value: 'in_progress', label: 'Đang làm — đã bắt đầu xử lý' },
]

export const INCIDENT_PRIORITY_LABELS = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
  urgent: 'Khẩn cấp',
}

export const INCIDENT_PRIORITY_COLORS = Object.fromEntries(
  ['low', 'medium', 'high', 'urgent'].map((p) => [p, priorityTagColor(p)])
)

export const REPAIR_STATUS_LABELS = {
  received: 'Chờ thực hiện',
  in_progress: 'Đang làm',
  completed: 'Hoàn thành',
  returned: 'Đã trả',
  cancelled: 'Đã hủy',
}

export const REPAIR_STATUS_COLORS = Object.fromEntries(
  ['received', 'in_progress', 'completed', 'returned', 'cancelled'].map((s) => [s, workStatusTagColor(s)])
)

export const REPAIR_WARRANTY_LABELS = {
  in_warranty: 'Còn bảo hành',
  out_of_warranty: 'Hết bảo hành',
  unknown: 'Không xác định',
}

export const REPAIR_WARRANTY_COLORS = {
  in_warranty: 'green',
  out_of_warranty: 'red',
  unknown: 'default',
}

export const labelIncidentStatus = (status) => INCIDENT_STATUS_LABELS[status] || status || ''
export const colorIncidentStatus = (status) => INCIDENT_STATUS_COLORS[status] || 'default'
export const labelIncidentPriority = (priority) => INCIDENT_PRIORITY_LABELS[priority] || priority || ''
export const colorIncidentPriority = (priority) => INCIDENT_PRIORITY_COLORS[priority] || 'default'

export const labelRepairStatus = (status) => REPAIR_STATUS_LABELS[status] || status || ''
export const colorRepairStatus = (status) => REPAIR_STATUS_COLORS[status] || 'default'
export const labelRepairWarranty = (status) => REPAIR_WARRANTY_LABELS[status] || status || ''
export const colorRepairWarranty = (status) => REPAIR_WARRANTY_COLORS[status] || 'default'
