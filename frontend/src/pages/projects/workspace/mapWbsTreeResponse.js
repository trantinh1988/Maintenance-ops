import { NODE_TYPES } from './buildWbsTree'

const NODE_TYPE_MAP = {
  project: NODE_TYPES.PROJECT,
  phase: NODE_TYPES.PHASE,
  item: NODE_TYPES.ITEM,
  task: NODE_TYPES.TASK,
  subtask: NODE_TYPES.SUBTASK,
  virtual: NODE_TYPES.VIRTUAL,
}

const attachRaw = (node, { tasksById, phasesById, itemsById, project }) => {
  if (!node.entity_id) return null
  switch (node.node_type) {
    case 'task':
    case 'subtask':
      return tasksById[node.entity_id] || null
    case 'phase':
      return phasesById[node.entity_id] || null
    case 'item':
      return itemsById[node.entity_id] || null
    case 'project':
      return project || null
    default:
      return null
  }
}

export const mapWbsTreeNode = (
  apiNode,
  context = {},
  depth = 0,
) => {
  const nodeType = NODE_TYPE_MAP[apiNode.node_type] || apiNode.node_type
  const children = (apiNode.children || []).map((child) =>
    mapWbsTreeNode(child, context, depth + 1)
  )

  return {
    key: apiNode.key,
    nodeType,
    entityId: apiNode.entity_id,
    name: apiNode.name,
    assignees: apiNode.assignees || '',
    startDate: apiNode.start_date || null,
    finishDate: apiNode.finish_date || null,
    progressPercent: apiNode.progress_percent ?? apiNode.actual_progress ?? 0,
    actualProgress: apiNode.actual_progress ?? apiNode.progress_percent ?? 0,
    plannedProgress: apiNode.planned_progress ?? 0,
    earnedPercent: apiNode.earned_percent ?? apiNode.progress_percent ?? 0,
    variancePercent: apiNode.variance_percent ?? 0,
    durationDays: apiNode.duration_days ?? null,
    elapsedDays: apiNode.elapsed_days ?? null,
    remainingDays: apiNode.remaining_days ?? null,
    spi: apiNode.spi,
    status: apiNode.status || '',
    depth: apiNode.depth ?? depth,
    isSummary: apiNode.is_summary ?? false,
    showGanttBar:
      nodeType === NODE_TYPES.ITEM ? false : (apiNode.show_gantt_bar ?? true),
    isRollup: apiNode.is_rollup ?? false,
    weight: apiNode.weight,
    plannedEffort: apiNode.planned_effort,
    weightOverride: apiNode.weight_override ?? false,
    phaseId: apiNode.phase_id,
    itemId: apiNode.item_id,
    taskCount: apiNode.task_count ?? null,
    totalTaskCount: apiNode.total_task_count ?? null,
    staffingSummary: apiNode.staffing_summary ?? null,
    isCritical: !!apiNode.is_critical,
    totalFloat: apiNode.total_float ?? null,
    freeFloat: apiNode.free_float ?? null,
    baselineStart: apiNode.baseline_start || null,
    baselineFinish: apiNode.baseline_finish || null,
    baselineDurationDays: apiNode.baseline_duration_days ?? null,
    baselineProgressPercent: apiNode.baseline_progress_percent ?? null,
    baselineStartVarianceDays: apiNode.baseline_start_variance_days ?? null,
    baselineFinishVarianceDays: apiNode.baseline_finish_variance_days ?? null,
    baselineProgressVariance: apiNode.baseline_progress_variance ?? null,
    children,
    raw: attachRaw(apiNode, context),
  }
}

export const mapScheduleDependencies = (response) =>
  (response?.dependencies || []).map((d) => ({
    id: d.id,
    predecessorType: d.predecessor_type,
    predecessorId: d.predecessor_id,
    successorType: d.successor_type,
    successorId: d.successor_id,
    dependencyType: d.dependency_type || 'FS',
    lagDays: d.lag_days ?? 0,
    isCritical: !!d.is_critical,
    linkSlack: d.link_slack ?? null,
  }))

export const mapWbsTreeResponse = (
  response,
  { project, phases = [], tasks = [] } = {},
) => {
  if (!response?.tree) return []

  const tasksById = Object.fromEntries(tasks.map((t) => [t.id, t]))
  const phasesById = Object.fromEntries(phases.map((p) => [p.id, p]))
  const itemsById = {}
  phases.forEach((p) => {
    ;(p.items || []).forEach((it) => {
      itemsById[it.id] = it
    })
  })

  const root = mapWbsTreeNode(response.tree, {
    tasksById,
    phasesById,
    itemsById,
    project,
  })
  return [root]
}
