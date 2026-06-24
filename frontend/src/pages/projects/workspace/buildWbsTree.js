import dayjs from 'dayjs'
import { applyTaskStatusProgressSync } from './taskStatusProgress'

export const ROW_HEIGHT = 32

export const NODE_TYPES = {
  PROJECT: 'project',
  PHASE: 'phase',
  ITEM: 'item',
  TASK: 'task',
  SUBTASK: 'subtask',
  VIRTUAL: 'virtual',
}

const UNASSIGNED_PHASE_KEY = 'virtual-unassigned-phase'
const UNASSIGNED_ITEM_KEY = 'virtual-unassigned-item'

const formatAssignees = (task, usersById = {}) => {
  const assignments = task.assignments || []
  if (!assignments.length) return ''
  return assignments
    .map((a) => {
      if (a.user_name) return a.user_name
      const u = usersById[a.user]
      return u?.full_name || u?.username || ''
    })
    .filter(Boolean)
    .join(', ')
}

const resolveTaskStatus = (task) => {
  if (task.status === 'completed') return 'completed'
  if (task.status === 'overdue') return 'overdue'
  if (task.due_date && dayjs(task.due_date).isBefore(dayjs(), 'day')) return 'overdue'
  return task.status || 'pending'
}

const makeNode = ({
  key,
  nodeType,
  entityId = null,
  name,
  assignees = '',
  startDate = null,
  finishDate = null,
  progressPercent = 0,
  status = '',
  depth = 0,
  isSummary = false,
  showGanttBar = true,
  children = [],
  raw = null,
  phaseId = null,
  itemId = null,
  isRollup = false,
}) => ({
  key,
  nodeType,
  entityId,
  name,
  assignees,
  startDate,
  finishDate,
  progressPercent: progressPercent ?? 0,
  status,
  depth,
  isSummary,
  showGanttBar,
  children,
  raw,
  phaseId,
  itemId,
  isRollup,
})

const minDate = (dates) => {
  const valid = dates.filter(Boolean)
  if (!valid.length) return null
  return valid.reduce((earliest, d) => (dayjs(d).isBefore(dayjs(earliest), 'day') ? d : earliest))
}

const maxDate = (dates) => {
  const valid = dates.filter(Boolean)
  if (!valid.length) return null
  return valid.reduce((latest, d) => (dayjs(d).isAfter(dayjs(latest), 'day') ? d : latest))
}

/**
 * Tính % tổng hợp (roll-up) từ danh sách node con.
 *
 * Quy tắc:
 *  - Node VIRTUAL (raw = null) bị loại khỏi mọi phép tính — chúng không
 *    đại diện cho thực thể thực và không có trọng số.
 *  - Nếu ít nhất một node thực có weight > 0 → dùng trung bình có trọng số
 *    (khớp với logic backend ProjectPhase.calculate_progress).
 *  - Nếu không node nào có weight → dùng trung bình cộng giản đơn (fallback
 *    thân thiện hơn giá trị 0 của backend khi chưa gán trọng số).
 */
const rollupProgress = (children) => {
  // Lọc bỏ Virtual nodes (Chưa phân giai đoạn / Chưa phân hạng mục)
  const real = children.filter((c) => c.nodeType !== NODE_TYPES.VIRTUAL)
  if (!real.length) {
    // Nếu chỉ có virtual children, tính trung bình cộng của toàn bộ
    if (!children.length) return 0
    const sum = children.reduce((s, c) => s + (c.progressPercent ?? 0), 0)
    return Math.round(sum / children.length)
  }

  // Kiểm tra trọng số trên real children
  const hasWeights = real.some((c) => (c.raw?.weight ?? 0) > 0)
  if (hasWeights) {
    const totalWeight = real.reduce((s, c) => s + (c.raw?.weight ?? 0), 0)
    if (totalWeight > 0) {
      const weighted = real.reduce(
        (s, c) => s + (c.progressPercent ?? 0) * (c.raw?.weight ?? 0),
        0,
      )
      return Math.round(weighted / totalWeight)
    }
  }

  // Fallback: trung bình cộng giản đơn
  const sum = real.reduce((s, c) => s + (c.progressPercent ?? 0), 0)
  return Math.round(sum / real.length)
}

/**
 * Trạng thái tổng hợp (Project / Phase / Item / Task cha) suy ra từ % HT sau roll-up.
 */
export const deriveRollupStatus = (progressPercent) => {
  const p = Math.min(100, Math.max(0, Math.round(Number(progressPercent) || 0)))
  if (p >= 100) return 'completed'
  if (p >= 1) return 'in_progress'
  return 'pending'
}

