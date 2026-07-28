export const STAFF_STATS_SOURCES = [
  { value: 'project', label: 'Dự án' },
  { value: 'construction', label: 'Hạng mục nhỏ' },
  { value: 'repair', label: 'Sửa chữa' },
  { value: 'incident', label: 'Sự cố' },
  { value: 'maintenance', label: 'Bảo trì' },
]

export const STAFF_STATS_SOURCE_LABELS = Object.fromEntries(
  STAFF_STATS_SOURCES.map(({ value, label }) => [value, label]),
)

export const STAFF_STATS_ROLE_OPTIONS = [
  { value: 'all', label: 'Tất cả' },
  { value: 'lead', label: 'Chỉ Người phụ trách' },
  { value: 'worker', label: 'Chỉ Nhân sự thực hiện' },
]

export const STAFF_STATS_DATE_PRESETS = [
  { key: 'today', label: 'Hôm nay' },
  { key: 'this_month', label: 'Tháng này' },
  { key: 'last_month', label: 'Tháng trước' },
  { key: 'this_year', label: 'Năm nay' },
  { key: 'last_year', label: 'Năm trước' },
  { key: 'custom', label: 'Tùy chỉnh' },
]

export const ROLE_LABELS = {
  lead: 'Người phụ trách',
  worker: 'Nhân sự thực hiện',
  both: 'Người phụ trách + Nhân sự thực hiện',
}

export const STAFF_STATS_DEPT_TABS = [
  { key: 'ky_thuat', label: 'Kỹ thuật', departmentMatch: 'kỹ thuật' },
  { key: 'doi_ngoai', label: 'Đội ngoài', departmentMatch: 'đội ngoài' },
]

export const DEFAULT_STAFF_STATS_DEPT = 'ky_thuat'

export function matchStaffStatsDepartment(department, deptTabKey) {
  const tab = STAFF_STATS_DEPT_TABS.find((t) => t.key === deptTabKey)
  if (!tab) return false
  return (department || '').trim().toLowerCase() === tab.departmentMatch
}

