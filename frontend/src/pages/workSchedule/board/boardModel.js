/**
 * Lịch công tác — logic thuần trên dữ liệu `GET /api/work-schedule/board/`
 * (ngày → việc → người; backend services/work_schedule_board.py). Không gọi API.
 */
import dayjs from 'dayjs'

export const TEAMS = {
  tech: { label: 'Kỹ thuật', hasOt: true },
  external: { label: 'Đội ngoài', hasOt: false },
}

export const VIEW_MODES = { DAY: 'day', PERSON: 'person' }

export const SOURCE_OPTIONS = [
  { value: 'maintenance', label: 'Bảo trì' },
  { value: 'incident', label: 'Sự cố' },
  { value: 'repair', label: 'Sửa chữa' },
  { value: 'construction', label: 'Hạng mục nhỏ' },
  { value: 'project', label: 'Dự án' },
]

/** Loại việc trên lịch → work_type của Drawer chi tiết / ghi OT */
export const SOURCE_WORK_TYPE = {
  maintenance: 'maintenance',
  incident: 'incident',
  repair: 'repair',
  construction: 'construction',
  project: 'project',
}

export const SHIFT_SHORT = { full: 'N', am: 'S', pm: 'C' }
export const SHIFT_TEXT = { full: 'Cả ngày', am: 'Sáng', pm: 'Chiều' }

/** Khoảng ngày tối đa một lần tải (khớp MAX_BOARD_DAYS ở backend) */
export const MAX_RANGE_DAYS = 62

export const fmtHours = (h) => {
  const n = Math.round((Number(h) || 0) * 10) / 10
  return String(n).replace('.', ',')
}

/** Việc gom nhiều phiếu: dự án (các Công việc), bảo trì cùng công trình (các hệ thống). */
export const isGroupedJob = (job) => job.source === 'project' || job.source === 'maintenance'

/** Các phiếu gốc của việc (ghi OT, khớp Phiên OT). */
export const jobRecordIds = (job) => (isGroupedJob(job) ? (job.task_ids || []) : [job.source_id]).filter(Boolean)

/** Id phiếu dùng mở Drawer chi tiết (việc gom: phiếu đầu tiên trong ngày). */
export const jobRecordId = (job) => jobRecordIds(job)[0]

/** Phiếu đã được đồng ý (Duyệt trước / Đã duyệt) — khác phiếu còn chờ duyệt (pending / post) */
const TICKET_APPROVED = new Set(['pre_approved', 'approved'])
/** Người đã được ghi nhận giờ (thành dòng Bảng OT → person.ot) */
const MEMBER_DONE = new Set(['approved', 'auto_approved', 'rejected'])
/** Nhiều phiếu cùng việc cùng ngày: hiện trạng thái cần chú ý nhất */
export const SESSION_STATE_RANK = { planned: 1, confirm: 2, review: 3, pending: 4, running: 5 }

/**
 * Trạng thái OT của một người trong một phiếu (chỉ khi chưa thành dòng Bảng OT):
 *   running = đang OT · pending = phiếu chưa được duyệt · review = phiếu đã duyệt nhưng giờ người này
 *   có cờ cần quản lý xem lại · confirm = chờ người làm xác nhận giờ · planned = phiếu chưa bắt đầu (đã đồng ý).
 * Phiếu đã duyệt / người đã duyệt → null (giờ đã nằm ở person.ot, không báo "chờ duyệt" nữa).
 */
export function sessionMemberState(s, member) {
  if (!s || !member) return null
  const approvedTicket = TICKET_APPROVED.has(s.approval)
  if (s.status === 'open') {
    return member.ended_at ? null : { state: 'running', since: member.started_at || s.started_at }
  }
  if (s.status === 'planned') {
    return { state: approvedTicket ? 'planned' : 'pending', start: s.planned_start, end: s.planned_end, minutes: 0 }
  }
  if (s.status !== 'closed' && s.status !== 'auto_closed') return null
  if (MEMBER_DONE.has(member.review_status)) return null
  const base = { start: member.started_at, end: member.ended_at, minutes: member.ot_minutes }
  if (!approvedTicket) return { ...base, state: 'pending' }
  if ((member.flags || []).length) return { ...base, state: 'review' }
  if (member.confirm_status === 'pending') return { ...base, state: 'confirm' }
  return { ...base, state: 'review' }
}

/**
 * Gắn trạng thái Phiên OT (hr/overtime-review/schedule/) vào từng người: đang OT / chờ duyệt / chờ xác nhận / kế hoạch.
 * Phiên đã duyệt đã thành bản ghi OT của Chấm công (person.ot.from_session) nên không cộng lại giờ.
 * Việc có phiếu còn nhận thêm job.ot_sessions = các phiếu của việc ngày đó (gồm phiếu Chưa bắt đầu).
 */
