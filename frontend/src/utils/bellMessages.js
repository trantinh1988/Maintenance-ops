/** Bell event type → display meta for chuông thông báo. */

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
}

export function getBellEventMeta(eventType) {
  return BELL_EVENT_META[eventType] || {
    group: 'other',
    title: 'Thông báo mới',
    color: '#666',
    path: () => '/',
  }
}

export function groupBellEvents(events) {
  const groups = {
    incident: [],
    repair: [],
    project: [],
    construction: [],
  }
  for (const ev of events) {
    const meta = getBellEventMeta(ev.event_type)
    if (groups[meta.group]) groups[meta.group].push(ev)
  }
  return groups
}
