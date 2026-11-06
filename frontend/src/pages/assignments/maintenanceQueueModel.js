/**
 * Hàng đợi Điều phối bảo trì: việc đang thực hiện + hoàn thành gần đây, xếp theo mức gấp.
 * Quá hạn = hết ngày kết thúc mà chưa xác nhận Hoàn thành (cùng luật thẻ Quá ngày kết thúc).
 * Đợt chưa có việc nằm ở bảng "Cần điều phối" (thẻ đầu trang), không trong hàng đợi.
 */
import dayjs from 'dayjs'
import api from '../../utils/api'
import { fetchAllPersonnelTasks } from './assignmentListApi'

export const MAINTENANCE_QUEUE_LABELS = { today: 'Làm hôm nay', waiting: 'Sắp làm' }

export async function fetchMaintenanceQueue() {
  const base = { work_type: 'maintenance', exclude_from_execution_plan: 1 }
  const [active, done] = await Promise.all([
    fetchAllPersonnelTasks({ ...base, attention: 'active' }),
    api.get('/personnel/tasks/', {
      params: { ...base, status: 'completed', ordering: '-end_date', page: 1, page_size: 20 },
      skipConcurrencyQueue: true,
    }),
  ])
  const doneRows = Array.isArray(done.data) ? done.data : (done.data?.results || [])
  const byId = new Map()
  ;[...doneRows, ...active.results].forEach((r) => byId.set(r.id, r))
  return Array.from(byId.values())
}

const day = (v) => (v ? dayjs(v).startOf('day') : null)

function groupOf(record, today) {
  if (record.status === 'completed') return 'done'
  const start = day(record.execution_date)
  const end = day(record.end_date) || start
  if (end && end.isBefore(today)) return 'overdue'
  if (start && start.isAfter(today)) return 'waiting'
  // Khớp thẻ "Làm hôm nay": hôm nay nằm trong khoảng ngày làm
  if (start && !start.isAfter(today) && (!end || !end.isBefore(today))) return 'today'
  return 'active'
}

function dueOf(record, group, today) {
  const start = day(record.execution_date)
  const end = day(record.end_date) || start
  const fmt = (d) => d.format('DD/MM')
  if (group === 'overdue') return { text: `Quá ${today.diff(end, 'day')} ngày`, tone: 'danger', title: `Kết thúc ${end.format('DD/MM/YYYY')}` }
  if (group === 'waiting') return { text: `Bắt đầu ${fmt(start)}`, tone: 'neutral', title: `Còn ${start.diff(today, 'day')} ngày` }
  if (group === 'done') return record.end_date ? { text: `Xong ${fmt(dayjs(record.end_date))}`, tone: 'success' } : null
  if (!end) return null
  const left = end.diff(today, 'day')
  return { text: left === 0 ? 'Kết thúc hôm nay' : `Đến ${fmt(end)}`, tone: left === 0 ? 'warning' : 'neutral' }
}

export function toMaintenanceQueueItem(record, { canEdit, onComplete, onEdit }, today = dayjs().startOf('day')) {
  const group = groupOf(record, today)
  const names = (record.assignments || []).map((a) => a.user_name).filter(Boolean)
  const start = day(record.execution_date)
  const end = day(record.end_date)
  const actions = []
  if (canEdit && group !== 'done') {
    if (group === 'waiting') actions.push({ key: 'edit', label: 'Sửa lịch', onClick: () => onEdit(record) })
    else actions.push({ key: 'complete', label: 'Hoàn thành', confirm: 'Xác nhận hoàn thành việc bảo trì này?', onClick: () => onComplete(record) })
  }
  return {
    key: record.id,
    record,
    group,
    title: `${record.building_name || 'Công trình'} · ${record.system_type_name || 'Bảo trì'}`,
    sub: [
      record.so_thu_tu_dot ? `Đợt ${record.so_thu_tu_dot}` : null,
      start ? `${start.format('DD/MM')}${end && !end.isSame(start) ? ` → ${end.format('DD/MM')}` : ''}` : null,
    ].filter(Boolean).join(' · '),
    leader: record.leader_name || null,
    staff: names.join(', ') || null,
    flags: group !== 'done' && !record.leader_name ? [{ text: 'Chưa có phụ trách', tone: 'warning' }] : [],
    status: null,
    due: dueOf(record, group, today),
    actions,
  }
}

