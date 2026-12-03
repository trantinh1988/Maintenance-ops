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
  const get = (params) => api.get('/repairs/', { params: { page: 1, cache_ttl: 0, ...params }, timeout: 30000 })
  const [open, notReturned, done] = await Promise.all([
    get({ attention: 'open', page_size: 200 }),
    get({ attention: 'not_returned', page_size: 100 }),
    get({ status_in: 'completed,returned', page_size: 20 }),
  ])
  const byId = new Map()
  ;[done, notReturned, open].forEach((res) => parsePaginatedList(res).results.forEach((r) => byId.set(r.id, r)))
  return Array.from(byId.values())
}

const assigneeNames = (r) => (Array.isArray(r?.assigned_to_names) ? r.assigned_to_names.filter(Boolean) : [])

const isNotReturned = (r) => r.status === 'completed' && r.repair_location === 'at_company'

function groupOf(record, now) {
  if (isNotReturned(record)) return 'waiting'
  if (!['received', 'in_progress'].includes(record.status)) return 'done'
  const due = record.expected_return_date ? dayjs(record.expected_return_date) : null
  if (due && due.isBefore(now)) return 'overdue'
  if (record.status === 'received') return 'waiting'
  return due && due.isSame(now, 'day') ? 'today' : 'active'
}

/**
 * Chờ trả khách (lộ trình E3): backend trả `return_wait_days` / `return_overdue` (quá `return_wait_limit` = 3 ngày
 * từ «Hoàn thành lúc», `incidents_repairs_kpi.return_wait`) — chỉ hiện nhãn cam khi quá hạn chờ.
 */
export function returnWaitDue(record) {
  if (!record?.return_overdue) return null
  return {
    text: `Chờ trả ${record.return_wait_days} ngày`,
    tone: 'warning',
    title: `Sửa xong tại công ty quá ${record.return_wait_limit ?? 3} ngày mà chưa trả khách`,
  }
}

    due: isNotReturned(record) ? returnWaitDue(record) : group === 'done' ? null : describeRepairDue(record),record, { canEdit, onStart, onComplete, onReturned, onAssign }, now = dayjs()) {
  const group = groupOf(record, now)
  const names = Array.isArray(record.assigned_to_names) ? record.assigned_to_names.filter(Boolean) : []
  const flags = []
  if (isNotReturned(record)) flags.push({ text: 'Chờ trả khách', tone: 'warning' })
  if (group !== 'done' && !repairHasPeople(record)) flags.push({ text: 'Chưa giao người', tone: 'warning' })
  if (isChargeableRepair(record)) {
    const noCost = !(Number(record.actual_cost) > 0)
    flags.push(
      ['completed', 'returned'].includes(record.status) && noCost
        ? { text: 'Thu phí · chưa nhập giá', tone: 'warning' }
        : { text: 'Thu phí', tone: 'accent' },
    )
  }

  // Nút chính = repairFlow (một nguồn với Drawer / khung chi tiết)
  const actions = []
  const handlers = { assign: onAssign, start: onStart, complete: onComplete, returned: onReturned }
  const primary = repairFlow(record).primary
  if (canEdit && primary && handlers[primary.key]) {
    actions.push({
      key: primary.key,
      label: primary.label,
      type: primary.key === 'returned' ? undefined : 'primary',
      confirm: primary.confirm,
      onClick: () => handlers[primary.key](record),
    })
  }

  const location = record.repair_location === 'at_company' ? 'Tại công ty' : record.repair_location === 'at_site' ? 'Tại công trình' : null
  return {
    key: record.id,
    record,
    group,
    title: getRepairTitle(record),
    sub: [record.building_name, record.system_type_name, location, record.receive_date ? `bắt đầu ${dayjs(record.receive_date).format('DD/MM')}` : null]
      .filter(Boolean).join(' · '),
    leader: record.leader_name || null,
    leaderId: record.leader || null,
    staff: names.join(', ') || null,
    flags,
    status: { key: record.status, label: labelRepairStatus(record.status) },
    due: isNotReturned(record) ? returnWaitDue(record) : group === 'done' ? null : describeRepairDue(record),
    actions,
  }
}

