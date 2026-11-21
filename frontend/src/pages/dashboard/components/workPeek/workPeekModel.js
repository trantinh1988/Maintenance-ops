/**
 * «Xem nhanh việc» của trang Hôm nay — logic thuần: chi tiết phiếu của 5 loại → một khuôn hiển thị.
 * Bước / hạn dùng đúng hàm của trang nguồn (cùng số với hàng đợi):
 *   Sự cố incidentStep + describeIncidentDeadline · Sửa chữa repairStep + describeRepairDue
 *   Bảo trì maintenanceStep + describeMaintenanceDue · Hạng mục nhỏ constructionStep + getConstructionDueInfo
 *   Dự án = vòng đời (PROJECT_STATUS_OPTIONS) + tiến độ thực tế / kế hoạch.
 *
 * Khuôn trả về:
 *   { kind, id, code, title, place, buildingId, status: {key,label,tone}, steps, step, stepCaption,
 *     due: {text,tone,title}|null, leader: {id,name}|null, staff: [tên], facts: [{key,label,value}],
 *     description, next: 'assign'|'start'|'complete'|'returned'|null }
 * `facts` chỉ gồm trường có giá trị.
 */
import dayjs from 'dayjs'
import {
  labelIncidentPriority,
  labelIncidentStatus,
  labelRepairStatus,
} from '../../../../constants/incidentRepairLabels'
import { INCIDENT_STEPS, incidentAppointment, incidentStep } from '../../../incidents/incidentQueueModel'
import { describeIncidentDeadline } from '../../../incidents/incidentBoardModel'
import {
  REPAIR_STEPS,
  repairEquipmentText,
  repairLocationText,
  repairStep,
} from '../../../repairs/repairQueueModel'
import { describeRepairDue, getRepairTitle, isChargeableRepair, splitRepairDescription } from '../../../repairs/utils'
import {
  MAINTENANCE_STEPS,
  describeMaintenanceDue,
  maintenanceStep,
} from '../../../assignments/maintenanceQueueModel'
import {
  CONSTRUCTION_STEPS,
  collectEmployeeNames,
  constructionStep,
  getConstructionDueInfo,
  getConstructionStatusLabel,
} from '../../../../utils/constructionWorkDisplayUtils'
import { PROJECT_STATUS_OPTIONS } from '../../../projects/constants'

/** API chi tiết của từng loại */
export const PEEK_ENDPOINTS = {
  incident: (id) => `/incidents/${id}/`,
  repair: (id) => `/repairs/${id}/`,
  maintenance: (id) => `/personnel/tasks/${id}/`,
  construction: (id) => `/construction-works/${id}/`,
  project: (id) => `/projects/${id}/`,
}

/** Nhãn nút chính theo bước */
export const NEXT_LABELS = {
  assign: 'Phân công',
  start: 'Bắt đầu',
  complete: 'Xác nhận hoàn thành',
  returned: 'Đã trả khách',
}

const STEP_TONES = ['warning', 'neutral', 'info', 'success']
const formatMoneyVnd = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(value) || 0)
const fmtDate = (v) => (v && dayjs(v).isValid() ? dayjs(v).format('DD/MM/YYYY') : null)
const fmtDateTime = (v) => (v && dayjs(v).isValid() ? dayjs(v).format('DD/MM/YYYY HH:mm') : null)
const names = (list) => (Array.isArray(list) ? list.filter(Boolean) : [])
const uniq = (list) => Array.from(new Set(list))
const fact = (key, label, value) => (value == null || value === '' || value === false ? null : { key, label, value })

function stepView(steps, step, label) {
  if (step < 0) return { steps: [], step: -1, stepCaption: label }
  return { steps, step, stepCaption: `Bước ${step + 1}/${steps.length} · ${steps[step]}` }
}

function staffWithoutLeader(list, leaderName) {
  return uniq(names(list)).filter((n) => n !== leaderName)
}

