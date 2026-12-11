/**
 * Logic thuần của Bảng công việc: ngày làm, quá hạn, báo cáo trong ngày, nhóm theo tuần / công trình.
 * Không gọi API, không có React — dùng chung cho mọi chế độ xem và bản mobile.
 */
import dayjs from 'dayjs'
import { DONE_COLUMN_ORDER, SOURCE_META, sourceMeta } from './constants'

/** Sự kiện trình duyệt: thanh dưới mobile bấm "Hôm nay" khi đang ở Bảng công việc */
export const TASKS_JUMP_TODAY = 'tasks:jump-today'

export const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

export const todayKey = () => dayjs().format('YYYY-MM-DD')

export function isIsoDay(value) {
  return ISO_DAY.test(value || '')
}

export function localDay(value) {
  if (!value) return ''
  const parsed = dayjs(value)
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : ''
}

export function isOpenTask(task) {
  return task?.status === 'assigned' || task?.status === 'in_progress'
}

export function isClosedTask(task) {
  return task?.status === 'done' || task?.status === 'handed_over'
}

export function isExecutorView(task) {
  return task?.viewer_role === 'executor'
}

export function workDates(task) {
  return [...(task?.work_dates || [])].filter(Boolean).sort()
}

export function siteName(task) {
  return (task?.site_name || '').trim() || 'Chưa có công trình'
}

export function countSites(list) {
  return new Set(list.map(siteName)).size
}

/** Tên ngắn trên lịch: bỏ tiền tố "Bảo trì ·", lấy mã dự án. */
export function shortTitle(task) {
  const title = task?.title || sourceMeta(task?.source_type, task?.source_label).label
  if (task?.source_type === 'maintenance') return title.replace(/^Bảo trì\s*·\s*/, '')
  if (task?.source_type === 'project') return title.split('·')[0].trim() || title
  return title
}

export function dueDay(task) {
  return localDay(task?.due_at)
}

/** Quá hạn: việc còn mở mà hạn phiếu (hoặc ngày làm cuối) đã qua. */
export function isOverdue(task, today = todayKey()) {
  if (!isOpenTask(task)) return false
  const due = dueDay(task)
  if (due) return due < today
  const dates = workDates(task)
  return dates.length > 0 && dates[dates.length - 1] < today
}

export function overdueDays(task, today = todayKey()) {
  const due = dueDay(task) || workDates(task).slice(-1)[0]
  if (!due) return 0
  return Math.max(0, dayjs(today).diff(dayjs(due), 'day'))
}

export function scheduledOn(task, day) {
  return Boolean(day) && workDates(task).includes(day)
}

export function nextWorkDay(task, today = todayKey()) {
  return workDates(task).find((day) => day >= today) || ''
}

export function lastWorkDay(task) {
  const dates = workDates(task)
  return dates[dates.length - 1] || ''
}

/**
 * «Cần xác nhận»: việc Đang làm (không phải Dự án — dự án theo tiến độ Công việc) mà đã tới
 * giờ kết thúc trên phiếu, hoặc phiếu không có giờ kết thúc và đã tới ngày cuối trên lưới.
 * Chỉ người phụ trách thấy nhãn này (người thực hiện không xác nhận hoàn thành — mục 3.16).
 */
export function needsConfirm(task, now = dayjs()) {
  if (task?.status !== 'in_progress' || task.source_type === 'project' || isExecutorView(task)) return false
  const due = task.due_at ? dayjs(task.due_at) : null
  if (due?.isValid()) return !due.isAfter(now)
  const last = lastWorkDay(task)
  return Boolean(last) && last <= now.format('YYYY-MM-DD')
}

/** Ngày có ô Tăng ca (OT kế hoạch) của việc — API `ot_dates`. */
export function otDates(task) {
  return [...(task?.ot_dates || [])].filter(Boolean).sort()
}

/** «Chỉ OT»: ngày có ô Tăng ca nhưng không có ca trên lưới phân công. */
export function otOnlyDates(task) {
  const work = new Set(workDates(task))
  return otDates(task).filter((day) => !work.has(day))
}

export const otOnlyOn = (task, day) => Boolean(day) && otOnlyDates(task).includes(day)

/**
 * Ngày hiện trên lịch (Hôm nay / Sắp tới / lưới tuần) = ngày có ca + ngày «Chỉ OT».
 * Quá hạn, chưa cập nhật, thiếu người, tiến độ vẫn chỉ tính ngày có ca (workDates).
 */
