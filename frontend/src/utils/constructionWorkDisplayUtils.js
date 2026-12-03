import dayjs from 'dayjs'

export const CONSTRUCTION_STATUS_LABELS = {
  pending: 'Chờ thực hiện',
  in_progress: 'Đang làm',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
}

export const CONSTRUCTION_STATUS_COLORS = {
  pending: 'default',
  in_progress: 'processing',
  completed: 'success',
  cancelled: 'error',
}

export const CONSTRUCTION_STATUS_BORDER_COLORS = {
  pending: 'var(--c-bg-d9d9d9)',
  in_progress: '#1677ff',
  completed: 'var(--c-tx-52c41a)',
  cancelled: '#ff4d4f',
}

export const CONSTRUCTION_STATUS_STATS = [
  { key: 'pending', label: 'Chờ thực hiện', color: '#8c8c8c', bg: 'var(--app-fill-quaternary)' },
  { key: 'in_progress', label: 'Đang làm', color: '#1677ff', bg: 'var(--app-tone-info-bg)' },
  { key: 'completed', label: 'Hoàn thành', color: 'var(--c-tx-52c41a)', bg: 'var(--app-tone-success-bg)' },
  { key: 'cancelled', label: 'Đã hủy', color: '#ff4d4f', bg: 'var(--c-bg-fff2f0)' },
]

/** Ưu tiên hiển thị: Đang làm → Chờ thực hiện → Hoàn thành → Đã hủy */
export const CONSTRUCTION_STATUS_SORT_PRIORITY = {
  in_progress: 0,
  pending: 1,
  completed: 2,
  cancelled: 3,
}

export function compareConstructionWorks(a, b) {
  const statusA = CONSTRUCTION_STATUS_SORT_PRIORITY[a?.status] ?? 99
  const statusB = CONSTRUCTION_STATUS_SORT_PRIORITY[b?.status] ?? 99
  if (statusA !== statusB) return statusA - statusB

  const aStart = a?.start_date ? dayjs(a.start_date).valueOf() : null
  const bStart = b?.start_date ? dayjs(b.start_date).valueOf() : null
  if (aStart != null || bStart != null) {
    if (aStart == null) return 1
    if (bStart == null) return -1
    if (bStart !== aStart) return bStart - aStart
  }

  const aCreated = a?.created_at ? dayjs(a.created_at).valueOf() : null
  const bCreated = b?.created_at ? dayjs(b.created_at).valueOf() : null
  if (aCreated == null && bCreated == null) return 0
  if (aCreated == null) return 1
  if (bCreated == null) return -1
  return bCreated - aCreated
}

export function sortConstructionWorks(items) {
  return [...(items || [])].sort(compareConstructionWorks)
}

export function getConstructionStatusLabel(status) {
  return CONSTRUCTION_STATUS_LABELS[status] || status
}

export function getConstructionStatusColor(status) {
  return CONSTRUCTION_STATUS_COLORS[status] || 'default'
}

export function collectEmployeeNames(record, users = []) {
  const employeeNames = []

  if (record?.assignments && Array.isArray(record.assignments) && record.assignments.length > 0) {
    record.assignments.forEach((a) => {
      const name = a.user_name || a.user?.full_name || a.name
      if (name) employeeNames.push(name)
    })
  }

  if (employeeNames.length === 0 && record?.employee_ids && Array.isArray(record.employee_ids)) {
    record.employee_ids.filter(Boolean).forEach((userId) => {
      const user = users.find((u) => u.id === userId)
      if (user) employeeNames.push(user.full_name || user.username || `User ${userId}`)
    })
  }

  if (employeeNames.length === 0 && record?.employee_name) {
    employeeNames.push(record.employee_name)
  }

  return employeeNames
}

export function getEmployeeNamesText(record, users = []) {
  const names = collectEmployeeNames(record, users)
  return names.length > 0 ? names.join(', ') : '-'
}

export function formatEmployeeCountLabel(count) {
  if (!count || count <= 0) return '-'
  return `${count} nhân viên`
}

export function formatDateRange(startDate, endDate) {
  const fmt = 'DD/MM/YYYY HH:mm'
  const start = startDate && dayjs(startDate).isValid() ? dayjs(startDate).format(fmt) : null
  const end = endDate && dayjs(endDate).isValid() ? dayjs(endDate).format(fmt) : null

  if (start && end) return `${start} → ${end}`
  if (start) return start
  if (end) return end
  return '-'
}

/** Chuẩn hóa danh sách ngày tạm ngưng → Set 'YYYY-MM-DD'. */
export function normalizeExcludedDateSet(excludedDates = []) {
  const set = new Set()
  ;(excludedDates || []).forEach((d) => {
    const parsed = dayjs(d)
    if (parsed.isValid()) set.add(parsed.format('YYYY-MM-DD'))
  })
  return set
}

