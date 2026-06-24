import { NODE_TYPES } from './buildWbsTree'

const rollupPayload = (node) => ({
  progress_percent: node.progressPercent ?? 0,
  start_date: node.startDate || null,
  planned_end_date: node.finishDate || null,
})

/** Thu thập các PATCH cần gửi lên Backend sau khi roll-up */
export const collectRollupBackendPatches = (tree) => {
  const patches = []

  const walk = (node) => {
    if (node.isRollup && node.entityId) {
      if (node.nodeType === NODE_TYPES.ITEM) {
        patches.push({ type: 'item', id: node.entityId, data: rollupPayload(node) })
      } else if (node.nodeType === NODE_TYPES.PHASE) {
        patches.push({ type: 'phase', id: node.entityId, data: rollupPayload(node) })
      } else if (node.nodeType === NODE_TYPES.TASK) {
        patches.push({
          type: 'task',
          id: node.entityId,
          data: {
            progress_percent: node.progressPercent ?? 0,
            start_date: node.startDate || null,
            due_date: node.finishDate || null,
          },
        })
      } else if (node.nodeType === NODE_TYPES.PROJECT) {
        patches.push({
          type: 'project',
          id: node.entityId,
          data: {
            overall_progress: node.progressPercent ?? 0,
            start_date: node.startDate || null,
            planned_end_date: node.finishDate || null,
          },
        })
      }
    }
    node.children?.forEach(walk)
  }

  if (tree?.[0]) walk(tree[0])
  return patches
}

/** Gửi tất cả patch roll-up lên Backend */
export const applyRollupBackendPatches = async (patches, handlers) => {
  const { patchItem, patchPhase, patchTask, patchProject } = handlers
  for (const p of patches) {
    if (p.type === 'item') await patchItem(p.id, p.data)
    else if (p.type === 'phase') await patchPhase(p.id, p.data)
    else if (p.type === 'task') await patchTask(p.id, p.data)
    else if (p.type === 'project') await patchProject(p.id, p.data)
  }
}