/* ── Layout hàng đợi theo bước (components/workQueue/StepQueue) — chỉ hiển thị, không đổi nhóm / nút ── */

export const REPAIR_STEPS = ['Tiếp nhận', 'Đã giao người', 'Đang sửa', 'Xong – chờ trả khách', 'Đã trả khách']
export const REPAIR_QUEUE_HINTS = { overdue: 'Quá ngày dự kiến kết thúc', today: 'Hẹn xong hôm nay' }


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
  return repairHasPeople(record) ? 1 : 0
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


/* ── Quy trình 5 bước — một nguồn cho hàng đợi, khung chi tiết và Drawer (2026-11-19) ── */

const OPEN_STATUSES = ['received', 'in_progress']

/** Phiếu có người: người phụ trách hoặc ít nhất một người trên lưới / danh sách giao */
export const repairHasPeople = (record) => Boolean(record?.leader || record?.leader_id || assigneeNames(record).length
  || (Array.isArray(record?.assigned_to_ids) && record.assigned_to_ids.length))

const FLOW = [
  { primary: { key: 'assign', label: 'Phân công' }, hint: 'Chọn người phụ trách và xếp người trên lưới phân công.' },
  { primary: { key: 'start', label: 'Bắt đầu sửa' }, hint: 'Bấm «Bắt đầu sửa» khi kỹ thuật bắt tay vào làm.' },
  { primary: { key: 'complete', label: 'Xác nhận hoàn thành' }, hint: 'Nhập báo cáo kỹ thuật, ảnh sau sửa rồi xác nhận hoàn thành.' },
  {
    primary: { key: 'returned', label: 'Đã trả khách', confirm: 'Xác nhận đã trả thiết bị cho khách?' },
    hint: 'Sửa xong tại công ty — liên hệ khách nhận thiết bị rồi bấm «Đã trả khách».',
  },
  { primary: null, hint: 'Phiếu đã xong.' },
]

/**
 * Bước + nút chính + gợi ý việc tiếp theo của phiếu.
 * Phiếu đang mở mà chưa có người (kể cả Đang làm) → nút «Phân công».
 * Trả: { step (-1 = đã hủy), primary: {key,label,confirm?} | null, hint, caption }
 */
export function repairFlow(record) {
  const step = repairStep(record)
  if (step < 0) return { step, primary: null, hint: 'Phiếu đã hủy.', caption: labelRepairStatus(record?.status) }
  const flow = FLOW[step]
  const unassigned = OPEN_STATUSES.includes(record?.status) && !repairHasPeople(record)
  return {
    step,
    primary: unassigned ? FLOW[0].primary : flow.primary,
    hint: unassigned ? FLOW[0].hint : flow.hint,
    caption: repairStepCaption(record),
  }
}

const SHIFT_CODE = { full: 'N', am: 'S', pm: 'C' }

/**
 * Lưới phân công của phiếu (detail.daily_staffing.days) → mỗi người một dòng:
 * [{ id, name, days: [{ date, code }], total }] — total = ngày công (N = 1, S / C = 0,5); người phụ trách lên đầu.
 */
export function repairPeopleDays(detail) {
  const byId = new Map()
  ;(detail?.daily_staffing?.days || []).forEach((day) => {
    ;(day.assignments || []).forEach((a) => {
      const row = byId.get(a.user_id) || { id: a.user_id, name: a.name || `NV #${a.user_id}`, days: [], total: 0 }
      row.days.push({ date: day.work_date, code: SHIFT_CODE[a.shift] || 'N' })
      row.total += a.shift === 'am' || a.shift === 'pm' ? 0.5 : 1
      byId.set(a.user_id, row)
    })
  })
  const leader = detail?.leader ?? null
  return Array.from(byId.values()).sort((x, y) => (y.id === leader) - (x.id === leader) || y.total - x.total)
}
