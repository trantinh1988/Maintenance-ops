function sourcePhrase(event) {
  const meta = event?.metadata || {}
  const kind = meta.source_label || ''
  const label = event?.entity_label || ''
  if (kind && label) return `${kind} "${label}"`
  return label || kind || 'công việc'
}

function dayPhrase(event) {
  const label = event?.metadata?.work_date_label || ''
  return label ? ` ngày ${label}` : ''
}

const FORMATTERS = {
  work_photo_uploaded: (event) =>
    `${event.actor_name || 'Người phụ trách'} đã tải ảnh hiện trường cho ${sourcePhrase(event)}${dayPhrase(event)}`,
  work_completed: (event) =>
    `${event.actor_name || 'Người phụ trách'} đã xác nhận hoàn thành ${sourcePhrase(event)}`,
  work_day_done: (event) =>
    `${event.actor_name || 'Người phụ trách'} đã xác nhận đã làm ${sourcePhrase(event)}${dayPhrase(event)}`,
}

export function formatWorkLeadMessage(event) {
  const format = FORMATTERS[event?.event_type]
  if (!format) return null
  try {
    return format(event)
  } catch {
    return null
  }
}
