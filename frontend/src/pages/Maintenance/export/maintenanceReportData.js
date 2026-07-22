import dayjs from 'dayjs'
import { EXPORT_FILENAMES } from '../constants'
import {
  formatDueDaysLabel,
  getMaintenanceScheduleStatus,
  sortOverdueItemsByExpectedDate,
} from '../utils'

export const PLAN_BATCH_STATUS_LABELS = {
  planned: 'Chưa làm',
  in_progress: 'Đang làm',
  done: 'Đã xong',
}

export const REPORT_TITLES = {
  buildings: 'BÁO CÁO DANH SÁCH CÔNG TRÌNH BẢO TRÌ',
  plan: 'THỐNG KÊ BẢO TRÌ THEO ĐỢT',
  due: 'BÁO CÁO DANH SÁCH BẢO TRÌ TỚI HẠN',
  overdue: 'BÁO CÁO DANH SÁCH BẢO TRÌ QUÁ HẠN',
}

export const REPORT_FILENAMES = {
  buildings: EXPORT_FILENAMES.BUILDINGS,
  plan: EXPORT_FILENAMES.PLAN,
  due: EXPORT_FILENAMES.DUE,
  overdue: EXPORT_FILENAMES.OVERDUE,
}

const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true })

const text = (value, fallback = '—') => {
  if (value == null || value === '') return fallback
  const s = String(value).trim()
  return s || fallback
}

const fmtDate = (value, empty = '—') => {
  if (!value) return empty
  const d = dayjs(value)
  return d.isValid() ? d.format('DD/MM/YYYY') : empty
}

export const countUniqueBuildings = (rows) => {
  const set = new Set()
  ;(rows || []).forEach((row) => {
    const name = String(row?.building_name || '').trim()
    if (name && name !== '—') set.add(name)
  })
  return set.size
}

/** Meta bộ lọc chung cho header báo cáo. */
export const buildMaintenanceFilterMeta = (labels = {}) => {
  const items = []
  if (labels.operatingYear != null && labels.operatingYear !== '' && labels.operatingYear !== 'all') {
    items.push({ label: 'Năm vận hành', value: String(labels.operatingYear) })
  } else if (labels.operatingYear === 'all') {
    items.push({ label: 'Năm vận hành', value: 'Tất cả' })
  }
  if (labels.scope) items.push({ label: 'Phạm vi', value: labels.scope })
  if (labels.batchTab) items.push({ label: 'Đợt', value: labels.batchTab })
  if (labels.month) items.push({ label: 'Tháng', value: `Tháng ${labels.month}` })
  if (labels.category) items.push({ label: 'Danh mục', value: labels.category })
  if (labels.zone) items.push({ label: 'Khu vực', value: labels.zone })
  if (labels.buildings?.length) {
    const list = labels.buildings
    items.push({
      label: 'Công trình',
      value: list.length <= 3 ? list.join(', ') : `${list.slice(0, 3).join(', ')} (+${list.length - 3})`,
    })
  }
  if (labels.systems?.length) {
    const list = labels.systems
    items.push({
      label: 'Hệ thống',
      value: list.length <= 3 ? list.join(', ') : `${list.slice(0, 3).join(', ')} (+${list.length - 3})`,
    })
  }
  if (labels.status) items.push({ label: 'Trạng thái', value: labels.status })
  if (labels.cycle) items.push({ label: 'Chu kỳ', value: labels.cycle })
  if (labels.overdueBucket) items.push({ label: 'Mức quá hạn', value: labels.overdueBucket })
  if (labels.search) items.push({ label: 'Từ khóa', value: labels.search })
  items.push({
    label: 'Ngày xuất',
    value: (labels.generatedAt || dayjs()).format('DD/MM/YYYY HH:mm'),
  })
  return items
}

const groupBy = (rows, keyFn) => {
  const map = new Map()
  rows.forEach((row) => {
    const key = keyFn(row) || '—'
    const prev = map.get(key) || { name: key, count: 0 }
    prev.count += 1
    map.set(key, prev)
  })
  return Array.from(map.values()).sort((a, b) => collator.compare(a.name, b.name))
}

// ─── Buildings ────────────────────────────────────────────────────────────────