/* ── Sự cố ── */
function fromIncident(d) {
  const closed = ['resolved', 'closed'].includes(d.status)
  const step = incidentStep(d.status)
  const leaderName = d.leader_name || d.current_handler_name || null
  const deadline = d.deadline ? dayjs(d.deadline) : null
  return {
    kind: 'incident',
    id: d.id,
    code: d.title || `Sự cố #${d.id}`,
    title: d.building_name || '—',
    place: [d.system_type_name].filter(Boolean).join(' · '),
    buildingId: d.building || null,
    status: { key: d.status, label: labelIncidentStatus(d.status), tone: closed ? 'success' : STEP_TONES[Math.min(step, 3)] },
    ...stepView(INCIDENT_STEPS, step),
    due: describeIncidentDeadline(d),
    leader: leaderName ? { id: d.leader || null, name: leaderName } : null,
    staff: staffWithoutLeader(d.assignee_names, leaderName),
    facts: [
      fact('priority', 'Mức độ', labelIncidentPriority(d.priority)),
      fact('reported', 'Báo lúc', fmtDateTime(d.reported_at)),
      fact('appointment', 'Hẹn thực hiện', d.execution_start ? incidentAppointment(d) : null),
      fact('deadline', 'Hạn xử lý', deadline?.isValid() ? deadline.format('DD/MM/YYYY HH:mm') : null),
      fact('contact', 'Liên hệ', [d.contact_person, d.contact_phone].filter(Boolean).join(' · ') || null),
      fact('solution', 'Cách xử lý', closed ? d.solution : null),
    ].filter(Boolean),
    description: d.error_description || '',
    next: closed ? null : leaderName ? 'complete' : 'assign',
  }
}

/* ── Sửa chữa ── */
function fromRepair(d) {
  const step = repairStep(d)
  const assignees = names(d.assigned_to_names)
  const leaderName = d.leader_name || null
  const open = ['received', 'in_progress'].includes(d.status)
  const unassigned = open && !d.leader && !assignees.length
  const notReturned = d.status === 'completed' && d.repair_location === 'at_company'
  const { details } = splitRepairDescription(d.description || '')
  const chargeable = isChargeableRepair(d)
  let next = null
  if (unassigned) next = 'assign'
  else if (d.status === 'received') next = 'start'
  else if (d.status === 'in_progress') next = 'complete'
  else if (notReturned) next = 'returned'
  return {
    kind: 'repair',
    id: d.id,
    code: getRepairTitle(d),
    title: d.building_name || '—',
    place: [d.system_type_name, repairLocationText(d)].filter(Boolean).join(' · '),
    buildingId: null, // phiếu chỉ có tên công trình nhập tay
    status: {
      key: d.status,
      label: labelRepairStatus(d.status),
      tone: d.status === 'cancelled' ? 'neutral' : notReturned ? 'warning' : step >= 3 ? 'success' : STEP_TONES[Math.min(step, 2)],
    },
    ...stepView(REPAIR_STEPS, step, labelRepairStatus(d.status)),
    due: notReturned ? { text: 'Chờ trả khách', tone: 'warning' } : describeRepairDue(d),
    leader: leaderName ? { id: d.leader || null, name: leaderName } : (assignees[0] ? { id: null, name: assignees[0] } : null),
    staff: staffWithoutLeader(assignees, leaderName || assignees[0]),
    facts: [
      fact('equipment', 'Thiết bị', repairEquipmentText(d)),
      fact('received', 'Ngày nhận', fmtDate(d.created_at)),
      fact('receive', 'Bắt đầu', fmtDateTime(d.receive_date)),
      fact('expected', 'Kết thúc dự kiến', fmtDateTime(d.expected_return_date)),
      fact('actual', 'Hoàn thành lúc', fmtDateTime(d.actual_return_date)),
      fact('charge', 'Thu phí', chargeable
        ? (Number(d.actual_cost) > 0
          ? formatMoneyVnd(d.actual_cost)
          : d.estimated_cost != null ? `Dự kiến ${formatMoneyVnd(d.estimated_cost)}` : 'Có — chưa nhập giá')
        : null),
      fact('phone', 'Liên hệ', d.phone || null),
      fact('tech', 'Ghi chú kỹ thuật', d.technician_notes || null),
    ].filter(Boolean),
    description: details || '',
    next,
  }
}

