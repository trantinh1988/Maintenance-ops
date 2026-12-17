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

/** Nguồn trên lịch → `source` của task_refs (utils/workLinks.refTarget) */
const REF_SOURCE = {
  maintenance: 'personnel_task',
  incident: 'incident',
  repair: 'repair',
  construction: 'construction_work',
}

/**
 * Việc trên lịch (một ngày) → dòng cho Drawer «Xem nhanh» (WorkPeekDrawer, chung trang Hôm nay):
 * task_refs = các phiếu của việc (bảo trì gom hệ thống / dự án gom Công việc → chip chọn phiếu),
 * user_names = người trong ngày (ca, PT, nhãn OT), field = dấu hiện trường ngày đó.
 */
export function jobPeekRecord(job, day) {
  const titles = job.task_titles || []
  let refs
  if (job.source === 'project') {
    // Một dự án = một phiếu (các Công việc trong ngày hiện ở dòng «Công việc hôm nay»)
    refs = job.project_id
      ? [{ source: 'project_task', project_id: job.project_id, task_id: job.task_ids?.[0] ?? null }]
      : []
  } else if (REF_SOURCE[job.source]) {
    refs = jobRecordIds(job).map((id, i) => ({
      source: REF_SOURCE[job.source],
      task_id: id,
      incident_id: job.source === 'incident' ? id : undefined,
      source_id: id,
      label: job.source === 'maintenance' ? (titles[i] || null) : null,
    }))
  } else {
    refs = []
  }
  return {
    task_refs: refs,
    task_names: job.source === 'project' ? titles.filter(Boolean) : [],
    execution_date: day.date,
    building_id: job.site_id || null,
    time_label: job.time_label || job.shift_label || null,
    field: job.field || null,
    user_names: (job.people || []).map((p) => {
      const st = otState(p)
      return {
        user_id: p.user_id,
        user_name: p.full_name,
        shift: p.shift,
        lead: Boolean(p.lead),
        lead_only: Boolean(p.lead && !p.worker && !p.shift),
        ot_label: st ? (st === 'approved' ? `OT ${fmtHours(p.ot.hours)}h` : OT_STATE_TEXT[st]) : null,
        ot_state: st,
      }
    }),
  }
}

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
  // Phiếu di chuyển (đi / về công trình) không phải OT — không gắn nhãn OT lên người trên lịch
  sessions.filter((s) => !s.is_travel).forEach((s) => {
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
      // Danh sách phiếu của việc trong ngày (timeline «Đội kỹ thuật hôm nay» vẽ vạch OT từ đây)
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
        // Người chỉ làm Tăng ca (ô Tăng ca, không có ca trên lưới) không tính ngày công — khớp backend
        if ((p.worker || p.shift) && !p.ot_only) {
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
          shift: p.shift ? SHIFT_TEXT[p.shift] : (p.ot_only ? 'Chỉ Tăng ca' : (p.lead && !p.worker ? 'Phụ trách' : '—')),
          role: roleText(p),
          source: job.source_label,
          site: job.site_name || '',
          title: job.source === 'project' && job.task_titles?.length
            ? `${job.title} — ${job.task_titles.join('; ')}`
            : job.title,
          time: job.time_label || job.shift_label || '',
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

/**
 * Dòng chữ của một việc (giống thẻ Việc hôm nay): tiêu đề nổi bật = công trình (Dự án = tên dự án),
 * dòng phụ = Bảo trì: đợt · hệ thống · Dự án: công việc (không ghi phạm vi / hệ thống) · còn lại: mã phiếu · hệ thống.
 */
export function jobHeadline(job) {
  const site = (job.site_name || '').trim()
  if (job.source === 'project') {
    const name = (job.project_name || '').trim() || site || job.title || '—'
    const extra = [
      job.project_code,
      site && site.toLocaleLowerCase('vi') !== name.toLocaleLowerCase('vi') ? site : null,
    ].filter(Boolean).join(' · ')
    const tasks = (job.task_titles || []).filter(Boolean)
    return {
      title: name,
      lines: [[extra || null, tasks.length ? `Công việc: ${tasks.join('; ')}` : null].filter(Boolean).join(' · ')].filter(Boolean),
    }
  }
  if (job.source === 'maintenance') {
    const dots = (job.dots || []).slice().sort((a, b) => a - b)
    return {
      title: site || job.title || '—',
      lines: [[dots.length ? `Đợt ${dots.join(', ')}` : null, job.system_type_name].filter(Boolean).join(' · ')].filter(Boolean),
    }
  }
  const code = (job.title || '').trim()
  return {
    title: site || code || '—',
    lines: [[site && code !== site ? code : null, job.system_type_name].filter(Boolean).join(' · ')].filter(Boolean),
  }
}
