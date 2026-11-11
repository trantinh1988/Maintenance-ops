import dayjs from 'dayjs'

export const EQUIPMENT_STATUS_LABELS = {
  active: 'Hoạt động',
  inactive: 'Ngừng',
  error: 'Lỗi',
  maintenance: 'Bảo trì',
  warranty: 'Còn bảo hành',
}

export const getEquipmentStatusLabel = (status) =>
  EQUIPMENT_STATUS_LABELS[status] || status || '—'

/** Cột xuất — khớp bảng danh sách + danh mục / ghi chú (Excel). */
export const EQUIPMENT_EXPORT_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center', print: true, excel: true },
  { key: 'categoryName', label: 'Danh mục', width: 14, align: 'left', print: true, excel: true },
  { key: 'zoneName', label: 'Khu vực', width: 14, align: 'left', print: true, excel: true },
  { key: 'building_name', label: 'Công trình', width: 18, align: 'left', print: true, excel: true },
  { key: 'system_type_name', label: 'Hệ thống', width: 14, align: 'left', print: true, excel: true },
  { key: 'name', label: 'Tên thiết bị', width: 22, align: 'left', print: true, excel: true },
  { key: 'model', label: 'Model', width: 14, align: 'left', print: true, excel: true },
  { key: 'serial_number', label: 'Serial', width: 14, align: 'left', print: false, excel: true },
  { key: 'quantity', label: 'Số lượng', width: 8, align: 'center', print: true, excel: true },
  { key: 'size', label: 'Kích thước', width: 12, align: 'left', print: true, excel: true },
  { key: 'diameter', label: 'Đường kính', width: 10, align: 'left', print: true, excel: true },
  { key: 'statusLabel', label: 'Tình trạng', width: 12, align: 'center', print: true, excel: true },
  { key: 'notes', label: 'Ghi chú', width: 24, align: 'left', print: false, excel: true },
]

const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true })

const text = (value) => {
  if (value == null || value === '') return ''
  return String(value).trim()
}

/**
 * Chuẩn hóa + sắp xếp danh sách thiết bị để xuất báo cáo.
 * Thứ tự: Danh mục → Khu vực → Công trình → Hệ thống → Tên.
 */
export const normalizeEquipmentRows = (items, resolveZoneCategory) => {
  const rows = (items || []).map((item, index) => {
    const buildingId =
      typeof item.building === 'object' && item.building !== null ? item.building.id : item.building
    const loc = resolveZoneCategory?.(buildingId || item.building) || {
      zoneName: '—',
      categoryName: '—',
    }
    const quantity = Number(item.quantity)
    return {
      id: item.id,
      sourceIndex: index,
      categoryName: text(loc.categoryName) || '—',
      zoneName: text(loc.zoneName) || '—',
      building_name: text(item.building_name) || '—',
      system_type_name: text(item.system_type_name) || '—',
      name: text(item.name) || '—',
      model: text(item.model) || '—',
      serial_number: text(item.serial_number) || '—',
      quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
      size: text(item.size) || '—',
      diameter: text(item.diameter) || '—',
      status: item.status || '',
      statusLabel: getEquipmentStatusLabel(item.status),
      notes: text(item.notes) || '—',
    }
  })

  rows.sort((a, b) => {
    const keys = ['categoryName', 'zoneName', 'building_name', 'system_type_name', 'name', 'model']
    for (const key of keys) {
      const cmp = collator.compare(a[key] || '', b[key] || '')
      if (cmp !== 0) return cmp
    }
    return (a.id || 0) - (b.id || 0)
  })

  return rows.map((row, index) => ({ ...row, stt: index + 1 }))
}

const groupBy = (rows, keyFn) => {
  const map = new Map()
  rows.forEach((row) => {
    const key = keyFn(row) || '—'
    const prev = map.get(key) || { name: key, count: 0, quantity: 0 }
    prev.count += 1
    prev.quantity += row.quantity || 0
    map.set(key, prev)
  })
  return Array.from(map.values()).sort((a, b) => collator.compare(a.name, b.name))
}

/** Tổng hợp khoa học: theo tình trạng / hệ thống / khu vực. */
export const buildEquipmentSummary = (rows = []) => {
  const totalRows = rows.length
  const totalQuantity = rows.reduce((sum, row) => sum + (row.quantity || 0), 0)
  const byStatus = Object.keys(EQUIPMENT_STATUS_LABELS).map((status) => {
    const matched = rows.filter((r) => r.status === status)
    return {
      status,
      label: EQUIPMENT_STATUS_LABELS[status],
      count: matched.length,
      quantity: matched.reduce((sum, r) => sum + (r.quantity || 0), 0),
    }
  }).filter((x) => x.count > 0)

  // Trạng thái lạ (nếu có)
  const known = new Set(Object.keys(EQUIPMENT_STATUS_LABELS))
  const other = rows.filter((r) => r.status && !known.has(r.status))
  if (other.length) {
    byStatus.push({
      status: 'other',
      label: 'Khác',
      count: other.length,
      quantity: other.reduce((sum, r) => sum + (r.quantity || 0), 0),
    })
  }

  return {
    totalRows,
    totalQuantity,
    byStatus,
    bySystem: groupBy(rows, (r) => r.system_type_name),
    byZone: groupBy(rows, (r) => r.zoneName),
    byCategory: groupBy(rows, (r) => r.categoryName),
    generatedAt: dayjs(),
  }
}