export function calendarDates(task) {
  return [...new Set([...workDates(task), ...otOnlyDates(task)])].sort()
}

export function onCalendar(task, day) {
  return scheduledOn(task, day) || otOnlyOn(task, day)
}

export function nextCalendarDay(task, today = todayKey()) {
  return calendarDates(task).find((day) => day >= today) || ''
}

export const dayDone = (task, day) => Boolean(day) && (task?.done_dates || []).includes(day)
export const dayPhoto = (task, day) => Boolean(day) && (task?.photo_dates || []).includes(day)
export const dayNote = (task, day) => Boolean(day) && (task?.note_dates || []).includes(day)

/** Ngày đã có cập nhật: đánh dấu đã làm, ảnh hoặc ghi chú. */
export function reportedOn(task, day) {
  return dayDone(task, day) || dayPhoto(task, day) || dayNote(task, day)
}

export function executorsOn(task, day) {
  return (task?.executors_by_date || {})[day] || []
}

/** Lịch hôm nay mà chưa có cập nhật nào. */
export function isStaleToday(task, today = todayKey()) {
  return isOpenTask(task) && scheduledOn(task, today) && !reportedOn(task, today)
}

/** Lịch hôm nay nhưng bảng phân công ngày chưa có người thực hiện. */
export function isUnstaffedToday(task, today = todayKey()) {
  return isOpenTask(task) && scheduledOn(task, today) && executorsOn(task, today).length === 0
}

/** Số ngày đã đánh dấu đã làm trên số ngày có lịch. */
/**
 * Ngày có lịch đã làm = đã bấm «Đã làm ngày này» hoặc có ảnh hiện trường ngày đó (ngày ≤ hôm nay).
 * Trước 2026-11-14 chỉ đếm ngày đã bấm: đội Bảo trì / Sự cố / Sửa chữa thường chỉ gửi ảnh qua Telegram
 * (nút «Đã làm hôm nay» chỉ có khi Đang làm và không phải ngày cuối) nên cột luôn 0, còn Dự án /
 * Hạng mục nhỏ hay bấm nên có số — trông như «loại chạy, loại không». Ghi chú chữ không tính (có thể là
 * «chưa làm được»).
 */
export function progressOf(task, today = todayKey()) {
  const dates = workDates(task)
  const ticked = new Set(task?.done_dates || [])
  const photos = new Set(task?.photo_dates || [])
  let confirmed = 0
  let byPhoto = 0
  let missed = 0
  dates.forEach((day) => {
    if (ticked.has(day)) confirmed += 1
    else if (day <= today && photos.has(day)) byPhoto += 1
    else if (day < today) missed += 1
  })
  const finished = confirmed + byPhoto
  const total = dates.length
  return {
    done: finished,
    total,
    confirmed,
    byPhoto,
    missed,
    percent: total ? Math.round((finished / total) * 100) : 0,
  }
}

/** Chú thích cột Tiến độ: tách ngày đã xác nhận / chỉ có ảnh / đã qua chưa cập nhật. */
export function progressHint(progress) {
  if (!progress?.total) return 'Chưa có ngày làm trên lịch phân công'
  const parts = [`${progress.done}/${progress.total} ngày có lịch đã làm`]
  if (progress.confirmed) parts.push(`${progress.confirmed} ngày đã bấm «Đã làm ngày này»`)
  if (progress.byPhoto) parts.push(`${progress.byPhoto} ngày có ảnh hiện trường`)
  if (progress.missed) parts.push(`${progress.missed} ngày đã qua chưa cập nhật`)
  return parts.join(' · ')
}

export function closedStamp(task) {
  if (task?.status === 'handed_over') return task.handed_over_at || task.updated_at
  return task?.completed_at || ''
}

export function relativeStamp(raw) {
  if (!raw) return ''
  const at = dayjs(raw)
  if (!at.isValid()) return ''
  const today = dayjs().startOf('day')
  if (at.isSame(today, 'day')) return `Hôm nay ${at.format('HH:mm')}`
  if (at.isSame(today.subtract(1, 'day'), 'day')) return `Hôm qua ${at.format('HH:mm')}`
  return at.format('DD/MM/YYYY HH:mm')
}

