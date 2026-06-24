import { NODE_TYPES } from './buildWbsTree'

/**
 * Thu thập các PATCH cần gửi lên Backend sau khi roll-up.
 *
 * Chính sách đồng bộ (chỉ gửi sau khi logic roll-up đã tính xong):
 *  - ITEM / PHASE : progress_percent + status + start_date + planned_end_date
 *  - TASK cha (có subtask) : progress_percent + status (không đè ngày)
 *  - PROJECT : chỉ overall_progress (ngày hợp đồng do PM quản lý riêng)
 */
export const collectRollupBackendPatches = (tree) => {
  const patches = []

  const walk = (node) => {
    if (node.isRollup && node.entityId) {
      if (node.nodeType === NODE_TYPES.ITEM) {
        patches.push({
          type: 'item',
          id: node.entityId,
          data: {
            progress_percent: node.progressPercent ?? 0,
            status: node.status || 'pending',
            start_date: node.startDate || null,
            planned_end_date: node.finishDate || null,
          },
        })
      } else if (node.nodeType === NODE_TYPES.PHASE) {
        patches.push({
          type: 'phase',
          id: node.entityId,
          data: {
            progress_percent: node.progressPercent ?? 0,
            status: node.status || 'pending',
            start_date: node.startDate || null,
            planned_end_date: node.finishDate || null,
          },
        })
      } else if (node.nodeType === NODE_TYPES.TASK) {
        patches.push({
          type: 'task',
          id: node.entityId,
          data: {
            progress_percent: node.progressPercent ?? 0,
            status: node.status || 'pending',
          },
        })
      } else if (node.nodeType === NODE_TYPES.PROJECT) {
        // Project: chỉ đồng bộ overall_progress, KHÔNG đè ngày hợp đồng
        patches.push({
          type: 'project',
          id: node.entityId,
          data: {
            overall_progress: node.progressPercent ?? 0,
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