/* ── Bảo trì (việc trên Điều phối) ── */
function fromMaintenance(d) {
  const step = maintenanceStep(d)
  const staff = names((d.assignments || []).map((a) => a.user_name))
  const done = d.status === 'completed'
  const start = d.execution_date ? dayjs(d.execution_date) : null
  const end = d.end_date ? dayjs(d.end_date) : null
  const range = start?.isValid()
    ? (end?.isValid() && !end.isSame(start, 'day')
      ? `${start.format('DD/MM')} → ${end.format('DD/MM/YYYY')}`
      : start.format('DD/MM/YYYY'))
    : null
  return {
    kind: 'maintenance',
    id: d.id,
    code: [d.system_type_name, d.so_thu_tu_dot ? `Đợt ${d.so_thu_tu_dot}` : null].filter(Boolean).join(' · ') || 'Bảo trì',
    title: d.building_name || '—',
    place: [d.zone_name, d.category_name].filter(Boolean).join(' · '),
    buildingId: d.building || null,
    status: { key: d.status, label: MAINTENANCE_STEPS[step], tone: STEP_TONES[step] },
    ...stepView(MAINTENANCE_STEPS, step),
    due: describeMaintenanceDue(d),
    leader: d.leader_name ? { id: d.leader_id || d.leader || null, name: d.leader_name } : null,
    staff: staffWithoutLeader(staff, d.leader_name),
    facts: [
      fact('range', 'Ngày làm', range),
      fact('proposal', 'Đề xuất', d.phuong_an_khac_phuc || null),
    ].filter(Boolean),
    description: d.description || '',
    next: done ? null : staff.length ? 'complete' : 'assign',
  }
}

/* ── Hạng mục nhỏ ── */
function fromConstruction(d) {
  const step = constructionStep(d)
  const staff = names(collectEmployeeNames(d))
  const dueInfo = getConstructionDueInfo(d)
  const closed = ['completed', 'cancelled'].includes(d.status)
  let next = null
  if (!closed) next = staff.length ? (d.status === 'pending' ? 'start' : 'complete') : 'assign'
  return {
    kind: 'construction',
    id: d.id,
    code: d.name || `Hạng mục #${d.id}`,
    title: d.building_name || '—',
    place: [d.system].filter(Boolean).join(' · '),
    buildingId: null,
    status: {
      key: d.status,
      label: getConstructionStatusLabel(d.status),
      tone: d.status === 'cancelled' ? 'neutral' : STEP_TONES[Math.max(0, step)],
    },
    ...stepView(CONSTRUCTION_STEPS, step, getConstructionStatusLabel(d.status)),
    due: dueInfo?.label ? { text: dueInfo.label, tone: dueInfo.tone } : null,
    leader: d.leader_name ? { id: d.leader_id || d.leader || null, name: d.leader_name } : null,
    staff: staffWithoutLeader(staff, d.leader_name),
    facts: [
      fact('start', 'Bắt đầu', fmtDate(d.start_date)),
      fact('end', 'Hạn', fmtDate(d.end_date)),
      fact('warranty', 'Bảo hành', d.converted_to_warranty ? 'Đã chuyển BH' : null),
      fact('creator', 'Người tạo', d.created_by_name || null),
    ].filter(Boolean),
    description: d.description || '',
    next,
  }
}

/* ── Dự án ── */
const PROJECT_STEPS = ['Lập kế hoạch', 'Đang thực hiện', 'Chờ nghiệm thu', 'Đã xong']
const PROJECT_STEP_OF = { planning: 0, in_progress: 1, pending_acceptance: 2, accepted: 3, closed: 3 }

