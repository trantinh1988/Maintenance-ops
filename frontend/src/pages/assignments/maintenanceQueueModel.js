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
  // Cùng kiểu Sự cố: chưa có nhân sự trên lưới → «Phân công» (mở form xếp lưới); có người → theo bước
  const actions = []
  if (canEdit && group !== 'done') {
    if (!hasMaintenanceStaff(record)) actions.push({ key: 'assign', label: 'Phân công', type: 'primary', onClick: () => onEdit(record) })
    else if (group === 'waiting') actions.push({ key: 'edit', label: 'Sửa lịch', onClick: () => onEdit(record) })
    else actions.push({ key: 'complete', label: 'Xác nhận hoàn thành', type: 'primary', onClick: () => onComplete(record) })
  }
  return {
    key: record.id,
    record,
    group,
    title: `${record.building_name || 'Công trình'} · ${record.system_type_name || 'Bảo trì'}`,
    sub: [
      record.so_thu_tu_dot ? `Đợt ${record.so_thu_tu_dot}${record.makeup_schedule_id ? ' (làm bù HĐ cũ)' : ''}` : null,
      start ? `${start.format('DD/MM')}${end && !end.isSame(start) ? ` → ${end.format('DD/MM')}` : ''}` : null,
    ].filter(Boolean).join(' · '),
    leader: record.leader_name || null,
    leaderId: record.leader || null,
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
/** Lưới phân công theo ngày có người — API trả `has_staff` (cùng luật thẻ bước backend), dữ liệu cũ thì theo danh sách người */
export const hasMaintenanceStaff = (record) => (typeof record?.has_staff === 'boolean' ? record.has_staff : staffNames(record).length > 0)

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
    hasStaff: hasMaintenanceStaff(record),
  }, today)
}

/** Item của toMaintenanceQueueItem + trường hiển thị của StepQueue */
export function toMaintenanceStepItem(item, today = dayjs().startOf('day')) {
  const r = item.record
  const step = maintenanceStep(r, today)
  const caption = item.group === 'overdue'
    ? 'Quá ngày kết thúc'
    : (step === 0 && !hasMaintenanceStaff(r) && day(r.execution_date) && !day(r.execution_date).isAfter(today)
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

/* ── Tab Danh sách (bảng desktop + thẻ mobile) — cùng luật bước / hạn với hàng đợi ── */

/** Tông thẻ bước: Lên lịch chưa có người = cam (cần xếp người) · Có người làm = xám (chờ tới ngày)
 *  · Đang làm = xanh · Hoàn thành = xanh lá */
const STEP_TONES = ['warning', 'neutral', 'info', 'success']

/**
 * Dữ liệu hiển thị một dòng danh sách: bước, hạn, nhân sự, thao tác chính.
 * `primary` = 'complete' (đang làm / quá ngày kết thúc) · 'staff' (chưa có người) · null.
 */
export function maintenanceListRow(record, today = dayjs().startOf('day')) {
  const group = groupOf(record, today)
  const step = maintenanceStep(record, today)
  const staff = staffNames(record)
  const hasStaff = hasMaintenanceStaff(record)
  const leader = record?.leader_name || null
  const others = staff.filter((name) => name !== leader)
  const canComplete = record?.status === 'in_progress' || record?.status === 'active'
  return {
    group,
    overdue: group === 'overdue',
    step,
    stepLabel: group === 'overdue' ? 'Quá ngày kết thúc' : MAINTENANCE_STEPS[step],
    stepTone: group === 'overdue' ? 'danger' : STEP_TONES[step],
    stepNote: maintenanceStepNote({ status: record?.status, startDate: record?.execution_date, hasStaff }, today),
    due: group === 'done' ? null : dueOf(record, group, today),
    leader,
    leaderId: record?.leader || null,
    staff,
    others,
    noStaff: record?.status !== 'completed' && !hasStaff,
    primary: !canComplete ? null : (!hasStaff ? 'staff' : (step >= 2 ? 'complete' : null)),
    canComplete,
  }
}

/**
 * Nhóm «Quá hạn chưa điều phối» đầu hàng đợi (lộ trình D1, 2026-12-03): gom các đợt Quá hạn chưa có việc
 * (`rows` của `/maintenance-overview/dispatch/`, backend đã xếp quá hạn lâu nhất trước) theo công trình.
 * Không tự tính hạn — chỉ nhóm dữ liệu backend. Số trên tiêu đề lấy `rounds.overdue_unplanned_buildings`
 * (cùng số thẻ «Bảo trì quá hạn»).
 */
export function overdueUnplannedSites(rows = []) {
  const map = new Map()
  rows.forEach((r) => {
    if (r?.state !== 'overdue' || r.scheduled) return
    const site = map.get(r.building_id) || {
      key: r.building_id,
      buildingName: r.building_name,
      zoneName: r.zone_name,
      days: r.days,
      missed: 0,
      rows: [],
    }
    site.rows.push(r)
    site.missed = Math.max(site.missed, r.missed || 0)
    if (r.days != null && (site.days == null || r.days < site.days)) site.days = r.days
    map.set(r.building_id, site)
  })
  return [...map.values()].sort((a, b) => (a.days ?? 0) - (b.days ?? 0))
}