/* ── Layout hàng đợi theo bước (components/workQueue/StepQueue) — chỉ hiển thị, không đổi nhóm / nút ── */

export const MAINTENANCE_STEPS = ['Lên lịch', 'Có người làm', 'Đang làm', 'Hoàn thành']
export const MAINTENANCE_QUEUE_HINTS = { overdue: 'Hết ngày làm, chưa xác nhận Hoàn thành', today: 'Hôm nay nằm trong khoảng ngày làm' }

const staffNames = (record) => (record?.assignments || []).map((a) => a.user_name).filter(Boolean)

/**
 * Bước chuẩn của việc bảo trì — một định nghĩa cho form Thêm / Sửa, hàng đợi, khung chi tiết, drawer:
 * Lên lịch 0 (đã lưu phiếu) · Có người làm 1 (lưới phân công có ≥ 1 người — khớp thẻ "Chưa có nhân sự")
 * · Đang làm 2 (đã tới ngày bắt đầu) · Hoàn thành 3 (đã xác nhận Hoàn thành).
 * Người phụ trách không tính (ô bắt buộc nên việc nào cũng có).
 */
export function maintenanceStepFromParts({ status, startDate, hasStaff }, today = dayjs().startOf('day')) {
  if (status === 'completed') return 3
  // Tuần tự: chưa có người trên lưới thì vẫn ở Lên lịch, dù đã tới ngày
  if (!hasStaff) return 0
  const start = day(startDate)
  return start && !start.isAfter(today) ? 2 : 1
}

/** Ghi chú kèm bước khi có điều cần làm tiếp (đã tới ngày mà chưa có người, …) */
export function maintenanceStepNote({ status, startDate, hasStaff }, today = dayjs().startOf('day')) {
  if (status === 'completed') return null
  const start = day(startDate)
  if (!hasStaff) {
    return start && !start.isAfter(today) ? 'Đã tới ngày làm nhưng lưới chưa có người — vẫn lưu được, nhớ xếp người' : 'Lưu được ngay; xếp người vào lưới để sang bước Có người làm'
  }
  if (start && start.isAfter(today)) return `Tự sang Đang làm từ ${start.format('DD/MM')}`
  return null
}

export function maintenanceStep(record, today = dayjs().startOf('day')) {
  return maintenanceStepFromParts({
    status: record?.status,
    startDate: record?.execution_date,
    hasStaff: staffNames(record).length > 0,
  }, today)
}

/** Item của toMaintenanceQueueItem + trường hiển thị của StepQueue */
export function toMaintenanceStepItem(item, today = dayjs().startOf('day')) {
  const r = item.record
  const step = maintenanceStep(r, today)
  const caption = item.group === 'overdue'
    ? 'Quá ngày kết thúc'
    : (step === 0 && staffNames(r).length === 0 && day(r.execution_date) && !day(r.execution_date).isAfter(today)
      ? 'Lên lịch · tới ngày, chưa có người'
      : MAINTENANCE_STEPS[step])
  return {
    ...item,
    meta: item.sub,
    desc: r.category_name || '',
    steps: MAINTENANCE_STEPS,
    step,
    stepCaption: `Bước ${step + 1}/${MAINTENANCE_STEPS.length} · ${caption}`,
  }
}

/** Nhãn hạn của một việc (cùng luật nhóm hàng đợi) — dùng cho drawer Chi tiết phân công */
export function describeMaintenanceDue(record, today = dayjs().startOf('day')) {
  return dueOf(record, groupOf(record, today), today)
}
