import dayjs from 'dayjs'
import { getDisplayStatus, getWarrantyLabel, sortProjectsForDisplay } from './utils'
import { WARRANTY_STATUS_FILTER_OPTIONS, KPI_FILTER_KEYS } from './constants'

export const WARRANTY_REPORT_TITLE = 'BÁO CÁO DANH SÁCH CÔNG TRÌNH BẢO HÀNH'

export const WARRANTY_EXPORT_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center', print: true, excel: true },
  { key: 'code', label: 'Mã Công Trình', width: 14, align: 'left', print: true, excel: true },
  { key: 'name', label: 'Tên Công Trình', width: 22, align: 'left', print: true, excel: true },
  { key: 'address', label: 'Địa Chỉ', width: 24, align: 'left', print: true, excel: true },
  { key: 'contactPerson', label: 'Người liên hệ', width: 16, align: 'left', print: false, excel: true },
  { key: 'contactPhone', label: 'Số điện thoại', width: 14, align: 'left', print: false, excel: true },
  { key: 'content', label: 'Nội Dung', width: 28, align: 'left', print: false, excel: true },
  { key: 'warrantyLabel', label: 'Thời Gian BH', width: 12, align: 'center', print: true, excel: true },
  { key: 'startDate', label: 'Ngày Bắt Đầu', width: 12, align: 'center', print: true, excel: true },
  { key: 'endDate', label: 'Ngày Kết Thúc', width: 12, align: 'center', print: true, excel: true },
  { key: 'daysLeftLabel', label: 'Còn lại', width: 10, align: 'center', print: true, excel: true },
  { key: 'statusLabel', label: 'Trạng Thái', width: 16, align: 'center', print: true, excel: true },
]

const text = (value, fallback = '—') => {
  if (value == null || value === '') return fallback
  const s = String(value).trim()
  return s || fallback
}

const fmtDate = (value) => {
  if (!value) return '—'
  const d = dayjs(value)
  return d.isValid() ? d.format('DD/MM/YYYY') : '—'
}

const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true })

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

const KPI_SCOPE_LABELS = {
  [KPI_FILTER_KEYS.ALL]: 'Tất cả',
  [KPI_FILTER_KEYS.IN_WARRANTY]: 'Còn bảo hành',
  [KPI_FILTER_KEYS.EXPIRING_SOON]: 'Sắp hết bảo hành',
  [KPI_FILTER_KEYS.EXPIRED]: 'Hết bảo hành',
  [KPI_FILTER_KEYS.NOT_STARTED]: 'Chưa hiệu lực',
}

export const buildWarrantyFilterMeta = (labels = {}) => {
  const items = []
  if (labels.scope) items.push({ label: 'Phạm vi', value: labels.scope })
  if (labels.dateRange) items.push({ label: 'Khoảng ngày', value: labels.dateRange })
  if (labels.code) items.push({ label: 'Mã', value: labels.code })
  if (labels.name) items.push({ label: 'Tên', value: labels.name })
  if (labels.warrantyMonths) items.push({ label: 'Thời gian BH', value: labels.warrantyMonths })
  if (labels.status) items.push({ label: 'Trạng thái lọc', value: labels.status })
  items.push({
    label: 'Ngày xuất',
    value: (labels.generatedAt || dayjs()).format('DD/MM/YYYY HH:mm'),
  })
  return items
}

export const resolveWarrantyFilterLabels = ({ filters = {}, kpiFilter } = {}) => {
  const statusOpt = WARRANTY_STATUS_FILTER_OPTIONS.find((o) => o.value === filters.status)
  let dateRange = null
  if (filters.date_range && Array.isArray(filters.date_range) && filters.date_range.length === 2) {
    const [a, b] = filters.date_range
    const from = a && dayjs(a).isValid() ? dayjs(a).format('DD/MM/YYYY') : null
    const to = b && dayjs(b).isValid() ? dayjs(b).format('DD/MM/YYYY') : null
    if (from || to) dateRange = `${from || '…'} → ${to || '…'}`
  }

  return {
    scope: KPI_SCOPE_LABELS[kpiFilter] || 'Theo bộ lọc hiện tại',
    dateRange,
    code: filters.code?.trim() || null,
    name: filters.name?.trim() || null,
    warrantyMonths: filters.warranty_months
      ? getWarrantyLabel(filters.warranty_months)
      : null,
    status: statusOpt?.label || null,
  }
}

