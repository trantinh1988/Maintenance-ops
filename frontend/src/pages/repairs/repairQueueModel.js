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

export function toRepairQueueItem(record, { canEdit, onStart, onComplete, onReturned }, now = dayjs()) {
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

  const actions = []
  if (canEdit) {
    if (record.status === 'received') {
      actions.push({ key: 'start', label: 'Bắt đầu sửa', type: 'primary', onClick: () => onStart(record) })
    } else if (record.status === 'in_progress') {
      actions.push({ key: 'complete', label: 'Hoàn thành', confirm: 'Đánh dấu phiếu sửa chữa này là hoàn thành?', onClick: () => onComplete(record) })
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
    staff: names.join(', ') || null,
    flags,
    status: { key: record.status, label: labelRepairStatus(record.status) },
    due: group === 'done' || isNotReturned(record) ? null : describeRepairDue(record),
    actions,
  }
}