export function attachSessions(board, sessions) {
  if (!board || !Array.isArray(sessions) || !sessions.length) return board
  const byKey = new Map()
  sessions.forEach((s) => {
    const kind = s.kind === 'project_task' ? 'project_task' : s.kind
    const key = `${kind}:${s.id}:${s.work_date}`
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key).push(s)
  })
  const days = board.days.map((day) => ({
    ...day,
    jobs: day.jobs.map((job) => {
      const kind = job.source === 'project' ? 'project_task' : job.source
      const keys = jobRecordIds(job).map((id) => `${kind}:${id}:${day.date}`)
      const found = keys.flatMap((k) => byKey.get(k) || [])
      if (!found.length) return job
      // Danh sách phiếu (chỉ đọc) cho bảng «Phiếu OT» khi việc do phiếu OT quản lý (OtTicketsModal)
      const withTickets = { ...job, ot_sessions: found }
      const people = job.people.map((p) => {
        let session = null
        found.forEach((s) => {
          const member = (s.members || []).find((m) => Number(m.user_id) === Number(p.user_id))
          if (!member) return
          const next = sessionMemberState(s, member)
          if (next && (!session || SESSION_STATE_RANK[next.state] > SESSION_STATE_RANK[session.state])) {
            session = next
          }
        })
        return session ? { ...p, session } : p
      })
      return { ...withTickets, people }
    }),
  }))
  return { ...board, days }
}

/** Trạng thái OT của một người trên một việc: running | pending | review | confirm | approved | planned | null.
 * Giờ đã duyệt (person.ot) được ưu tiên hơn phiếu kế hoạch / chờ xác nhận của phiếu khác cùng ngày. */
export const otState = (person) => {
  const st = person?.session?.state
  if (st === 'running' || st === 'pending' || st === 'review') return st
  if (person?.ot?.hours > 0) return 'approved'
  if (st === 'confirm' || st === 'planned') return st
  return null
}

export const OT_STATE_TEXT = {
  running: 'Đang OT',
  pending: 'OT chờ duyệt',
  review: 'OT cần xem lại',
  confirm: 'OT chờ xác nhận',
  planned: 'OT kế hoạch',
  approved: 'OT',
}

/** Lọc phía trình duyệt: tìm công trình / tên việc, chỉ việc có OT. */
export function filterBoard(board, { q = '', otOnly = false } = {}) {
  if (!board) return board
  const needle = q.trim().toLowerCase()
  if (!needle && !otOnly) return board
  const days = board.days.map((day) => ({
    ...day,
    jobs: day.jobs.filter((job) => {
      if (needle) {
        const hay = [job.site_name, job.title, job.system_type_name, ...(job.task_titles || [])]
          .filter(Boolean).join(' ').toLowerCase()
        if (!hay.includes(needle)) return false
      }
      if (otOnly && !job.people.some((p) => otState(p))) return false
      return true
    }),
  }))
  return { ...board, days }
}

/** Số liệu thẻ KPI theo dữ liệu đang hiện (sau lọc phía trình duyệt). */
export function boardStats(board) {
  if (!board) return null
  const jobs = new Set()
  const people = new Set()
  let jobDays = 0
  let running = 0
  let pending = 0
  let personDays = 0
  let otHours = 0
  board.days.forEach((day) => {
    // Công trong ngày: mỗi người tính một lần theo ca rộng nhất (khớp backend)
    const dayShift = new Map()
    day.jobs.forEach((job) => {
      jobs.add(job.key)
      jobDays += 1
      job.people.forEach((p) => {
        people.add(p.user_id)
        const st = otState(p)
        if (st === 'running') running += 1
        if (st === 'pending') pending += 1
        if (p.ot?.hours) otHours += p.ot.hours
        if (p.worker || p.shift) {
          const prev = dayShift.get(p.user_id)
          const cur = p.shift || 'full'
          dayShift.set(p.user_id, prev && prev !== cur ? 'full' : cur)
        }
      })
    })
    dayShift.forEach((shift) => { personDays += shift === 'full' ? 1 : 0.5 })
    ;(day.ot_unmatched || []).forEach((o) => { otHours += o.ot?.hours || 0 })
  })
  return {
    jobs: jobs.size,
    jobDays,
    people: people.size,
    roster: board.summary?.roster || 0,
    idle: board.summary?.idle_people || 0,
    personDays: Math.round(personDays * 100) / 100,
    otHours: Math.round(otHours * 10) / 10,
    otUnmatched: board.days.reduce((n, d) => n + (d.ot_unmatched || []).length, 0),
    running,
    pending,
  }
}

const roleText = (p) => {
  if (p.lead && p.worker) return 'Phụ trách + thực hiện'
  if (p.lead) return 'Phụ trách'
  return 'Thực hiện'
}