export const BUILDINGS_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center' },
  { key: 'category_name', label: 'Danh mục', width: 14 },
  { key: 'zone_name', label: 'Khu vực', width: 14 },
  { key: 'building_name', label: 'Công trình', width: 20 },
  { key: 'system_type_name', label: 'Hệ thống', width: 14 },
  { key: 'cycleLabel', label: 'Chu kỳ', width: 10, align: 'center' },
  { key: 'contractStart', label: 'Ngày bắt đầu HĐ', width: 14, align: 'center' },
  { key: 'contractEnd', label: 'Ngày hết hạn HĐ', width: 14, align: 'center' },
  { key: 'statusLabel', label: 'Trạng thái', width: 14, align: 'center' },
]

export const normalizeBuildingsRows = (items, { activeContractKeys } = {}) => {
  const rows = (items || []).map((item, index) => {
    const status = getMaintenanceScheduleStatus(item, activeContractKeys)
    return {
      id: item.id,
      sourceIndex: index,
      category_name: text(item.category_name),
      zone_name: text(item.zone_name),
      building_name: text(item.building_name),
      system_type_name: text(item.system_type_name),
      cycleLabel: item.cycle_months != null ? `${item.cycle_months} tháng` : '—',
      contractStart: fmtDate(item.last_maintenance_date, 'Chưa có'),
      contractEnd: fmtDate(item.next_maintenance_date),
      status: status.key,
      statusLabel: status.label,
    }
  })

  rows.sort((a, b) => {
    for (const key of ['category_name', 'zone_name', 'building_name', 'system_type_name']) {
      const cmp = collator.compare(a[key] || '', b[key] || '')
      if (cmp !== 0) return cmp
    }
    return (a.id || 0) - (b.id || 0)
  })

  return rows.map((row, i) => ({ ...row, stt: i + 1 }))
}

// ─── Plan batches ─────────────────────────────────────────────────────────────

export const PLAN_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center' },
  { key: 'category_name', label: 'Danh mục', width: 14 },
  { key: 'zone_name', label: 'Khu vực', width: 14 },
  { key: 'building_name', label: 'Công trình', width: 18 },
  { key: 'system_type_name', label: 'Hệ thống', width: 14 },
  { key: 'dotLabel', label: 'Đợt', width: 8, align: 'center' },
  { key: 'startDate', label: 'Ngày bắt đầu', width: 12, align: 'center' },
  { key: 'endDate', label: 'Ngày kết thúc', width: 12, align: 'center' },
  { key: 'statusLabel', label: 'Trạng thái', width: 12, align: 'center' },
]

export const sortPlanBatches = (items, { isAllDotsBatchView = false } = {}) => {
  const arr = Array.isArray(items) ? [...items] : []
  arr.sort((a, b) => {
    if (isAllDotsBatchView) {
      const dA = a.ngay_bat_dau ? dayjs(a.ngay_bat_dau) : null
      const dB = b.ngay_bat_dau ? dayjs(b.ngay_bat_dau) : null
      const validA = dA && dA.isValid()
      const validB = dB && dB.isValid()
      if (validA && validB) {
        const dateDiff = dA.valueOf() - dB.valueOf()
        if (dateDiff !== 0) return dateDiff
      } else if (validA && !validB) return -1
      else if (!validA && validB) return 1
    } else {
      const cmpName = collator.compare(a.building_name || '', b.building_name || '')
      if (cmpName !== 0) return cmpName
      const dA = a.ngay_bat_dau ? dayjs(a.ngay_bat_dau) : null
      const dB = b.ngay_bat_dau ? dayjs(b.ngay_bat_dau) : null
      const validA = dA && dA.isValid()
      const validB = dB && dB.isValid()
      if (validA && validB) return dA.valueOf() - dB.valueOf()
      if (validA && !validB) return -1
      if (!validA && validB) return 1
    }
    return collator.compare(a.building_name || '', b.building_name || '')
  })
  return arr
}

