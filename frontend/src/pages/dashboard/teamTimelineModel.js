/**
 * Logic thuần cho thẻ "Đội kỹ thuật hôm nay" (timeline theo người) — dữ liệu `GET /api/work-schedule/board/`
 * của đúng hôm nay (cùng nguồn Lịch công tác: lưới phân công theo ngày, ca N / S / C, OT Chấm công, nghỉ phép).
 * Không gọi API, không tự đoán việc: chỉ quy đổi ca / giờ phiếu thành vị trí trên trục giờ.
 */
import { WORK_STATUS_TONE } from '../../constants/statusTones'
import { sessionMemberState } from '../workSchedule/board/boardModel'

/** Ranh giới ca sáng / chiều khi chưa có `day_hours` của backend (dữ liệu cũ) */
const NOON = 12 * 60
const AFTERNOON = 13 * 60

/** Trục giờ luôn đủ 24 giờ (00h – 24h, chủ app chốt 2026-12-10; trước là 06h – 22h, nới theo việc) */
const AXIS_MIN = 0
const AXIS_MAX = 24 * 60

const toMin = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export const fmtMin = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/**
 * Khung của ca (phút). `hours` = `board.day_hours[ngày]` của backend = Cài đặt OT ngày đó
 * ({ full, am, pm }, T7 khung riêng — vd. 08:00–16:00); dữ liệu cũ { start, end } (giờ) thì S = vào → 12:00, C = 13:00 → ra.
 */
export function shiftWindow(shift, hours) {
  if (hours?.full) {
    if (shift === 'am' && hours.am) return hours.am
    if (shift === 'pm' && hours.pm) return hours.pm
    return hours.full
  }
  const start = hours.start * 60
  const end = hours.end * 60
  if (shift === 'am') return [start, Math.min(NOON, end)]
  if (shift === 'pm') return [Math.max(AFTERNOON, start), end]
  return [start, end]
}

/** Giờ hết khung hành chính của ngày (phút) */
export function dayEnd(hours) {
  return hours?.full ? hours.full[1] : hours.end * 60
}

/**
 * Khoảng giờ của một người trên một việc hôm nay.
 * `time_label` (backend) = giờ phiếu ở ngày đầu / cuối: "08:00–11:00" | "từ 14:00" | "đến 11:00" | null.
 */
