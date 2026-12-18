import dayjs from 'dayjs'

/** Khớp ActivityLog.MODULE_CHOICES ở backend */
export const MODULE_OPTIONS = [
  { value: 'auth', label: 'Xác thực' },
  { value: 'projects', label: 'Dự án' },
  { value: 'maintenance', label: 'Bảo trì' },
  { value: 'warranty', label: 'Bảo hành' },
  { value: 'repair', label: 'Sửa chữa' },
  { value: 'incident', label: 'Sự cố' },
  { value: 'equipment', label: 'Thiết bị' },
  { value: 'users', label: 'Người dùng' },
  { value: 'buildings', label: 'Công trình' },
  { value: 'assignments', label: 'Phân công' },
  { value: 'hr', label: 'Nhân sự' },
  { value: 'materials', label: 'Công cụ - Dụng cụ' },
  { value: 'construction', label: 'Hạng mục nhỏ' },
  { value: 'resources', label: 'Tài nguyên' },
]

/** Khớp ActivityLog.ACTION_CHOICES; tone theo src/theme TONE (xóa = đỏ, tạo = xanh lá…) */
export const ACTIONS = [
  { value: 'login', label: 'Đăng nhập', tone: 'accent' },
  { value: 'logout', label: 'Đăng xuất', tone: 'neutral' },
  { value: 'password_reset', label: 'Mật khẩu', tone: 'warning' },
  { value: 'create', label: 'Tạo mới', tone: 'success' },
  { value: 'update', label: 'Cập nhật', tone: 'info' },
  { value: 'delete', label: 'Xóa', tone: 'danger' },
]

export const actionTone = (action) => ACTIONS.find((a) => a.value === action)?.tone || 'neutral'

export const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `Tháng ${i + 1}` }))

const CURRENT_YEAR = dayjs().year()
export const YEAR_OPTIONS = Array.from({ length: 4 }, (_, i) => ({
  value: CURRENT_YEAR - i,
  label: String(CURRENT_YEAR - i),
}))

/** Số ngày backend giữ nhật ký (ActivityLog.RETENTION_DAYS) */
export const RETENTION_DAYS = 90

export const DEFAULT_FILTERS = {
  timeMode: 'range', // 'range' | 'month'
  dateRange: null,
  month: null,
  year: null,
  module: null,
  action: null,
}

/** Query params cho /activity-logs/ (dùng chung cho danh sách và xuất TXT) */
export const buildLogParams = (filters, search) => {
  const params = {}
  if (filters.timeMode === 'range' && filters.dateRange?.[0] && filters.dateRange?.[1]) {
    params.start_date = filters.dateRange[0].format('YYYY-MM-DD')
    params.end_date = filters.dateRange[1].format('YYYY-MM-DD')
  }
  if (filters.timeMode === 'month') {
    if (filters.month) params.month = filters.month
    if (filters.year) params.year = filters.year
  }
  if (filters.module) params.module = filters.module
  if (filters.action) params.action = filters.action
  const q = (search || '').trim()
  if (q) params.search = q
  return params
}

/** Số điều kiện lọc trong khung Bộ lọc (không tính ô tìm kiếm) */
export const countLogFilters = (filters) => {
  let n = 0
  if (filters.timeMode === 'range' && filters.dateRange) n += 1
  if (filters.timeMode === 'month' && filters.month) n += 1
  if (filters.timeMode === 'month' && filters.year) n += 1
  if (filters.module) n += 1
  if (filters.action) n += 1
  return n
}