function fromProject(d, ctx = {}) {
  const opt = PROJECT_STATUS_OPTIONS.find((o) => o.value === d.status)
  const step = PROJECT_STEP_OF[d.status] ?? -1
  const actual = Number(d.overall_progress) || 0
  const planned = Number(d.planned_progress) || 0
  const end = d.planned_end_date ? dayjs(d.planned_end_date).startOf('day') : null
  const today = dayjs().startOf('day')
  let due = null
  if (end?.isValid() && step >= 0 && step < 3) {
    const left = end.diff(today, 'day')
    due = left < 0
      ? { text: `Quá hạn ${-left} ngày`, tone: 'danger', title: `Kết thúc ${end.format('DD/MM/YYYY')}` }
      : { text: left === 0 ? 'Kết thúc hôm nay' : `Còn ${left} ngày`, tone: left <= 14 ? 'warning' : 'neutral', title: `Kết thúc ${end.format('DD/MM/YYYY')}` }
  }
  const behind = step === 1 && planned - actual > 5
  return {
    kind: 'project',
    id: d.id,
    code: [d.code, d.name].filter(Boolean).join(' · ') || `Dự án #${d.id}`,
    title: d.building_name || d.name || '—',
    place: '',
    buildingId: d.building || null,
    status: { key: d.status, label: opt?.label || d.status, tone: opt?.tone || 'neutral' },
    ...stepView(PROJECT_STEPS, step, opt?.label || d.status),
    due,
    leader: d.project_manager_name ? { id: d.project_manager || null, name: d.project_manager_name } : null,
    staff: [],
    facts: [
      fact('today', 'Công việc trong ngày', ctx.taskNames?.length ? ctx.taskNames.join(', ') : null),
      fact('progress', 'Tiến độ', `${actual}% thực tế · ${planned}% kế hoạch${behind ? ' — chậm' : ''}`),
      fact('range', 'Thời gian', [fmtDate(d.start_date), fmtDate(d.planned_end_date)].filter(Boolean).join(' → ') || null),
    ].filter(Boolean),
    description: d.work_scope || '',
    progress: { actual, planned, behind },
    next: null,
  }
}

const BUILDERS = {
  incident: fromIncident,
  repair: fromRepair,
  maintenance: fromMaintenance,
  construction: fromConstruction,
  project: fromProject,
}

/** Chi tiết phiếu (payload API) → khuôn hiển thị; ctx = { taskNames } của dòng lịch (dự án) */
export function buildPeek(kind, data, ctx) {
  const build = BUILDERS[kind]
  return build && data ? build(data, ctx) : null
}

/** Phạm vi dữ liệu: người đang xem là người phụ trách của phiếu (tài khoản hoặc hồ sơ liên kết) */
export function isLeaderOf(user, peek) {
  const lead = Number(peek?.leader?.id)
  if (!user || !lead) return false
  return [user.id, user.staff_profile].filter(Boolean).map(Number).includes(lead)
}

/**
 * Lời gọi API của nút chính — cùng API trang nguồn đang dùng (đồng bộ kho, kế hoạch bảo trì, chuông ở backend).
 * Trả { title, submit(completedAt) } cho hộp «Xác nhận hoàn thành», hoặc { request() } cho Bắt đầu / Đã trả khách.
 */
export function completeRequest(peek, data) {
  const id = peek.id
  const title = [peek.code, peek.title].filter(Boolean).join(' · ')
  switch (peek.kind) {
    case 'incident':
      return {
        title,
        submit: (api, at) => api.post(`/incidents/${id}/complete/`, {
          status: 'resolved',
          solution: data?.solution || 'Đã xử lý',
          ...(at ? { execution_end: at } : {}),
        }),
      }
    case 'repair':
      return {
        title,
        submit: (api, at) => api.patch(`/repairs/${id}/`, { status: 'completed', ...(at ? { actual_return_date: at } : {}) }),
      }
    case 'maintenance':
      return {
        title,
        submit: (api, at) => api.patch(`/personnel/tasks/${id}/`, { status: 'completed', ...(at ? { end_date: at } : {}) }),
      }
    case 'construction':
      return {
        title,
        submit: (api, at) => api.patch(`/construction-works/${id}/`, { status: 'completed', ...(at ? { end_date: at } : {}) }),
      }
    default:
      return null
  }
}

/** Bắt đầu / Đã trả khách: { path, body, ok } */
export function statusRequest(peek) {
  if (peek.next === 'start' && peek.kind === 'repair') {
    return { path: `/repairs/${peek.id}/`, body: { status: 'in_progress' }, ok: 'Đã chuyển sang Đang sửa' }
  }
  if (peek.next === 'start' && peek.kind === 'construction') {
    return { path: `/construction-works/${peek.id}/`, body: { status: 'in_progress' }, ok: 'Đã chuyển sang Đang làm' }
  }
  if (peek.next === 'returned') {
    return { path: `/repairs/${peek.id}/`, body: { status: 'returned' }, ok: 'Đã ghi nhận trả thiết bị' }
  }
  return null
}