export function jobRange(job, person, hours) {
  const [ws, we] = shiftWindow(person?.shift, hours)
  const label = String(job?.time_label || '')
  const both = /(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/.exec(label)
  if (both) {
    const s = toMin(both[1])
    const e = toMin(both[2])
    if (s != null && e != null && e > s) {
      // Giờ phiếu cả việc; người chỉ làm ca sáng / chiều → cắt theo ca của người đó
      if (person?.shift === 'am' || person?.shift === 'pm') {
        const a = Math.max(s, ws)
        const b = Math.min(e, we)
        if (b > a) return [a, b]
      }
      return [s, e]
    }
  }
  const from = /^từ\s+(\d{1,2}:\d{2})/.exec(label)
  if (from) {
    const s = toMin(from[1])
    if (s != null) return [s, Math.max(we, s + 60)]
  }
  const to = /^đến\s+(\d{1,2}:\d{2})/.exec(label)
  if (to) {
    const e = toMin(to[1])
    if (e != null) return [Math.min(ws, e - 60), e]
  }
  return [ws, we]
}

/** OT của người trên việc: giờ ghi trên bảng OT, không có giờ thì nối sau giờ ra theo số giờ */
function otRange(ot, hours) {
  if (!ot) return null
  const s = toMin(ot.start)
  const e = toMin(ot.end)
  if (s != null && e != null && e > s) return [s, e]
  if (s != null && e != null && e < s) return [s, 24 * 60] // qua nửa đêm: vẽ tới 24h
  if (s != null && e == null && !(Number(ot.hours) > 0)) return [s, Math.min(24 * 60, s + 60)] // chưa có giờ xong
  const h = Number(ot.hours) || 0
  if (h <= 0) return null
  const start = dayEnd(hours)
  return [start, Math.min(24 * 60, start + Math.round(h * 60))]
}

/** Giờ ISO (phiếu OT) → phút trong ngày `iso`; khác ngày = kẹp về đầu / cuối ngày */
function isoToMin(value, iso) {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (day < iso) return 0
  if (day > iso) return 24 * 60
  return d.getHours() * 60 + d.getMinutes()
}

export const OT_BAR_TEXT = {
  approved: 'đã duyệt',
  running: 'đang OT',
  pending: 'chờ duyệt',
  review: 'cần xem lại',
  confirm: 'chờ xác nhận giờ',
  planned: 'kế hoạch',
}

/**
 * Vạch OT của một người trên một việc hôm nay:
 *  - giờ đã duyệt (Bảng OT, `p.ot`);
 *  - phiếu OT chưa thành dòng Bảng OT (`job.ot_sessions`, gắn bởi attachSessions): đang OT (tới giờ hiện tại),
 *    chờ duyệt / chờ xác nhận (giờ thực tế), chưa bắt đầu (giờ dự kiến; chưa rõ giờ thì nối sau giờ ra 1 giờ).
 */
function otBarsFor(job, p, hours, iso, nowMin) {
  const out = []
  const rec = otRange(p.ot, hours)
  if (rec) out.push({ range: rec, hours: p.ot.hours, state: 'approved' })
  ;(job.ot_sessions || []).forEach((s) => {
    const member = (s.members || []).find((m) => Number(m.user_id) === Number(p.user_id))
    const st = sessionMemberState(s, member)
    if (!st) return
    let a
    let b
    if (st.state === 'running') {
      a = isoToMin(st.since, iso)
      b = Math.max((a ?? 0) + 5, nowMin)
    } else {
      a = isoToMin(st.start, iso)
      b = isoToMin(st.end, iso)
      if (a == null) a = dayEnd(hours)
      if (b == null || b <= a) b = Math.min(24 * 60, a + 60)
    }
    if (a == null) return
    out.push({ range: [a, Math.min(24 * 60, b)], hours: Math.round(((st.minutes || 0) / 60) * 10) / 10, state: st.state })
  })
  return out
}

/** Kiểu thanh theo trạng thái phiếu: chờ = viền nét đứt, đang làm = đặc, xong / đóng = mờ */
export function barStyle(status) {
  const tone = WORK_STATUS_TONE[status]
  if (tone === 'danger' || tone === 'warning') return 'todo'
  if (tone === 'success' || tone === 'neutral') return 'done'
  return 'doing'
}

/** "Nguyễn Hoàng Lộc" → "N.H. Lộc" (dòng gộp nhiều người cùng việc) */
export function shortName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 1) return parts[0] || ''
  return `${parts.slice(0, -1).map((p) => `${p[0]}.`).join('')} ${parts[parts.length - 1]}`
}

