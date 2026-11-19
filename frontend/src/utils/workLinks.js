/**
 * Đường dẫn chung tới phiếu nguồn của 5 loại việc (Sự cố, Sửa chữa, Bảo trì, Hạng mục nhỏ, Dự án).
 * Một nguồn cho Dashboard «Xem nhanh việc» và các chỗ khác cần mở đúng phiếu.
 *
 * Mỗi trang nguồn đọc `?id=` (ghim đúng phiếu + mở chi tiết); không gửi `search=` nữa vì nó để lại
 * bộ lọc theo tên công trình trên trang nguồn sau khi đóng phiếu.
 *   action = 'assign'   → trang mở thẳng bước Phân công (`&assign=1`)
 */

export const WORK_KIND_LABELS = {
  incident: 'Sự cố',
  repair: 'Sửa chữa',
  maintenance: 'Bảo trì',
  construction: 'Hạng mục nhỏ',
  project: 'Dự án',
}

/** Module quyền của phiếu nguồn: xem / sửa */
export const WORK_KIND_MODULES = {
  incident: ['incidents', 'assignments_incidents'],
  repair: ['repairs'],
  maintenance: ['assignments_maintenance'],
  construction: ['assignments_construction'],
  project: ['projects'],
}

const posInt = (value) => {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : null
}

/**
 * Một phần tử `task_refs` của `/dashboard/schedule-today/` → { kind, id, projectTaskId, label, status }.
 * Không đủ id → null.
 */
export function refTarget(ref) {
  if (!ref) return null
  let kind = null
  let id = null
  let projectTaskId = null
  switch (ref.source) {
    case 'personnel_task':
      kind = 'maintenance'
      id = posInt(ref.task_id)
      break
    case 'incident':
      kind = 'incident'
      id = posInt(ref.incident_id ?? ref.task_id)
      break
    case 'construction_work':
      kind = 'construction'
      id = posInt(ref.source_id)
      break
    case 'repair':
      kind = 'repair'
      id = posInt(ref.source_id)
      break
    case 'project_task':
      kind = 'project'
      id = posInt(ref.project_id ?? ref.source_id)
      projectTaskId = posInt(ref.task_id)
      break
    default:
      return null
  }
  if (id == null) return null
  return { kind, id, projectTaskId, label: ref.label || ref.task_name || null, status: ref.status || null }
}

/** Danh sách phiếu (bỏ trùng) của một dòng lịch hôm nay */
export function recordTargets(record) {
  const seen = new Set()
  const out = []
  ;(Array.isArray(record?.task_refs) ? record.task_refs : []).forEach((ref) => {
    const t = refTarget(ref)
    if (!t) return
    const key = `${t.kind}:${t.id}:${t.projectTaskId || ''}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(t)
  })
  return out
}

/** Trang nguồn của phiếu: mở đúng phiếu (`?id=`), Dự án = workspace của dự án */
export function sourcePagePath({ kind, id, projectTaskId } = {}, { action } = {}) {
  const pid = posInt(id)
  if (pid == null) return null
  const params = new URLSearchParams()
  if (kind === 'project') {
    if (projectTaskId) {
      params.set('tab', 'staffing')
      params.set('task', String(projectTaskId))
    }
    const qs = params.toString()
    return qs ? `/projects/${pid}?${qs}` : `/projects/${pid}`
  }
  const base = {
    incident: '/incidents',
    repair: '/repairs',
    maintenance: '/assignments/add',
    construction: '/assignments/construction',
  }[kind]
  if (!base) return null
  params.set('id', String(pid))
  if (action === 'assign') params.set('assign', '1')
  return `${base}?${params.toString()}`
}

/** Nhãn nút «Mở phiếu …» */
export function sourcePageLabel(kind) {
  return kind === 'project' ? 'Mở dự án' : `Mở phiếu ${String(WORK_KIND_LABELS[kind] || '').toLowerCase()}`.trim()
}

/** Bảng công việc đúng việc + ngày (ảnh, ghi chú ngày, «Đã làm ngày này») */
export function tasksBoardPath({ kind, id } = {}, day) {
  const pid = posInt(id)
  if (pid == null || !WORK_KIND_LABELS[kind]) return null
  const params = new URLSearchParams({ source_type: kind, source_id: String(pid) })
  if (day) params.set('day', day)
  return `/tasks?${params.toString()}`
}

/** Tổng hợp công trình (mọi việc của công trình) */
export function buildingActivityPath(buildingId) {
  const pid = posInt(buildingId)
  return pid == null ? null : `/buildings/${pid}/activity`
}
