import { getEquipmentStatusLabel } from './equipmentReportData'

/** Đếm số filter đang active (không tính 'all' / rỗng). */
export const countActiveFilters = (filters = {}) => {
  let count = 0
  if (filters.search?.trim()) count += 1
  if (filters.category) count += 1
  if (filters.zone) count += 1
  if (Array.isArray(filters.building) ? filters.building.length > 0 : !!filters.building) count += 1
  if (Array.isArray(filters.system_type) ? filters.system_type.length > 0 : !!filters.system_type) {
    count += 1
  }
  if (filters.status) count += 1
  return count
}

/**
 * Build chip data for active filters.
 * clearKey / clearValue are used by the UI to call handleFilterChange.
 */
export const buildActiveFilterTags = (
  filters = {},
  { categories = [], zones = [], buildings = [], systemTypes = [] } = {},
) => {
  const tags = []

  if (filters.search?.trim()) {
    tags.push({
      key: 'search',
      label: `Tìm: ${filters.search.trim()}`,
      clearKey: 'search',
      clearValue: '',
    })
  }

  if (filters.category) {
    const name =
      categories.find((c) => String(c.id) === String(filters.category))?.name || filters.category
    tags.push({
      key: 'category',
      label: `Danh mục: ${name}`,
      clearKey: 'category',
      clearValue: null,
    })
  }

  if (filters.zone) {
    const name = zones.find((z) => String(z.id) === String(filters.zone))?.name || filters.zone
    tags.push({
      key: 'zone',
      label: `Khu vực: ${name}`,
      clearKey: 'zone',
      clearValue: null,
    })
  }

  const buildingIds = Array.isArray(filters.building)
    ? filters.building.filter(Boolean)
    : filters.building
      ? [filters.building]
      : []
  buildingIds.forEach((id) => {
    const name = buildings.find((b) => String(b.id) === String(id))?.name || id
    tags.push({
      key: `building-${id}`,
      label: `Công trình: ${name}`,
      clearKey: 'building',
      clearValue: buildingIds.filter((bId) => String(bId) !== String(id)),
    })
  })

  const systemIds = Array.isArray(filters.system_type)
    ? filters.system_type.filter(Boolean)
    : filters.system_type
      ? [filters.system_type]
      : []
  systemIds.forEach((id) => {
    const st = systemTypes.find((s) => String(s.id) === String(id))
    const name = st?.name || st?.code || id
    tags.push({
      key: `system-${id}`,
      label: `Hệ thống: ${name}`,
      clearKey: 'system_type',
      clearValue: systemIds.filter((sId) => String(sId) !== String(id)),
    })
  })

  if (filters.status) {
    tags.push({
      key: 'status',
      label: `Trạng thái: ${getEquipmentStatusLabel(filters.status)}`,
      clearKey: 'status',
      clearValue: null,
    })
  }

  return tags
}

export const STATS_CHIP_COLORS = [
  '#1677ff',
  'var(--c-tx-52c41a)',
  '#722ed1',
  'var(--c-tx-13c2c2)',
  '#fa8c16',
  '#eb2f96',
  '#2f54eb',
  '#faad14',
]

/** Convert statsByCategory map → sorted items for EquipmentStatsStrip. */
export const buildStatsStripItems = (statsByCategory = {}) =>
  Object.entries(statsByCategory)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([category, stat], index) => ({
      key: category,
      label: category,
      total: stat.total,
      active: stat.active,
      inactive: stat.inactive,
      error: stat.error,
      color: STATS_CHIP_COLORS[index % STATS_CHIP_COLORS.length],
    }))
