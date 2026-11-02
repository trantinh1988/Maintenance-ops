/**
 * Diễn giải tình trạng bảo trì của công trình (số liệu do backend tính —
 * services/maintenance_overview.build_buildings_health). Luật trạng thái: xem đầu file service.
 */
import { STATE_META, formatDate, formatDays, toneColor } from '../../maintenanceOverview/overviewModel'

export { STATE_META, formatDate, formatDays, toneColor }

export const CONTRACT_META = {
  expired: { label: 'Hết hạn HĐ', tone: 'danger' },
  expiring: { label: 'Sắp hết hạn', tone: 'warning' },
  active: { label: 'Còn hiệu lực', tone: 'success' },
  none: { label: 'Chưa có HĐ', tone: 'neutral' },
  stopped: { label: 'Ngừng', tone: 'neutral' },
}

/** Bộ lọc nhanh (thẻ thống kê) — khớp building_matches_health ở backend */
export const HEALTH_FILTERS = {
  overdue: { label: 'Quá hạn', match: (h) => h?.state === 'overdue' },
  due: { label: 'Tới hạn', match: (h) => h?.state === 'due' },
  in_progress: { label: 'Đang bảo trì', match: (h) => Boolean(h?.in_progress) },
  expiring: { label: 'HĐ hết / sắp hết hạn', match: (h) => ['expiring', 'expired'].includes(h?.contract_state) },
  no_contract: { label: 'Chưa có HĐ bảo trì', match: (h) => h?.contract_state === 'none' },
  uncovered: { label: 'Hệ thống chưa có HĐ', match: (h) => Boolean(h?.uncovered_systems?.length) && h.contracts > 0 },
  incidents: { label: 'Có sự cố đang mở', match: (h) => (h?.open_incidents || 0) > 0 },
}

/** Dòng ngắn mô tả việc bảo trì cần chú ý nhất của công trình */
export function maintenanceLine(h) {
  if (!h || h.state === 'none') return null
  const dot = h.dot ? `Đợt ${h.dot} · ` : ''
  switch (h.state) {
    case 'overdue':
      return {
        text: `${dot}${formatDays(h.days)}${h.scheduled ? ` · lịch ${formatDate(h.task_start)}` : ' · chưa điều phối'}`,
        tone: 'danger',
      }
    case 'due':
      return { text: `${dot}đến hạn ${formatDate(h.due_date)}`, tone: 'warning' }
    case 'in_progress':
      return { text: `${dot}đang làm`, tone: 'info' }
    default:
      return h.next_start
        ? { text: `Đợt kế ${formatDate(h.next_start)}`, tone: 'neutral' }
        : h.last_done_date
          ? { text: `Làm gần nhất ${formatDate(h.last_done_date)}`, tone: 'neutral' }
          : null
  }
}

export function contractLine(h) {
  if (!h) return null
  if (h.contract_state === 'none' || h.contract_state === 'stopped') return null
  if (!h.contract_end) return { text: 'Không ghi ngày hết hạn', tone: 'neutral' }
  if (h.contract_state === 'expiring') return { text: `${formatDate(h.contract_end)} · ${formatDays(h.contract_days_left)}`, tone: 'warning' }
  return { text: formatDate(h.contract_end), tone: h.contract_state === 'expired' ? 'danger' : 'neutral' }
}
