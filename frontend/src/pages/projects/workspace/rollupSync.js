import { NODE_TYPES } from './buildWbsTree'

/**
 * Thu thập các PATCH cần gửi lên Backend sau khi roll-up.
 *
 * Chính sách đồng bộ:
 *  - ITEM / PHASE : PATCH cả progress_percent + start_date + planned_end_date
 *    (ngày của Item/Phase được dẫn xuất từ các task con — rollup là nguồn tin cậy).
 *  - TASK cha (có subtask) : chỉ PATCH progress_percent, KHÔNG đè ngày
 *    (ngày task do người dùng nhập trực tiếp).
 *  - PROJECT : chỉ PATCH overall_progress, KHÔNG đè start_date / planned_end_date
 *    (ngày dự án do PM đặt theo hợp đồng, không phải tính từ task).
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
            start_date: node.startDate || null,
            planned_end_date: node.finishDate || null,
          },
        })
      } else if (node.nodeType === NODE_TYPES.TASK) {
        // Task cha: chỉ đồng bộ tiến độ, không đè ngày do người dùng nhập
        patches.push({
          type: 'task',
          id: node.entityId,
          data: {
            progress_percent: node.progressPercent ?? 0,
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
