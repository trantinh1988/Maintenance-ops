// Constants for Maintenance module
export const DUE_DAYS_THRESHOLD = 20
export const WARNING_DAYS = 7

export const STATUS_COLORS = {
  active: 'var(--c-tx-52c41a)',
  inactive: 'var(--c-bg-d9d9d9)',
  error: '#ff4d4f',
  maintenance: '#faad14',
  warranty: 'var(--c-tx-13c2c2)',
}

export const STATUS_LABELS = {
  active: 'Hoạt động',
  inactive: 'Ngừng',
  error: 'Lỗi',
  maintenance: 'Bảo trì',
  warranty: 'Còn bảo hành',
  planned: 'Đã lên kế hoạch',
  in_progress: 'Đang thực hiện',
  done: 'Hoàn thành',
}

export const DEFAULT_CYCLES = [
  { id: 1, ten_chu_ky: 'Chu kỳ 3 tháng', so_thang_moi_dot: 3, so_dot_trong_nam: 4 },
  { id: 2, ten_chu_ky: 'Chu kỳ 4 tháng', so_thang_moi_dot: 4, so_dot_trong_nam: 3 },
  { id: 3, ten_chu_ky: 'Chu kỳ 6 tháng', so_thang_moi_dot: 6, so_dot_trong_nam: 2 },
]

/** Giá trị Select năm vận hành = hiển thị toàn bộ dữ liệu mọi năm */
export const OPERATING_YEAR_ALL = 'all'

export const TAB_KEYS = {
  BUILDINGS: 'buildings',
  CYCLES: 'cycles',
  PLAN: 'plan',
  DUE: 'due',
  OVERDUE: 'overdue',
  // HĐ đã hết hạn còn đợt chưa làm (services/maintenance_overview.schedule_debts)
  OWED: 'owed',
}

export const API_ENDPOINTS = {
  // DRF DefaultRouter mặc định có trailing slash; gọi thiếu "/" sẽ bị redirect (tốn 1 round-trip)
  SCHEDULES: '/maintenance/schedules/',
  OPERATING_YEARS: '/maintenance/schedules/operating-years/',
  CYCLES: '/maintenance/cycles/',
  PLANS_FROM_ASSIGNMENTS: '/maintenance/plans/from_assignments/',
  PLANS_FROM_SCHEDULES: '/maintenance/plans/from_schedules/',
  PLAN_ITEMS: '/maintenance/plan-items/',
  PLANS: '/maintenance/plans/',
  BUILDINGS_TREE: '/buildings/?tree=true',
  BUILDINGS: '/buildings?building_type=building',
  SYSTEM_TYPES: '/system-types/',
}

export const EXPORT_FILENAMES = {
  BUILDINGS: 'BaoCao_BaoTri',
  DUE: 'BaoCao_BaoTri_ToiHan',
  OVERDUE: 'BaoCao_BaoTri_QuaHan',
  PLAN: 'BaoCao_KeHoach_BaoTri',
}
