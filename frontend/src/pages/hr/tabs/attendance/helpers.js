import dayjs from 'dayjs'

export const buildMatrix = (timesheets, employees, daysInMonth) => {
  const map = {}
  timesheets.forEach(ts => {
    if (!map[ts.employee]) map[ts.employee] = {}
    map[ts.employee][ts.day] = ts
  })
  return employees.map(emp => ({
    key: emp.id,
    employee: emp,
    ...map[emp.id],
  }))
}

export const getDaysInMonth = (year, month) => dayjs(`${year}-${month}-01`).daysInMonth()

/** Nhân viên còn trong bảng chấm công tháng này (tháng nghỉ vẫn hiện; tháng sau thì loại). */
export const isInTimesheetMonth = (emp, year, month) => {
  if (!emp?.is_terminated) return true
  if (!emp.termination_date) return false
  const term = dayjs(emp.termination_date)
  const monthStart = dayjs(`${year}-${String(month).padStart(2, '0')}-01`)
  // Ẩn khi đã nghỉ trước đầu tháng đang xem
  return !term.isBefore(monthStart, 'month')
}

/** Ngày >= ngày nghỉ việc → ô trống, không chấm. */
export const isPostTerminationDay = (emp, year, month, day) => {
  if (!emp?.is_terminated || !emp.termination_date) return false
  const term = dayjs(emp.termination_date)
  const cell = dayjs(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
  return !cell.isBefore(term, 'day')
}

export const formatOtPeriod = (r) => {
  if (!r?.ot_start_time || !r?.ot_end_time) return '-'
  return `${String(r.ot_start_time).slice(0, 5)}–${String(r.ot_end_time).slice(0, 5)}`
}

export const formatOtBreak = (r) => {
  const m = parseInt(r?.break_minutes, 10)
  if (!Number.isFinite(m) || m <= 0) return '-'
  if (m % 60 === 0) return `${m / 60}h`
  if (m > 60) return `${Math.floor(m / 60)}h${m % 60}p`
  return `${m}p`
}
