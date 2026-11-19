/**
 * Hàng đợi Sửa chữa: phiếu đang mở + thiết bị sửa xong chờ trả khách + xong gần đây, xếp theo mức gấp.
 * Hạn = Ngày dự kiến kết thúc (cùng luật thẻ Quá ngày hẹn).
 */
import dayjs from 'dayjs'
import api from '../../utils/api'
import { parsePaginatedList } from '../../utils/incidentRepairQuery'
import { labelRepairStatus } from '../../constants/incidentRepairLabels'
import { describeRepairDue, getRepairTitle, isChargeableRepair } from './utils'

export const REPAIR_QUEUE_LABELS = { waiting: 'Chờ sửa / chờ trả khách' }

export async function fetchRepairQueue() {
  const get = (params) => api.get('/repairs', { params: { page: 1, cache_ttl: 0, ...params }, timeout: 30000 })
  const [open, notReturned, done] = await Promise.all([
    get({ attention: 'open', page_size: 200 }),
    get({ attention: 'not_returned', page_size: 100 }),
    get({ status_in: 'completed,returned', page_size: 20 }),
  ])
  const byId = new Map()
  ;[done, notReturned, open].forEach((res) => parsePaginatedList(res).results.forEach((r) => byId.set(r.id, r)))
  return Array.from(byId.values())
}

const isNotReturned = (r) => r.status === 'completed' && r.repair_location === 'at_company'

function groupOf(record, now) {
  if (isNotReturned(record)) return 'waiting'
  if (!['received', 'in_progress'].includes(record.status)) return 'done'
  const due = record.expected_return_date ? dayjs(record.expected_return_date) : null
  if (due && due.isBefore(now)) return 'overdue'
  if (record.status === 'received') return 'waiting'
  return due && due.isSame(now, 'day') ? 'today' : 'active'
}

export function toRepairQueueItem(record, { canEdit, onStart, onComplete, onReturned, onAssign }, now = dayjs()) {
  const group = groupOf(record, now)
  const names = Array.isArray(record.assigned_to_names) ? record.assigned_to_names.filter(Boolean) : []
  const flags = []
  if (isNotReturned(record)) flags.push({ text: 'Chờ trả khách', tone: 'warning' })
  if (group !== 'done' && !record.leader && !names.length) flags.push({ text: 'Chưa giao người', tone: 'warning' })
  if (isChargeableRepair(record)) {
    const noCost = !(Number(record.actual_cost) > 0)
    flags.push(
      ['completed', 'returned'].includes(record.status) && noCost
        ? { text: 'Thu phí · chưa nhập giá', tone: 'warning' }
        : { text: 'Thu phí', tone: 'accent' },
    )
  }

  // Cùng kiểu Sự cố: phiếu đang mở chưa có người → «Phân công» (mở phiếu, khối Giao người); có người → theo bước
  const actions = []
  const unassigned = group !== 'done' && !record.leader && !names.length
  if (canEdit && unassigned && onAssign && ['received', 'in_progress'].includes(record.status)) {
    actions.push({ key: 'assign', label: 'Phân công', type: 'primary', onClick: () => onAssign(record) })
  } else if (canEdit) {
    if (record.status === 'received') {
      actions.push({ key: 'start', label: 'Bắt đầu sửa', type: 'primary', onClick: () => onStart(record) })
    } else if (record.status === 'in_progress') {
      actions.push({ key: 'complete', label: 'Xác nhận hoàn thành', type: 'primary', onClick: () => onComplete(record) })
    } else if (isNotReturned(record)) {
      actions.push({ key: 'returned', label: 'Đã trả khách', confirm: 'Xác nhận đã trả thiết bị cho khách?', onClick: () => onReturned(record) })
    }
  }

  const location = record.repair_location === 'at_company' ? 'Tại công ty' : record.repair_location === 'at_site' ? 'Tại công trình' : null
  return {
    key: record.id,
    record,
    group,
    title: getRepairTitle(record),
    sub: [record.building_name, record.system_type_name, location, record.receive_date ? `nhận ${dayjs(record.receive_date).format('DD/MM')}` : null]
      .filter(Boolean).join(' · '),
    leader: record.leader_name || null,
    leaderId: record.leader || null,
    staff: names.join(', ') || null,
    flags,
    status: { key: record.status, label: labelRepairStatus(record.status) },
    due: group === 'done' || isNotReturned(record) ? null : describeRepairDue(record),
    actions,
  }
}

/* ── Layout hàng đợi theo bước (components/workQueue/StepQueue) — chỉ hiển thị, không đổi nhóm / nút ── */

export const REPAIR_STEPS = ['Tiếp nhận', 'Đã giao người', 'Đang sửa', 'Xong – chờ trả khách', 'Đã trả khách']
export const REPAIR_QUEUE_HINTS = { overdue: 'Quá ngày dự kiến kết thúc', today: 'Hẹn xong hôm nay' }

const assigneeNames = (r) => (Array.isArray(r?.assigned_to_names) ? r.assigned_to_names.filter(Boolean) : [])

/**
 * Trạng thái + người được giao → chỉ số bước:
 * Chờ thực hiện chưa có ai 0 · đã có người 1 · Đang làm 2 · Hoàn thành sửa tại công ty 3 · Đã trả / xong tại công trình 4.
 * Đã hủy không có bước (trả -1).
 */
export function repairStep(record) {
  const status = record?.status
  if (status === 'cancelled') return -1
  if (status === 'returned') return 4
  if (status === 'completed') return record.repair_location === 'at_company' ? 3 : 4
  if (status === 'in_progress') return 2
  return record?.leader || assigneeNames(record).length ? 1 : 0
}

export function repairStepCaption(record) {
  const step = repairStep(record)
  if (step < 0) return labelRepairStatus(record.status)
  return `Bước ${step + 1}/${REPAIR_STEPS.length} · ${REPAIR_STEPS[step]}`
}

/** Nơi sửa: "Tại công ty" / "Tại công trình" */
export const repairLocationText = (record) => (
  record?.repair_location === 'at_company' ? 'Tại công ty' : record?.repair_location === 'at_site' ? 'Tại công trình' : null
)

/** Thiết bị: "Motor FAAC · model · serial" */
export const repairEquipmentText = (record) => (
  [record?.equipment_name || record?.equipment?.name, record?.model, record?.serial_number].filter(Boolean).join(' · ')
)

/** Item của toRepairQueueItem + trường hiển thị của StepQueue */
export function toRepairStepItem(item) {
  const r = item.record
  const names = assigneeNames(r)
  const step = repairStep(r)
  const person = r.leader_name || names[0] || null
  const others = names.filter((n) => n !== person)
  return {
    ...item,
    desc: repairEquipmentText(r),
    meta: item.sub,
    // Chỉ giữ nhãn Thu phí trên dòng; "Chưa giao người" = avatar, "Chờ trả khách" = thanh bước
    tags: (item.flags || []).filter((f) => f.text.startsWith('Thu phí')),
    steps: REPAIR_STEPS,
    step: Math.max(step, 0),
    stepCaption: repairStepCaption(r),
    person,
    personId: r.leader_name ? r.leader : (Array.isArray(r.assigned_to_ids) ? r.assigned_to_ids[0] : null) || null,
    staffLine: others.length ? `Cùng làm: ${others.join(', ')}` : null,
    dueSub: isNotReturned(r) && r.actual_return_date ? `Xong ${dayjs(r.actual_return_date).format('DD/MM')}` : '',
  }
}
