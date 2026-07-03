/** Số ngày công từ Workspace (duration_days) — luôn số nguyên */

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
    'Tổng ngày thực tế các CV đã hoàn thành trên Workspace (mỗi CV tính một lần, không cộng theo NS).',
}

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

/**
 * Chuẩn hóa điểm weight theo thang 1–100.
 * Nhân sự tham gia đủ tất cả CV (có người giao) → 100; còn lại tỷ lệ theo điểm thô (trọng số × tiến độ).
 */
export const scalePersonnelWeightedScores = (personnel, totalAssignedTasks) => {
  if (!personnel?.length || totalAssignedTasks <= 0) return personnel

  const withTasks = personnel.filter((p) => p.tasks_count > 0)
  if (!withTasks.length) return personnel

  const fullParticipants = withTasks.filter((p) => p.tasks_count >= totalAssignedTasks)
  const referenceRaw = fullParticipants.length
    ? Math.max(...fullParticipants.map((p) => p.weighted_contribution))
    : Math.max(...withTasks.map((p) => p.weighted_contribution))

  if (referenceRaw <= 0) {
    return personnel.map((p) => ({ ...p, weighted_contribution: 0 }))
  }

  return personnel.map((p) => {
    if (p.tasks_count <= 0) return { ...p, weighted_contribution: 0 }
    const scaled = Math.round((100 * p.weighted_contribution) / referenceRaw)
    return {
      ...p,
      weighted_contribution: Math.max(1, Math.min(100, scaled)),
    }
  })
}

/**
 * Nhân % tham gia với tiến độ tổng dự án — không đạt 100% khi dự án chưa hoàn thành.
 */
export const applyProjectProgressToParticipation = (personnel, overallProgress) => {
  const progress = Math.max(0, Math.min(100, parseInt(overallProgress, 10) || 0))
  if (progress >= 100) return personnel
  const factor = progress / 100
  return personnel.map((p) => {
    if ((p.weighted_contribution || 0) <= 0) return p
    return {
      ...p,
      weighted_contribution: Math.round(p.weighted_contribution * factor),
    }
  })
}