export const normalizePlanRows = (items, { isAllDotsBatchView = false, resolveCategoryName, resolveZoneName } = {}) => {
  const sorted = sortPlanBatches(items, { isAllDotsBatchView })
  return sorted.map((item, index) => {
    const buildingId = item.building_id ?? item.building
    const categoryName =
      item.category_name ||
      (resolveCategoryName ? resolveCategoryName(buildingId) : null) ||
      ''
    const zoneName =
      item.zone_name ||
      (resolveZoneName ? resolveZoneName(buildingId) : null) ||
      ''
    return {
      id: item.id || `${item.schedule_id}-${item.so_thu_tu_dot}`,
      stt: index + 1,
      category_name: text(categoryName),
      zone_name: text(zoneName),
      building_name: text(item.building_name),
      system_type_name: text(item.system_type_name),
      dotLabel: item.so_thu_tu_dot != null ? `Đợt ${item.so_thu_tu_dot}` : '—',
      startDate: fmtDate(item.ngay_bat_dau),
      endDate: fmtDate(item.ngay_ket_thuc),
      status: item.trang_thai || '',
      statusLabel: PLAN_BATCH_STATUS_LABELS[item.trang_thai] || text(item.trang_thai),
    }
  })
}

// ─── Due ──────────────────────────────────────────────────────────────────────

export const DUE_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center' },
  { key: 'category_name', label: 'Danh mục', width: 14 },
  { key: 'zone_name', label: 'Khu vực', width: 14 },
  { key: 'building_name', label: 'Công trình', width: 18 },
  { key: 'prevBatchDate', label: 'Ngày bảo trì (Đợt cũ)', width: 14, align: 'center' },
  { key: 'dueDateLabel', label: 'Ngày đến hạn (Đợt tiếp theo)', width: 22 },
  { key: 'system_type_name', label: 'Hệ thống', width: 14 },
]

const getDueDateSortValue = (record) => {
  if (record?.ngay_toi_han && dayjs(record.ngay_toi_han).isValid()) {
    return dayjs(record.ngay_toi_han)
  }
  if (record?.ngay_bat_dau_dot_cu && dayjs(record.ngay_bat_dau_dot_cu).isValid()) {
    const cycleMonths = record.chu_ky_thang || record.cycle_months || 3
    return dayjs(record.ngay_bat_dau_dot_cu).add(cycleMonths, 'month')
  }
  return null
}

const formatDueDateLabel = (record) => {
  let dateStr = '—'
  if (record?.ngay_toi_han) {
    dateStr = fmtDate(record.ngay_toi_han)
  } else if (record?.ngay_bat_dau_dot_cu) {
    const cycleMonths = record.chu_ky_thang || record.cycle_months || 3
    dateStr = dayjs(record.ngay_bat_dau_dot_cu).add(cycleMonths, 'month').format('DD/MM/YYYY')
  }
  if (dateStr === '—') return '—'
  if (record?.daysUntil !== undefined && record?.daysUntil !== null) {
    return `${dateStr} - ${formatDueDaysLabel(record.daysUntil)}`
  }
  return dateStr
}

export const sortDueItems = (items) => {
  const list = Array.isArray(items) ? [...items] : []
  list.sort((a, b) => {
    const dA = getDueDateSortValue(a)
    const dB = getDueDateSortValue(b)
    const validA = dA && dA.isValid()
    const validB = dB && dB.isValid()
    if (validA && validB) {
      const dateDiff = dA.valueOf() - dB.valueOf()
      if (dateDiff !== 0) return dateDiff
    } else if (validA && !validB) return -1
    else if (!validA && validB) return 1
    return collator.compare(a.building_name || '', b.building_name || '')
  })
  return list
}

export const normalizeDueRows = (items) =>
  sortDueItems(items).map((item, index) => ({
    id: item.id || `${item.schedule_id}-${item.building_id}`,
    stt: index + 1,
    category_name: text(item.category_name),
    zone_name: text(item.zone_name),
    building_name: text(item.building_name),
    prevBatchDate: fmtDate(item.ngay_bat_dau_dot_cu),
    dueDateLabel: formatDueDateLabel(item),
    system_type_name: text(item.system_type_name),
  }))

// ─── Overdue ──────────────────────────────────────────────────────────────────

