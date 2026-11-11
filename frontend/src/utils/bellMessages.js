import dayjs from 'dayjs'

/**
 * Chuông thông báo — logic thuần: sự kiện từ /bell-feed/ → nội dung hiển thị.
 * Sự kiện: tạo / giao / hoàn thành phiếu (signals_bell.py) và cập nhật của người phụ trách (staff_task_notify.py).
 * Mirror BE services/web_push.py#describe_event — đổi chữ thì sửa cả hai.
 */

const ALL_TASK_STATUSES = 'assigned,in_progress,done,handed_over'

/** Loại việc: tên + nhóm icon (màu theo nguồn việc ở BellNotifications). */
export const BELL_KINDS = {
  incident: { label: 'sự cố' },
  repair: { label: 'sửa chữa' },
  maintenance: { label: 'bảo trì' },
  construction: { label: 'hạng mục nhỏ' },
  project: { label: 'dự án' },
  work: { label: 'công việc' },
}

function withQuery(path, params) {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value != null && value !== '') qs.set(key, String(value))
  })
  const text = qs.toString()
  return text ? `${path}?${text}` : path
}

function taskLeadPath(ev) {
  const meta = ev?.metadata || {}
  return withQuery('/tasks', {
    source_type: meta.source_type,
    source_id: ev?.entity_id,
    task: meta.task_id,
    day: meta.work_date,
    status: ALL_TASK_STATUSES,
  })
}

const SOURCE_PATHS = {
  incident: (ev) => withQuery('/incidents', { id: ev.entity_id, search: ev.entity_label }),
  repair: (ev) => withQuery('/repairs', { id: ev.entity_id, search: ev.entity_label }),
  maintenance: (ev) => withQuery('/assignments/add', { id: ev.entity_id, search: ev.entity_label }),
  construction: (ev) => withQuery('/assignments/construction', { id: ev.entity_id, search: ev.entity_label }),
  project: (ev) => (ev.entity_id ? `/projects/${ev.entity_id}` : '/projects'),
}

/** event_type → loại việc + kiểu (tạo / giao / cập nhật của người phụ trách). */
const EVENT_TYPES = {
  incident_created: { kind: 'incident', action: 'created' },
  repair_created: { kind: 'repair', action: 'created' },
  project_created: { kind: 'project', action: 'created' },
  construction_work_created: { kind: 'construction', action: 'created' },
  maintenance_created: { kind: 'maintenance', action: 'created' },
  incident_assigned: { kind: 'incident', action: 'assigned' },
  repair_assigned: { kind: 'repair', action: 'assigned' },
  project_assigned: { kind: 'project', action: 'assigned' },
  construction_work_assigned: { kind: 'construction', action: 'assigned' },
  maintenance_assigned: { kind: 'maintenance', action: 'assigned' },
  incident_completed: { kind: 'incident', action: 'completed' },
  repair_completed: { kind: 'repair', action: 'completed' },
  project_completed: { kind: 'project', action: 'completed' },
  construction_work_completed: { kind: 'construction', action: 'completed' },
  maintenance_completed: { kind: 'maintenance', action: 'completed' },
  work_photo_uploaded: { kind: 'work', action: 'photo' },
  work_day_done: { kind: 'work', action: 'day_done' },
  work_completed: { kind: 'work', action: 'completed' },
}

const WORK_TITLES = {
  photo: 'Đã tải ảnh hiện trường',
  day_done: 'Đã làm ngày này',
  completed: 'Đã xác nhận hoàn thành',
}

function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

function sourceKind(ev) {
  const source = ev?.metadata?.source_type
  return SOURCE_PATHS[source] ? source : null
}

/** Sự kiện giao việc (gồm tạo việc bảo trì — luôn có người phụ trách) cho chính mình. */
function isAssignedToMe(type, ev) {
  return Boolean(ev?.mine) && (type.action === 'assigned' || ev?.event_type === 'maintenance_created')
}