/**
 * Chuẩn hóa rows theo thứ tự hiển thị UI (ưu tiên sắp hết → còn BH → …).
 */
export const normalizeWarrantyRows = (items = []) => {
  const sorted = sortProjectsForDisplay(items)
  return sorted.map((item, index) => {
    const status = getDisplayStatus(item.start_date, item.end_date)
    const daysLeft = status.daysLeft
    let daysLeftLabel = '—'
    if (status.key === 'expired') daysLeftLabel = 'Đã hết'
    else if (status.key === 'not_started') daysLeftLabel = '—'
    else if (daysLeft != null) daysLeftLabel = `${daysLeft} ngày`
    else if (status.key === 'in_warranty') {
      const left = dayjs(item.end_date).startOf('day').diff(dayjs().startOf('day'), 'day')
      if (Number.isFinite(left)) daysLeftLabel = `${left} ngày`
    }

    return {
      id: item.id,
      stt: index + 1,
      code: text(item.code),
      name: text(item.name),
      address: text(item.address),
      contactPerson: text(item.contact_person),
      contactPhone: text(item.contact_phone),
      content: text(item.content),
      warrantyLabel: getWarrantyLabel(item.warranty_months),
      warrantyMonths: item.warranty_months || null,
      startDate: fmtDate(item.start_date),
      endDate: fmtDate(item.end_date),
      daysLeftLabel,
      status: status.key,
      statusLabel: status.label,
      statusColor: status.color,
    }
  })
}

export const buildWarrantySummary = (rows = []) => {
  const byStatus = groupBy(rows, (r) => r.statusLabel)
  const byWarranty = groupBy(rows, (r) => r.warrantyLabel)
  const counts = {
    total: rows.length,
    in_warranty: rows.filter((r) => r.status === 'in_warranty').length,
    expiring_soon: rows.filter((r) => r.status === 'expiring_soon').length,
    expired: rows.filter((r) => r.status === 'expired').length,
    not_started: rows.filter((r) => r.status === 'not_started').length,
  }
  return {
    totalRows: rows.length,
    byStatus,
    byWarranty,
    counts,
    generatedAt: dayjs(),
  }
}

export const buildWarrantyKpis = (summary) => {
  const c = summary.counts || {}
  return [
    { label: 'Tổng', value: String(c.total || 0) },
    { label: 'Còn BH', value: String((c.in_warranty || 0) + (c.expiring_soon || 0)) },
    { label: 'Sắp hết', value: String(c.expiring_soon || 0) },
    { label: 'Hết BH', value: String(c.expired || 0) },
    { label: 'Chưa HL', value: String(c.not_started || 0) },
  ]
}

export const buildWarrantyReportPayload = ({ items, filterLabels = {} } = {}) => {
  const rows = normalizeWarrantyRows(items)
  const summary = buildWarrantySummary(rows)
  return {
    title: WARRANTY_REPORT_TITLE,
    columns: WARRANTY_EXPORT_COLUMNS,
    printColumns: WARRANTY_EXPORT_COLUMNS.filter((c) => c.print),
    excelColumns: WARRANTY_EXPORT_COLUMNS.filter((c) => c.excel),
    rows,
    summary,
    kpis: buildWarrantyKpis(summary),
    metaItems: buildWarrantyFilterMeta({
      ...filterLabels,
      generatedAt: summary.generatedAt,
    }),
    generatedAt: summary.generatedAt,
  }
}