export const OVERDUE_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center' },
  { key: 'category_name', label: 'Danh mục', width: 14 },
  { key: 'zone_name', label: 'Khu vực', width: 14 },
  { key: 'building_name', label: 'Công trình', width: 18 },
  { key: 'system_type_name', label: 'Hệ thống', width: 14 },
  { key: 'dotLabel', label: 'Đợt', width: 8, align: 'center' },
  { key: 'cycleLabel', label: 'Chu kỳ', width: 10, align: 'center' },
  { key: 'expectedDate', label: 'Ngày dự kiến', width: 12, align: 'center' },
  { key: 'daysOverdue', label: 'Quá hạn (ngày)', width: 12, align: 'center' },
  { key: 'statusLabel', label: 'Trạng thái', width: 10, align: 'center' },
]

export const normalizeOverdueRows = (items) => {
  const sorted = sortOverdueItemsByExpectedDate(items)
  return sorted.map((item, index) => ({
    id: item.id || `${item.schedule_id}-${item.so_thu_tu_dot}`,
    stt: index + 1,
    category_name: text(item.category_name),
    zone_name: text(item.zone_name),
    building_name: text(item.building_name),
    system_type_name: text(item.system_type_name),
    dotLabel: item.so_thu_tu_dot != null ? `Đợt ${item.so_thu_tu_dot}` : '—',
    cycleLabel:
      item.chu_ky_thang != null || item.cycle_months != null
        ? `${item.chu_ky_thang || item.cycle_months} tháng`
        : '—',
    expectedDate: fmtDate(item.ngay_du_kien),
    daysOverdue: Number(item.daysOverdue) || 0,
    statusLabel: 'Quá hạn',
  }))
}

// ─── Payload builder ──────────────────────────────────────────────────────────

const COLUMNS_BY_KIND = {
  buildings: BUILDINGS_COLUMNS,
  plan: PLAN_COLUMNS,
  due: DUE_COLUMNS,
  overdue: OVERDUE_COLUMNS,
}

export const buildMaintenanceReportPayload = ({
  kind,
  items,
  filterLabels = {},
  activeContractKeys,
  isAllDotsBatchView = false,
  resolveCategoryName,
  resolveZoneName,
} = {}) => {
  let rows = []
  if (kind === 'buildings') {
    rows = normalizeBuildingsRows(items, { activeContractKeys })
  } else if (kind === 'plan') {
    rows = normalizePlanRows(items, {
      isAllDotsBatchView,
      resolveCategoryName,
      resolveZoneName,
    })
  } else if (kind === 'due') {
    rows = normalizeDueRows(items)
  } else if (kind === 'overdue') {
    rows = normalizeOverdueRows(items)
  }

  const uniqueBuildings = countUniqueBuildings(rows)
  const summary = {
    totalRows: rows.length,
    uniqueBuildings,
    byStatus: groupBy(rows, (r) => r.statusLabel),
    bySystem: groupBy(rows, (r) => r.system_type_name),
    byZone: groupBy(rows, (r) => r.zone_name),
    generatedAt: dayjs(),
  }

  const kpis = [
    { label: 'Số dòng', value: String(summary.totalRows) },
    { label: 'Số công trình', value: String(uniqueBuildings) },
  ]
  if (kind === 'plan' && summary.byStatus.length) {
    summary.byStatus.slice(0, 3).forEach((s) => {
      kpis.push({ label: s.name, value: String(s.count) })
    })
  }
  if (kind === 'overdue') {
    const avgOverdue =
      rows.length > 0
        ? Math.round(rows.reduce((sum, r) => sum + (r.daysOverdue || 0), 0) / rows.length)
        : 0
    kpis.push({ label: 'TB quá hạn (ngày)', value: String(avgOverdue) })
  }

  return {
    kind,
    title: REPORT_TITLES[kind] || 'BÁO CÁO BẢO TRÌ',
    filenamePrefix: REPORT_FILENAMES[kind] || 'BaoCao_BaoTri',
    columns: COLUMNS_BY_KIND[kind] || [],
    rows,
    summary,
    kpis,
    metaItems: buildMaintenanceFilterMeta({
      ...filterLabels,
      generatedAt: summary.generatedAt,
    }),
    generatedAt: summary.generatedAt,
  }
}
