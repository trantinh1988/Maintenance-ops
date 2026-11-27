/**
 * Hàng đợi Sự cố: nạp phiếu đang mở + xong gần đây, xếp vào nhóm theo mức gấp (components/workQueue).
 * Hạn = `deadline` backend (giờ kết thúc đã hẹn, hoặc báo + SLA theo mức độ) — cùng luật thẻ Quá hạn.
 */
import dayjs from 'dayjs'
import api from '../../utils/api'
import { parsePaginatedList } from '../../utils/incidentRepairQuery'
import { colorIncidentPriority, labelIncidentPriority, labelIncidentStatus } from '../../constants/incidentRepairLabels'
import { describeIncidentDeadline } from './incidentBoardModel'

export const INCIDENT_QUEUE_LABELS = { waiting: 'Chờ phân công / thực hiện' }

export async function fetchIncidentQueue() {
  const [open, done] = await Promise.all([
    api.get('/incidents/', { params: { attention: 'open', page: 1, page_size: 200, cache_ttl: 0 }, timeout: 30000 }),
    api.get('/incidents/', { params: { status_in: 'resolved,closed', page: 1, page_size: 20, cache_ttl: 0 }, timeout: 30000 }),
  ])
  const byId = new Map()
  ;[...parsePaginatedList(done).results, ...parsePaginatedList(open).results].forEach((r) => byId.set(r.id, r))
  return Array.from(byId.values())
}

function groupOf(record, now) {
  if (['resolved', 'closed'].includes(record.status)) return 'done'
  const deadline = record.deadline ? dayjs(record.deadline) : null
  if (deadline && deadline.isBefore(now)) return 'overdue'
  if (record.status !== 'in_progress') return 'waiting'
  return deadline && deadline.isSame(now, 'day') ? 'today' : 'active'
}

export function toIncidentQueueItem(record, { canEdit, onAssign, onResolve }, now = dayjs()) {
  const group = groupOf(record, now)
  const leader = record.leader_name || record.current_handler_name
  const assignees = Array.isArray(record.assignee_names) ? record.assignee_names.filter(Boolean) : []
  const flags = []
  if (['high', 'urgent'].includes(record.priority) && group !== 'done') {
    flags.push({ text: labelIncidentPriority(record.priority), tone: 'danger' })
  }
  if (!leader && group !== 'done') flags.push({ text: 'Chưa phân công', tone: 'danger' })

  // Đã có người phụ trách (Chờ thực hiện / Đang làm) → «Xác nhận hoàn thành» (hộp xác nhận có «Hoàn thành lúc»);
  // chưa có ai → vẫn phải Phân công trước
  const actions = []
  if (canEdit && group !== 'done') {
    if (leader) {
      actions.push({ key: 'resolve', label: 'Xác nhận hoàn thành', type: 'primary', onClick: () => onResolve(record) })
    } else {
      actions.push({ key: 'assign', label: 'Phân công', type: 'primary', onClick: () => onAssign(record) })
    }
  }

  return {
    key: record.id,
    record,
    group,
    title: `${record.title || 'Sự cố'} · ${record.building_name || '—'}`,
    sub: [`Báo ${dayjs(record.reported_at).format('DD/MM HH:mm')}`, record.system_type_name, record.error_description]
      .filter(Boolean).join(' · '),
    leader: leader || null,
    leaderId: record.leader_name ? record.leader : null,
    staff: assignees.join(', ') || null,
    flags,
    status: { key: record.status, label: labelIncidentStatus(record.status) },
    due: describeIncidentDeadline(record),
    actions,
  }
}

/* ── Layout hàng đợi theo bước (components/workQueue/StepQueue) — chỉ hiển thị, không đổi nhóm / nút ── */

export const INCIDENT_STEPS = ['Ghi nhận', 'Phân công', 'Đang làm', 'Kết quả']
export const INCIDENT_QUEUE_HINTS = { overdue: 'Quá giờ hẹn', today: 'Hẹn / hạn trong hôm nay' }

/** Trạng thái → chỉ số bước: Ghi nhận 0 · Chờ thực hiện 1 · Đang làm 2 · Hoàn thành / Đã đóng 3 */
export function incidentStep(status) {
  if (['resolved', 'closed'].includes(status)) return 3
  if (status === 'in_progress') return 2
  if (['pending', 'transferred'].includes(status)) return 1
  return 0
}

/** Giờ hẹn thực hiện: "31/10 08:00 → 31/10 12:00" / "Chưa hẹn" */
export function incidentAppointment(record) {
  const start = record?.execution_start ? dayjs(record.execution_start) : null
  if (!start?.isValid()) return 'Chưa hẹn'
  const end = record.execution_end ? dayjs(record.execution_end) : null
  return end?.isValid()
    ? `${start.format('DD/MM HH:mm')} → ${end.format('DD/MM HH:mm')}`
    : start.format('DD/MM HH:mm')
}

/** Item của toIncidentQueueItem + trường hiển thị của StepQueue */
export function toIncidentStepItem(item) {
  const r = item.record
  const step = incidentStep(r.status)
  return {
    ...item,
    desc: r.error_description || '',
    meta: [`Báo ${dayjs(r.reported_at).format('DD/MM HH:mm')}`, r.system_type_name].filter(Boolean).join(' · '),
    priority: r.priority ? { label: labelIncidentPriority(r.priority), color: colorIncidentPriority(r.priority) } : null,
    steps: INCIDENT_STEPS,
    step,
    stepCaption: `Bước ${step + 1}/${INCIDENT_STEPS.length} · ${labelIncidentStatus(r.status)}`,
    dueSub: item.group === 'done' ? '' : incidentAppointment(r),
  }
}
