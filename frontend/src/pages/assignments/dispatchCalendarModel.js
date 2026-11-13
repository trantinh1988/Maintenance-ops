/**
 * Lịch theo kỹ thuật viên (trang Điều phối bảo trì) — logic thuần, chỉ hiển thị.
 * Nguồn: `GET /work-schedule/board/?from=&to=&team=tech&sources=maintenance` (cùng nguồn Lịch công tác):
 * mỗi ngày có các việc (`jobs`) kèm người trên lưới phân công theo ngày (ca, phụ trách).
 * Một khối = một người × một việc × các ngày liền nhau trong tuần.
 */
import dayjs from 'dayjs'

export const WEEK_DAYS = 7

export const BLOCK_TONES = {
  done: { label: 'Đã hoàn thành' },
  doing: { label: 'Đang thực hiện' },
  sched: { label: 'Đã lên lịch' },
  late: { label: 'Quá ngày, chưa xác nhận' },
}

const SHIFT_TEXT = { am: 'Sáng', pm: 'Chiều', full: '' }

/**
 * Ô bảng công nghỉ (`cells[iso].leave_type` của work-schedule/board) → nhãn trên lịch.
 * Nghỉ phép (LEAVE / S / C) và nghỉ bù từ OT (B / BS / BC) vẽ khác màu (2026-11-13).
 */
export const LEAVE_INFO = {
  LEAVE: { kind: 'leave', part: 'full', label: 'Nghỉ phép' },
  MORNING: { kind: 'leave', part: 'am', label: 'Phép sáng' },
  AFTERNOON: { kind: 'leave', part: 'pm', label: 'Phép chiều' },
  COMP: { kind: 'comp', part: 'full', label: 'Nghỉ bù' },
  COMP_MORNING: { kind: 'comp', part: 'am', label: 'Bù sáng' },
  COMP_AFTERNOON: { kind: 'comp', part: 'pm', label: 'Bù chiều' },
}

export const LEAVE_LEGEND = { leave: 'Nghỉ phép', comp: 'Nghỉ bù (từ OT)' }

/** Ca làm có chồng phần nghỉ không: nghỉ cả ngày chồng mọi ca; nửa buổi chỉ chồng ca cùng buổi / cả ngày */
export function leaveClashes(leavePart, shift) {
  if (!leavePart) return false
  if (leavePart === 'full') return true
  return !shift || shift === 'full' || shift === leavePart
}

/** { user_id: { iso: LEAVE_INFO } } từ `board.people[].cells` */
export function leavesByUser(board) {
  const out = new Map()
  ;(board?.people || []).forEach((p) => {
    Object.entries(p.cells || {}).forEach(([iso, cell]) => {
      const info = LEAVE_INFO[cell?.leave_type]
      if (!info) return
      if (!out.has(p.user_id)) out.set(p.user_id, {})
      out.get(p.user_id)[iso] = info
    })
  })
  return out
}

/** Thứ Hai của tuần chứa `value` */
export function weekStartOf(value = dayjs()) {
  const d = dayjs(value).startOf('day')
  return d.subtract((d.day() + 6) % 7, 'day')
}

export function weekLabel(start) {
  const end = start.add(WEEK_DAYS - 1, 'day')
  return start.month() === end.month()
    ? `${start.format('DD')} – ${end.format('DD/MM/YYYY')}`
    : `${start.format('DD/MM')} – ${end.format('DD/MM/YYYY')}`
}

/** Tiêu đề cột ngày; khi chưa có dữ liệu vẫn dựng đủ 7 ngày */
export function buildWeekDays(board, start) {
  const byIso = new Map((board?.days || []).map((d) => [d.date, d]))
  const todayIso = dayjs().format('YYYY-MM-DD')
  return Array.from({ length: WEEK_DAYS }, (_, i) => {
    const d = start.add(i, 'day')
    const iso = d.format('YYYY-MM-DD')
    const src = byIso.get(iso)
    return {
      iso,
      weekday: src?.weekday || ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][d.day()],
      date: d.format('DD/MM'),
      isToday: iso === todayIso,
      isOff: Boolean(src?.is_off_day || src?.holiday),
      holiday: src?.holiday || null,
      isPast: iso < todayIso,
    }
  })
}

const initials = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]).join('').toUpperCase() || '?'

function jobTitle(job) {
  return job.site_name || String(job.title || '').replace(/^Bảo trì — /, '') || 'Bảo trì'
}

/** Tông khối: Hoàn thành / đang làm (có hôm nay) / sắp làm / đã qua mà chưa xác nhận */
function toneOf(job, lastIso, firstIso, days, lastJobIso) {
  if (job.status_bucket === 'completed' || job.status === 'completed') return 'done'
  const todayIso = dayjs().format('YYYY-MM-DD')
  if (firstIso <= todayIso && lastIso >= todayIso) return 'doing'
  if (firstIso > todayIso) return 'sched'
  // Ngày cuối của việc trong tuần đã qua (và không phải ngày cuối tuần đang xem) → chưa xác nhận Hoàn thành
  return lastJobIso < todayIso && lastJobIso < days[days.length - 1].iso ? 'late' : 'doing'
}

/** Khóa công trình của việc (bảo trì cùng công trình trong ngày = một việc) */
function siteKeyOf(job) {
  const name = String(job.site_name || '').trim().toLocaleLowerCase('vi')
  return name || job.key
}