const nowMinutesLocal = () => {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

const overlaps = (a, b) => a[0] < b[1] && b[0] < a[1]

/**
 * Dòng timeline: mỗi người có việc hôm nay; người cùng đúng các việc + cùng ca gộp thành một dòng.
 *   → { rows, axis: [min, max], idle: [...], leave: [...], peopleCount }
 * row = { key, names: [...], label, bars: [{ key, job, range, style, lead, shift, ot }], otBars, conflict }
 */
export function buildTimeline(board, hours, nowMin = nowMinutesLocal()) {
  const day = board?.days?.[0]
  if (!day) return { rows: [], axis: [AXIS_MIN, AXIS_MAX], idle: [], leave: [], peopleCount: 0 }
  const iso = day.date

  const byPerson = new Map()
  ;(day.jobs || []).forEach((job) => {
    ;(job.people || []).forEach((p) => {
      if (!byPerson.has(p.user_id)) byPerson.set(p.user_id, { person: p, items: [] })
      byPerson.get(p.user_id).items.push({ job, p })
    })
  })

  // Gộp người cùng việc + cùng ca + cùng vai trò (khác OT vẫn gộp, OT hiện theo dòng)
  const groups = new Map()
  byPerson.forEach(({ person, items }) => {
    // Người có ≥ 2 việc trong ngày = dòng riêng (kéo / sửa từng người); 1 việc thì gộp người cùng việc + ca
    // (chủ app chốt 2026-12-10: dòng gộp sửa = đổi cho cả nhóm)
    const sig = items.length >= 2 ? `p:${person.user_id}` : items
      .map(({ job, p }) => `${job.key}|${p.ot_only ? 'ot' : (p.shift || '-')}|${p.lead && !p.worker ? 'pt' : 'w'}`)
      .sort()
      .join(';')
    if (!groups.has(sig)) groups.set(sig, { people: [], items, members: [] })
    groups.get(sig).people.push(person)
    // OT theo từng người của dòng gộp (items của dòng chỉ là của người đầu tiên)
    groups.get(sig).members.push({ person, items })
  })

  let axisMin = AXIS_MIN
  let axisMax = AXIS_MAX
  const rows = []
  groups.forEach((g, sig) => {
    const userIds = g.people.map((p) => p.user_id)
    const bars = g.items.map(({ job, p }) => {
      if (p.ot_only) {
        // Chỉ làm ngoài giờ (ô Tăng ca, không có ca trên lưới): thanh = giờ Tăng ca, không vẽ ca hành chính
        const ot = otBarsFor(job, p, hours, iso, nowMin)[0]
        const range = ot?.range || otRange(p.ot_plan, hours)
        if (!range) return null
        axisMin = Math.min(axisMin, range[0])
        axisMax = Math.max(axisMax, range[1])
        return {
          key: `${job.key}:ot-only`, job, range, custom: true, style: barStyle(job.status),
          lead: false, shift: null, otOnly: true, otState: ot?.state || 'planned', userIds,
        }
      }
      const range = jobRange(job, p, hours)
      axisMin = Math.min(axisMin, range[0])
      axisMax = Math.max(axisMax, range[1])
      const win = shiftWindow(p.shift, hours)
      return {
        key: `${job.key}:${p.shift || '-'}`,
        job,
        range,
        // Giờ khác khung ca chuẩn (giờ phiếu) → ghi giờ trên thanh; đúng ca thì trục giờ đã đủ
        custom: range[0] !== win[0] || range[1] !== win[1],
        style: barStyle(job.status),
        lead: Boolean(p.lead && !p.worker && !p.shift),
        shift: p.shift,
        userIds,
      }
    }).filter(Boolean).sort((a, b) => a.range[0] - b.range[0])

    const otBars = []
    g.members.forEach(({ person, items }) => {
      items.forEach(({ job, p }) => {
        if (p.ot_only) return // đã là thanh chính của dòng
        otBarsFor(job, p, hours, iso, nowMin).forEach((ot, i) => {
          axisMin = Math.min(axisMin, ot.range[0])
          axisMax = Math.max(axisMax, ot.range[1])
          otBars.push({ ...ot, key: `${job.key}:${person.user_id}:ot${i}`, name: person.full_name, job, userId: person.user_id })
        })
      })
    })

    // Trùng giờ: hai việc khác nhau của cùng dòng chồng lên nhau (vai trò PT không tính)
    const work = bars.filter((b) => !b.lead && !b.otOnly)
    const conflict = work.some((a, i) => work.slice(i + 1).some((b) => a.job.key !== b.job.key && overlaps(a.range, b.range)))

    const names = g.people.map((p) => p.full_name).sort((a, b) => a.localeCompare(b, 'vi'))
    rows.push({
      key: sig,
      names,
      label: names.length === 1 ? names[0] : `${names[0]}, ${names.slice(1).map(shortName).join(', ')}`,
      sub: bars.length === 1
        ? [bars[0].job.source_label, bars[0].otOnly ? 'chỉ Tăng ca' : null].filter(Boolean).join(' · ')
        : `${bars.length} việc`,
      userIds,
      bars,
      otBars,
      conflict,
      start: bars[0]?.range[0] ?? 0,
    })
  })
  rows.sort((a, b) => Number(b.conflict) - Number(a.conflict) || a.start - b.start || a.label.localeCompare(b.label, 'vi'))

  // Người trong đội không có việc hôm nay: nghỉ phép (bảng công) / chưa có lịch
  const scheduled = new Set(byPerson.keys())
  const idle = []
  const leave = []
  ;(board.people || []).forEach((p) => {
    if (scheduled.has(p.user_id)) return
    const cell = p.cells?.[iso]
    if (cell?.leave) leave.push({ user_id: p.user_id, full_name: p.full_name, leave: cell.leave })
    else idle.push({ user_id: p.user_id, full_name: p.full_name })
  })

  const floorHour = (m) => Math.max(0, Math.floor(m / 120) * 120)
  const ceilHour = (m) => Math.min(24 * 60, Math.ceil(m / 120) * 120)
  return {
    rows,
    axis: [floorHour(axisMin), ceilHour(axisMax)],
    idle,
    leave,
    peopleCount: scheduled.size,
  }
}

/** Mốc trục giờ, mỗi 2 giờ */
export function axisTicks([min, max]) {
  const ticks = []
  for (let m = min; m <= max; m += 120) ticks.push(m)
  return ticks
}

/** % vị trí trên trục */
export const pct = (min, [a, b]) => ((Math.min(Math.max(min, a), b) - a) / (b - a)) * 100

/** Quá giờ bắt đầu chừng này phút mà chưa có ảnh / chưa bấm bắt đầu → gợi ý "Chưa có dấu hiện trường" */
export const NO_SIGN_AFTER_MIN = 60

/**
 * Dấu hiện trường của một việc hôm nay (`job.field` từ backend, chỉ đọc: ảnh qua web / Telegram,
 * «Đã làm ngày này»). `noSign` = việc chờ thực hiện, đã quá giờ bắt đầu NO_SIGN_AFTER_MIN phút mà
 * chưa có ảnh và chưa đánh dấu — chỉ là gợi ý để hỏi lại, không phải chấm công.
 */
export function fieldSign(bar, nowMin) {
  const f = bar?.job?.field || {}
  const photos = Number(f.photos) || 0
  const dayDone = Boolean(f.day_done)
  return {
    photos,
    firstAt: f.first_photo_at || null,
    dayDone,
    noSign: !bar?.lead && bar?.style === 'todo' && !photos && !dayDone && nowMin >= bar.range[0] + NO_SIGN_AFTER_MIN,
  }
}

/** Bước hít khi kéo (phút) */
export const SNAP_MIN = 15
export const snapMin = (min) => Math.min(24 * 60, Math.max(0, Math.round(min / SNAP_MIN) * SNAP_MIN))

/** Phần một khoảng nằm trong khung tối thiểu chừng này phút mới tính là làm ca đó */
const SHIFT_MIN_OVERLAP = 30

const overlapLen = (a, b) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]))

