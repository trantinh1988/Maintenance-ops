import { formatWorkLeadMessage } from './workLeadMessages'

/** Bell event type → display meta for chuông thông báo. */

const ALL_TASK_STATUSES = 'assigned,in_progress,done,handed_over'

function taskLeadPath(ev) {
  const meta = ev?.metadata || {}
  const params = new URLSearchParams()
  if (meta.source_type) params.set('source_type', String(meta.source_type))
  if (ev?.entity_id != null && ev.entity_id !== '') params.set('source_id', String(ev.entity_id))
  if (meta.task_id != null && meta.task_id !== '') params.set('task', String(meta.task_id))
  if (meta.work_date) params.set('day', String(meta.work_date))
  params.set('status', ALL_TASK_STATUSES)
  return `/tasks?${params.toString()}`
}

function buildDeepLink(path, { id, search } = {}) {
  const params = new URLSearchParams()
  if (id != null && id !== '') params.set('id', String(id))
  if (search) params.set('search', String(search))
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

export const BELL_EVENT_META = {
  incident_created: {
    group: 'incident',
    title: 'Sự cố mới',
    color: '#ff4d4f',
    // Deep-link nhẹ: 1 GET chi tiết + search lọc list (không tải full dataset)
    path: (ev) =>
      buildDeepLink('/incidents', {
        id: ev.entity_id,
        search: ev.entity_label,
      }),
  },
  repair_created: {
    group: 'repair',
    title: 'Sửa chữa mới',
    color: '#1890ff',
    path: (ev) =>
      buildDeepLink('/repairs', {
        id: ev.entity_id,
        search: ev.entity_label,
      }),
  },
  project_created: {
    group: 'project',
    title: 'Dự án mới',
    color: '#1677ff',
    path: (ev) => (ev.entity_id ? `/projects/${ev.entity_id}` : '/projects'),
  },
  construction_work_created: {
    group: 'construction',
    title: 'Hạng mục nhỏ mới',
    color: '#722ed1',
    path: (ev) =>
      buildDeepLink('/assignments/construction', {
        id: ev.entity_id,
        search: ev.entity_label,
      }),
  },
  incident_assigned: {
    group: 'incident',
    title: 'Được giao sự cố',
    color: '#ff4d4f',
    path: (ev) =>
      buildDeepLink('/incidents', {
        id: ev.entity_id,
        search: ev.entity_label,
      }),
  },
  repair_assigned: {
    group: 'repair',
    title: 'Được giao sửa chữa',
    color: '#1890ff',
    path: (ev) =>
      buildDeepLink('/repairs', {
        id: ev.entity_id,
        search: ev.entity_label,
      }),
  },
  project_assigned: {
    group: 'project',
    title: 'Được giao dự án',
    color: '#1677ff',
    path: (ev) => (ev.entity_id ? `/projects/${ev.entity_id}` : '/projects'),
  },
  construction_work_assigned: {
    group: 'construction',
    title: 'Được giao hạng mục nhỏ',
    color: '#722ed1',
    path: (ev) =>
      buildDeepLink('/assignments/construction', {
        id: ev.entity_id,
        search: ev.entity_label,
      }),
  },
  maintenance_created: {
    group: 'maintenance',
    title: 'Bảo trì mới',
    color: '#52c41a',
    path: (ev) =>
      buildDeepLink('/assignments/add', {
        id: ev.entity_id,
        search: ev.entity_label,
      }),
  },
  maintenance_assigned: {
    group: 'maintenance',
    title: 'Được giao bảo trì',
    color: '#52c41a',
    path: (ev) =>
      buildDeepLink('/assignments/add', {
        id: ev.entity_id,
        search: ev.entity_label,
      }),
  },
  work_photo_uploaded: {
    group: 'work',
    title: 'Đã tải ảnh',
    color: '#13c2c2',
    path: taskLeadPath,
    message: formatWorkLeadMessage,
  },
  work_completed: {
    group: 'work',
    title: 'Đã xác nhận hoàn thành',
    color: '#52c41a',
    path: taskLeadPath,
    message: formatWorkLeadMessage,
  },
  work_day_done: {
    group: 'work',
    title: 'Đã làm ngày này',
    color: '#1677ff',
    path: taskLeadPath,
    message: formatWorkLeadMessage,
  },
}

export function getBellEventMeta(eventType) {
  return BELL_EVENT_META[eventType] || {
    group: 'other',
    title: 'Thông báo mới',
    color: '#666',
    path: () => '/',
  }
}

export function formatBellMessage(event) {
  const meta = getBellEventMeta(event?.event_type)
  if (typeof meta.message !== 'function') return ''
  try {
    return meta.message(event) || ''
  } catch {
    return ''
  }
}

export function groupBellEvents(events) {
  const groups = {
    incident: [],
    repair: [],
    project: [],
    construction: [],
    maintenance: [],
    work: [],
  }
  for (const ev of events) {
    const meta = getBellEventMeta(ev.event_type)
    if (groups[meta.group]) groups[meta.group].push(ev)
  }
  return groups
}
