import dayjs from 'dayjs'
import {
  labelIncidentPriority,
  labelIncidentStatus,
  INCIDENT_STATUS_LABELS,
  INCIDENT_PRIORITY_LABELS,
} from '../../constants/incidentRepairLabels'
import { buildFilterMetaFromLabels, groupRowsBy } from '../../utils/listReportKit'

export const INCIDENT_REPORT_TITLE = 'DANH SÁCH SỰ CỐ'

export const INCIDENT_EXPORT_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center', print: true, excel: true },
  { key: 'reportedAt', label: 'Thời gian báo', width: 16, align: 'center', print: true, excel: true },
  { key: 'title', label: 'Mã Sự Cố', width: 16, print: true, excel: true },
  { key: 'building_name', label: 'Công trình', width: 18, print: true, excel: true },
  { key: 'system_type_name', label: 'Hệ thống', width: 14, print: true, excel: true },
  { key: 'handler', label: 'Người xử lý', width: 16, print: true, excel: true },
  { key: 'statusLabel', label: 'Trạng thái', width: 12, align: 'center', print: true, excel: true },
  { key: 'priorityLabel', label: 'Mức độ', width: 10, align: 'center', print: true, excel: true },
  { key: 'error_description', label: 'Mô tả lỗi', width: 28, print: false, excel: true },
]

const text = (v, fb = '—') => {
  const s = String(v ?? '').trim()
  return s || fb
}

export const normalizeIncidentRows = (items = []) => {
  const sorted = [...items].sort((a, b) => {
    const da = a.reported_at ? dayjs(a.reported_at).valueOf() : 0
    const db = b.reported_at ? dayjs(b.reported_at).valueOf() : 0
    return db - da
  })
  return sorted.map((item, index) => ({
    id: item.id,
    stt: index + 1,
    reportedAt: item.reported_at ? dayjs(item.reported_at).format('DD/MM/YYYY HH:mm') : '—',
    title: text(item.title),
    building_name: text(item.building_name),
    system_type_name: text(item.system_type_name),
    handler: text(item.current_handler_name),
    status: item.status || '',
    statusLabel: labelIncidentStatus(item.status) || '—',
    priority: item.priority || '',
    priorityLabel: labelIncidentPriority(item.priority) || '—',
    error_description: text(item.error_description),
  }))
}

export const resolveIncidentFilterLabels = ({
  filters = {},
  operatingYear,
  categoryName,
  zoneName,
  buildingNames,
} = {}) => {
  let dateRange = null
  if (filters.dateRange?.length === 2) {
    const [a, b] = filters.dateRange
    const from = a && dayjs(a).isValid() ? dayjs(a).format('DD/MM/YYYY') : null
    const to = b && dayjs(b).isValid() ? dayjs(b).format('DD/MM/YYYY') : null
    if (from || to) dateRange = `${from || '…'} → ${to || '…'}`
  }
  return {
    operatingYear: operatingYear || null,
    dateRange,
    category: categoryName || null,
    zone: zoneName || null,
    buildings: buildingNames?.length
      ? buildingNames.length <= 3
        ? buildingNames.join(', ')
        : `${buildingNames.slice(0, 3).join(', ')} (+${buildingNames.length - 3})`
      : null,
    status:
      filters.status && filters.status !== 'all'
        ? INCIDENT_STATUS_LABELS[filters.status] || filters.status
        : null,
    priority:
      filters.priority && filters.priority !== 'all'
        ? INCIDENT_PRIORITY_LABELS[filters.priority] || filters.priority
        : null,
    search: filters.search?.trim() || null,
  }
}

export const buildIncidentReportPayload = ({ items, filterLabels = {} } = {}) => {
  const rows = normalizeIncidentRows(items)
  const byStatus = groupRowsBy(rows, (r) => r.statusLabel)
  const byPriority = groupRowsBy(rows, (r) => r.priorityLabel)
  const byBuilding = groupRowsBy(rows, (r) => r.building_name)
  const generatedAt = dayjs()
  const metaItems = buildFilterMetaFromLabels(
    { ...filterLabels, generatedAt },
    [
      { key: 'operatingYear', label: 'Năm vận hành' },
      { key: 'dateRange', label: 'Khoảng thời gian' },
      { key: 'category', label: 'Danh mục' },
      { key: 'zone', label: 'Khu vực' },
      { key: 'buildings', label: 'Công trình' },
      { key: 'status', label: 'Trạng thái' },
      { key: 'priority', label: 'Mức độ' },
      { key: 'search', label: 'Từ khóa' },
    ],
  )
  return {
    title: INCIDENT_REPORT_TITLE,
    filenamePrefix: 'DanhSachSuCo',
    columns: INCIDENT_EXPORT_COLUMNS,
    printColumns: INCIDENT_EXPORT_COLUMNS.filter((c) => c.print),
    excelColumns: INCIDENT_EXPORT_COLUMNS.filter((c) => c.excel),
    rows,
    metaItems,
    kpis: [
      { label: 'Tổng sự cố', value: String(rows.length) },
      { label: 'Mở/Chờ/Đang XL', value: String(rows.filter((r) => ['open', 'pending', 'in_progress', 'transferred'].includes(r.status)).length) },
      { label: 'Đã xử lý', value: String(rows.filter((r) => r.status === 'resolved' || r.status === 'closed').length) },
    ],
    summarySheets: [
      { title: 'Theo trạng thái', sheetName: 'Theo trạng thái', groups: byStatus },
      { title: 'Theo mức độ', sheetName: 'Theo mức độ', groups: byPriority },
      { title: 'Theo công trình', sheetName: 'Theo công trình', groups: byBuilding },
    ],
    summarySections: [
      { title: 'Tổng hợp theo trạng thái', groups: byStatus, groupLabel: 'Trạng thái' },
      { title: 'Tổng hợp theo mức độ', groups: byPriority, groupLabel: 'Mức độ' },
    ],
    generatedAt,
  }
}
