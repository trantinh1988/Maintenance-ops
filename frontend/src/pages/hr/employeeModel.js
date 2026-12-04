/**
 * Logic thuần trang Nhân viên: nhãn hợp đồng, cảnh báo hợp đồng / thử việc, bộ lọc nhanh.
 * Ngưỡng khớp backend (services/hr_overview_service.py): hợp đồng 30 ngày, thử việc 14 ngày.
 */
import dayjs from 'dayjs'

export const CONTRACT_EXPIRING_DAYS = 30
export const PROBATION_ENDING_DAYS = 14

export const CONTRACT_TYPE_LABELS = {
  FULL_TIME: 'Chính thức',
  PART_TIME: 'Bán thời gian',
  PROBATION: 'Thử việc',
  CONTRACTOR: 'Thời vụ',
}

const FIELD_DEPTS = ['kỹ thuật', 'đội ngoài']
const norm = (s) => (s || '').toString().trim().toLowerCase()

export const isExternalDept = (dept) => norm(dept) === 'đội ngoài'
export const isActiveEmployee = (u) => u?.status === 'active' && !u?.is_terminated

/** Ngày còn lại tới hạn (âm = đã quá) */
const daysLeft = (value, today = dayjs()) => (value ? dayjs(value).startOf('day').diff(today.startOf('day'), 'day') : null)

/**
 * Tình trạng hợp đồng để tô màu: quá hạn (đỏ) · sắp hết (cam) · bình thường.
 * Thử việc dùng ngày kết thúc thử việc.
 */
export const contractState = (u, today = dayjs()) => {
  if (!u || u.is_terminated) return null
  const isProbation = u.contract_type === 'PROBATION'
  const end = isProbation ? (u.probation_end_date || u.contract_end_date) : u.contract_end_date
  const left = daysLeft(end, today)
  if (left == null) return { end: null, left: null, tone: 'neutral' }
  const limit = isProbation ? PROBATION_ENDING_DAYS : CONTRACT_EXPIRING_DAYS
  if (left < 0) return { end, left, tone: 'danger', text: `Quá hạn ${-left} ngày` }
  if (left <= limit) return { end, left, tone: 'warning', text: left === 0 ? 'Hết hạn hôm nay' : `Còn ${left} ngày` }
  return { end, left, tone: 'neutral' }
}

const contractExpiring = (u, today) => {
  if (!isActiveEmployee(u) || !u.contract_end_date) return false
  return daysLeft(u.contract_end_date, today) <= CONTRACT_EXPIRING_DAYS
}

/** Bộ lọc nhanh (thẻ số liệu + `?quick=` từ Tổng quan Nhân sự) */
export const QUICK_FILTERS = {
  active: { label: 'Đang làm việc', match: (u) => isActiveEmployee(u) },
  probation: { label: 'Thử việc', match: (u) => isActiveEmployee(u) && u.contract_type === 'PROBATION' },
  contract_expiring: {
    label: `HĐ hết hạn ≤ ${CONTRACT_EXPIRING_DAYS} ngày`,
    match: (u, today) => contractExpiring(u, today),
  },
  no_telegram: {
    label: 'Chưa liên kết Telegram / Zalo',
    // Đã liên kết = hồ sơ hoặc tài khoản đăng nhập của người đó có Telegram, hoặc hồ sơ có Zalo
    match: (u) => isActiveEmployee(u) && FIELD_DEPTS.includes(norm(u.department))
      && !u.telegram_linked && !u.zalo_linked && !u.login_account?.telegram_linked,
  },
  no_department: { label: 'Chưa có phòng ban', match: (u) => isActiveEmployee(u) && !norm(u.department) },
  inactive: { label: 'Tạm ngưng', match: (u) => !u.is_terminated && u.status !== 'active' },
  terminated: { label: 'Đã nghỉ việc', match: (u) => Boolean(u.is_terminated) },
}

export const countQuick = (users, key, today = dayjs()) =>
  (users || []).filter((u) => QUICK_FILTERS[key].match(u, today)).length

export const STATUS_OPTIONS = [
  { value: 'active', label: 'Đang làm' },
  { value: 'inactive', label: 'Tạm ngưng' },
  { value: 'terminated', label: 'Đã nghỉ việc' },
]

/**
 * Lọc danh sách. Mặc định (không chọn trạng thái / thẻ) ẩn người đã nghỉ việc —
 * xem họ qua thẻ "Đã nghỉ việc" hoặc bộ lọc Trạng thái.
 */
export const filterEmployees = (users, { search, dept, status, contract, quick }, today = dayjs()) => {
  const q = norm(search)
  return (users || [])
    .filter((u) => {
      if (quick && QUICK_FILTERS[quick] && !QUICK_FILTERS[quick].match(u, today)) return false
      if (status === 'terminated') { if (!u.is_terminated) return false }
      else if (status) { if (u.is_terminated || u.status !== status) return false }
      else if (!quick && u.is_terminated) return false
      if (dept && u.department !== dept) return false
      if (contract && u.contract_type !== contract) return false
      if (q) {
        const hay = [u.full_name, u.username, u.employee_code, u.phone].map(norm).join(' ')
        if (!hay.includes(q)) return false
      }
      return true
    })
    .sort((a, b) => (a.employee_code || '').localeCompare(b.employee_code || '', undefined, { numeric: true, sensitivity: 'base' }))
}

export const formatDayCount = (value) => {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Number(value)
  return n % 1 === 0 ? String(n) : n.toFixed(1)
}
