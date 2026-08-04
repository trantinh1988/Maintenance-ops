import { NODE_TYPES } from './buildWbsTree'

export const GANTT_VIEW_MODES = {
  overview: { key: 'overview', label: 'Tổng quan', zoomPreset: 'week' },
  detail: { key: 'detail', label: 'Chi tiết', zoomPreset: 'day' },
}

export const GANTT_VIEW_MODE_STORAGE_KEY = 'mo:gantt-view-mode'
export const GANTT_SHOW_STAFFING_STORAGE_KEY = 'mo:gantt-show-staffing'
export const DEFAULT_GANTT_VIEW_MODE = 'overview'

/** Expand project + phases only — items visible, tasks hidden. */
export const collectOverviewExpandKeys = (nodes) => {
  const keys = []
  const walk = (list) => {
    list.forEach((node) => {
      if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) return
      if (!node.children?.length) return
      keys.push(node.key)
      if (node.nodeType === NODE_TYPES.PROJECT || node.nodeType === NODE_TYPES.PHASE) {
        walk(node.children)
      }
    })
  }
  walk(nodes)
  return keys
}

export const readStoredGanttViewMode = () => {
  try {
    const raw = sessionStorage.getItem(GANTT_VIEW_MODE_STORAGE_KEY)
    if (raw && GANTT_VIEW_MODES[raw]) return raw
  } catch {
    /* ignore */
  }
  return DEFAULT_GANTT_VIEW_MODE
}

export const writeStoredGanttViewMode = (mode) => {
  try {
    if (GANTT_VIEW_MODES[mode]) {
      sessionStorage.setItem(GANTT_VIEW_MODE_STORAGE_KEY, mode)
    }
  } catch {
    /* ignore */
  }
}

export const readStoredGanttShowStaffing = () => {
  try {
    return sessionStorage.getItem(GANTT_SHOW_STAFFING_STORAGE_KEY) === '1'
  } catch {
    /* ignore */
  }
  return false
}

export const writeStoredGanttShowStaffing = (show) => {
  try {
    sessionStorage.setItem(GANTT_SHOW_STAFFING_STORAGE_KEY, show ? '1' : '0')
  } catch {
    /* ignore */
  }
}

/** Horizontal scroll offset to center today marker in viewport. */
export const calcScrollLeftForToday = (todayPosPercent, chartWidth, viewportWidth) => {
  if (todayPosPercent == null || chartWidth <= 0) return null
  const todayPx = (todayPosPercent / 100) * chartWidth
  const target = todayPx - viewportWidth / 2
  const maxScroll = Math.max(0, chartWidth - viewportWidth)
  return Math.min(Math.max(0, target), maxScroll)
}

export const GANTT_LEGEND_ITEMS = [
  { key: 'project', label: 'Dự án', className: 'legend-project' },
  { key: 'phase', label: 'Giai đoạn', className: 'legend-phase' },
  { key: 'pending', label: 'Chưa bắt đầu', className: 'legend-pending' },
  { key: 'in_progress', label: 'Đang làm', className: 'legend-in-progress' },
  { key: 'completed', label: 'Hoàn thành', className: 'legend-completed' },
  { key: 'overdue', label: 'Quá hạn', className: 'legend-overdue' },
  { key: 'critical', label: 'Đường găng', className: 'legend-critical' },
  { key: 'dep-critical', label: 'Liên kết găng', className: 'legend-dep-critical' },
  { key: 'baseline', label: 'Mốc chuẩn', className: 'legend-baseline' },
  { key: 'baseline-delayed', label: 'Trễ mốc chuẩn', className: 'legend-baseline-delayed' },
  { key: 'today', label: 'Hôm nay', className: 'legend-today' },
]
