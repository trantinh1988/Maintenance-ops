import dayjs from 'dayjs'

const placeOf = (items) => {
  const first = items[0] || {}
  return first.building_name || first.project_name || first.purpose_label || '—'
}

const buildBorrowTasks = (borrowMap) =>
  [...borrowMap.entries()].map(([slip, items]) => {
    const sorted = [...items].sort((a, b) => (a.id || 0) - (b.id || 0))
    const openCount = sorted.filter((i) => i.status === 'open').length
    const closedCount = sorted.filter((i) => i.status === 'closed').length
    const checkoutAts = sorted.map((i) => i.checkout_at).filter(Boolean)
    const sortAt = checkoutAts.length
      ? checkoutAts.reduce((min, v) => (v < min ? v : min))
      : sorted[0]?.created_at
    let taskStatus = 'open'
    let statusLabel = 'Đang mượn'
    if (openCount === 0 && closedCount > 0) {
      taskStatus = 'closed'
      statusLabel = 'Đã trả hết'
    } else if (openCount > 0 && closedCount > 0) {
      taskStatus = 'partial'
      statusLabel = `Trả một phần (${closedCount}/${sorted.length})`
    } else if (sorted.some((i) => i.is_overdue)) {
      statusLabel = 'Đang mượn · Quá hạn'
    }
    const first = sorted[0] || {}
    return {
      key: `borrow:${slip}`,
      task_type: 'borrow',
      slip_code: slip,
      destination_type: first.destination_type,
      borrower_name: first.borrower_name,
      place: placeOf(sorted),
      date: sortAt,
      sort_at: sortAt,
      item_count: sorted.length,
      open_count: openCount,
      closed_count: closedCount,
      task_status: taskStatus,
      status_label: statusLabel,
      has_overdue: sorted.some((i) => i.is_overdue),
      location_locked: sorted.some((i) => i.location_locked),
      items: sorted,
    }
  })

const buildReturnTasks = (returnMap) =>
  [...returnMap.entries()].map(([slip, items]) => {
    const sorted = [...items].sort((a, b) => (a.id || 0) - (b.id || 0))
    const returnAts = sorted.map((i) => i.actual_return_at).filter(Boolean)
    const sortAt = returnAts.length
      ? returnAts.reduce((max, v) => (v > max ? v : max))
      : sorted[0]?.updated_at
    const first = sorted[0] || {}
    return {
      key: `return:${slip}`,
      task_type: 'return',
      slip_code: slip,
      borrow_slip_code: first.slip_code || first.code,
      destination_type: first.destination_type,
      borrower_name: first.borrower_name,
      place: placeOf(sorted),
      date: sortAt,
      sort_at: sortAt,
      item_count: sorted.length,
      open_count: 0,
      closed_count: sorted.length,
      task_status: 'closed',
      status_label: 'Đã trả',
      has_overdue: false,
      location_locked: sorted.some((i) => i.location_locked),
      items: sorted,
    }
  })

/**
 * Thứ tự hiển thị theo trạng thái:
 * Đang mượn · Quá hạn → Đang mượn → Trả một phần → Đã trả hết / Đã trả
 */
function taskStatusSortRank(task) {
  if (task.task_status === 'open' && task.has_overdue) return 0
  if (task.task_status === 'open') return 1
  if (task.task_status === 'partial') return 2
  return 3
}

/** Nhóm danh sách dòng mượn/trả thành các "task" theo số phiếu. */
export function groupHistoryTasks(movementHistory, taskTypeFilter) {
  const borrowMap = new Map()
  const returnMap = new Map()

  movementHistory.forEach((r) => {
    const borrowKey = r.slip_code || r.code
    if (borrowKey) {
      if (!borrowMap.has(borrowKey)) {
        borrowMap.set(borrowKey, [])
      }
      borrowMap.get(borrowKey).push(r)
    }
    if (r.status === 'closed' && r.return_slip_code) {
      const rk = r.return_slip_code
      if (!returnMap.has(rk)) {
        returnMap.set(rk, [])
      }
      returnMap.get(rk).push(r)
    }
  })

  const borrowTasks = buildBorrowTasks(borrowMap)
  const returnTasks = buildReturnTasks(returnMap)

  let tasks = []
  if (!taskTypeFilter || taskTypeFilter === 'borrow') {
    tasks = tasks.concat(borrowTasks)
  }
  if (!taskTypeFilter || taskTypeFilter === 'return') {
    tasks = tasks.concat(returnTasks)
  }

  tasks.sort((a, b) => {
    const rankDiff = taskStatusSortRank(a) - taskStatusSortRank(b)
    if (rankDiff !== 0) return rankDiff
    const ta = a.sort_at ? dayjs(a.sort_at).valueOf() : 0
    const tb = b.sort_at ? dayjs(b.sort_at).valueOf() : 0
    return tb - ta
  })
  return tasks
}
