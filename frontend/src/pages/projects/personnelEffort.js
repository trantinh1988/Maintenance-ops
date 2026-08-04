/** Số ngày công từ bảng tiến độ (duration_days) — luôn số nguyên */

/** Nhãn cột/tab Nhân sự — tách rõ hai loại đếm ngày. */
export const PERSONNEL_DAY_LABELS = {
  staffingPersonDays: 'Ngày công',
  taskWorkDays: 'Ngày làm CV',
  projectActualDays: 'Ngày HT dự án',
}

export const PERSONNEL_DAY_TOOLTIPS = {
  staffingPersonDays:
    'Số ngày lịch được phân công (Tab Phân công). Mỗi ngày chỉ đếm một lần, dù có nhiều CV.',
  taskWorkDays:
    'Tổng ngày phân công trên các CV đã hoàn thành — cộng theo từng CV. Cùng một ngày làm nhiều CV có thể lớn hơn Ngày công.',
  projectActualDays:
    'Tổng số ngày lịch từ ngày bắt đầu sớm nhất đến ngày kết thúc muộn nhất của các công việc trên bảng tiến độ.',
}

export const PARTICIPATION_PERCENT_TOOLTIP =
  '% Tham Gia = (ngày tham gia NS / Ngày HT dự án) × 100. Ưu tiên Ngày công; không có thì dùng khoảng Tham gia từ → Đến.'

export const formatPlannedDays = (days) => {
  const d = parseInt(days, 10)
  return Number.isNaN(d) || d < 0 ? '0' : String(d)
}

export const formatActualDays = (days) => {
  const d = parseInt(days, 10)
  if (Number.isNaN(d) || d <= 0) return '—'
  return String(d)
}

export const formatDaysWithUnit = (days, { actual = false } = {}) => {
  const text = actual ? formatActualDays(days) : formatPlannedDays(days)
  if (text === '—') return '—'
  return `${text} ngày`
}

/** Đọc planned_days từ API mới hoặc fallback API cũ (giờ → ngày nguyên) */
export const readPlannedDays = (record) => {
  if (record?.planned_days != null) return parseInt(record.planned_days, 10) || 0
  const hours = parseFloat(record?.planned_effort_hours)
  if (!Number.isNaN(hours) && hours > 0) return Math.max(Math.round(hours / 8), 1)
  return 0
}

export const readActualDays = (record) => {
  if (record?.actual_days != null) return parseInt(record.actual_days, 10) || 0
  const hours = parseFloat(record?.actual_effort_hours)
  if (!Number.isNaN(hours) && hours > 0) return Math.max(Math.round(hours / 8), 1)
  return 0
}

export const readSummaryPlannedDays = (summary) =>
  summary?.total_planned_days ?? readPlannedDays({ planned_effort_hours: summary?.total_planned_effort_hours })

export const readSummaryActualDays = (summary) =>
  summary?.total_actual_days ?? readActualDays({ actual_effort_hours: summary?.total_actual_effort_hours })

/** Điểm weight — làm tròn số nguyên khi hiển thị */
export const formatWeightedContribution = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  return String(Math.round(n))
}

export const formatPersonDays = (days) => {
  const d = parseInt(days, 10)
  if (Number.isNaN(d) || d <= 0) return '—'
  return String(d)
}

export const isProjectManagerRole = (person) =>
  person?.project_role === 'manager' || person?.role_source === 'project_manager'

/** Quản lý dự án luôn đầu danh sách, sau đó theo vai trò và tên. */
export const sortPersonnelByRole = (personnel) => {
  if (!personnel?.length) return personnel
  return [...personnel].sort((a, b) => {
    const aMgr = isProjectManagerRole(a) ? 0 : 1
    const bMgr = isProjectManagerRole(b) ? 0 : 1
    if (aMgr !== bMgr) return aMgr - bMgr
    const roleCmp = (a.project_role || 'z').localeCompare(b.project_role || 'z')
    if (roleCmp !== 0) return roleCmp
    return (a.name || '').localeCompare(b.name || '', 'vi')
  })
}

const calcDurationDays = (start, end) => {
  if (!start || !end) return null
  const s = new Date(start)
  const e = new Date(end)
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null
  return Math.max(Math.round((e - s) / 86400000) + 1, 1)
}

/** Số ngày tham gia dùng cho %: ưu tiên Ngày công → khoảng Tham gia từ/đến → Ngày làm CV. */
export const getPersonParticipationDays = (person) => {
  const personDays = parseInt(person?.person_days, 10)
  if (!Number.isNaN(personDays) && personDays > 0) return personDays
  const span = calcDurationDays(person?.participation_from, person?.participation_to)
  if (span) return span
  return Math.max(parseInt(person?.actual_days, 10) || 0, 0)
}

/**
 * % Tham Gia = (ngày tham gia NS / Ngày HT dự án) × 100, tối đa 100.
 */
export const applyParticipationPercentFromProjectDays = (personnel, projectHtDays) => {
  const ht = parseInt(projectHtDays, 10) || 0
  if (!personnel?.length) return personnel

  return personnel.map((p) => {
    if (ht <= 0 || (p.tasks_count || 0) <= 0) {
      return { ...p, weighted_contribution: 0 }
    }
    const days = getPersonParticipationDays(p)
    if (days <= 0) return { ...p, weighted_contribution: 0 }
    return {
      ...p,
      weighted_contribution: Math.min(100, Math.round((100 * days) / ht)),
    }
  })
}
