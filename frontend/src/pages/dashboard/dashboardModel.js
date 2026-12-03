/**
 * Logic thuần cho Dashboard: nhãn, đường dẫn, gom nhóm. Số liệu do backend tính
 * (services/dashboard_overview.py, cùng hàm đếm với từng module) — file này chỉ diễn giải.
 * Đường dẫn dùng đúng `?attention=` / `?due=` / `?need=` mà trang nguồn hiểu, nên bấm số ra đúng số dòng.
 */
import dayjs from 'dayjs'
import { WORK_STATUS_TONE } from '../../constants/statusTones'
import { WORK_TYPE_LABELS } from './utils/statusLabels'

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

export function todayLabel(d = dayjs()) {
  return `${WEEKDAYS[d.day()]}, ${d.format('DD/MM/YYYY')}`
}

export function greeting(d = dayjs()) {
  const h = d.hour()
  if (h < 11) return 'Chào buổi sáng'
  if (h < 14) return 'Chào buổi trưa'
  if (h < 18) return 'Chào buổi chiều'
  return 'Chào buổi tối'
}

export const withQuery = (path, query) => {
  const params = new URLSearchParams()
  Object.entries(query || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
  })
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

export const projectListPath = (year, query) => withQuery('/projects', { year, ...query })
export const constructionListPath = (year, query) =>
  withQuery('/assignments/construction', { operating_year: year, ...query })

/** Lịch công tác hôm nay: số việc theo loại, theo thứ tự cố định để chip không nhảy chỗ */
export const SCHEDULE_TYPE_ORDER = ['incident', 'maintenance', 'repair', 'construction', 'project']

export function scheduleTypeCounts(items = []) {
  const counts = {}
  items.forEach((it) => {
    const k = it?.work_type || 'other'
    counts[k] = (counts[k] || 0) + 1
  })
  return SCHEDULE_TYPE_ORDER.filter((k) => counts[k]).map((k) => ({
    key: k,
    label: WORK_TYPE_LABELS[k] || k,
    count: counts[k],
  }))
}

/**
 * Tông trạng thái của dòng lịch — cùng nghĩa màu toàn hệ thống (constants/statusTones):
 * đỏ = sự cố mới ghi nhận, cam = chờ, xanh = đang làm, xanh lá = xong, xám = đóng / hủy.
 */
const SCHEDULE_EXTRA_TONE = {
  active: 'info',
  planning: 'warning',
  pending_acceptance: 'warning',
  accepted: 'success',
  on_hold: 'warning',
}

export function scheduleStatusTone(item) {
  const status = item?.status
  return WORK_STATUS_TONE[status] || SCHEDULE_EXTRA_TONE[status] || 'neutral'
}

/** Số người khác nhau có mặt trong lịch hôm nay */
export function schedulePeopleCount(items = []) {
  const ids = new Set()
  items.forEach((it) => {
    ;(it?.user_names || []).forEach((u) => {
      const id = typeof u === 'string' ? u : u?.user_id ?? u?.user_name
      if (id != null) ids.add(id)
    })
  })
  return ids.size
}

/**
 * Người có lịch hôm nay tách theo đội (lộ trình A1): `team` do backend gắn vào từng người
 * (`dashboard_schedule_today.attach_teams`, cùng luật hai tab Lịch công tác). Một người chỉ đếm một lần.
 */
export function schedulePeopleByTeam(items = []) {
  const tech = new Set()
  const external = new Set()
  items.forEach((it) => {
    ;(it?.user_names || []).forEach((u) => {
      if (!u || typeof u !== 'object') return
      const id = u.user_id ?? u.user_name
      if (id == null) return
      if (u.team === 'external') external.add(id)
      else tech.add(id)
    })
  })
  return { tech: tech.size, external: external.size }
}

/** Chữ «18 người có lịch (14 kỹ thuật · 4 đội ngoài)»; chỉ một đội thì không ghi ngoặc. */
export function schedulePeopleLabel(items = []) {
  const total = schedulePeopleCount(items)
  const { tech, external } = schedulePeopleByTeam(items)
  if (!external) return `${total} người có lịch`
  return `${total} người có lịch (${tech} kỹ thuật · ${external} đội ngoài)`
}

