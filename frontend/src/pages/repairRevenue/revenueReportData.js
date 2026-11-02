import dayjs from 'dayjs'
import { formatReturnDate, formatVnd, getRevenueDate, getRevenueTitle } from './utils'
import { buildFilterMetaFromLabels, groupRowsBy } from '../../utils/listReportKit'

export const REVENUE_REPORT_TITLE = 'BÁO CÁO DOANH THU SỬA CHỮA'

export const REVENUE_EXPORT_COLUMNS = [
  { key: 'stt', label: 'STT', width: 5, align: 'center', print: true, excel: true },
  { key: 'returnDate', label: 'Ngày trả', width: 12, align: 'center', print: true, excel: true },
  { key: 'title', label: 'Nội dung', width: 24, print: true, excel: true },
  { key: 'building_name', label: 'Công trình', width: 18, print: true, excel: true },
  { key: 'system_type_name', label: 'Hệ thống', width: 14, print: false, excel: true },
  { key: 'equipment_name', label: 'Thiết bị', width: 16, print: true, excel: true },
  { key: 'costLabel', label: 'Chi phí', width: 14, align: 'right', print: true, excel: false },
  { key: 'costValue', label: 'Chi phí', width: 14, align: 'right', print: false, excel: true },
]

const text = (v, fb = '—') => {
  const s = String(v ?? '').trim()
  return s || fb
}

export const normalizeRevenueRows = (items = []) => {
  const sorted = [...items].sort((a, b) => {
    const da = getRevenueDate(a) ? dayjs(getRevenueDate(a)).valueOf() : 0
    const db = getRevenueDate(b) ? dayjs(getRevenueDate(b)).valueOf() : 0
    return db - da
  })
  return sorted.map((item, index) => {
    const cost = Number(item.actual_cost) || 0
    return {
      id: item.id,
      stt: index + 1,
      returnDate: formatReturnDate(getRevenueDate(item)),
      title: text(getRevenueTitle(item)),
      building_name: text(item.building_name || item.equipment?.building?.name),
      system_type_name: text(item.system_type_name || item.equipment?.system_type?.name),
      equipment_name: text(item.equipment_name || item.equipment?.name),
      costLabel: formatVnd(cost),
      costValue: cost,
      _amount: cost,
    }
  })
}

export const resolveRevenueFilterLabels = ({ filters = {}, operatingYear, totalCost } = {}) => {
  let dateRange = null
  if (filters.return_start_date || filters.return_end_date) {
    const from = filters.return_start_date
      ? dayjs(filters.return_start_date).format('DD/MM/YYYY')
      : '…'
    const to = filters.return_end_date
      ? dayjs(filters.return_end_date).format('DD/MM/YYYY')
      : '…'
    dateRange = `${from} → ${to}`
  } else if (filters.month && operatingYear) {
    dateRange = `Tháng ${filters.month}/${operatingYear}`
  }
  return {
    operatingYear: operatingYear || null,
    dateRange,
    building: filters.building_name || null,
    system: filters.system_type_name || null,
    equipment: filters.equipment_name || null,
    totalCost: totalCost != null ? formatVnd(totalCost) : null,
  }
}

export const buildRevenueReportPayload = ({ items, filterLabels = {}, totalCost } = {}) => {
  const rows = normalizeRevenueRows(items)
  const computedTotal = rows.reduce((s, r) => s + (r._amount || 0), 0)
  const total = totalCost != null ? Number(totalCost) : computedTotal
  const byBuilding = groupRowsBy(rows, (r) => r.building_name).map((g) => ({
    ...g,
    amount: g.amount,
  }))
  // Recompute amount from rows for building groups
  const buildingAmounts = new Map()
  rows.forEach((r) => {
    const key = r.building_name || '—'
    buildingAmounts.set(key, (buildingAmounts.get(key) || 0) + (r._amount || 0))
  })
  byBuilding.forEach((g) => {
    g.amount = buildingAmounts.get(g.name) || 0
  })

  const bySystem = groupRowsBy(rows, (r) => r.system_type_name)
  const systemAmounts = new Map()
  rows.forEach((r) => {
    const key = r.system_type_name || '—'
    systemAmounts.set(key, (systemAmounts.get(key) || 0) + (r._amount || 0))
  })
  bySystem.forEach((g) => {
    g.amount = systemAmounts.get(g.name) || 0
  })

  const generatedAt = dayjs()
  const metaItems = buildFilterMetaFromLabels(
    { ...filterLabels, totalCost: formatVnd(total), generatedAt },
    [
      { key: 'operatingYear', label: 'Năm vận hành' },
      { key: 'dateRange', label: 'Ngày trả' },
      { key: 'building', label: 'Công trình' },
      { key: 'system', label: 'Hệ thống' },
      { key: 'equipment', label: 'Thiết bị' },
      { key: 'totalCost', label: 'Tổng doanh thu' },
    ],
  )

  return {
    title: REVENUE_REPORT_TITLE,
    filenamePrefix: 'DoanhThuSuaChua',
    columns: REVENUE_EXPORT_COLUMNS,
    printColumns: REVENUE_EXPORT_COLUMNS.filter((c) => c.print),
    excelColumns: REVENUE_EXPORT_COLUMNS.filter((c) => c.excel),
    rows,
    metaItems,
    kpis: [
      { label: 'Số phiếu', value: String(rows.length) },
      { label: 'Tổng DT', value: formatVnd(total) },
    ],
    summarySheets: [
      { title: 'Theo công trình', sheetName: 'Theo công trình', groups: byBuilding },
      { title: 'Theo hệ thống', sheetName: 'Theo hệ thống', groups: bySystem },
    ],
    summarySections: [
      {
        title: 'Tổng hợp theo công trình',
        groups: byBuilding.map((g) => ({ ...g, amount: formatVnd(g.amount) })),
        groupLabel: 'Công trình',
        amountLabel: 'Doanh thu',
      },
    ],
    total,
    generatedAt,
  }
}