/** Dòng xuất Excel / In: mỗi dòng = một người trên một việc trong một ngày. */
export function exportRows(board, { team }) {
  const rows = []
  ;(board?.days || []).forEach((day) => {
    day.jobs.forEach((job) => {
      job.people.forEach((p) => {
        rows.push({
          date: dayjs(day.date).format('DD/MM/YYYY'),
          weekday: day.weekday,
          employee_code: p.employee_code || '',
          full_name: p.full_name,
          shift: p.shift ? SHIFT_TEXT[p.shift] : (p.lead && !p.worker ? 'Phụ trách' : '—'),
          role: roleText(p),
          source: job.source_label,
          site: job.site_name || '',
          title: job.source === 'project' && job.task_titles?.length
            ? `${job.title} — ${job.task_titles.join('; ')}`
            : job.title,
          time: job.time_label || '',
          status: job.status_label || '',
          ...(TEAMS[team]?.hasOt ? { ot: p.ot?.hours ? fmtHours(p.ot.hours) : '' } : {}),
        })
      })
    })
  })
  return rows
}

export const exportColumns = (team) => [
  { key: 'date', label: 'Ngày', width: 12 },
  { key: 'weekday', label: 'Thứ', width: 6, align: 'center' },
  { key: 'employee_code', label: 'Mã NV', width: 10 },
  { key: 'full_name', label: 'Nhân viên', width: 24 },
  { key: 'shift', label: 'Ca', width: 10 },
  { key: 'role', label: 'Vai trò', width: 18 },
  { key: 'source', label: 'Loại', width: 13 },
  { key: 'site', label: 'Công trình', width: 26 },
  { key: 'title', label: 'Việc', width: 40 },
  { key: 'time', label: 'Giờ', width: 12 },
  { key: 'status', label: 'Trạng thái', width: 14 },
  ...(TEAMS[team]?.hasOt ? [{ key: 'ot', label: 'OT (giờ)', width: 9, align: 'right' }] : []),
]

/* ── Phiếu OT của một việc trong ngày (OtTicketsModal) ── */

/** Màu trạng thái phiếu: chưa bắt đầu = cam, đang OT = xanh, xong = xanh lá, tự đóng thiếu ảnh = đỏ. */
export const OT_TICKET_TONE = { planned: 'warning', open: 'info', closed: 'success', auto_closed: 'danger' }
export const OT_REVIEW_TONE = { pending: 'warning', approved: 'success', auto_approved: 'success', rejected: 'danger' }

/** Phiếu: đã được đồng ý hay còn chờ duyệt (nhãn đầu khối phiếu trong OtTicketsModal) */
export const OT_APPROVAL_TAG = {
  pre_approved: { text: 'Đã duyệt trước', tone: 'success' },
  approved: { text: 'Đã duyệt', tone: 'success' },
  pending: { text: 'Chờ duyệt', tone: 'warning' },
  post: { text: 'Duyệt sau', tone: 'warning' },
  rejected: { text: 'Từ chối', tone: 'danger' },
}

/** Nhãn từng người trong phiếu — theo trạng thái thật (không hiện «Chờ duyệt» khi phiếu đã duyệt / chưa làm) */
export function otMemberTag(ticket, member) {
  if (member.review_status && member.review_status !== 'pending') {
    return { text: member.review_label, tone: OT_REVIEW_TONE[member.review_status] || 'neutral' }
  }
  const st = sessionMemberState(ticket, member)
  if (!st) return null
  return {
    running: { text: 'Đang OT', tone: 'info' },
    pending: { text: 'Chờ duyệt', tone: 'warning' },
    review: { text: 'Cần xem lại', tone: 'danger' },
    confirm: { text: 'Chờ xác nhận giờ', tone: 'neutral' },
    planned: { text: 'Chưa bắt đầu', tone: 'neutral' },
  }[st.state] || null
}

/** Phút → «2 giờ 30» / «45 phút» / «—». */
export function otMinutesText(minutes) {
  const value = Number(minutes) || 0
  if (value <= 0) return '—'
  const h = Math.floor(value / 60)
  const m = value % 60
  if (!h) return `${m} phút`
  return m ? `${h} giờ ${m}` : `${h} giờ`
}

/**
 * Đường dẫn cho việc do phiếu OT quản lý:
 * - grid: mở phiếu nguồn để lập ô 🌙 Tăng ca trên lưới phân công (OT có kế hoạch);
 * - task: mở việc đúng ngày trên Bảng công việc (khối OT: Yêu cầu tăng ca / Xin tăng ca);
 * - canPlan: chỉ lập ô / yêu cầu từ hôm nay trở đi.
 */
export function jobOtLinks(job, dateStr, todayStr) {
  const id = jobRecordId(job)
  const kind = job.source
  const taskSourceId = kind === 'project' ? job.project_id : id
  return {
    grid: job.detail_path || null,
    task: taskSourceId ? `/tasks?source_type=${kind}&source_id=${taskSourceId}&day=${dateStr}` : null,
    canPlan: Boolean(dateStr && todayStr && dateStr >= todayStr),
  }
}
