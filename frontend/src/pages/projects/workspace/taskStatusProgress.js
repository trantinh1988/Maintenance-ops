/**
 * Đồng bộ Trạng thái ↔ Tiến độ (%) cho Task/Subtask.
 */
export const applyTaskStatusProgressSync = (
  { status, progress_percent },
  { fromProgress = false, fromStatus = false } = {}
) => {
  const result = {
    status: status ?? 'pending',
    progress_percent: Math.min(100, Math.max(0, Number(progress_percent) || 0)),
  }

  const applyFromProgress = () => {
    if (result.progress_percent >= 100) {
      result.progress_percent = 100
      result.status = 'completed'
    } else if (result.progress_percent > 0 && result.progress_percent < 100) {
      result.status = 'in_progress'
    }
  }

  const applyFromStatus = () => {
    if (result.status === 'completed') {
      result.progress_percent = 100
    }
  }

  if (fromStatus && !fromProgress) {
    applyFromStatus()
  } else if (fromProgress && !fromStatus) {
    applyFromProgress()
  } else {
    applyFromStatus()
    applyFromProgress()
  }

  return result
}

/** Gộp patch inline/modal với giá trị hiện tại của node */
export const buildSyncedTaskPatch = (node, field, value) => {
  if (field === 'assignee_ids') return { assignee_ids: value }
  if (field === 'name') return { name: value }
  if (field === 'start_date') return { start_date: value }
  if (field === 'due_date') return { due_date: value }
  if (field === 'planned_effort') return { planned_effort: value, weight_override: false }

  const status = field === 'status' ? value : node.raw?.status ?? node.status
  const progress =
    field === 'progress_percent' ? value : node.raw?.progress_percent ?? node.progressPercent ?? 0

  if (field === 'status') {
    return applyTaskStatusProgressSync(
      { status, progress_percent: progress },
      { fromStatus: true }
    )
  }
  if (field === 'progress_percent') {
    return applyTaskStatusProgressSync(
      { status, progress_percent: progress },
      { fromProgress: true }
    )
  }

  return { [field]: value }
}
