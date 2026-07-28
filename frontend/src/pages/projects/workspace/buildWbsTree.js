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

const hasScheduledTaskDescendants = (node) => {
  const walk = (children = []) => children.some((child) => {
    const isTaskNode = child.nodeType === NODE_TYPES.TASK || child.nodeType === NODE_TYPES.SUBTASK
    if (isTaskNode && (child.startDate || child.finishDate)) return true
    return walk(child.children || [])
  })
  return walk(node.children || [])
}

const hasScheduledChildSummaries = (node) => {
  if (node.nodeType !== NODE_TYPES.PHASE) return false
  return (node.children || []).some((child) => {
    const isChildSummary = child.nodeType === NODE_TYPES.ITEM || child.nodeType === NODE_TYPES.VIRTUAL
    return isChildSummary && (child.startDate || child.finishDate)
  })
}

/** Chỉ Task/Subtask lá mới sửa được Start, Finish, %, effort (không phải rollup) */
export const isMetricFieldEditable = (node, field) => {
  const metricFields = ['startDate', 'finishDate', 'progressPercent', 'plannedEffort']
  if (!metricFields.includes(field)) return true
  if ((field === 'startDate' || field === 'finishDate') && node.isRollup) {
    if (node.nodeType === NODE_TYPES.ITEM) {
      return !hasScheduledTaskDescendants(node)
    }
    if (node.nodeType === NODE_TYPES.PHASE) {
      return !hasScheduledTaskDescendants(node) && !hasScheduledChildSummaries(node)
    }
    return false
  }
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

/** Chuyển số nguyên dương sang số La Mã (I, II, III, …). */
export const toRomanNumeral = (num) => {
  if (num <= 0 || num > 3999) return String(num)
  const values = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1]
  const numerals = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I']
  let n = num
  let result = ''
  for (let i = 0; i < values.length; i += 1) {
    while (n >= values[i]) {
      result += numerals[i]
      n -= values[i]
    }
  }
  return result
}

/**
 * Map key → tiền tố hiển thị WBS:
 * Giai đoạn: I., II. | Hạng mục: 1., 2. | Công việc: 1.1, 1.2 | Công việc con: 1.1.1, …
 */
export const buildWbsNumberMap = (nodes) => {
  const map = new Map()

  const walkSubtasks = (list, parentPrefix) => {
    let subIdx = 0
    list.forEach((node) => {
      if (node.nodeType !== NODE_TYPES.SUBTASK) return
      subIdx += 1
      const prefix = `${parentPrefix}.${subIdx}`
      map.set(node.key, prefix)
      walkSubtasks(node.children || [], prefix)
    })
  }

  const walkTasks = (list, itemIdx) => {
    let taskIdx = 0
    list.forEach((node) => {
      if (node.nodeType !== NODE_TYPES.TASK) return
      taskIdx += 1
      const prefix = `${itemIdx}.${taskIdx}`
      map.set(node.key, prefix)
      walkSubtasks(node.children || [], prefix)
    })
  }

  const walkPhaseChildren = (list) => {
    let itemIdx = 0
    list.forEach((node) => {
      if (node.nodeType === NODE_TYPES.ITEM || node.nodeType === NODE_TYPES.VIRTUAL) {
        itemIdx += 1
        map.set(node.key, `${itemIdx}.`)
        walkTasks(node.children || [], itemIdx)
      }
    })
  }

  const walkPhases = (list) => {
    let phaseIdx = 0
    list.forEach((node) => {
      if (node.nodeType !== NODE_TYPES.PHASE) return
      phaseIdx += 1
      map.set(node.key, `${toRomanNumeral(phaseIdx)}.`)
      walkPhaseChildren(node.children || [])
    })
  }

  nodes.forEach((root) => {
    if (root.nodeType === NODE_TYPES.PROJECT) {
      walkPhases(root.children || [])
    } else {
      walkPhases([root])
    }
  })

  return map
}

/** Tên hiển thị WBS kèm tiền tố số thứ tự (dùng chung Workspace + báo cáo). */
export const formatWbsDisplayName = (node, wbsNumberMap) => {
  const name = node?.name ?? ''
  const prefix = wbsNumberMap?.get(node?.key)
  if (!prefix) return name
  return `${prefix} ${name}`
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

const NOTE_TOOLTIP_TYPES = new Set([
  NODE_TYPES.PHASE,
  NODE_TYPES.ITEM,
  NODE_TYPES.TASK,
  NODE_TYPES.SUBTASK,
])

/**
 * Mô tả / ghi chú để hiện tooltip khi rê chuột vào dòng giai đoạn / hạng mục / công việc.
 * Trả về chuỗi (có thể nhiều dòng) hoặc null nếu không có nội dung.
 */
export const getNodeNoteTooltip = (node) => {
  if (!node || !NOTE_TOOLTIP_TYPES.has(node.nodeType)) return null
  const raw = node.raw || {}
  const description = String(raw.description || node.description || '').trim()
  const notes = String(raw.notes || node.notes || '').trim()
  if (!description && !notes) return null
  if (description && notes) return `Mô tả: ${description}\nGhi chú: ${notes}`
  if (description) return description
  return notes
}