export function dayLabel(day, today = todayKey()) {
  if (!day) return ''
  if (day === today) return 'Hôm nay'
  const date = dayjs(day)
  if (day === dayjs(today).add(1, 'day').format('YYYY-MM-DD')) return `Ngày mai ${date.format('DD/MM')}`
  if (day === dayjs(today).subtract(1, 'day').format('YYYY-MM-DD')) return `Hôm qua ${date.format('DD/MM')}`
  return `${WEEKDAYS[date.day()]} ${date.format('DD/MM')}`
}

/**
 * Dòng hạn / lịch kế tiếp của một việc.
 * tone: danger (quá hạn) | warning (hạn hôm nay, còn ≤ 2 ngày) | neutral
 */
export function scheduleInfo(task, today = todayKey()) {
  if (isClosedTask(task)) {
    const label = task.status === 'handed_over' ? 'Chuyển giao' : 'Xong'
    return { label: `${label} ${relativeStamp(closedStamp(task))}`.trim(), tone: 'neutral' }
  }
  if (isOverdue(task, today)) {
    const days = overdueDays(task, today)
    return { label: days ? `Quá hạn ${days} ngày` : 'Quá hạn', tone: 'danger' }
  }
  const due = dueDay(task)
  const next = nextCalendarDay(task, today)
  const otOnlyNext = otOnlyOn(task, next)
  const nextText = next && next !== today ? ` · ${otOnlyNext ? 'OT' : 'làm'} ${dayLabel(next, today)}` : ''
  if (due === today) return { label: `Hạn hôm nay${nextText}`, tone: 'warning' }
  if (due) {
    const left = dayjs(due).diff(dayjs(today), 'day')
    if (left <= 2) return { label: `Còn ${left} ngày · hạn ${dayjs(due).format('DD/MM')}${nextText}`, tone: 'warning' }
    return { label: `Hạn ${dayjs(due).format('DD/MM/YYYY')}${nextText}`, tone: 'neutral' }
  }
  if (next) return { label: `${otOnlyNext ? 'Chỉ OT' : 'Làm'} ${dayLabel(next, today)}`, tone: 'neutral' }
  return { label: 'Chưa xếp ngày', tone: 'neutral' }
}

/** Dòng phụ dưới công trình: Dự án = «Công việc: …» (như Lịch công tác), loại khác = hệ thống. */
export function systemLine(task) {
  if (task?.source_type === 'project') {
    const names = (task.project_task_names || []).filter(Boolean)
    return names.length ? `Công việc: ${names.join('; ')}` : ''
  }
  return task?.system_name || ''
}

export function matchesQuery(task, query) {
  const needle = (query || '').trim().toLocaleLowerCase('vi')
  if (!needle) return true
  const haystack = [
    task.title,
    task.site_name,
    task.system_name,
    ...(task.project_task_names || []),
    task.assignee_name,
    task.handed_over_to_name,
    task.summary,
    task.last_note?.body,
    ...Object.values(task.executors_by_date || {}).flat(),
    SOURCE_META[task.source_type]?.label,
  ].filter(Boolean).join(' ').toLocaleLowerCase('vi')
  return haystack.includes(needle)
}

/** Bộ lọc nhanh (thẻ số liệu). */
export const FOCUS_LABELS = {
  overdue: 'Quá hạn',
  today: 'Lịch hôm nay',
  stale: 'Chưa cập nhật hôm nay',
  unstaffed: 'Thiếu người hôm nay',
  progress: 'Đang làm',
  waiting: 'Chờ thực hiện',
  done: 'Hoàn thành',
  handed: 'Đã chuyển giao',
  photos: 'Có ảnh',
  'missing-photos': 'Thiếu ảnh',
}

export function applyFocus(list, focus, today = todayKey()) {
  switch (focus) {
    case 'overdue': return list.filter((task) => isOverdue(task, today))
    case 'today': return list.filter((task) => isOpenTask(task) && onCalendar(task, today))
    case 'stale': return list.filter((task) => isStaleToday(task, today))
    case 'unstaffed': return list.filter((task) => isUnstaffedToday(task, today))
    case 'progress': return list.filter((task) => task.status === 'in_progress')
    case 'waiting': return list.filter((task) => task.status === 'assigned')
    case 'done': return list.filter((task) => task.status === 'done')
    case 'handed': return list.filter((task) => task.status === 'handed_over')
    case 'photos': return list.filter((task) => (task.photo_count || 0) > 0)
    case 'missing-photos': return list.filter((task) => !(task.photo_count > 0))
    default: return list
  }
}

