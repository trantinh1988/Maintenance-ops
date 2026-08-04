/**
 * Chỉ số lịch đơn giản cho Bảng tiến độ (mặc định).
 * Chế độ nâng cao vẫn dùng Δ / CTP / FT / FTD gốc.
 */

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
    return { key: 'on_track', label: 'Đúng KH', color: '#595959', variance: v }
  }
  if (v < 0) {
    return { key: 'behind', label: `Chậm ${Math.abs(v)}%`, color: '#cf1322', variance: v }
  }
  return { key: 'ahead', label: `Vượt ${v}%`, color: '#389e0d', variance: v }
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
    return { key: 'critical', label: 'Có', color: '#cf1322' }
  }
  if (node.totalFloat != null && Number(node.totalFloat) > 0) {
    return {
      key: 'slack',
      label: `Còn ${Number(node.totalFloat)} ngày`,
      color: '#595959',
    }
  }
  return { key: 'empty', label: '—', color: '#bfbfbf' }
}
