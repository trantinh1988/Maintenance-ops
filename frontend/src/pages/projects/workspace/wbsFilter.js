/**
 * Lọc nhanh Bảng tiến độ (WBS + Gantt) theo tình trạng công việc.
 * Tình trạng công việc khớp backend services/project_overview.py `task_state`
 * (Hoàn thành → Quá hạn → Tạm dừng → Đang làm → Chưa bắt đầu); "Đến hạn 7 ngày" và
 * "Chưa có người" lấy đúng danh sách id của API overview để số trên nút = số dòng hiện ra.
 */
import dayjs from 'dayjs'
import { NODE_TYPES } from './buildWbsTree'

export const WBS_FILTERS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'mine', label: 'Việc của tôi' },
  { key: 'fresh', label: 'Mới cập nhật', tone: 'info' },
  { key: 'overdue', label: 'Quá hạn', tone: 'danger' },
  { key: 'due_soon', label: 'Đến hạn 7 ngày', tone: 'warning' },
  { key: 'in_progress', label: 'Đang làm', tone: 'info' },
  { key: 'not_started', label: 'Chưa bắt đầu' },
  { key: 'unassigned', label: 'Chưa có người', tone: 'warning' },
  { key: 'on_hold', label: 'Tạm dừng' },
  { key: 'done', label: 'Hoàn thành', tone: 'success' },
]

const isTaskNode = (n) => n.nodeType === NODE_TYPES.TASK || n.nodeType === NODE_TYPES.SUBTASK

export function taskState(node, today = dayjs()) {
  const progress = Number(node.progressPercent ?? 0)
  if (node.status === 'completed' || progress >= 100) return 'done'
  if (node.status === 'overdue' || (node.finishDate && dayjs(node.finishDate).isBefore(today, 'day'))) return 'overdue'
  if (node.status === 'on_hold') return 'on_hold'
  if (node.status === 'in_progress' || progress > 0) return 'in_progress'
  return 'not_started'
}

/** Hàm kiểm tra một công việc lá theo bộ lọc */
export function buildMatcher(filterKey, { userIds = [], overview = null, freshIds = null, today = dayjs() } = {}) {
  if (!filterKey || filterKey === 'all') return null
  if (filterKey === 'fresh') {
    return (n) => Boolean(freshIds?.has(Number(n.entityId)))
  }
  const idsOf = (group) => new Set((overview?.attention?.[group] || []).map((r) => r.id))
  if (filterKey === 'due_soon') {
    const ids = idsOf('due_soon')
    return (n) => ids.has(n.entityId)
  }
  if (filterKey === 'unassigned') {
    const ids = idsOf('unassigned')
    return (n) => ids.has(n.entityId)
  }
  if (filterKey === 'mine') {
    const mine = new Set(userIds.map(Number))
    return (n) => (n.raw?.assignments || []).some((a) => mine.has(Number(a.user)))
  }
  return (n) => taskState(n, today) === filterKey
}

/**
 * Cây đã lọc: giữ công việc lá khớp, công việc cha / hạng mục / giai đoạn chỉ còn khi có con khớp.
 * Trả { tree, count } — count = số công việc lá khớp.
 */
export function filterWbsTree(nodes = [], matcher) {
  if (!matcher) return { tree: nodes, count: null }
  let count = 0
  const walk = (list) =>
    list.reduce((acc, node) => {
      const children = walk(node.children || [])
      const leafTask = isTaskNode(node) && !(node.children || []).some(isTaskNode)
      const selfMatch = leafTask && matcher(node)
      if (selfMatch) count += 1
      if (selfMatch || children.length) acc.push({ ...node, children })
      return acc
    }, [])
  return { tree: walk(nodes), count }
}

/** Số công việc lá của từng bộ lọc — hiện trên nút */
export function countByFilter(nodes = [], ctx = {}) {
  const leaves = []
  const walk = (list) =>
    list.forEach((n) => {
      const kids = n.children || []
      if (isTaskNode(n) && !kids.some(isTaskNode)) leaves.push(n)
      walk(kids)
    })
  walk(nodes)
  const out = {}
  WBS_FILTERS.forEach((f) => {
    const m = buildMatcher(f.key, ctx)
    out[f.key] = m ? leaves.filter(m).length : leaves.length
  })
  return out
}