/** Giờ làm hiển thị trên dòng lịch: "08:00–17:00" khi có giờ, không thì null */
export function scheduleTimeRange(item) {
  const start = item?.incident_execution_datetime
  const end = item?.incident_end_datetime
  if (!start || !String(start).includes('T')) return null
  const s = dayjs(start)
  const e = end && String(end).includes('T') ? dayjs(end) : null
  if (!s.isValid()) return null
  return e && e.isValid() && e.isSame(s, 'day') ? `${s.format('HH:mm')}–${e.format('HH:mm')}` : s.format('HH:mm')
}

/** Nhân sự hôm nay: thanh phân bổ kỹ thuật (ngoài công trình / văn phòng / nghỉ) */
export function teamSegments(kt = {}) {
  return [
    { key: 'on_site', label: 'Ngoài công trình', value: kt.on_site || 0, tone: 'info' },
    { key: 'at_office', label: kt.after_hours ? 'Hết giờ làm' : 'Tại văn phòng', value: kt.at_office || 0, tone: 'neutral' },
    { key: 'on_leave', label: 'Nghỉ phép', value: kt.on_leave || 0, tone: 'warning' },
  ]
}

/** Đội ngoài hôm nay: đang ở công trình / chưa có lịch (đội ngoài không chấm công nên không có nghỉ phép) */
export function externalSegments(ext = {}) {
  return [
    { key: 'on_site', label: 'Ở công trình', value: ext.on_site || 0, tone: 'info' },
    { key: 'idle', label: ext.after_hours ? 'Hết giờ làm' : 'Chưa có lịch', value: ext.idle || 0, tone: 'neutral' },
  ]
}

export const LEAVE_TYPE_LABEL = {
  MORNING: 'Nghỉ sáng',
  AFTERNOON: 'Nghỉ chiều',
  FULL_DAY: 'Cả ngày',
  MULTI_DAY: 'Nhiều ngày',
  COMP: 'Nghỉ bù',
  COMP_MORNING: 'Nghỉ bù sáng',
  COMP_AFTERNOON: 'Nghỉ bù chiều',
}

/** Tổng người nghỉ phép hôm nay (cả ngày + nửa buổi) theo bảng chấm công */
export const leaveTotal = (att = {}) =>
  (att.leave || 0) + (att.leave_morning || 0) + (att.leave_afternoon || 0)

/** Sự cố báo hôm nay → danh sách lọc theo ngày báo */
export function incidentsTodayPath(d = dayjs()) {
  const day = d.format('YYYY-MM-DD')
  return withQuery('/incidents', { view: 'list', operating_year: d.year(), start_date: day, end_date: day })
}

// ---------------------------------------------------------------------------
// Trang Hôm nay (2026-10-30): "Cần xử lý ngay", Việc hôm nay, Hàng đợi
// ---------------------------------------------------------------------------

/** Số ngày quá hạn của phiếu quá hạn lâu nhất trong danh sách rút gọn (backend xếp hạn sớm nhất lên đầu) */
export function oldestOverdueDays(rows = [], field, now = dayjs()) {
  const due = (rows || []).filter((r) => r?.overdue && r[field]).map((r) => dayjs(r[field]))
  if (!due.length) return null
  const oldest = due.reduce((a, b) => (b.isBefore(a) ? b : a))
  return Math.max(0, now.diff(oldest, 'day'))
}

const pctText = (v) => (v == null ? null : `${Math.round(Number(v))}%`)

/**
 * 5 nhóm việc của trang Hôm nay (Sự cố · Sửa chữa · Bảo trì · Hạng mục nhỏ · Dự án), mỗi nhóm một thẻ:
 *   hero   — số chính trung tính (đang mở / đang làm);
 *   alerts — chỉ số đỏ / cam có số > 0 (cùng số, cùng đường dẫn với trang nguồn), đỏ trước cam, kèm nút hành động
 *            và gợi ý (lâu nhất quá bao lâu, bao nhiêu chưa điều phối, tiến độ so kế hoạch);
 *   stats  — số trung tính phụ ở chân thẻ.
 * Mỗi con số chỉ xuất hiện một lần trên trang. Nhóm không có quyền (khối null) → bỏ.
 */