/**
 * Các ngày thực hiện trong khoảng [start, end], trừ ngày tạm ngưng.
 * Trả về mảng 'YYYY-MM-DD' tăng dần.
 */
export function getConstructionWorkingDays(startDate, endDate, excludedDates = []) {
  if (!startDate || !endDate) return []
  const start = dayjs(startDate).startOf('day')
  const end = dayjs(endDate).startOf('day')
  if (!start.isValid() || !end.isValid() || end.isBefore(start)) return []

  const excluded = normalizeExcludedDateSet(excludedDates)
  const days = []
  let cur = start.clone()
  while (cur.isBefore(end) || cur.isSame(end, 'day')) {
    const key = cur.format('YYYY-MM-DD')
    if (!excluded.has(key)) days.push(key)
    cur = cur.add(1, 'day')
  }
  return days
}

/** Ngày đã phân công NV từ daily_staffing.days (YYYY-MM-DD, tăng dần). */
export function getAssignedStaffingDates(dailyStaffing) {
  const days = dailyStaffing?.days
  if (!Array.isArray(days) || !days.length) return []

  const keys = new Set()
  days.forEach((d) => {
    const hasStaff =
      (Array.isArray(d?.user_ids) && d.user_ids.length > 0) ||
      (Array.isArray(d?.assignments) && d.assignments.length > 0) ||
      (Number(d?.headcount) > 0)
    if (!hasStaff) return
    const parsed = dayjs(d.work_date)
    if (parsed.isValid()) keys.add(parsed.format('YYYY-MM-DD'))
  })
  return [...keys].sort()
}

/**
 * Ngày đã phân công NV, hoặc khoảng start–end khi chưa lập lịch theo ngày.
 * Thanh % timeline không dùng hàm này — % tính trên toàn bộ thời hạn thi công.
 */
export function getConstructionTimelineDays(
  startDate,
  endDate,
  excludedDates = [],
  dailyStaffing = null,
) {
  const assigned = getAssignedStaffingDates(dailyStaffing)
  if (assigned.length) return assigned
  if (dailyStaffing?.staffing_summary?.staffing_mode === 'daily') return []
  return getConstructionWorkingDays(startDate, endDate, excludedDates)
}

function countPassedTimelineDays(working, todayKey) {
  if (!working.length) return 0
  if (todayKey < working[0]) return 0
  if (todayKey > working[working.length - 1]) return working.length
  let completedCount = 0
  for (const d of working) {
    if (d <= todayKey) completedCount += 1
    else break
  }
  return completedCount
}

/**
 * % timeline theo thời hạn thi công [start, end], trừ ngày tạm ngưng.
 * Đếm đủ cả ngày bắt đầu và ngày kết thúc.
 * Ví dụ 01/10–10/10 là 10 ngày; hôm nay 08/10 → 8/10 = 80%.
 * dailyStaffing giữ trong chữ ký để chỗ gọi cũ không phải đổi.
 */
export function getConstructionTimelineProgress(
  startDate,
  endDate,
  status,
  excludedDates = [],
  _dailyStaffing = null,
) {
  if (status === 'completed') return 100
  const working = getConstructionWorkingDays(startDate, endDate, excludedDates)
  if (!working.length) return 0

  const today = dayjs().startOf('day').format('YYYY-MM-DD')
  const completedCount = countPassedTimelineDays(working, today)
  return Math.min(100, Math.max(0, Math.round((completedCount / working.length) * 100)))
}

/** Xanh khi còn trong hạn; cam khi quá ngày kết thúc; đỏ khi đã hủy. */
export function getConstructionTimelineColor(startDate, endDate, status) {
  if (status === 'cancelled') return '#ff4d4f'
  if (status === 'completed') return 'var(--c-tx-52c41a)'
  if (endDate && dayjs(endDate).isValid()) {
    const end = dayjs(endDate).startOf('day')
    if (dayjs().startOf('day').isAfter(end)) return '#fa8c16'
  }
  if (!startDate || !dayjs(startDate).isValid()) return '#8c8c8c'
  if (dayjs().startOf('day').isBefore(dayjs(startDate).startOf('day'))) return '#8c8c8c'
  return 'var(--c-tx-52c41a)'
}

