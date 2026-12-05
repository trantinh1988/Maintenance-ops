/**
 * "Cần xử lý" của một dự án — đọc từ GET /projects/:id/overview/ (backend
 * services/project_overview.py là nguồn duy nhất; FE không tự tính lại để số trên dải tóm tắt,
 * tab Tổng quan và ngăn "Cần xử lý" luôn khớp nhau).
 */
export const DUE_SOON_DAYS = 7

export const ATTENTION_GROUPS = [
  { key: 'overdue', api: 'overdue', label: 'Quá hạn', tone: 'danger', empty: 'Không có công việc quá hạn' },
  { key: 'dueSoon', api: 'due_soon', label: `Đến hạn ${DUE_SOON_DAYS} ngày`, tone: 'warning', empty: `Không có công việc đến hạn trong ${DUE_SOON_DAYS} ngày` },
  { key: 'lateStart', api: 'late_start', label: 'Trễ bắt đầu', tone: 'warning', empty: 'Không có công việc trễ ngày bắt đầu' },
  { key: 'unassigned', api: 'unassigned', label: 'Chưa có người', tone: 'warning', empty: 'Mọi công việc đang mở đều đã có người' },
  { key: 'noDates', api: 'no_dates', label: 'Thiếu ngày', tone: 'neutral', empty: 'Mọi công việc đang mở đều có ngày bắt đầu / hạn' },
]

/** Tình trạng công việc (khớp TASK_STATES backend) — tông màu theo statusTones */
export const TASK_STATE_META = {
  done: { label: 'Hoàn thành', tone: 'success' },
  overdue: { label: 'Quá hạn', tone: 'danger' },
  on_hold: { label: 'Tạm dừng', tone: 'neutral' },
  in_progress: { label: 'Đang làm', tone: 'info' },
  not_started: { label: 'Chưa bắt đầu', tone: 'warning' },
}

const toRow = (r, tasksById) => ({
  id: r.id,
  task: tasksById[r.id] || null,
  name: r.name,
  phaseName: r.phase_name,
  itemName: r.item_name,
  startDate: r.start_date,
  dueDate: r.due_date,
  progress: r.progress ?? 0,
  state: r.state,
  daysLeft: r.days_left,
  assignees: r.assignees || [],
})

/** overview (API) → { groups, counts, nextDeadline, onsiteToday } cho dải tóm tắt / ngăn Cần xử lý */
export function insightsFromOverview(overview, tasks = []) {
  const tasksById = Object.fromEntries((tasks || []).map((t) => [t.id, t]))
  const groups = {}
  const counts = {}
  ATTENTION_GROUPS.forEach((g) => {
    groups[g.key] = (overview?.attention?.[g.api] || []).map((r) => toRow(r, tasksById))
    counts[g.key] = overview?.attention_counts?.[g.api] ?? groups[g.key].length
  })
  return {
    groups,
    counts,
    nextDeadline: groups.dueSoon[0] || null,
    onsiteToday: overview?.labor?.today_count ?? 0,
    // Lộ trình G2: kế hoạch chưa đủ (giai đoạn chưa có việc / việc phủ < 50% thời gian) — backend plan_coverage
    planIncomplete: overview?.health?.plan?.incomplete ? overview.health.plan : null,
    // Nhật ký công trình: lượt Công việc × ngày (14 ngày qua) có người trên lưới mà chưa ghi gì
    logMissing: overview?.attention_counts?.log_missing ?? 0,
    ready: Boolean(overview),
  }
}

export function formatDaysLeft(days) {
  if (days == null) return '—'
  if (days < 0) return `Quá ${Math.abs(days)} ngày`
  if (days === 0) return 'Hôm nay'
  if (days === 1) return 'Ngày mai'
  return `Còn ${days} ngày`
}

/** Số ngày công: 1 / 1,5 / 12 */
export function formatPersonDays(value) {
  const n = Number(value) || 0
  if (!n) return '0'
  return Number.isInteger(n) ? String(n) : n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
}

/** "2 giờ trước", "Hôm qua 14:05", "12/11 08:30" */
export function formatRelative(at, now = new Date()) {
  if (!at) return '—'
  const t = new Date(at)
  if (Number.isNaN(t.getTime())) return '—'
  const minutes = Math.round((now - t) / 60000)
  const hhmm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
  if (minutes < 1) return 'Vừa xong'
  if (minutes < 60) return `${minutes} phút trước`
  const sameDay = t.toDateString() === now.toDateString()
  if (sameDay) return `${Math.round(minutes / 60)} giờ trước`
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  if (t.toDateString() === y.toDateString()) return `Hôm qua ${hhmm}`
  return `${String(t.getDate()).padStart(2, '0')}/${String(t.getMonth() + 1).padStart(2, '0')} ${hhmm}`
}