const sitesHint = (list) => `${list.length ? countSites(list) : 0} công trình`

export function openKpis(list, { oversee }, today = todayKey()) {
  const open = list.filter(isOpenTask)
  const overdue = applyFocus(open, 'overdue', today)
  const scheduled = applyFocus(open, 'today', today)
  const stale = applyFocus(open, 'stale', today)
  const unstaffed = applyFocus(open, 'unstaffed', today)
  const progress = applyFocus(open, 'progress', today)
  const waiting = applyFocus(open, 'waiting', today)
  return [
    { key: 'overdue', label: 'Quá hạn', value: overdue.length, tone: 'danger', hint: sitesHint(overdue) },
    { key: 'today', label: 'Lịch hôm nay', value: scheduled.length, tone: 'accent', hint: sitesHint(scheduled) },
    { key: 'stale', label: 'Chưa cập nhật', value: stale.length, tone: 'warning', hint: 'Hôm nay chưa ghi chú / ảnh' },
    oversee ? { key: 'unstaffed', label: 'Thiếu người', value: unstaffed.length, tone: 'danger', hint: 'Hôm nay chưa có người làm' } : null,
    { key: 'progress', label: 'Đang làm', value: progress.length, tone: 'info', hint: sitesHint(progress) },
    { key: 'waiting', label: 'Chờ thực hiện', value: waiting.length, tone: 'neutral', hint: 'Chưa bắt đầu' },
  ].filter(Boolean)
}

export function closedKpis(list) {
  const done = list.filter((task) => task.status === 'done')
  const handed = list.filter((task) => task.status === 'handed_over')
  const photos = list.filter((task) => (task.photo_count || 0) > 0)
  return [
    { key: 'done', label: 'Hoàn thành', value: done.length, tone: 'success', hint: sitesHint(done) },
    { key: 'handed', label: 'Đã chuyển giao', value: handed.length, tone: 'accent', hint: sitesHint(handed) },
    { key: 'photos', label: 'Có ảnh', value: photos.length, tone: 'info', hint: 'Ảnh hiện trường' },
    { key: 'missing-photos', label: 'Thiếu ảnh', value: list.length - photos.length, tone: 'warning', hint: 'Cần bổ sung' },
  ]
}

/** Thứ tự ưu tiên: quá hạn → hôm nay chưa cập nhật → hôm nay → ngày làm kế tiếp → hạn. */
export function urgencyRank(task, today = todayKey()) {
  if (isOverdue(task, today)) return 0
  if (isStaleToday(task, today)) return 1
  if (scheduledOn(task, today)) return task.status === 'in_progress' ? 2 : 3
  if (otOnlyOn(task, today)) return 3
  return 4
}

export function compareUrgency(a, b, today = todayKey()) {
  const rank = urgencyRank(a, today) - urgencyRank(b, today)
  if (rank) return rank
  const nextA = nextCalendarDay(a, today) || '9999'
  const nextB = nextCalendarDay(b, today) || '9999'
  if (nextA !== nextB) return nextA < nextB ? -1 : 1
  const dueA = dueDay(a) || '9999'
  const dueB = dueDay(b) || '9999'
  if (dueA !== dueB) return dueA < dueB ? -1 : 1
  return siteName(a).localeCompare(siteName(b), 'vi')
}

/**
 * Chế độ Hôm nay: nhóm việc đang mở theo mức cần chú ý.
 * Việc có lịch hôm nay luôn ở nhóm Hôm nay (kể cả khi đã quá hạn phiếu).
 */
export function buildAgenda(list, today = todayKey()) {
  const horizon = dayjs(today).add(7, 'day').format('YYYY-MM-DD')
  const groups = {
    overdue: { key: 'overdue', title: 'Quá hạn', tone: 'danger', hint: 'Hạn phiếu đã qua, chưa có lịch hôm nay', items: [] },
    today: { key: 'today', title: 'Hôm nay', tone: 'accent', hint: dayjs(today).format('DD/MM/YYYY'), items: [] },
    soon: { key: 'soon', title: 'Sắp tới', tone: 'info', hint: '7 ngày tới', items: [] },
    later: { key: 'later', title: 'Chưa có lịch gần', tone: 'neutral', hint: 'Sau 7 ngày hoặc chưa xếp ngày', items: [] },
  }
  list.filter(isOpenTask).forEach((task) => {
    if (onCalendar(task, today)) groups.today.items.push(task)
    else if (isOverdue(task, today)) groups.overdue.items.push(task)
    else {
      const next = nextCalendarDay(task, today)
      if (next && next <= horizon) groups.soon.items.push(task)
      else groups.later.items.push(task)
    }
  })
  Object.values(groups).forEach((group) => group.items.sort((a, b) => compareUrgency(a, b, today)))
  return [groups.overdue, groups.today, groups.soon, groups.later]
}