export function getConstructionTimelineTooltip(
  startDate,
  endDate,
  status,
  excludedDates = [],
  dailyStaffing = null,
) {
  if (status === 'cancelled') return 'Đã hủy'
  if (status === 'completed') return 'Hoàn thành'

  const working = getConstructionWorkingDays(startDate, endDate, excludedDates)
  if (!working.length) return 'Chưa có thời gian'

  const today = dayjs().startOf('day')
  const todayKey = today.format('YYYY-MM-DD')
  const totalDays = working.length
  const percent = getConstructionTimelineProgress(
    startDate,
    endDate,
    status,
    excludedDates,
    dailyStaffing,
  )
  const pauseCount = normalizeExcludedDateSet(excludedDates).size
  const pauseNote = pauseCount > 0 ? ` · tạm ngưng ${pauseCount} ngày` : ''

  if (todayKey < working[0]) {
    const days = dayjs(working[0]).diff(today, 'day')
    return days > 0
      ? `Còn ${days} ngày đến khi bắt đầu${pauseNote}`
      : `Bắt đầu hôm nay${pauseNote}`
  }
  if (todayKey > working[working.length - 1]) {
    const days = today.diff(dayjs(working[working.length - 1]), 'day')
    return days > 0
      ? `Đã quá hạn ${days} ngày · ${percent}%${pauseNote}`
      : `Kết thúc hôm nay · ${percent}%${pauseNote}`
  }

  const elapsed = countPassedTimelineDays(working, todayKey)
  return `Đã qua ${elapsed}/${totalDays} ngày thi công · ${percent}%${pauseNote}`
}

export function countByStatus(items, statusKey = 'status') {
  return (items || []).reduce((acc, item) => {
    const key = item?.[statusKey]
    if (key) acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})
}

/** project_manager (hoặc role edit nhưng không delete) không được sửa hạng mục đã hoàn thành */
export function canMutateConstructionWork(
  work,
  { canEdit = true, canDelete = true, isProjectManager = false } = {}
) {
  if (!canEdit || !work) return false
  const lockAfterComplete = isProjectManager || (canEdit && !canDelete)
  if (lockAfterComplete && work.status === 'completed') return false
  return true
}

/** Luồng chuyển trạng thái nhanh: Chờ thực hiện → Đang làm → Hoàn thành */
export const CONSTRUCTION_STATUS_ADVANCE = {
  pending: 'in_progress',
  in_progress: 'completed',
}

export function getNextConstructionStatus(status) {
  return CONSTRUCTION_STATUS_ADVANCE[status] || null
}

/** Cho phép chuyển trạng thái khi còn pending / in_progress (không gắn với đã hoàn thành) */
export function canAdvanceConstructionStatus(work, { canEdit = true } = {}) {
  if (!canEdit || !work) return false
  return Boolean(getNextConstructionStatus(work.status))
}

export function canCompleteConstructionWork(work, opts) {
  return canAdvanceConstructionStatus(work, opts)
}

export function getConstructionStatusAdvanceMeta(status) {
  if (status === 'pending') {
    return {
      nextStatus: 'in_progress',
      title: 'Bắt đầu thực hiện',
      description: 'Chuyển công việc sang trạng thái Đang làm?',
      okText: 'Đang làm',
      tooltip: 'Chuyển sang Đang làm',
      successMessage: 'Đã chuyển sang Đang làm',
      color: '#1677ff',
    }
  }
  if (status === 'in_progress') {
    return {
      nextStatus: 'completed',
      title: 'Xác nhận hoàn thành',
      description: 'Đánh dấu công việc thi công này là hoàn thành?',
      okText: 'Xác nhận hoàn thành',
      tooltip: 'Xác nhận hoàn thành',
      // Mở hộp «Xác nhận hoàn thành» (Hoàn thành lúc, lý do trễ) như Sự cố / Sửa chữa / Bảo trì — không Popconfirm
      opensDialog: true,
      successMessage: 'Đã xác nhận hoàn thành công việc thi công',
      color: 'var(--c-tx-52c41a)',
    }
  }
  return null
}

/** Bộ lọc "cần xử lý" (?due=) — khớp backend construction_overview_kpi.CW_DUE_FILTERS */
export const CONSTRUCTION_DUE_LABELS = {
  overdue: 'Quá hạn',
  ending_soon: 'Sắp hết hạn (7 ngày)',
  late_start: 'Trễ bắt đầu',
  no_end: 'Chưa có thời gian kết thúc',
  unstaffed: 'Chưa phân công nhân sự',
  no_warranty: 'Hoàn thành chưa chuyển BH',
}

/** Bước chuyển trạng thái hợp lệ — khớp backend CONSTRUCTION_STATUS_TRANSITIONS (serializers.py) */
export const CONSTRUCTION_STATUS_TRANSITIONS = {
  pending: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['pending', 'completed', 'cancelled'],
  completed: ['in_progress'],
  cancelled: ['pending'],
}
export const CONSTRUCTION_INITIAL_STATUSES = ['pending', 'in_progress']

/** Trạng thái chọn được trong form: hiện tại + bước hợp lệ (đã chuyển BH thì không mở lại) */
export function constructionStatusOptionsFor(work) {
  const current = work?.status
  let allowed = current ? [current, ...(CONSTRUCTION_STATUS_TRANSITIONS[current] || [])] : CONSTRUCTION_INITIAL_STATUSES
  if (current === 'completed' && work?.converted_to_warranty) allowed = ['completed']
  return CONSTRUCTION_STATUS_STATS.filter((s) => allowed.includes(s.key)).map((s) => ({ value: s.key, label: s.label }))
}