export const buildEquipmentKpis = (summary) => {
  const active = summary.byStatus.find((s) => s.status === 'active')
  const error = summary.byStatus.find((s) => s.status === 'error')
  const inactive = summary.byStatus.find((s) => s.status === 'inactive')
  return [
    { label: 'Số dòng', value: String(summary.totalRows) },
    { label: 'Tổng số lượng', value: String(summary.totalQuantity) },
    { label: 'Hoạt động', value: String(active?.count || 0) },
    { label: 'Lỗi', value: String(error?.count || 0) },
    { label: 'Ngừng', value: String(inactive?.count || 0) },
  ]
}

/**
 * @param {object} labels - nhãn đã resolve từ UI filters
 * @returns {{ label: string, value: string }[]}
 */
export const buildEquipmentFilterMeta = (labels = {}) => {
  const items = []
  if (labels.scope === 'selected') {
    items.push({
      label: 'Phạm vi',
      value: `${labels.selectedCount || 0} thiết bị đã chọn`,
    })
  } else if (labels.scope === 'buildings') {
    items.push({
      label: 'Phạm vi',
      value: `${labels.buildings?.length || 0} công trình đã chọn`,
    })
  } else {
    items.push({ label: 'Phạm vi', value: 'Theo bộ lọc hiện tại' })
  }
  if (labels.category) items.push({ label: 'Danh mục', value: labels.category })
  if (labels.zone) items.push({ label: 'Khu vực', value: labels.zone })
  if (labels.buildings?.length) {
    items.push({
      label: 'Công trình',
      value:
        labels.buildings.length <= 3
          ? labels.buildings.join(', ')
          : `${labels.buildings.slice(0, 3).join(', ')} (+${labels.buildings.length - 3})`,
    })
  }
  if (labels.systems?.length) {
    items.push({
      label: 'Hệ thống',
      value:
        labels.systems.length <= 3
          ? labels.systems.join(', ')
          : `${labels.systems.slice(0, 3).join(', ')} (+${labels.systems.length - 3})`,
    })
  }
  if (labels.status) items.push({ label: 'Tình trạng', value: labels.status })
  if (labels.search) items.push({ label: 'Từ khóa', value: labels.search })
  items.push({
    label: 'Ngày xuất',
    value: (labels.generatedAt || dayjs()).format('DD/MM/YYYY HH:mm'),
  })
  return items
}

export const buildEquipmentReportPayload = ({
  items,
  resolveZoneCategory,
  filterLabels = {},
  scope = 'filtered',
}) => {
  const rows = normalizeEquipmentRows(items, resolveZoneCategory)
  const summary = buildEquipmentSummary(rows)
  const metaLabels = {
    ...filterLabels,
    scope: scope === 'selected' || scope === 'buildings' ? scope : 'filtered',
    selectedCount: scope === 'selected' ? rows.length : filterLabels.selectedCount,
    generatedAt: summary.generatedAt,
  }
  return {
    rows,
    summary,
    kpis: buildEquipmentKpis(summary),
    metaItems: buildEquipmentFilterMeta(metaLabels),
    generatedAt: summary.generatedAt,
  }
}

/**
 * Bảng tổng hợp công trình × hệ thống cho báo cáo xuất từ tab "Theo công trình".
 * `rows` = dòng ma trận (equipment-coverage) đã chọn; chỉ giữ hệ thống có ô ở ít nhất một công trình.
 * Ô: số lượng thiết bị · "Thiếu" (có HĐ bảo trì, chưa khai báo thiết bị) · trống.
 */
export const buildCoverageTable = (rows = [], systems = []) => {
  const sortedRows = [...rows].sort(
    (a, b) =>
      collator.compare(a.zone_name || '', b.zone_name || '') ||
      collator.compare(a.building_name || '', b.building_name || ''),
  )
  const usedSystems = systems.filter((s) => sortedRows.some((r) => r.cells?.[s.id]))
  const body = sortedRows.map((r) => ({
    buildingId: r.building_id,
    buildingName: r.building_name || '—',
    zoneName: r.zone_name || '—',
    cells: usedSystems.map((s) => {
      const cell = r.cells?.[s.id]
      if (!cell) return { value: '', kind: 'empty' }
      if (cell.qty) return { value: cell.qty, kind: 'qty' }
      return cell.contract ? { value: 'Thiếu', kind: 'missing' } : { value: '', kind: 'empty' }
    }),
    total: r.total_qty || 0,
    missing: (r.missing || []).join(', '),
  }))
  const systemTotals = usedSystems.map((s) =>
    sortedRows.reduce((sum, r) => sum + (r.cells?.[s.id]?.qty || 0), 0),
  )
  return {
    systems: usedSystems.map((s) => ({ id: s.id, name: s.name })),
    body,
    systemTotals,
    total: body.reduce((sum, r) => sum + r.total, 0),
    missingBuildings: body.filter((r) => r.missing).length,
  }
}