/**
 * Mobile — nhóm mở mặc định của chế độ Hôm nay: Hôm nay nếu có việc, không thì nhóm đầu tiên có việc
 * (Quá hạn → Sắp tới → Chưa có lịch gần).
 */
export function defaultAgendaGroup(groups) {
  const today = groups.find((group) => group.key === 'today')
  if (today?.items.length) return 'today'
  return groups.find((group) => group.items.length)?.key || 'today'
}

/** Nhóm Hôm nay tách 2 phần: còn phải làm hôm nay · đã bấm «Đã làm ngày này» (đưa xuống cuối, thu gọn). */
export function splitDoneToday(items, today = todayKey()) {
  const todo = []
  const done = []
  items.forEach((task) => (dayDone(task, today) ? done : todo).push(task))
  return { todo, done }
}

/**
 * Mobile — dải ngày của chế độ Theo tuần: mỗi ô (ngày / Quá hạn / Chưa phân công / Chưa xếp ngày) kèm danh sách
 * việc gom theo công trình, số việc và số đã làm trong ngày.
 *   → [{ ...day, date, jobs, sites: [{ name, systems, jobs }], count, done }]
 */
export function weekStrip(tasks, range) {
  const { days, sites } = buildTimeline(tasks, range)
  return days.map((day) => {
    const date = slotDate(day.key)
    const groups = sites
      .map((site) => ({ name: site.name, systems: site.systems, jobs: jobsOnDay(site, day.key) }))
      .filter((site) => site.jobs.length)
    const jobs = groups.flatMap((site) => site.jobs)
    return {
      ...day,
      date,
      sites: groups,
      jobs,
      count: jobs.length,
      done: date ? jobs.filter((task) => dayDone(task, date)).length : 0,
    }
  })
}

/** Ô chọn mặc định của dải tuần: hôm nay → ô đầu có việc → ô đầu. */
export function defaultWeekDay(strip) {
  const today = strip.find((day) => day.key === 'today')
  if (today) return 'today'
  return (strip.find((day) => day.count > 0) || strip[0])?.key || ''
}

/** Người phụ trách có lịch hôm nay — cho quản lý xem tải việc. */
export function peopleToday(list, today = todayKey()) {
  const map = new Map()
  list.filter(isOpenTask).forEach((task) => {
    if (!task.assignee_id) return
    const row = map.get(task.assignee_id) || {
      id: task.assignee_id,
      name: task.assignee_name || 'Chưa rõ',
      jobs: 0,
      stale: 0,
      overdue: 0,
      sites: new Set(),
    }
    if (scheduledOn(task, today)) {
      row.jobs += 1
      row.sites.add(siteName(task))
      if (!reportedOn(task, today)) row.stale += 1
    }
    if (isOverdue(task, today)) row.overdue += 1
    map.set(task.assignee_id, row)
  })
  return [...map.values()]
    .filter((row) => row.jobs > 0 || row.overdue > 0)
    .map((row) => ({ ...row, siteCount: row.sites.size }))
    .sort((a, b) => (
      b.overdue - a.overdue
      || b.stale - a.stale
      || b.jobs - a.jobs
      || a.name.localeCompare(b.name, 'vi')
    ))
}

export function startOfWeek(anchor) {
  const date = dayjs(anchor).startOf('day')
  return date.subtract((date.day() + 6) % 7, 'day')
}

export function weekRange(anchor) {
  const from = startOfWeek(anchor)
  const to = from.add(6, 'day')
  return {
    from: from.format('YYYY-MM-DD'),
    to: to.format('YYYY-MM-DD'),
    current: from.isSame(startOfWeek(dayjs()), 'day'),
    label: `${from.format('DD/MM')} – ${to.format('DD/MM/YYYY')}`,
  }
}

function periodOverlaps(task, from, to) {
  const start = localDay(task.start_at)
  const due = dueDay(task)
  if (!due || due < from) return false
  if (start && start > to) return false
  return true
}

