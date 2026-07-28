import dayjs from 'dayjs'
import { getOvertimeExportFields, mapRowToOvertimeExportCells } from '../../utils/sundayOvertimeUtils'
import { formatDateRange } from '../../utils/constructionWorkDisplayUtils'
import { buildFilterMetaFromLabels, groupRowsBy } from '../../utils/listReportKit'
import {
  STATUS_LABELS,
  WORK_TYPE_LABELS,
  OVERTIME_FILTER_OPTIONS,
  EMPLOYEE_EXPORT_COLUMNS,
} from './constants'
import { formatEmployeeNamesForExport } from './exportUtils'

export const SCHEDULE_REPORT_TITLE = 'LỊCH CÔNG TÁC'

/** Cột xuất chuẩn hóa cho listReportKit */
export const SCHEDULE_EXPORT_COLUMNS = EMPLOYEE_EXPORT_COLUMNS.map((col) => {
  const align =
    col.key === 'stt' || col.key === 'so_thu_tu_dot' || col.key === 'is_overtime'
      ? 'center'
      : 'left'
  const width =
    col.key === 'stt'
      ? 5
      : col.key === 'execution_date'
        ? 16
        : col.key === 'user_names'
          ? 22
          : col.key === 'building_name'
            ? 18
            : col.key === 'overtime_note_text'
              ? 24
              : col.key === 'overtime_time_period'
                ? 16
                : 12
  const print = !['overtime_time_period', 'overtime_note_text'].includes(col.key)
  return {
    key: col.key,
    label: typeof col.title === 'string' ? col.title : col.key,
    width,
    align,
    print: print || col.key === 'overtime_time_period', // period useful on landscape print
    excel: true,
  }
})

// Print: include OT period/note in landscape for completeness
SCHEDULE_EXPORT_COLUMNS.forEach((c) => {
  if (c.key === 'overtime_time_period' || c.key === 'overtime_note_text') {
    c.print = true
  }
})

export function formatScheduleExportCell(col, item, rowIndex) {
  if (col.key === 'stt') return rowIndex + 1
  if (col.key === 'overtime_reason_label' || col.key === 'overtime_time_period' || col.key === 'overtime_note_text') {
    return mapRowToOvertimeExportCells(item, col, rowIndex)
  }
  if (col.key === 'is_overtime') {
    return getOvertimeExportFields(item).overtime_flag
  }
  const value = item[col.dataIndex] || item[col.key]
  if (col.key === 'status') {
    return STATUS_LABELS[value] || value || '—'
  }
  if (col.key === 'work_type') {
    return WORK_TYPE_LABELS[value] || value || '—'
  }
  if (col.key === 'execution_date') {
    const showTime =
      item.work_type === 'incident' ||
      item.work_type === 'repair' ||
      item.work_type === 'maintenance' ||
      item.work_type === 'construction' ||
      item.work_type === 'project'
    const startDt = item.incident_execution_datetime || (showTime ? item.execution_date : null)
    const endDt = item.incident_end_datetime || (showTime ? item.end_date : null)
    const hasTime =
      showTime &&
      (startDt || endDt) &&
      (String(startDt || '').includes('T') || String(endDt || '').includes('T'))
    if (hasTime) {
      const start = startDt ? dayjs(startDt) : null
      const end = endDt ? dayjs(endDt) : null
      if (start?.isValid() && end?.isValid() && start.isSame(end, 'day')) {
        return `${start.format('DD/MM/YYYY')} | ${start.format('HH:mm')}-${end.format('HH:mm')}`
      }
      return formatDateRange(startDt || value, endDt)
    }
    return value ? dayjs(value).format('DD/MM/YYYY') : '—'
  }
  if (col.key === 'user_names') {
    return formatEmployeeNamesForExport(item)
  }
  if (col.key === 'system_type_names') {
    const systems =
      Array.isArray(item.system_type_names) && item.system_type_names.length
        ? item.system_type_names
        : item.system_type_name
          ? [item.system_type_name]
          : []
    return systems.length ? systems.join(', ') : '—'
  }
  if (col.key === 'so_thu_tu_dot') {
    const dots =
      Array.isArray(item.so_thu_tu_dot_list) && item.so_thu_tu_dot_list.length > 0
        ? item.so_thu_tu_dot_list
        : item.so_thu_tu_dot != null
          ? [item.so_thu_tu_dot]
          : []
    if (!dots.length) return '—'
    if (dots.length === 1) return `Đợt ${dots[0]}`
    return `Đợt ${dots.join(', ')}`
  }
  if (value !== null && typeof value === 'object') return '—'
  return value ?? '—'
}

