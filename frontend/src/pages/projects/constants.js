export const PROJECT_STATUS_OPTIONS = [
  { value: 'planning', label: 'Lập kế hoạch', color: 'purple', tone: 'accent' },
  { value: 'in_progress', label: 'Đang thực hiện', color: 'processing', tone: 'info' },
  { value: 'pending_acceptance', label: 'Chờ nghiệm thu', color: 'warning', tone: 'warning' },
  { value: 'accepted', label: 'Đã nghiệm thu', color: 'success', tone: 'success' },
  { value: 'closed', label: 'Đã đóng', color: 'default', tone: 'neutral' },
  { value: 'cancelled', label: 'Đã hủy', color: 'default', tone: 'neutral' },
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
  'in_progress',
  'pending_acceptance',
  'planning',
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

/**
 * Chuyển trạng thái dự án hợp lệ — khớp backend services/project_lifecycle.py.
 * Dùng để chỉ hiện các bước được phép trong menu đổi trạng thái / form sửa.
 */
export const PROJECT_STATUS_TRANSITIONS = {
  planning: ['in_progress', 'cancelled'],
  in_progress: ['planning', 'pending_acceptance', 'accepted', 'cancelled'],
  pending_acceptance: ['in_progress', 'accepted', 'cancelled'],
  accepted: ['pending_acceptance', 'closed'],
  closed: ['accepted'],
  cancelled: ['planning'],
}

/** Trạng thái được chọn khi tạo dự án mới */
export const PROJECT_INITIAL_STATUSES = ['planning', 'in_progress']

/** Các trạng thái chọn được trong form: trạng thái hiện tại + bước hợp lệ tiếp theo */
export function projectStatusOptionsFor(current) {
  const allowed = current
    ? [current, ...(PROJECT_STATUS_TRANSITIONS[current] || [])]
    : PROJECT_INITIAL_STATUSES
  return PROJECT_STATUS_OPTIONS.filter((o) => allowed.includes(o.value))
}

/** Bộ lọc "cần xử lý" (?due=) — khớp backend construction_overview_kpi.PROJECT_DUE_FILTERS */
export const PROJECT_DUE_LABELS = {
  overdue: 'Quá hạn kết thúc',
  ending_soon: 'Sắp hết hạn (14 ngày)',
  late_start: 'Trễ khởi công',
  overdue_tasks: 'Có công việc quá hạn',
  ready_for_acceptance: 'Đủ 100% chưa nghiệm thu',
  no_warranty: 'Chưa chuyển bảo hành',
  no_manager: 'Chưa có người phụ trách',
}