function siteSystemLine(jobs) {
  const names = []
  const seen = new Set()
  const add = (label) => {
    String(label || '').split(/[,;+]/).forEach((part) => {
      const text = part.trim()
      const key = text.toLocaleLowerCase('vi')
      if (!text || seen.has(key)) return
      seen.add(key)
      names.push(text)
    })
  }
  let maintenance = false
  // Dự án: tên Công việc (cùng thẻ việc / Lịch công tác), không ghi hệ thống của dự án
  const projectTasks = []
  jobs.forEach(({ task }) => {
    if (task.source_type === 'maintenance') maintenance = true
    else if (task.source_type === 'project') {
      (task.project_task_names || []).forEach((name) => {
        if (name && !projectTasks.includes(name)) projectTasks.push(name)
      })
    } else add(task.system_name)
  })
  if (maintenance) add('Bảo trì')
  return [names.join(', '), projectTasks.length ? `Công việc: ${projectTasks.join('; ')}` : '']
    .filter(Boolean).join(' · ')
}

/**
 * Lưới tuần: hàng = công trình, cột = ngày (+ Quá hạn / Chưa phân công / Chưa xếp ngày).
 * Ô ngày dùng key 'today' cho hôm nay, còn lại là YYYY-MM-DD.
 */
export function buildTimeline(tasks, range) {
  const today = todayKey()
  const { from, to } = range
  const current = today >= from && today <= to
  const siteMap = new Map()

  tasks.forEach((task) => {
    const dates = calendarDates(task)
    const open = isOpenTask(task)
    const slots = new Set()
    let inWeek = false
    dates.forEach((day) => {
      if (day < from || day > to) return
      inWeek = true
      slots.add(day === today ? 'today' : day)
    })
    const pastDue = isOverdue(task, today)
    if (!inWeek && current && pastDue) slots.add('overdue')
    else if (!inWeek && open && !pastDue && periodOverlaps(task, from, to)) slots.add('unstaffed')
    else if (!inWeek && current && !dates.length) slots.add('unscheduled')
    if (!slots.size) return
    const name = siteName(task)
    const lane = siteMap.get(name) || { name, jobs: [] }
    lane.jobs.push({ task, slots })
    siteMap.set(name, lane)
  })

  const hasSlot = (key) => [...siteMap.values()].some((lane) => lane.jobs.some((job) => job.slots.has(key)))
  const days = []
  if (current && hasSlot('overdue')) days.push({ key: 'overdue', mark: 'Quá hạn', bubble: '!' })
  for (let offset = 0; offset < 7; offset += 1) {
    const date = dayjs(from).add(offset, 'day')
    const key = date.format('YYYY-MM-DD')
    const isToday = key === today
    days.push({
      key: isToday ? 'today' : key,
      date: key,
      mark: isToday ? 'Hôm nay' : WEEKDAYS[date.day()],
      bubble: date.format('DD'),
      sub: `/${date.format('MM')}`,
    })
  }
  if (hasSlot('unstaffed')) days.push({ key: 'unstaffed', mark: 'Chưa phân công', bubble: '–' })
  if (current && hasSlot('unscheduled')) days.push({ key: 'unscheduled', mark: 'Chưa xếp ngày', bubble: '–' })

  const order = (job) => days.findIndex((day) => job.slots.has(day.key))
  const sites = [...siteMap.values()].map((lane) => ({
    ...lane,
    systems: siteSystemLine(lane.jobs),
  })).sort((a, b) => {
    const ai = Math.min(...a.jobs.map(order))
    const bi = Math.min(...b.jobs.map(order))
    if (ai !== bi) return ai - bi
    return a.name.localeCompare(b.name, 'vi')
  })
  return { days, sites }
}

export function jobsOnDay(site, dayKey) {
  return site.jobs
    .filter((job) => job.slots.has(dayKey))
    .map((job) => job.task)
    .sort((a, b) => {
      const rank = (task) => (task.status === 'in_progress' ? 0 : 1)
      return rank(a) - rank(b) || shortTitle(a).localeCompare(shortTitle(b), 'vi')
    })
}

/** Ngày thật của một ô lịch (YYYY-MM-DD) hoặc '' với cột đặc biệt. */
export function slotDate(dayKey) {
  if (dayKey === 'today') return todayKey()
  return isIsoDay(dayKey) ? dayKey : ''
}