export function normalizeScheduleRows(items = []) {
  const filtered = (items || []).filter((r) => r && r.status !== 'paused')
  return filtered.map((item, index) => {
    const row = { id: item.id || index, stt: index + 1, _raw: item }
    SCHEDULE_EXPORT_COLUMNS.forEach((col) => {
      if (col.key === 'stt') return
      row[col.key] = formatScheduleExportCell(col, item, index)
    })
    row.statusKey = item.status || ''
    row.workTypeKey = item.work_type || ''
    row.isOvertime = Boolean(item.is_overtime)
    return row
  })
}

export function resolveScheduleFilterLabels({
  operatingYear,
  dateRange,
  categoryName,
  zoneName,
  buildingName,
  userName,
  systemName,
  workType,
  overtimeFilter,
} = {}) {
  let dateRangeLabel = null
  if (dateRange?.length === 2 && dateRange[0] && dateRange[1]) {
    const a = dayjs(dateRange[0])
    const b = dayjs(dateRange[1])
    if (a.isValid() && b.isValid()) {
      dateRangeLabel = `${a.format('DD/MM/YYYY')} → ${b.format('DD/MM/YYYY')}`
    }
  }
  return {
    operatingYear: operatingYear || null,
    dateRange: dateRangeLabel,
    category: categoryName || null,
    zone: zoneName || null,
    building: buildingName || null,
    user: userName || null,
    system: systemName || null,
    workType: workType ? WORK_TYPE_LABELS[workType] || workType : null,
    overtime:
      overtimeFilter && overtimeFilter !== 'all'
        ? OVERTIME_FILTER_OPTIONS.find((o) => o.value === overtimeFilter)?.label || overtimeFilter
        : null,
  }
}

export function buildScheduleReportPayload({ items, filterLabels = {} } = {}) {
  const rows = normalizeScheduleRows(items)
  const byWorkType = groupRowsBy(rows, (r) => WORK_TYPE_LABELS[r.workTypeKey] || r.workTypeKey || '—')
  const byStatus = groupRowsBy(rows, (r) => r.status || '—')
  const byBuilding = groupRowsBy(rows, (r) => r.building_name || '—')
  const otCount = rows.filter((r) => r.isOvertime).length

  const generatedAt = dayjs()
  const metaItems = buildFilterMetaFromLabels(
    { ...filterLabels, generatedAt },
    [
      { key: 'operatingYear', label: 'Năm' },
      { key: 'dateRange', label: 'Khoảng thời gian' },
      { key: 'category', label: 'Danh mục' },
      { key: 'zone', label: 'Khu vực' },
      { key: 'building', label: 'Công trình' },
      { key: 'user', label: 'Nhân viên' },
      { key: 'system', label: 'Hệ thống' },
      { key: 'workType', label: 'Loại thực hiện' },
      { key: 'overtime', label: 'Ngoài giờ' },
    ],
  )

  return {
    title: SCHEDULE_REPORT_TITLE,
    filenamePrefix: 'LichCongTac',
    columns: SCHEDULE_EXPORT_COLUMNS,
    printColumns: SCHEDULE_EXPORT_COLUMNS.filter((c) => c.print),
    excelColumns: SCHEDULE_EXPORT_COLUMNS.filter((c) => c.excel),
    rows,
    metaItems,
    kpis: [
      { label: 'Tổng dòng', value: String(rows.length) },
      { label: 'Ngoài giờ', value: String(otCount) },
      { label: 'Loại CV', value: String(byWorkType.length) },
    ],
    summarySheets: [
      { title: 'Theo loại thực hiện', sheetName: 'Theo loại', groups: byWorkType },
      { title: 'Theo trạng thái', sheetName: 'Theo trạng thái', groups: byStatus },
      { title: 'Theo công trình', sheetName: 'Theo công trình', groups: byBuilding },
    ],
    summarySections: [
      { title: 'Tổng hợp theo loại thực hiện', groups: byWorkType, groupLabel: 'Loại' },
      { title: 'Tổng hợp theo trạng thái', groups: byStatus, groupLabel: 'Trạng thái' },
    ],
    generatedAt,
  }
}