export function workGroups(data, year) {
  if (!data) return []
  const groups = []
  const inc = data.incidents
  const rep = data.repairs
  const maint = data.maintenance
  const cw = data.construction
  const proj = data.projects
  const alertsOf = (list) => list
    .filter((a) => Number(a.count) > 0)
    .sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'danger' ? -1 : 1))

  if (inc) {
    const a = inc.attention || {}
    const oldest = oldestOverdueDays(inc.open_list, 'deadline')
    groups.push({
      key: 'incidents',
      title: 'Sự cố',
      path: '/incidents',
      hero: { value: a.open || 0, label: 'đang mở', path: '/incidents?attention=open' },
      alerts: alertsOf([
        { key: 'overdue', tone: 'danger', count: a.overdue, label: 'quá hạn xử lý', hint: oldest ? `lâu nhất ${oldest} ngày` : null, action: 'Xử lý', path: '/incidents?attention=overdue' },
        { key: 'unassigned', tone: 'danger', count: a.unassigned, label: 'chưa phân công', action: 'Phân công', path: '/incidents?attention=unassigned' },
      ]),
      stats: [
        { key: 'today', label: 'Báo hôm nay', value: inc.reported_today || 0, path: incidentsTodayPath() },
      ],
    })
  }
  if (rep) {
    const a = rep.attention || {}
    const oldest = oldestOverdueDays(rep.open_list, 'expected_return_date')
    groups.push({
      key: 'repairs',
      title: 'Sửa chữa',
      path: '/repairs',
      hero: { value: a.open || 0, label: 'phiếu đang mở', path: '/repairs?attention=open' },
      alerts: alertsOf([
        { key: 'overdue', tone: 'danger', count: a.overdue, label: 'quá ngày hẹn', hint: oldest ? `lâu nhất ${oldest} ngày` : null, action: 'Xử lý', path: '/repairs?attention=overdue' },
        { key: 'unassigned', tone: 'warning', count: a.unassigned, label: 'chưa giao người', action: 'Giao việc', path: '/repairs?attention=unassigned' },
        { key: 'not_returned', tone: 'warning', count: a.not_returned, label: 'chờ trả khách', action: 'Xem', path: '/repairs?attention=not_returned' },
      ]),
      stats: [
        { key: 'in_progress', label: 'Đang sửa', value: a.in_progress || 0, path: '/repairs?attention=in_progress' },
      ],
    })
  }
  if (maint) {
    const r = maint.rounds || {}
    const t = maint.tasks || {}
    groups.push({
      key: 'maintenance',
      title: 'Bảo trì',
      path: '/maintenance/overview',
      hero: { value: r.in_progress_buildings || 0, label: 'công trình đang làm', path: '/maintenance/projects?tab=plan&trang_thai=in_progress&all_dots=1' },
      alerts: alertsOf([
        { key: 'overdue', tone: 'danger', count: r.overdue_buildings, label: 'công trình quá hạn', hint: r.overdue_unplanned_buildings ? `${r.overdue_unplanned_buildings} chưa điều phối` : 'đã lên lịch hết', action: 'Điều phối', path: '/maintenance/projects?tab=overdue' },
        { key: 'late', tone: 'danger', count: t.late, label: 'việc điều phối trễ hạn', action: 'Xem', path: '/assignments/add?attention=late' },
        { key: 'due', tone: 'warning', count: r.due_buildings, label: `tới hạn trong ${maint.due_days ?? 20} ngày`, hint: r.need_due_buildings ? `${r.need_due_buildings} chưa điều phối` : null, action: 'Kế hoạch', path: '/maintenance/projects?tab=due' },
      ]),
      stats: [
        { key: 'today', label: 'Việc hôm nay', value: t.today || 0, path: '/assignments/add?attention=today' },
      ],
    })
  }
  if (cw) {
    groups.push({
      key: 'construction',
      title: 'Hạng mục nhỏ',
      year,
      path: constructionListPath(year),
      hero: { value: cw.by_status?.in_progress || 0, label: 'đang làm', path: constructionListPath(year, { status: 'in_progress' }) },
      alerts: alertsOf([
        { key: 'overdue', tone: 'danger', count: cw.overdue, label: 'quá hạn', action: 'Xem', path: constructionListPath(year, { due: 'overdue' }) },
        { key: 'late_start', tone: 'warning', count: cw.late_start, label: 'trễ bắt đầu', action: 'Xem', path: constructionListPath(year, { due: 'late_start' }) },
      ]),
      stats: [
        { key: 'pending', label: 'Chờ thực hiện', value: cw.by_status?.pending || 0, path: constructionListPath(year, { status: 'pending' }) },
        cw.completion_rate != null && { key: 'rate', label: 'Đã hoàn thành', value: pctText(cw.completion_rate) },
      ].filter(Boolean),
    })
  }
  if (proj) {
    const progressHint = proj.avg_progress != null && proj.avg_planned_progress != null
      ? `tiến độ TB ${pctText(proj.avg_progress)} / KH ${pctText(proj.avg_planned_progress)}`
      : null
    groups.push({
      key: 'projects',
      title: 'Dự án',
      year,
      path: projectListPath(year),
      hero: { value: proj.by_status?.in_progress || 0, label: 'đang thực hiện', path: projectListPath(year, { status: 'in_progress' }) },
      alerts: alertsOf([
        { key: 'overdue', tone: 'danger', count: proj.overdue, label: 'dự án quá hạn', action: 'Xem', path: projectListPath(year, { due: 'overdue' }) },
        { key: 'behind', tone: 'danger', count: proj.behind, label: 'chậm tiến độ', hint: progressHint, action: 'Xem', path: projectListPath(year, { behind_schedule: 'true' }) },
        { key: 'tasks', tone: 'warning', count: proj.overdue_tasks, label: 'công việc quá hạn', hint: proj.with_overdue_tasks ? `ở ${proj.with_overdue_tasks} dự án` : null, action: 'Xem', path: projectListPath(year, { due: 'overdue_tasks' }) },
      ]),
      stats: [
        { key: 'ending', label: 'Sắp đến hạn', value: proj.ending_soon || 0, path: projectListPath(year, { due: 'ending_soon' }) },
      ],
    })
  }
  return groups.map((g) => ({
    ...g,
    tone: g.alerts.some((a) => a.tone === 'danger') ? 'danger' : g.alerts.length ? 'warning' : 'success',
  }))
}

