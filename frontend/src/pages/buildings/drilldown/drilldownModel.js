/**
 * Dashboard công trình + Chi tiết hệ thống: nhãn, tông màu, đường dẫn về trang gốc.
 * Số liệu: GET /maintenance-overview/buildings/:id/ (services/maintenance_overview.build_building_detail).
 */
import { STATE_META, formatDate, formatDays, toneColor } from '../../maintenanceOverview/overviewModel'

export { STATE_META, formatDate, formatDays, toneColor }

/** Trạng thái từng đợt trên dải tiến độ */
export const ROUND_META = {
  done: { label: 'Đã xong', tone: 'success' },
  in_progress: { label: 'Đang làm', tone: 'info' },
  scheduled: { label: 'Đã lên lịch', tone: 'info' },
  scheduled_late: { label: 'Lên lịch trễ', tone: 'warning' },
  overdue: { label: 'Quá hạn', tone: 'danger' },
  due: { label: 'Tới hạn', tone: 'warning' },
  planned: { label: 'Chưa tới', tone: 'neutral' },
  waived: { label: 'Đã duyệt bỏ / gộp', tone: 'neutral' },
}

export const CONTRACT_STATE_META = {
  active: { label: 'Còn hiệu lực', tone: 'success' },
  expiring: { label: 'Sắp hết hạn', tone: 'warning' },
  expired: { label: 'Hết hạn', tone: 'danger' },
  renewed: { label: 'Đã gia hạn', tone: 'neutral' },
  stopped: { label: 'Ngừng', tone: 'neutral' },
}

export const INCIDENT_STATUS = {
  open: { label: 'Mới', tone: 'danger' },
  pending: { label: 'Chờ thực hiện', tone: 'warning' },
  transferred: { label: 'Chờ thực hiện', tone: 'warning' },
  in_progress: { label: 'Đang xử lý', tone: 'info' },
  resolved: { label: 'Đã xử lý', tone: 'success' },
  closed: { label: 'Đã đóng', tone: 'neutral' },
}

export const TASK_STATUS = {
  completed: { label: 'Hoàn thành', tone: 'success' },
  done: { label: 'Hoàn thành', tone: 'success' },
  in_progress: { label: 'Đang làm', tone: 'info' },
  active: { label: 'Chờ làm', tone: 'warning' },
}

/** Dòng mô tả trạng thái một hệ thống (dùng status_row cùng luật với Tổng quan) */
export function systemStateText(sys) {
  const r = sys.status_row
  if (!sys.contract) return { text: 'Chưa có hợp đồng bảo trì', tone: 'neutral' }
  if (!r) return { text: 'Chưa có đợt bảo trì', tone: 'neutral' }
  const dot = r.dot ? `Đợt ${r.dot}` : 'Đợt kế'
  switch (r.state) {
    case 'overdue':
      return {
        text: `${dot} quá hạn ${Math.abs(r.days)} ngày${r.scheduled ? ` · lịch ${formatDate(r.task_start)}` : ' · chưa điều phối'}`,
        tone: 'danger',
      }
    case 'due':
      return { text: `${dot} đến hạn ${formatDate(r.due_date)} (${formatDays(r.days).toLowerCase()})`, tone: 'warning' }
    case 'in_progress':
      return { text: `${dot} đang làm từ ${formatDate(r.task_start)}`, tone: 'info' }
    case 'complete':
      return { text: 'Đã làm đủ đợt của hợp đồng', tone: 'success' }
    default:
      return r.next_start
        ? { text: `Đợt ${r.next_dot} bắt đầu ${formatDate(r.next_start)}`, tone: 'neutral' }
        : { text: 'Chưa tới hạn', tone: 'neutral' }
  }
}

export const paths = {
  plan: (buildingId, systemTypeId) =>
    `/maintenance/projects?tab=plan&all_dots=1&building=${buildingId}${systemTypeId ? `&system_type=${systemTypeId}` : ''}`,
  overdue: (buildingId) => `/maintenance/projects?tab=overdue&building=${buildingId}`,
  contracts: () => '/maintenance/projects?tab=buildings',
  history: (buildingId) => `/maintenance/history?building_id=${buildingId}`,
  historyItem: (id) => `/maintenance/history/${id}`,
  reports: (buildingId, systemTypeId) =>
    `/maintenance/reports?building_id=${buildingId}${systemTypeId ? `&system_type_id=${systemTypeId}` : ''}`,
  missingReports: (buildingId) => `/maintenance/reports?missing=1&building_id=${buildingId}`,
  report: (id) => `/maintenance/reports?id=${id}`,
  equipment: (buildingId, systemTypeId) =>
    `/equipment?building=${buildingId}${systemTypeId ? `&system_type=${systemTypeId}` : ''}`,
  incident: (id) => `/incidents?id=${id}`,
  newIncident: () => '/incidents?create=1',
  task: (id) => `/assignments/add?id=${id}`,
  dispatch: (buildingId, systemTypeId, dot) => {
    const q = new URLSearchParams({ create: '1', building: String(buildingId) })
    if (systemTypeId) q.set('system_type', String(systemTypeId))
    if (dot) q.set('dot', String(dot))
    return `/assignments/add?${q.toString()}`
  },
  system: (buildingId, systemTypeId) => `/buildings/${buildingId}/systems/${systemTypeId}`,
  dashboard: (buildingId) => `/buildings/${buildingId}/dashboard`,
}
