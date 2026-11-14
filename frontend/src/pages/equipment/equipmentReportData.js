import dayjs from 'dayjs'

export const EQUIPMENT_STATUS_LABELS = {
  active: 'Hoạt động',
  inactive: 'Ngừng',
  error: 'Lỗi',
  maintenance: 'Bảo trì',
  warranty: 'Còn bảo hành',
}

/** Tông màu trạng thái thiết bị (StatusTag) — đỏ = lỗi, cam = đang bảo trì, xám = ngừng. */
export const EQUIPMENT_STATUS_TONE = {
  active: 'success',
  error: 'danger',
  maintenance: 'warning',
  warranty: 'info',
  inactive: 'neutral',
}

export const EQUIPMENT_STATUS_OPTIONS = Object.entries(EQUIPMENT_STATUS_LABELS).map(([value, label]) => ({
  value,
  label,
}))

export const getEquipmentStatusLabel = (status) =>
  EQUIPMENT_STATUS_LABELS[status] || status || '—'

export const getEquipmentStatusTone = (status) => EQUIPMENT_STATUS_TONE[status] || 'neutral'

/** Thông số gọn: "100x100mm · Ø 50mm" (trống = ''). */
export const equipmentSpecText = (item) =>
  [item?.size ? String(item.size).trim() : '', item?.diameter ? `Ø ${String(item.diameter).trim()}` : '']
    .filter(Boolean)
    .join(' · ')

/**
 * Chỉ mục công trình → { zoneName, categoryName } từ cây Danh mục → Khu vực → Công trình.
 * Tính một lần cho cả trang (bảng, mobile, chi tiết, xuất báo cáo).
 */
export const buildBuildingIndex = (tree = []) => {
  const index = new Map()
  const walk = (nodes, categoryName, zoneName) => {
    ;(nodes || []).forEach((node) => {
      if (!node) return
      if (node.building_type === 'building') {
        index.set(String(node.id), {
          id: node.id,
          name: node.name,
          zoneName: zoneName || null,
          categoryName: categoryName || null,
        })
        return
      }
      const nextCategory = node.building_type === 'category' ? node.name : categoryName
      const nextZone = node.building_type === 'zone' ? node.name : zoneName
      walk(node.children, nextCategory, nextZone)
    })
  }
  walk(tree, null, null)
  return index
}

/**
 * Cột xuất. Excel = bảng phẳng đủ cột (lọc / sắp xếp được);
 * In / PDF = gom theo công trình (dòng tiêu đề nhóm), nên bỏ cột Khu vực / Công trình.
 */
export const EQUIPMENT_EXPORT_COLUMNS = [
  { key: 'stt', label: 'STT', width: 6, align: 'center', print: true, excel: true },
  { key: 'zoneName', label: 'Khu vực', width: 16, align: 'left', print: false, excel: true },
  { key: 'building_name', label: 'Công trình', width: 28, align: 'left', print: false, excel: true },
  { key: 'system_type_name', label: 'Hệ thống', width: 16, align: 'left', print: true, excel: true, printWidth: '14%' },
  { key: 'name', label: 'Tên thiết bị', width: 30, align: 'left', print: true, excel: true, printWidth: '26%' },
  { key: 'model', label: 'Model', width: 18, align: 'left', print: true, excel: true, printWidth: '14%' },
  { key: 'serial_number', label: 'Serial', width: 16, align: 'left', print: true, excel: true, printWidth: '11%' },
  { key: 'quantity', label: 'SL', width: 7, align: 'center', print: true, excel: true, printWidth: '5%' },
  { key: 'size', label: 'Kích thước', width: 12, align: 'left', print: false, excel: true },
  { key: 'diameter', label: 'Đường kính', width: 11, align: 'left', print: false, excel: true },
  { key: 'spec', label: 'Thông số', width: 16, align: 'left', print: true, excel: false, printWidth: '11%' },
  { key: 'statusLabel', label: 'Tình trạng', width: 13, align: 'center', print: true, excel: true, printWidth: '9%' },
  { key: 'notes', label: 'Ghi chú', width: 30, align: 'left', print: false, excel: true },
]

const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true })

const text = (value) => {
  if (value == null || value === '') return ''
  return String(value).trim()
}

/**
 * Chuẩn hóa + sắp xếp danh sách thiết bị để xuất báo cáo.
 * Thứ tự: Khu vực → Công trình → Hệ thống → Tên (khớp nhóm theo công trình khi in).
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
      spec: equipmentSpecText(item) || '—',
      buildingKey: String(buildingId ?? item.building_name ?? ''),
      status: item.status || '',
      statusLabel: getEquipmentStatusLabel(item.status),
      notes: text(item.notes) || '—',
    }
  })

  rows.sort((a, b) => {
    const keys = ['zoneName', 'building_name', 'system_type_name', 'name', 'model']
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
    byBuilding: groupRowsByBuilding(rows).map((g) => ({
      name: g.name,
      zoneName: g.zoneName,
      count: g.rows.length,
      quantity: g.quantity,
      attention: g.rows.filter((r) => r.status === 'error' || r.status === 'maintenance').length,
    })),
    generatedAt: dayjs(),
  }
}

export const buildEquipmentKpis = (summary) => {
  const count = (status) => summary.byStatus.find((s) => s.status === status)?.count || 0
  const vn = (n) => Number(n || 0).toLocaleString('vi-VN')
  return [
    { label: 'Tổng số lượng', value: vn(summary.totalQuantity) },
    { label: 'Dòng khai báo', value: vn(summary.totalRows) },
    { label: 'Công trình', value: vn(summary.byBuilding.length) },
    { label: 'Hệ thống', value: vn(summary.bySystem.length) },
    { label: 'Lỗi / bảo trì', value: vn(count('error') + count('maintenance')) },
  ]
}

/** Gom dòng (đã sắp) theo công trình, giữ thứ tự xuất hiện — dùng cho bản in. */
export const groupRowsByBuilding = (rows = []) => {
  const groups = []
  const byKey = new Map()
  rows.forEach((row) => {
    const key = row.buildingKey || row.building_name
    let group = byKey.get(key)
    if (!group) {
      group = { key, name: row.building_name, zoneName: row.zoneName, rows: [], quantity: 0 }
      byKey.set(key, group)
      groups.push(group)
    }
    group.rows.push(row)
    group.quantity += row.quantity || 0
  })
  return groups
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
