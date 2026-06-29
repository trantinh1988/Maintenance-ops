export const ROW_HEIGHT = 32

/** Khớp layout Gantt: toolbar 33px + timeline 88px = vùng header bên phải */
export const GANTT_TOOLBAR_HEIGHT = 33
export const GANTT_TIMELINE_HEADER_HEIGHT = 88

export const NODE_TYPES = {
  PROJECT: 'project',
  PHASE: 'phase',
  ITEM: 'item',
  TASK: 'task',
  SUBTASK: 'subtask',
  VIRTUAL: 'virtual',
}

/** Chỉ Task/Subtask lá mới sửa được Start, Finish, %, effort (không phải rollup) */
export const isMetricFieldEditable = (node, field) => {
  const metricFields = ['startDate', 'finishDate', 'progressPercent', 'plannedEffort']
  if (!metricFields.includes(field)) return true
  if (node.isRollup) return false
  return node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
}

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