/**
 * Dòng theo người — chỉ người có lịch bảo trì trong tuần (không hiện người trống). Ngày nghỉ của người đó
 * (bảng công: phép / nghỉ bù, cả ngày / nửa buổi) nằm ở `row.leaves`; khối việc chồng ngày nghỉ có `clash`.
 * Người cùng công trình nằm liền nhau: mỗi người thuộc nhóm công trình của khối sớm nhất của mình,
 * nhóm xếp theo ngày bắt đầu sớm nhất rồi tên công trình; trong nhóm theo ngày bắt đầu rồi tên.
 */
export function buildTechRows(board, days) {
  const index = new Map(days.map((d, i) => [d.iso, i]))
  const people = new Map()
  const person = (p) => {
    if (!people.has(p.user_id)) {
      people.set(p.user_id, { userId: p.user_id, name: p.full_name, ini: initials(p.full_name), jobs: new Map() })
    }
    return people.get(p.user_id)
  }
  // Ngày cuối của mỗi việc trong khoảng đang xem (mọi người)
  const lastDayOfJob = new Map()
  const leaves = leavesByUser(board)

  ;(board?.days || []).forEach((day) => {
    if (!index.has(day.date)) return
    ;(day.jobs || []).forEach((job) => {
      if ((lastDayOfJob.get(job.key) || '') < day.date) lastDayOfJob.set(job.key, day.date)
      ;(job.people || []).forEach((p) => {
        const row = person(p)
        if (!row.jobs.has(job.key)) row.jobs.set(job.key, { job, days: [], lead: false, shifts: new Set(), dayShift: {} })
        const entry = row.jobs.get(job.key)
        entry.job = job
        entry.days.push(day.date)
        entry.dayShift[day.date] = p.shift || null
        if (p.lead) entry.lead = true
        if (p.shift) entry.shifts.add(p.shift)
      })
    })
  })

  const rows = Array.from(people.values()).map((row) => {
    const blocks = []
    const userLeaves = leaves.get(row.userId) || {}
    row.jobs.forEach(({ job, days: isoList, lead, shifts, dayShift }) => {
      const cols = [...new Set(isoList)].map((iso) => index.get(iso)).sort((a, b) => a - b)
      // Ngày liền nhau = một khối
      let runStart = cols[0]
      cols.forEach((col, i) => {
        const next = cols[i + 1]
        if (next === col + 1) return
        const firstIso = days[runStart].iso
        const lastIso = days[col].iso
        const tone = toneOf(job, lastIso, firstIso, days, lastDayOfJob.get(job.key) || lastIso)
        const shiftText = shifts.size === 1 ? SHIFT_TEXT[[...shifts][0]] : ''
        // Ngày nghỉ (bảng công) trùng ca làm trên lưới — chỉ tính người có tên trên lưới, không tính chỉ phụ trách
        const clashDays = []
        for (let c = runStart; c <= col; c += 1) {
          const iso = days[c].iso
          const leave = userLeaves[iso]
          if (leave && iso in dayShift && dayShift[iso] !== undefined && leaveClashes(leave.part, dayShift[iso])
              && !(lead && !shifts.size)) {
            clashDays.push(`${leave.label} ${days[c].date}`)
          }
        }
        blocks.push({
          key: `${job.key}:${runStart}`,
          col: runStart + 1,
          span: col - runStart + 1,
          title: jobTitle(job),
          siteKey: siteKeyOf(job),
          note: [
            job.system_type_name,
            (job.dots || []).length ? `Đợt ${job.dots.join(', ')}` : null,
            lead && !shifts.size ? 'Phụ trách' : (lead ? 'PT' : null),
            shiftText || null,
            tone === 'late' ? BLOCK_TONES.late.label : null,
            clashDays.length ? `Trùng ${clashDays.join(', ')}` : null,
          ].filter(Boolean).join(' · '),
          tone,
          clash: clashDays.length > 0,
          taskId: (job.task_ids || [])[0] || null,
        })
        runStart = next
      })
    })
    blocks.sort((a, b) => a.col - b.col || b.span - a.span || a.title.localeCompare(b.title, 'vi'))
    const workDays = new Set(blocks.flatMap((b) => Array.from({ length: b.span }, (_, k) => b.col + k)))
    const first = blocks[0]
    const leaveCells = days.map((d) => userLeaves[d.iso] || null)
    return { ...row, blocks, leaves: leaveCells, busyDays: workDays.size, siteKey: first?.siteKey || '', siteTitle: first?.title || '', firstCol: first?.col || 0 }
  }).filter((row) => row.blocks.length)

  // Nhóm theo công trình chính của từng người
  const groups = new Map()
  rows.forEach((row) => {
    const g = groups.get(row.siteKey) || { title: row.siteTitle, firstCol: row.firstCol }
    g.firstCol = Math.min(g.firstCol, row.firstCol)
    groups.set(row.siteKey, g)
  })
  const groupOrder = new Map(
    [...groups.entries()]
      .sort(([, a], [, b]) => a.firstCol - b.firstCol || a.title.localeCompare(b.title, 'vi'))
      .map(([key], i) => [key, i]),
  )
  return rows.sort((a, b) => groupOrder.get(a.siteKey) - groupOrder.get(b.siteKey)
    || a.firstCol - b.firstCol
    || a.name.localeCompare(b.name, 'vi'))
}

/** Số liệu nhỏ dưới tiêu đề lịch */
export function weekSummary(rows) {
  const jobs = new Set(rows.flatMap((r) => r.blocks.map((b) => b.key.split(':').slice(0, -1).join(':'))))
  return { busy: rows.length, jobs: jobs.size }
}
