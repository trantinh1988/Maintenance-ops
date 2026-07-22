import dayjs from 'dayjs'
import {
  labelRepairStatus,
  REPAIR_STATUS_LABELS,
} from '../../constants/incidentRepairLabels'
import { getRepairTitle, labelRepairLocation } from './utils'
import { buildFilterMetaFromLabels, groupRowsBy } from '../../utils/listReportKit'

export const REPAIR_REPORT_TITLE = 'DANH SÁCH SỬA CHỮA'

export const REPAIR_EXPORT_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center', print: true, excel: true },
  { key: 'receiveDate', label: 'Ngày nhận', width: 12, align: 'center', print: true, excel: true },
  { key: 'title', label: 'Phiếu / Tiêu đề', width: 24, print: true, excel: true },
  { key: 'building_name', label: 'Công trình', width: 18, print: true, excel: true },
  { key: 'system_type_name', label: 'Hệ thống', width: 14, print: false, excel: true },
  { key: 'equipment_name', label: 'Thiết bị', width: 16, print: true, excel: true },
  { key: 'locationLabel', label: 'Nơi SC', width: 12, align: 'center', print: true, excel: true },
  { key: 'statusLabel', label: 'Trạng thái', width: 14, align: 'center', print: true, excel: true },
  { key: 'handlers', label: 'Người xử lý', width: 18, print: false, excel: true },
  { key: 'actualCost', label: 'CP thực tế', width: 12, align: 'right', print: false, excel: true },
]

const text = (v, fb = '—') => {
  const s = String(v ?? '').trim()
  return s || fb
}

export const normalizeRepairRows = (items = []) => {
  const sorted = [...items].sort((a, b) => {
    const da = a.receive_date ? dayjs(a.receive_date).valueOf() : 0
    const db = b.receive_date ? dayjs(b.receive_date).valueOf() : 0
    return db - da
  })
  return sorted.map((item, index) => ({
    id: item.id,
    stt: index + 1,
    receiveDate: item.receive_date ? dayjs(item.receive_date).format('DD/MM/YYYY') : '—',
    title: text(getRepairTitle(item)),
    building_name: text(item.building_name),
    system_type_name: text(item.system_type_name),
    equipment_name: text(item.equipment_name || item.equipment?.name),
    locationLabel: text(labelRepairLocation(item.repair_location)),
    status: item.status || '',
    statusLabel: labelRepairStatus(item.status) || '—',
    handlers: text(
      Array.isArray(item.assigned_to_names)
        ? item.assigned_to_names.join(', ')
        : item.assigned_to_names || item.handler_name,
    ),
    actualCost:
      item.actual_cost != null && item.actual_cost !== ''
        ? Number(item.actual_cost)
        : '—',
    _amount: Number(item.actual_cost) || 0,
  }))
}

export const resolveRepairFilterLabels = ({ filters = {}, operatingYear } = {}) => {
  let dateRange = null
  if (filters.start_date || filters.end_date) {
    const from = filters.start_date ? dayjs(filters.start_date).format('DD/MM/YYYY') : '…'
    const to = filters.end_date ? dayjs(filters.end_date).format('DD/MM/YYYY') : '…'
    dateRange = `${from} → ${to}`
  }
  return {
    operatingYear: operatingYear || null,
    dateRange,
    building: filters.building_name || null,
    status: filters.status ? REPAIR_STATUS_LABELS[filters.status] || filters.status : null,
    title: filters.title?.trim() || null,
    location: filters.repair_location
      ? labelRepairLocation(filters.repair_location)
      : null,
  }
}

export const buildRepairReportPayload = ({ items, filterLabels = {} } = {}) => {
  const rows = normalizeRepairRows(items)
  const byStatus = groupRowsBy(rows, (r) => r.statusLabel)
  const byBuilding = groupRowsBy(rows, (r) => r.building_name)
  const byLocation = groupRowsBy(rows, (r) => r.locationLabel)
  const generatedAt = dayjs()
  const metaItems = buildFilterMetaFromLabels(
    { ...filterLabels, generatedAt },
    [
      { key: 'operatingYear', label: 'Năm vận hành' },
      { key: 'dateRange', label: 'Khoảng ngày nhận' },
      { key: 'building', label: 'Công trình' },
      { key: 'status', label: 'Trạng thái' },
      { key: 'location', label: 'Nơi SC' },
      { key: 'title', label: 'Tiêu đề' },
    ],
  )
  return {
    title: REPAIR_REPORT_TITLE,
    filenamePrefix: 'DanhSachSuaChua',
    columns: REPAIR_EXPORT_COLUMNS,
    printColumns: REPAIR_EXPORT_COLUMNS.filter((c) => c.print),
    excelColumns: REPAIR_EXPORT_COLUMNS.filter((c) => c.excel),
    rows,
    metaItems,
    kpis: [
      { label: 'Tổng phiếu', value: String(rows.length) },
      { label: 'Đang SC', value: String(rows.filter((r) => r.status === 'in_progress').length) },
      { label: 'Hoàn thành', value: String(rows.filter((r) => r.status === 'completed' || r.status === 'returned').length) },
    ],
    summarySheets: [
      { title: 'Theo trạng thái', sheetName: 'Theo trạng thái', groups: byStatus },
      { title: 'Theo công trình', sheetName: 'Theo công trình', groups: byBuilding },
      { title: 'Theo nơi SC', sheetName: 'Theo nơi SC', groups: byLocation },
    ],
    summarySections: [
      { title: 'Tổng hợp theo trạng thái', groups: byStatus, groupLabel: 'Trạng thái' },
      { title: 'Tổng hợp theo nơi SC', groups: byLocation, groupLabel: 'Nơi SC' },
    ],
    generatedAt,
  }
}
