/**
 * Nhãn, đường dẫn và phép tính thuần cho Tổng quan Nhân sự (GET /api/hr/overview/).
 * Số liệu do backend tính (services/hr_overview_service.py); ở đây chỉ trình bày.
 */
import dayjs from 'dayjs'

export const LEAVE_TYPE_LABEL = {
  MORNING: 'nghỉ sáng',
  AFTERNOON: 'nghỉ chiều',
  FULL_DAY: 'cả ngày',
  MULTI_DAY: 'cả ngày',
}

/** Nghỉ bù từ giờ OT trên bảng công (B / BS / BC) — không trừ phép, hiện riêng với nghỉ phép */
export const COMP_TYPE_LABEL = {
  COMP: 'Nghỉ bù',
  COMP_MORNING: 'Nghỉ bù sáng',
  COMP_AFTERNOON: 'Nghỉ bù chiều',
}

/** Số hiển thị: số nguyên giữ nguyên, trung bình 1 chữ số thập phân */
export const fmtNum = (value) => {
  const n = Number(value) || 0
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

/** Tổng người nghỉ phép trong ngày (S + C + cả ngày) */
export const leaveCount = (att = {}) =>
  (Number(att.leave) || 0) + (Number(att.leave_morning) || 0) + (Number(att.leave_afternoon) || 0)

/** Ghi chú ngày đang xem: Chủ nhật / ngày lễ — ngày không có ô công */
export const dayNote = (info) => {
  if (!info) return null
  if (info.holiday_name) return `Ngày lễ: ${info.holiday_name}`
  if (info.is_sunday) return 'Chủ nhật — không chấm công'
  return null
}

export const periodLabel = (data, mode) => {
  if (!data) return ''
  if (mode === 'month') return `Tháng ${data.month}/${data.year}`
  return dayjs(data.date).format('DD/MM/YYYY')
}

/** "Cần xử lý" (backend `insights[].key`) → trang đã lọc sẵn */
export const insightPath = (item) => {
  switch (item?.key) {
    case 'pending_leaves':
      return '/hr/attendance?tab=leave&status=PENDING'
    case 'timesheet_not_initialized':
      return `/hr/attendance?tab=timesheet&year=${item.year}&month=${item.month}`
    case 'contract_expiring':
      return '/hr?tab=employees&quick=contract_expiring'
    case 'probation_ending':
      return '/hr?tab=employees&quick=probation'
    case 'telegram_unlinked':
      return '/hr?tab=employees&quick=no_telegram'
    case 'no_department':
      return '/hr?tab=employees&quick=no_department'
    default:
      return '/hr?tab=employees'
  }
}

export const PATHS = {
  employees: '/hr?tab=employees',
  departments: '/hr?tab=departments',
  attendance: '/hr/attendance',
  leave: '/hr/attendance?tab=leave',
  schedule: '/reports/employee',
  scheduleToday: `/reports/employee?date=${dayjs().format('YYYY-MM-DD')}`,
}

/** Đường dẫn Lịch công tác đúng ngày đang xem */
export const schedulePath = (date) => (date ? `/reports/employee?date=${date}` : PATHS.schedule)