/** Đã kết thúc: cột theo loại, trong cột nhóm theo công trình, mới nhất trước. */
export function groupClosedColumns(list) {
  const sorted = [...list].sort((a, b) => {
    const stamp = (task) => {
      const raw = closedStamp(task)
      return raw ? dayjs(raw).valueOf() : 0
    }
    return stamp(b) - stamp(a)
  })
  const buckets = new Map(DONE_COLUMN_ORDER.map((key) => [key, []]))
  sorted.forEach((task) => {
    const key = task.source_type || 'other'
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(task)
  })
  return [...buckets.entries()]
    .filter(([, items]) => items.length)
    .map(([key, items]) => ({ key, ...sourceMeta(key), items }))
}

/** Việc của một phiếu cần mở theo link (?task= hoặc ?source_id=&day= từ Telegram). */
export function pickLinkedTask(tasks, { taskId, sourceType, sourceId }) {
  if (taskId) return tasks.find((task) => String(task.id) === String(taskId)) || null
  if (!sourceId) return null
  const matches = tasks.filter((task) => (
    String(task.source_id) === String(sourceId) && (!sourceType || task.source_type === sourceType)
  ))
  return matches.find(isOpenTask) || matches[0] || null
}

/* ── Nhật ký theo ngày của một việc (Drawer chi tiết) ──────────────────────────
 * Việc ngắn (≤ DAY_CALENDAR_MIN ngày hiện trên dải) giữ dải ngày + danh sách nhật ký;
 * việc dài (dự án, hạng mục kéo dài…) chuyển sang lịch tháng + tóm tắt từng tháng.
 * Luật «đã làm» khớp progressOf: đã bấm «Đã làm ngày này» HOẶC có ảnh ngày đó; ghi chú chữ không tính. */
export const DAY_CALENDAR_MIN = 14

export const needsDayCalendar = (days) => (days?.length || 0) > DAY_CALENDAR_MIN

/** Tình trạng một ngày: done · missed (có lịch, đã qua, chưa cập nhật) · today · upcoming · extra (ngoài lịch có hoạt động) · none */
export function dayTone(day, { scheduled, doneDays, photoCounts, noteDays, today = todayKey() }) {
  const done = Boolean(doneDays?.[day] || photoCounts?.[day])
  const onPlan = scheduled?.has(day)
  if (done) return onPlan || !scheduled?.size ? 'done' : 'extra'
  if (onPlan) {
    if (day < today) return 'missed'
    if (day === today) return 'today'
    return 'upcoming'
  }
  return noteDays?.[day] ? 'extra' : 'none'
}

const monthOf = (day) => day.slice(0, 7)

/** Các tháng từ ngày đầu tới ngày cuối (kể cả tháng trống ở giữa), kèm số liệu. */
export function buildDayMonths(days, ctx) {
  if (!days?.length) return []
  const sorted = [...days].sort()
  const first = dayjs(`${monthOf(sorted[0])}-01`)
  const last = dayjs(`${monthOf(sorted[sorted.length - 1])}-01`)
  const months = []
  const index = {}
  for (let cursor = first; !cursor.isAfter(last); cursor = cursor.add(1, 'month')) {
    const key = cursor.format('YYYY-MM')
    index[key] = months.length
    months.push({ key, label: cursor.format('MM/YYYY'), planned: 0, due: 0, done: 0, missed: 0, upcoming: 0, photos: 0, notes: 0 })
  }
  sorted.forEach((day) => {
    const row = months[index[monthOf(day)]]
    if (!row) return
    const tone = dayTone(day, ctx)
    if (ctx.scheduled?.has(day)) {
      row.planned += 1
      if (day <= (ctx.today || todayKey())) row.due += 1
    }
    if (tone === 'done') row.done += 1
    if (tone === 'missed') row.missed += 1
    if (tone === 'upcoming' || tone === 'today') row.upcoming += 1
    row.photos += ctx.photoCounts?.[day] || 0
    if (ctx.noteDays?.[day]) row.notes += 1
  })
  return months
}

/** Lưới tháng bắt đầu Thứ Hai: mảng tuần, mỗi tuần 7 ô (null = ngoài tháng). */
export function monthGrid(monthKey) {
  const first = dayjs(`${monthKey}-01`)
  const lead = (first.day() + 6) % 7
  const cells = Array.from({ length: lead }, () => null)
  for (let d = 1; d <= first.daysInMonth(); d += 1) cells.push(first.date(d).format('YYYY-MM-DD'))
  while (cells.length % 7) cells.push(null)
  const weeks = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}
