export const PROJECT_STATUS_OPTIONS = [
  { value: 'planning', label: 'Lập kế hoạch', color: 'default' },
  { value: 'in_progress', label: 'Đang thực hiện', color: 'processing' },
  { value: 'pending_acceptance', label: 'Chờ nghiệm thu', color: 'warning' },
  { value: 'accepted', label: 'Đã nghiệm thu', color: 'success' },
  { value: 'closed', label: 'Đã đóng', color: 'default' },
  { value: 'cancelled', label: 'Đã hủy', color: 'default' },
]

export const TASK_STATUS_OPTIONS = [
  { value: 'pending', label: 'Chưa bắt đầu', color: 'default' },
  { value: 'in_progress', label: 'Đang làm', color: 'processing' },
  { value: 'completed', label: 'Hoàn thành', color: 'success' },
  { value: 'overdue', label: 'Quá hạn', color: 'error' },
  { value: 'on_hold', label: 'Trì hoãn', color: 'warning' },
]

export const TASK_PRIORITY_OPTIONS = [
  { value: 'low', label: 'Thấp', color: 'default' },
  { value: 'medium', label: 'Trung bình', color: 'blue' },
  { value: 'high', label: 'Cao', color: 'orange' },
  { value: 'urgent', label: 'Khẩn cấp', color: 'red' },
]

export const PROJECT_ROLE_OPTIONS = [
  { value: 'manager', label: 'Quản lý dự án' },
  { value: 'chief_commander', label: 'Chỉ huy trưởng' },
  { value: 'deputy_commander', label: 'Chỉ huy phó' },
  { value: 'supervisor', label: 'Giám sát' },
  { value: 'technician', label: 'Kỹ thuật công trình' },
]

export const DOC_TYPE_OPTIONS = [
  { value: 'link', label: 'Liên kết' },
  { value: 'file', label: 'Tập tin' },
  { value: 'meeting_minutes', label: 'Biên bản họp' },
]

export const WORKLOAD_THRESHOLDS = { medium: 8, high: 10 }

export const ITEM_STATUS_OPTIONS = [
  { value: 'pending', label: 'Chưa bắt đầu', color: 'default' },
  { value: 'in_progress', label: 'Đang thực hiện', color: 'processing' },
  { value: 'completed', label: 'Hoàn thành', color: 'success' },
  { value: 'on_hold', label: 'Tạm dừng', color: 'warning' },
]

export const SCHEDULE_MODE_OPTIONS = [
  { value: 'manual', label: 'Lịch thủ công', color: 'default' },
  { value: 'auto', label: 'Lịch tự động', color: 'blue' },
]

export const SCHEDULE_STATUS_OPTIONS = [
  { value: 'upcoming', label: 'Sắp triển khai', color: 'default' },
  { value: 'on_track', label: 'Đúng tiến độ', color: 'processing' },
  { value: 'ahead', label: 'Vượt KH', color: 'success' },
  { value: 'behind', label: 'Chậm tiến độ', color: 'error' },
]

/** Thứ tự ưu tiên hiển thị mặc định trên danh sách dự án */
export const PROJECT_STATUS_DISPLAY_ORDER = [
  'planning',
  'in_progress',
  'pending_acceptance',
  'accepted',
  'closed',
  'cancelled',
]

/** Tab "Nhân viên" — Quản lý người dùng (Users.jsx) */
export const EMPLOYEE_USER_ROLES = ['technician']

export function isEmployeeUser(user) {
  return EMPLOYEE_USER_ROLES.includes(user?.role)
}

export const getOptionLabel = (options, value) =>
  options.find((o) => o.value === value)?.label || value || '-'

export const getOptionColor = (options, value) =>
  options.find((o) => o.value === value)?.color || 'default'