/** Nhóm việc hôm nay theo trạng thái: chưa bắt đầu (đỏ / cam) · đang làm (xanh) · xong / đóng */
export const STATUS_BUCKETS = [
  { key: 'todo', label: 'Chưa bắt đầu' },
  { key: 'doing', label: 'Đang làm' },
  { key: 'done', label: 'Xong' },
]

export function statusBucket(item) {
  const tone = scheduleStatusTone(item)
  if (tone === 'danger' || tone === 'warning') return 'todo'
  if (tone === 'info') return 'doing'
  return 'done'
}

const BUCKET_ORDER = { todo: 0, doing: 1, done: 2 }

/** Chưa bắt đầu lên đầu, xong xuống cuối; giữ thứ tự backend trong cùng nhóm */
export function sortByBucket(items = []) {
  return items
    .map((item, i) => ({ item, i, b: BUCKET_ORDER[statusBucket(item)] }))
    .sort((x, y) => x.b - y.b || x.i - y.i)
    .map((x) => x.item)
}

/** Ca trên lưới: full / am / pm. Cả ngày trùng mọi ca; sáng – chiều không trùng nhau. */
const shiftsOverlap = (a, b) => a === 'full' || b === 'full' || a === b

/**
 * Người có từ 2 việc trở lên trùng ca trong ngày (theo lưới phân công hôm nay; người phụ trách
 * không có tên trên lưới — shift rỗng — không tính).
 *   → [{ userId, name, itemIds: [...] }]
 */
export function scheduleConflicts(items = []) {
  const byUser = new Map()
  items.forEach((item) => {
    ;(item?.user_names || []).forEach((u) => {
      if (!u || typeof u !== 'object' || u.user_id == null || !u.shift) return
      if (!byUser.has(u.user_id)) byUser.set(u.user_id, { name: u.user_name, slots: [] })
      byUser.get(u.user_id).slots.push({ itemId: item.id, shift: u.shift })
    })
  })
  const out = []
  byUser.forEach((v, userId) => {
    const ids = new Set()
    v.slots.forEach((a, i) => {
      v.slots.slice(i + 1).forEach((b) => {
        if (a.itemId !== b.itemId && shiftsOverlap(a.shift, b.shift)) {
          ids.add(a.itemId)
          ids.add(b.itemId)
        }
      })
    })
    if (ids.size) out.push({ userId, name: v.name, itemIds: [...ids] })
  })
  return out.sort((a, b) => b.itemIds.length - a.itemIds.length)
}