/**
 * Tình trạng hạn của hạng mục đang mở: { kind, days, label, tone }
 *   kind: overdue | due_today | due_soon | late_start | no_end | ok | closed
 * Khớp backend ?due= (quá hạn = đang mở và ngày kết thúc trước hôm nay).
 */
export function getConstructionDueInfo(work) {
  if (!work) return null
  if (work.status === 'completed' || work.status === 'cancelled') return { kind: 'closed', label: null, tone: 'neutral' }
  const today = dayjs().startOf('day')
  if (work.status === 'pending' && work.start_date && dayjs(work.start_date).startOf('day').isBefore(today)) {
    const days = today.diff(dayjs(work.start_date).startOf('day'), 'day')
    const endPassed = work.end_date && dayjs(work.end_date).startOf('day').isBefore(today)
    if (!endPassed) return { kind: 'late_start', days, label: `Trễ bắt đầu ${days} ngày`, tone: 'warning' }
  }
  if (!work.end_date) return { kind: 'no_end', label: 'Chưa có hạn', tone: 'neutral' }
  const end = dayjs(work.end_date).startOf('day')
  const days = end.diff(today, 'day')
  if (days < 0) return { kind: 'overdue', days: -days, label: `Quá hạn ${-days} ngày`, tone: 'danger' }
  if (days === 0) {
    // Lộ trình A4: đã qua giờ kết thúc ≥ 30 phút mà chưa hoàn thành → «Quá giờ chưa đóng» (cùng ngưỡng backend
    // OVERRUN_GRACE_MINUTES ở dashboard_schedule_today). Giờ 00:00 = không ghi giờ → giữ nhãn cũ.
    const endAt = dayjs(work.end_date)
    const hasTime = endAt.hour() !== 0 || endAt.minute() !== 0
    if (hasTime && dayjs().diff(endAt, 'minute') >= 30) {
      return { kind: 'due_today', days: 0, overrun: true, label: `Quá giờ ${endAt.format('HH:mm')} chưa đóng`, tone: 'danger' }
    }
    return { kind: 'due_today', days: 0, label: 'Hết hạn hôm nay', tone: 'warning' }
  }
  if (days <= 2) return { kind: 'due_soon', days, label: `Còn ${days} ngày`, tone: 'warning' }
  return { kind: 'ok', days, label: `Còn ${days} ngày`, tone: 'neutral' }
}

/* ── Quy trình 4 bước (danh sách, mobile, xem chi tiết, form) — chỉ hiển thị, suy từ trạng thái + lưới ── */

export const CONSTRUCTION_STEPS = ['Lên lịch', 'Có người làm', 'Đang thi công', 'Hoàn thành']

/**
 * Chờ thực hiện chưa có ai trên lưới 0 · Chờ thực hiện đã có người 1 · Đang làm 2 · Hoàn thành 3.
 * Bước 3 theo trạng thái (đã bắt đầu thật), không theo ngày — tới ngày mà chưa bắt đầu đã có nhãn "Trễ bắt đầu".
 * Đã hủy: -1 (không hiện thanh bước).
 */
export function constructionStepFromParts({ status, hasStaff }) {
  if (status === 'cancelled') return -1
  if (status === 'completed') return 3
  if (status === 'in_progress') return 2
  return hasStaff ? 1 : 0
}

export function constructionHasStaff(record) {
  return collectEmployeeNames(record).length > 0 || getAssignedStaffingDates(record?.daily_staffing).length > 0
}

export function constructionStep(record) {
  return constructionStepFromParts({ status: record?.status, hasStaff: constructionHasStaff(record) })
}

export function constructionStepCaption(step) {
  return step < 0 ? 'Đã hủy' : `Bước ${step + 1}/${CONSTRUCTION_STEPS.length} · ${CONSTRUCTION_STEPS[step]}`
}

/** Việc cần làm tiếp ở bước hiện tại (form + tooltip) */
export function constructionStepNote({ status, hasStaff, startDate }) {
  if (status === 'cancelled' || status === 'completed') return null
  const started = startDate && !dayjs(startDate).startOf('day').isAfter(dayjs().startOf('day'))
  if (status === 'pending' && !hasStaff) return 'Xếp người vào lưới phân công để sang Có người làm'
  if (status === 'pending') return started ? 'Đã tới ngày bắt đầu — chuyển sang Đang làm khi bắt đầu thi công' : 'Chuyển sang Đang làm khi bắt đầu thi công'
  if (!hasStaff) return 'Đang thi công nhưng lưới chưa có người'
  return null
}
