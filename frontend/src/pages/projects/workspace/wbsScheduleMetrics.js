/**
 * Chỉ số lịch đơn giản cho Bảng tiến độ (So với lịch / Đường găng).
 * Hiện cùng Δ / CTP / FT / FTD khi bật «Chỉ số nâng cao».
 */

import { NODE_TYPES } from './buildWbsTree'

export const SCHEDULE_VARIANCE_THRESHOLD = 5

export const WBS_ADVANCED_METRICS_STORAGE_KEY = 'mo:wbs-advanced-metrics'

export const readStoredWbsAdvancedMetrics = () => {
  try {
    return sessionStorage.getItem(WBS_ADVANCED_METRICS_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export const writeStoredWbsAdvancedMetrics = (enabled) => {
  try {
    sessionStorage.setItem(WBS_ADVANCED_METRICS_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    /* ignore */
  }
}

/**
 * @returns {{ key: 'ahead'|'behind'|'on_track'|'empty', label: string, color: string, variance: number|null }}
 */
export const formatScheduleVarianceSimple = (variancePercent, { threshold = SCHEDULE_VARIANCE_THRESHOLD } = {}) => {
  if (variancePercent == null || Number.isNaN(Number(variancePercent))) {
    return { key: 'empty', label: '—', color: '#bfbfbf', variance: null }
  }
  const v = Number(variancePercent)
  if (Math.abs(v) <= threshold) {
    return { key: 'on_track', label: 'Đúng lịch', color: 'var(--app-gray-8)', variance: v }
  }
  if (v < 0) {
    return { key: 'behind', label: `Chậm ${Math.abs(v)} điểm`, color: 'var(--c-tx-cf1322)', variance: v }
  }
  return { key: 'ahead', label: `Vượt ${v} điểm`, color: 'var(--c-tx-389e0d)', variance: v }
}

/** Gợi ý cách tổng hợp % — suy luận từ dữ liệu con (khớp thứ tự backend). */
export const inferRollupStrategyLabel = (node) => {
  const children = (node?.children || []).filter(
    (c) => c.nodeType !== NODE_TYPES.VIRTUAL
  )
  if (!children.length) return null
  if (children.every((c) => Number(c.weight || 0) > 0)) return 'theo trọng số'
  if (children.some((c) => Number(c.plannedEffort || 0) > 0)) return 'theo nỗ lực KH'
  if (children.some((c) => Number(c.durationDays || 0) > 0)) return 'theo số ngày'
  return 'trung bình'
}

export const formatRollupProgressTooltip = (node) => {
  const strategy = inferRollupStrategyLabel(node)
  const taskCount = node?.totalTaskCount ?? node?.taskCount
  const childCount = (node?.children || []).filter((c) => c.nodeType !== NODE_TYPES.VIRTUAL).length
  const parts = []
  if (taskCount != null && taskCount > 0) {
    parts.push(`Tổng hợp từ ${taskCount} công việc`)
  } else if (childCount > 0) {
    parts.push(`Tổng hợp từ ${childCount} mục con`)
  } else {
    parts.push('Tổng hợp từ các cấp bên dưới')
  }
  if (strategy) parts.push(strategy)
  return parts.join(' · ')
}

/** Tooltip «So với lịch» — gộp thông tin Theo lịch (planned %). */
export const formatScheduleCompareTooltip = (node) => {
  const done = node?.progressPercent ?? 0
  const planned = node?.plannedProgress ?? 0
  const variance = node?.variancePercent
  const variancePart =
    variance == null || Number.isNaN(Number(variance))
      ? ''
      : `\nLệch: ${Number(variance) > 0 ? '+' : ''}${Number(variance)} điểm (Đã xong − Theo lịch)`
  return `Theo lịch đến hôm nay: ${planned}%\nĐã xong: ${done}%${variancePart}`
}

/**
 * Đường găng / dư địa — chỉ cấp công việc.
 * @returns {{ key: 'critical'|'slack'|'empty', label: string, color: string }}
 */
export const formatCriticalPathSimple = (node) => {
  const isTask = node?.nodeType === 'task' || node?.nodeType === 'subtask'
  if (!isTask) {
    return { key: 'empty', label: '—', color: '#bfbfbf' }
  }
  if (node.isCritical || (node.totalFloat != null && Number(node.totalFloat) <= 0)) {
    return { key: 'critical', label: 'Có', color: 'var(--c-tx-cf1322)' }
  }
  if (node.totalFloat != null && Number(node.totalFloat) > 0) {
    return {
      key: 'slack',
      label: `Còn ${Number(node.totalFloat)} ngày`,
      color: 'var(--app-gray-8)',
    }
  }
  return { key: 'empty', label: '—', color: '#bfbfbf' }
}