function titleFor(type, ev) {
  const kindLabel = BELL_KINDS[type.kind]?.label || 'việc'
  const source = type.kind !== 'work'
  if (source && isAssignedToMe(type, ev)) return `Bạn được giao ${kindLabel}`
  if (source && type.action === 'completed') return `${capitalize(kindLabel)} đã hoàn thành`
  if (type.action === 'created') return `${capitalize(kindLabel)} mới`
  if (type.action === 'assigned') {
    const leader = ev.metadata?.leader_name
    return leader ? `Giao ${kindLabel} cho ${leader}` : `Đã giao ${kindLabel}`
  }
  return WORK_TITLES[type.action] || 'Cập nhật công việc'
}

function bodyFor(type, ev) {
  const meta = ev.metadata || {}
  const label = ev.entity_label || ''
  if (type.kind !== 'work') {
    const building = meta.building_name || ''
    if (building && label && !label.toLowerCase().includes(building.toLowerCase())) {
      return `${label} · ${building}`
    }
    return label
  }
  const source = meta.source_label || ''
  const repeatsSource = source && label.toLowerCase().includes(source.toLowerCase())
  const parts = [repeatsSource ? '' : source, label].filter(Boolean)
  const day = meta.work_date_label && type.action !== 'completed' ? ` — ngày ${meta.work_date_label}` : ''
  return `${parts.join(': ') || 'Công việc'}${day}`
}

/**
 * Nội dung hiển thị của một sự kiện chuông.
 * `iconKind` = loại nguồn việc (sự kiện của người phụ trách lấy theo nguồn của việc).
 */
export function describeBellEvent(ev) {
  const type = EVENT_TYPES[ev?.event_type]
  if (!type) {
    return {
      kind: 'work',
      iconKind: 'work',
      title: 'Thông báo mới',
      body: ev?.entity_label || '',
      actor: ev?.actor_name || '',
      path: '/',
      highlight: false,
    }
  }
  const iconKind = type.kind === 'work' ? sourceKind(ev) || 'work' : type.kind
  return {
    kind: type.kind,
    iconKind,
    title: titleFor(type, ev),
    body: bodyFor(type, ev),
    actor: ev.actor_name || '',
    path: type.kind === 'work' ? taskLeadPath(ev) : SOURCE_PATHS[type.kind](ev),
    // Việc vừa giao cho chính mình: in nhấn để không lẫn với tin chung.
    highlight: type.kind !== 'work' && isAssignedToMe(type, ev),
  }
}

/** "vừa xong" · "5 phút trước" · "2 giờ trước" · "Hôm qua 14:20" · "03/11 08:15". */
export function formatBellTime(value, now = dayjs()) {
  if (!value) return ''
  const at = dayjs(value)
  if (!at.isValid()) return ''
  const minutes = now.diff(at, 'minute')
  if (minutes < 1) return 'vừa xong'
  if (minutes < 60) return `${minutes} phút trước`
  if (at.isSame(now, 'day')) return `${now.diff(at, 'hour')} giờ trước`
  if (at.isSame(now.subtract(1, 'day'), 'day')) return `Hôm qua ${at.format('HH:mm')}`
  return at.format('DD/MM HH:mm')
}

function dayLabel(at, now) {
  if (at.isSame(now, 'day')) return 'Hôm nay'
  if (at.isSame(now.subtract(1, 'day'), 'day')) return 'Hôm qua'
  return at.format('dddd, DD/MM')
}

/** Mới nhất trước, gom theo ngày: [{ key, label, events }]. */
export function groupBellEventsByDay(events, now = dayjs()) {
  const sorted = [...events].sort(
    (a, b) => dayjs(b.created_at).valueOf() - dayjs(a.created_at).valueOf() || Number(b.id) - Number(a.id),
  )
  const groups = []
  for (const ev of sorted) {
    const at = dayjs(ev.created_at)
    const key = at.isValid() ? at.format('YYYY-MM-DD') : 'unknown'
    let group = groups[groups.length - 1]
    if (!group || group.key !== key) {
      group = { key, label: at.isValid() ? capitalize(dayLabel(at, now)) : 'Khác', events: [] }
      groups.push(group)
    }
    group.events.push(ev)
  }
  return groups
}
