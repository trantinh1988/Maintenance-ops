/**
 * «Mới cập nhật» trên Bảng tiến độ — người quản lý thấy ngay công việc nào nhân viên vừa
 * gửi ảnh / ghi chú / sửa tiến độ kể từ lần cuối mình xem dự án.
 *
 * Dữ liệu: `overview.task_updates` = {id công việc: {at, by_id, by, kind, text, count}}
 * (backend services/project_overview.task_updates, 14 ngày).
 * Mốc «đã xem» lưu theo người + dự án ở localStorage (`mo_project_seen:<user>:<project>`);
 * chỉ là tiện ích hiển thị của từng máy — mất mốc thì coi cập nhật trong 24 giờ là mới.
 */
import { NODE_TYPES } from './buildWbsTree'
import { formatRelative } from '../projectInsights'

const FIRST_VISIT_HOURS = 24
const MAX_FRESH_DAYS = 7

const seenKey = (userId, projectId) => `mo_project_seen:${userId}:${projectId}`

export function readSeenAt(userId, projectId) {
  if (!userId || !projectId) return null
  try {
    const raw = localStorage.getItem(seenKey(userId, projectId))
    const t = raw ? Number(raw) : NaN
    return Number.isFinite(t) ? t : null
  } catch {
    return null
  }
}

export function writeSeenAt(userId, projectId, at = Date.now()) {
  if (!userId || !projectId) return
  try {
    localStorage.setItem(seenKey(userId, projectId), String(at))
  } catch {
    /* trình duyệt chặn lưu trữ — bỏ qua */
  }
}

/** Mốc so sánh: lần xem trước, không có thì 24 giờ trước; không cũ hơn 7 ngày */
export function freshSince(seenAt, now = Date.now()) {
  const floor = now - MAX_FRESH_DAYS * 86400000
  const base = seenAt ?? now - FIRST_VISIT_HOURS * 3600000
  return Math.max(base, floor)
}

/** Cập nhật do người khác làm sau mốc đã xem */
export function isFresh(update, since, myIds = []) {
  if (!update?.at) return false
  if (update.by_id != null && myIds.map(Number).includes(Number(update.by_id))) return false
  return new Date(update.at).getTime() > since
}

/** Tập id công việc mới cập nhật */
export function freshTaskIds(taskUpdates = {}, since, myIds = []) {
  const ids = new Set()
  Object.entries(taskUpdates || {}).forEach(([id, u]) => {
    if (isFresh(u, since, myIds)) ids.add(Number(id))
  })
  return ids
}

const isTaskNode = (n) => n.nodeType === NODE_TYPES.TASK || n.nodeType === NODE_TYPES.SUBTASK

/** Số công việc mới cập nhật bên dưới mỗi nhánh (giai đoạn / hạng mục / việc cha) theo key node */
export function freshCountByKey(nodes = [], freshIds = new Set()) {
  const map = new Map()
  const walk = (node) => {
    let n = isTaskNode(node) && freshIds.has(Number(node.entityId)) ? 1 : 0
    let below = 0
    ;(node.children || []).forEach((c) => {
      below += walk(c)
    })
    if (below) map.set(node.key, below)
    return n + below
  }
  nodes.forEach(walk)
  return map
}

const KIND_TEXT = {
  photo: 'gửi ảnh',
  note: 'ghi nhật ký',
  done: 'đánh dấu đã làm',
  task_updated: 'cập nhật',
  task_created: 'thêm công việc',
}

/** "Lê Thợ ghi chú · 2 giờ trước — thiếu 2 đầu nối" */
export function describeUpdate(u) {
  if (!u) return ''
  const who = u.by || 'Không rõ'
  const head = `${who} ${KIND_TEXT[u.kind] || 'cập nhật'} · ${formatRelative(u.at)}`
  const tail = u.text ? ` — ${u.text}` : ''
  const more = u.count > 1 ? ` (${u.count} lần / 14 ngày)` : ''
  return `${head}${tail}${more}`
}
