export const WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY = 'work_schedule_employee_overrides_v1'
export const WORK_SCHEDULE_VIEW_MODE_KEY = 'work_schedule_view_mode_v1'
export const WORK_SCHEDULE_VIEW_MODES = {
  CARD: 'card',
  LIST: 'list',
  STATS: 'stats',
}

export const STATUS_LABELS = {
  completed: 'Hoàn thành',
  done: 'Hoàn thành',
  in_progress: 'Đang làm',
  active: 'Đang hoạt động',
  pending: 'Chờ thực hiện',
  cancelled: 'Đã hủy',
  received: 'Chờ thực hiện',
  returned: 'Đã trả',
  paused: 'Đang tạm ngừng',
  planning: 'Lập kế hoạch',
  pending_acceptance: 'Chờ nghiệm thu',
  accepted: 'Đã nghiệm thu',
  closed: 'Đã đóng',
  // Sự cố
  open: 'Ghi nhận',
  transferred: 'Chờ thực hiện',
  resolved: 'Hoàn thành',
}

export const STATUS_COLORS = {
  completed: 'success',
  in_progress: 'processing',
  active: 'processing',
  pending: 'warning',
  cancelled: 'default',
  received: 'cyan',
  returned: 'green',
  paused: 'orange',
  planning: 'default',
  pending_acceptance: 'gold',
  accepted: 'success',
  closed: 'default',
  open: 'error',
  transferred: 'orange',
  resolved: 'success',
}

export const WORK_TYPE_LABELS = {
  maintenance: 'Bảo trì',
  incident: 'Sự cố',
  construction: 'Thi công',
  repair: 'Sửa chữa',
  project: 'Dự án',
}

export const WORK_TYPE_COLORS = {
  maintenance: 'blue',
  incident: 'red',
  construction: 'orange',
  repair: 'purple',
  project: 'green',
}

export const OVERTIME_FILTER_OPTIONS = [
  { value: 'all', label: 'Tất cả' },
  { value: 'overtime', label: 'Ngoài giờ' },
  { value: 'normal', label: 'Trong giờ' },
]

/** Cột chỉ dùng khi xuất báo cáo (ẩn trên bảng) */
export const EMPLOYEE_EXPORT_EXTRA_COLUMNS = [
  { title: 'Khoản thời gian ngoài giờ', key: 'overtime_time_period', exportClass: 'td-ot-period' },
  { title: 'Ghi chú ngoài giờ', key: 'overtime_note_text', exportClass: 'td-ot-note' },
]

/** Cột xuất PDF/Excel — title luôn là chuỗi, exportClass cho căn độ rộng */
export const EMPLOYEE_EXPORT_COLUMNS = [
  { title: 'STT', key: 'stt', exportClass: 'td-stt' },
  { title: 'Thời gian', key: 'execution_date', dataIndex: 'execution_date', exportClass: 'td-date' },
  { title: 'Nhân viên', key: 'user_names', dataIndex: 'user_names', exportClass: 'td-employee' },
  { title: 'Công trình', key: 'building_name', dataIndex: 'building_name', exportClass: 'td-building' },
  { title: 'Hệ thống', key: 'system_type_names', dataIndex: 'system_type_names', exportClass: 'td-system' },
  { title: 'Đợt', key: 'so_thu_tu_dot', dataIndex: 'so_thu_tu_dot', exportClass: 'td-dot' },
  { title: 'Trạng thái', key: 'status', dataIndex: 'status', exportClass: 'td-status' },
  { title: 'Loại thực hiện', key: 'work_type', dataIndex: 'work_type', exportClass: 'td-worktype' },
  { title: 'Ngoài giờ', key: 'is_overtime', dataIndex: 'is_overtime', exportClass: 'td-overtime' },
  ...EMPLOYEE_EXPORT_EXTRA_COLUMNS,
]

export const EMPLOYEE_COLUMN_WIDTH_KEY = 'work_schedule_employee_col_width_v1'
export const EMPLOYEE_COLUMN_DEFAULT_WIDTH = 220
export const EMPLOYEE_COLUMN_MIN_WIDTH = 120
export const EMPLOYEE_COLUMN_MAX_WIDTH = 480
