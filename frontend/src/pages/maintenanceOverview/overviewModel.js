/**
 * Logic thuần cho Tổng quan Quản lý bảo trì: nhãn, tông màu, đường dẫn.
 * Số liệu do backend tính (services/maintenance_overview.py). Ngày bắt đầu đợt trên kế hoạch là ngày đến hạn:
 * Quá hạn = đã qua ngày đó mà đợt chưa làm; Tới hạn = còn ≤ 20 ngày.
 */
import { TONE } from '../../theme'

export const toneColor = (tone) => (TONE[tone] || TONE.neutral).color

/** Trạng thái bảo trì của một công trình / hệ thống — thứ tự = mức cần xem trước */
export const STATE_META = {
  overdue: { label: 'Quá hạn', tone: 'danger', hint: 'Đã qua ngày bắt đầu đợt (ngày đến hạn) mà chưa làm' },
  due: { label: 'Tới hạn', tone: 'warning', hint: 'Còn ≤ 20 ngày tới ngày bắt đầu đợt' },
  in_progress: { label: 'Đang làm', tone: 'info', hint: 'Đợt đang thực hiện' },
  ok: { label: 'Chưa tới hạn', tone: 'success', hint: 'Đợt kế tiếp còn hơn 20 ngày' },
  complete: { label: 'Đủ đợt HĐ', tone: 'neutral', hint: 'Đã làm hết các đợt của hợp đồng' },
}

export const STATE_SEGMENTS = Object.entries(STATE_META).map(([key, m]) => ({ key, label: m.label, tone: m.tone }))

export const ROUND_SEGMENTS = [
  { key: 'done', label: 'Đã xong', tone: 'success' },
  { key: 'in_progress', label: 'Đang làm', tone: 'info' },
  { key: 'planned', label: 'Chưa làm', tone: 'neutral' },
]

export function formatDays(days, { pastLabel = 'Quá', futureLabel = 'Còn' } = {}) {
  if (days == null) return '—'
  if (days < 0) return `${pastLabel} ${Math.abs(days)} ngày`
  if (days === 0) return 'Hôm nay'
  return `${futureLabel} ${days} ngày`
}

export function daysTone(days) {
  if (days == null) return 'neutral'
  if (days < 0) return 'danger'
  if (days <= 7) return 'warning'
  return 'neutral'
}

export function formatDate(iso) {
  if (!iso) return '—'
  const [y, m, d] = String(iso).slice(0, 10).split('-')
  return d && m && y ? `${d}/${m}/${y}` : iso
}

/**
 * Đường dẫn trang đích. `target`: plans | reports | buildings | dispatch.
 * Trang Kế hoạch nhận ?tab=&operating_year=&month= và các bộ lọc trong `query`.
 */
export function buildPath(target, query = {}, { year, month } = {}) {
  const params = new URLSearchParams()
  const base = {
    plans: '/maintenance/projects',
    reports: '/maintenance/reports',
    buildings: '/buildings/list',
    dispatch: '/assignments/add',
    equipment: '/equipment',
  }[target] || '/maintenance/projects'
  if (target === 'plans' && year) params.set('operating_year', String(year))
  if ((target === 'plans' || target === 'reports') && month && !['due', 'overdue', 'owed'].includes(query.tab)) {
    params.set('month', String(month))
  }
  if (target === 'reports' && year) params.set('year', String(year))
  Object.entries(query || {}).forEach(([k, v]) => {
    if (v != null && v !== '') params.set(k, String(v))
  })
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

/** Mở công trình trên trang Công trình bảo trì (chọn sẵn và mở chi tiết) */
export function buildingPath(row) {
  if (!row?.building_id || !row.category_id || !row.zone_id) return '/buildings/list'
  return `/buildings/list?category=${row.category_id}&zone=${row.zone_id}&building=${row.building_id}&detail=1`
}

export function percent(n, d) {
  return d ? Math.round((n * 100) / d) : 0
}