/**
 * Khoảng giờ kéo trên thanh → ca trên lưới + Tăng ca (chủ app chốt 2026-12-10):
 *  - trong giờ hành chính → ca S / C / N (phủ ≥ 30 phút của buổi);
 *  - ngoài giờ → ô Tăng ca (một khoảng / người / việc / ngày: ưu tiên phần sau giờ ra, không có thì phần trước giờ vào);
 *  - không phủ buổi nào → «chỉ Tăng ca», Tăng ca = cả khoảng.
 * → { shift: 'full'|'am'|'pm'|null, ot: [a, b] | null, dropped: [a, b] | null (phần ngoài giờ bị bỏ) }
 */
export function planFromRange([a, b], hours) {
  const am = shiftWindow('am', hours)
  const pm = shiftWindow('pm', hours)
  const full = shiftWindow('full', hours)
  const inAm = overlapLen([a, b], am) >= SHIFT_MIN_OVERLAP
  const inPm = overlapLen([a, b], pm) >= SHIFT_MIN_OVERLAP
  const shift = inAm && inPm ? 'full' : inAm ? 'am' : inPm ? 'pm' : null
  if (!shift) return { shift: null, ot: b > a ? [a, b] : null, dropped: null }
  const before = a < full[0] ? [a, full[0]] : null
  const after = b > full[1] ? [full[1], b] : null
  return { shift, ot: after || before, dropped: after && before ? before : null }
}
