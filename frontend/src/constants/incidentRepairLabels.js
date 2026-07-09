export const INCIDENT_STATUS_LABELS = {
  open: 'Mở',
  in_progress: 'Đang xử lý',
  resolved: 'Đã xử lý',
  closed: 'Đã đóng',
  transferred: 'Đã chuyển',
}

export const INCIDENT_STATUS_COLORS = {
  open: 'red',
  in_progress: 'blue',
  resolved: 'green',
  closed: 'default',
  transferred: 'orange',
}

export const INCIDENT_PRIORITY_LABELS = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
  urgent: 'Khẩn cấp',
}

export const INCIDENT_PRIORITY_COLORS = {
  low: 'blue',
  medium: 'orange',
  high: 'red',
  urgent: 'red',
}

export const REPAIR_STATUS_LABELS = {
  received: 'Đã tiếp nhận',
  in_progress: 'Đang sửa chữa',
  completed: 'Hoàn thành',
  returned: 'Đã trả',
  cancelled: 'Đã hủy',
}

export const REPAIR_STATUS_COLORS = {
  received: 'blue',
  in_progress: 'processing',
  completed: 'success',
  returned: 'default',
  cancelled: 'error',
}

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
