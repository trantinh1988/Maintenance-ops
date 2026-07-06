export const WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY = 'work_schedule_employee_overrides_v1'

export const STATUS_LABELS = {
  completed: 'Hoàn thành',
  done: 'Hoàn thành',
  in_progress: 'Đang thực hiện',
  active: 'Đang hoạt động',
  pending: 'Chờ xử lý',
  cancelled: 'Đã hủy',
  received: 'Đã tiếp nhận',
  returned: 'Đã trả',
  paused: 'Đang tạm ngừng',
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
}

export const WORK_TYPE_LABELS = {
  maintenance: 'Bảo trì',
  incident: 'Sự cố',
  construction: 'Thi công',
  repair: 'Sửa chữa',
}

export const WORK_TYPE_COLORS = {
  maintenance: 'blue',
  incident: 'red',
  construction: 'orange',
  repair: 'purple',
}

export const OVERTIME_FILTER_OPTIONS = [
  { value: 'all', label: 'Tất cả' },
  { value: 'overtime', label: 'Ngoài giờ' },
  { value: 'normal', label: 'Trong giờ' },
]

/** Cột chỉ dùng khi xuất báo cáo (ẩn trên bảng) */
export const EMPLOYEE_EXPORT_EXTRA_COLUMNS = [
  { title: 'Lý do ngoài giờ', key: 'overtime_reason_label' },
  { title: 'Khoản thời gian ngoài giờ', key: 'overtime_time_period' },
  { title: 'Ghi chú ngoài giờ', key: 'overtime_note_text' },
]

export const EMPLOYEE_COLUMN_WIDTH_KEY = 'work_schedule_employee_col_width_v1'
export const EMPLOYEE_COLUMN_DEFAULT_WIDTH = 220
export const EMPLOYEE_COLUMN_MIN_WIDTH = 120
export const EMPLOYEE_COLUMN_MAX_WIDTH = 480