/**
 * Tính ngược Start / Finish / % / Trạng thái từ các node con (bottom-up).
 *
 * Quy tắc ngày: Start = Min(con), Finish = Max(con) — áp dụng cho MỌI node có con,
 * kể cả Project và Task cha, để UI luôn phản ánh đúng phạm vi thực tế của WBS.
 */
const applyRollup = (node) => {
  if (node.children?.length) {
    node.children.forEach(applyRollup)

    const starts = node.children.map((c) => c.startDate).filter(Boolean)
    const finishes = node.children.map((c) => c.finishDate).filter(Boolean)
    if (starts.length) node.startDate = minDate(starts)
    if (finishes.length) node.finishDate = maxDate(finishes)

    node.progressPercent = rollupProgress(node.children)
    node.status = deriveRollupStatus(node.progressPercent)
    node.isRollup = true
  }
  return node
}

/** Chỉ Task/Subtask lá mới sửa được Start, Finish, % (không phải rollup) */
export const isMetricFieldEditable = (node, field) => {
  const metricFields = ['startDate', 'finishDate', 'progressPercent']
  if (!metricFields.includes(field)) return true
  if (node.isRollup) return false
  return node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
}

const buildTaskNodes = (task, subtasksByParent, usersById, depth) => {
  const subtasks = (subtasksByParent[task.id] || []).map((st) =>
    buildTaskNodes(st, subtasksByParent, usersById, depth + 1)
  )

  // Chuẩn hóa % ↔ Trạng thái trước khi roll-up (vd: completed → 100%)
  const synced = applyTaskStatusProgressSync({
    status: task.status || 'pending',
    progress_percent: task.progress_percent ?? 0,
  })

  return makeNode({
    key: `task-${task.id}`,
    nodeType: task.parent_task ? NODE_TYPES.SUBTASK : NODE_TYPES.TASK,
    entityId: task.id,
    name: task.name,
    assignees: formatAssignees(task, usersById),
    startDate: task.start_date || null,
    finishDate: task.due_date || null,
    progressPercent: synced.progress_percent,
    status: resolveTaskStatus({ ...task, status: synced.status }),
    depth,
    isSummary: false,
    showGanttBar: true,
    children: subtasks,
    raw: task,
    phaseId: task.phase || null,
    itemId: task.item || null,
  })
}

const buildItemNode = (item, phaseId, phaseTasks, subtasksByParent, usersById, depth) => {
  const rootTasks = phaseTasks.filter((t) => t.item === item.id && !t.parent_task)
  const taskNodes = rootTasks.map((t) => buildTaskNodes(t, subtasksByParent, usersById, depth + 1))

  return makeNode({
    key: `item-${item.id}`,
    nodeType: NODE_TYPES.ITEM,
    entityId: item.id,
    name: item.name,
    assignees: '',
    startDate: item.start_date || null,
    finishDate: item.planned_end_date || null,
    progressPercent: item.progress_percent ?? 0,
    status: item.status || 'pending',
    depth,
    isSummary: true,
    showGanttBar: false,
    children: taskNodes,
    raw: item,
    phaseId,
    itemId: item.id,
  })
}

