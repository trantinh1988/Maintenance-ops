import { formatWorkLeadMessage } from './workLeadMessages'

const EVENT_MESSAGES = {
  project_created: (e) =>
    `${e.actor_name} đã tạo dự án "${e.entity_label}"`,
  project_status_changed: (e) => {
    const meta = e.metadata || {}
    return `[${e.entity_label}] ${meta.old_status_label || meta.old_status} → ${meta.new_status_label || meta.new_status} (${e.actor_name})`
  },
  project_phase_status_changed: (e) => {
    const meta = e.metadata || {}
    return `Giai đoạn "${e.entity_label}": ${meta.old_status_label || meta.old_status} → ${meta.new_status_label || meta.new_status} (${e.actor_name})`
  },
  project_item_status_changed: (e) => {
    const meta = e.metadata || {}
    return `Hạng mục "${e.entity_label}": ${meta.old_status_label || meta.old_status} → ${meta.new_status_label || meta.new_status} (${e.actor_name})`
  },
  project_task_status_changed: (e) => {
    const meta = e.metadata || {}
    return `Task "${e.entity_label}": ${meta.old_status_label || meta.old_status} → ${meta.new_status_label || meta.new_status} (${e.actor_name})`
  },
  maintenance_created: (e) =>
    `${e.actor_name} đã tạo công việc bảo trì tại ${e.entity_label}`,
  maintenance_status_changed: (e) => {
    const meta = e.metadata || {}
    return `Công việc bảo trì (${e.entity_label}): ${meta.old_status_label || meta.old_status} → ${meta.new_status_label || meta.new_status} (${e.actor_name})`
  },
  incident_created: (e) =>
    `${e.actor_name} đã tạo công việc sự cố tại ${e.entity_label}`,
  incident_status_changed: (e) => {
    const meta = e.metadata || {}
    return `Công việc sự cố (${e.entity_label}): ${meta.old_status_label || meta.old_status} → ${meta.new_status_label || meta.new_status} (${e.actor_name})`
  },
  construction_created: (e) =>
    `${e.actor_name} đã tạo công việc thi công "${e.entity_label}"`,
  construction_status_changed: (e) => {
    const meta = e.metadata || {}
    return `Công việc thi công "${e.entity_label}": ${meta.old_status_label || meta.old_status} → ${meta.new_status_label || meta.new_status} (${e.actor_name})`
  },
  user_login: (e) =>
    `${e.actor_name || e.entity_label} vừa đăng nhập hệ thống`,
}

export function formatAdminActivityMessage(event) {
  if (!event?.event_type) return null
  const leadMessage = formatWorkLeadMessage(event)
  if (leadMessage) return leadMessage
  const fn = EVENT_MESSAGES[event.event_type]
  if (!fn) return null
  try {
    return fn(event)
  } catch {
    return null
  }
}

export default formatAdminActivityMessage