const buildPhaseNode = (phase, allTasks, subtasksByParent, usersById, depth) => {
  const phaseTasks = allTasks.filter((t) => t.phase === phase.id)
  const items = [...(phase.items || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

  const itemNodes = items.map((item) =>
    buildItemNode(item, phase.id, phaseTasks, subtasksByParent, usersById, depth + 1)
  )

  const tasksWithoutItem = phaseTasks.filter((t) => !t.item && !t.parent_task)
  if (tasksWithoutItem.length > 0) {
    const virtualItem = makeNode({
      key: `${UNASSIGNED_ITEM_KEY}-phase-${phase.id}`,
      nodeType: NODE_TYPES.VIRTUAL,
      entityId: null,
      name: 'Chưa phân hạng mục',
      assignees: '',
      startDate: null,
      finishDate: null,
      progressPercent: 0,
      status: '',
      depth: depth + 1,
      isSummary: true,
      showGanttBar: false,
      children: tasksWithoutItem.map((t) =>
        buildTaskNodes(t, subtasksByParent, usersById, depth + 2)
      ),
      raw: null,
      phaseId: phase.id,
    })
    itemNodes.push(virtualItem)
  }

  return makeNode({
    key: `phase-${phase.id}`,
    nodeType: NODE_TYPES.PHASE,
    entityId: phase.id,
    name: phase.name,
    assignees: '',
    startDate: phase.start_date || null,
    finishDate: phase.planned_end_date || null,
    progressPercent: phase.progress_percent ?? 0,
    status: phase.status || 'pending',
    depth,
    isSummary: true,
    showGanttBar: true,
    children: itemNodes,
    raw: phase,
    phaseId: phase.id,
  })
}

/**
 * Build WBS tree: Project → Phase → Item → Task → Subtask
 */
export const buildWbsTree = ({ project, phases = [], tasks = [], users = [] }) => {
  if (!project) return []

  const usersById = {}
  users.forEach((u) => {
    usersById[u.id] = u
  })

  const subtasksByParent = {}
  tasks.forEach((t) => {
    if (t.parent_task) {
      if (!subtasksByParent[t.parent_task]) subtasksByParent[t.parent_task] = []
      subtasksByParent[t.parent_task].push(t)
    }
  })

  Object.values(subtasksByParent).forEach((list) => {
    list.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  })

  const sortedPhases = [...phases].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const phaseNodes = sortedPhases.map((phase) =>
    buildPhaseNode(phase, tasks, subtasksByParent, usersById, 1)
  )

  const orphanTasks = tasks.filter((t) => !t.phase && !t.parent_task)
  if (orphanTasks.length > 0) {
    const orphanPhase = makeNode({
      key: UNASSIGNED_PHASE_KEY,
      nodeType: NODE_TYPES.VIRTUAL,
      entityId: null,
      name: 'Chưa phân giai đoạn',
      assignees: '',
      startDate: null,
      finishDate: null,
      progressPercent: 0,
      status: '',
      depth: 1,
      isSummary: true,
      showGanttBar: false,
      children: orphanTasks.map((t) => buildTaskNodes(t, subtasksByParent, usersById, 2)),
      raw: null,
    })
    phaseNodes.push(orphanPhase)
  }

  const root = makeNode({
    key: `project-${project.id}`,
    nodeType: NODE_TYPES.PROJECT,
    entityId: project.id,
    name: project.name,
    assignees: project.project_manager_name || '',
    startDate: project.start_date || null,
    finishDate: project.planned_end_date || null,
    progressPercent: project.overall_progress ?? project.progress_percent ?? 0,
    status: project.status || '',
    depth: 0,
    isSummary: true,
    showGanttBar: false,
    children: phaseNodes,
    raw: project,
    isRollup: false,
  })

  applyRollup(root)
  return [root]
}

/** Collect all expandable keys (all nodes with children) */
export const collectExpandableKeys = (nodes) => {
  const keys = []
  const walk = (list) => {
    list.forEach((node) => {
      if (node.children?.length) {
        keys.push(node.key)
        walk(node.children)
      }
    })
  }
  walk(nodes)
  return keys
}

/** Flatten tree respecting expanded keys — used by Gantt row sync */
export const flattenVisibleRows = (nodes, expandedKeys = [], includeRoot = true) => {
  const expanded = new Set(expandedKeys)
  const rows = []

  const walk = (list, show) => {
    list.forEach((node) => {
      const visible = show && (includeRoot || node.depth > 0)
      if (visible) rows.push(node)
      const hasChildren = node.children?.length > 0
      const isExpanded = hasChildren && expanded.has(node.key)
      if (hasChildren && isExpanded) {
        walk(node.children, show)
      }
    })
  }

  walk(nodes, true)
  return rows
}

/** Build WBS from full-report API payload (PDF export) */
export const buildWbsTreeFromReport = (data) => {
  const { project, phases = [], tasks_flat = [] } = data
  if (!project) return []

  const tasks = tasks_flat.map((t) => {
    const phase = phases.find((p) => p.name === t.phase_name)
    const phaseId = phase?.id ?? null
    let itemId = null
    if (phase && t.item_name) {
      const item = (phase.items || []).find((i) => i.name === t.item_name)
      itemId = item?.id ?? null
    }
    return {
      id: t.id,
      name: t.name,
      phase: phaseId,
      item: itemId,
      parent_task: t.parent_task_id || null,
      start_date: t.start_date,
      due_date: t.due_date,
      progress_percent: t.progress_percent,
      status: t.status,
      assignments: (t.assignees || []).map((name) => ({ user_name: name })),
    }
  })

  return buildWbsTree({ project, phases, tasks, users: [] })
}

/** Flatten all WBS rows for print (fully expanded) */
export const flattenAllRows = (nodes) => {
  const rows = []
  const walk = (list) => {
    list.forEach((node) => {
      rows.push(node)
      if (node.children?.length) walk(node.children)
    })
  }
  walk(nodes)
  return rows
}
