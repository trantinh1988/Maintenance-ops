import dayjs from 'dayjs'
import { formatNameWithShift } from '../../assignments/staffingUtils'
import { formatDateRange } from '../../../utils/constructionWorkDisplayUtils'

export const STATUS_BORDER = {
  completed: 'var(--c-tx-52c41a)',
  done: 'var(--c-tx-52c41a)',
  returned: 'var(--c-tx-52c41a)',
  accepted: 'var(--c-tx-52c41a)',
  resolved: 'var(--c-tx-389e0d)',
  in_progress: '#1677ff',
  active: '#1677ff',
  received: 'var(--c-tx-13c2c2)',
  pending: '#faad14',
  transferred: 'var(--c-tx-d46b08)',
  open: 'var(--c-tx-cf1322)',
  paused: '#fa8c16',
  cancelled: 'var(--c-bg-bfbfbf)',
  planning: 'var(--c-bg-d9d9d9)',
  pending_acceptance: '#faad14',
  closed: 'var(--c-bg-bfbfbf)',
}

/** Extract employee display names — mirrors getReportColumns extractEmployeeNames */
export function extractEmployeeNames(record) {
  const userNamesArray = record?.user_names || []
  if (Array.isArray(userNamesArray) && userNamesArray.length > 0) {
    return userNamesArray
      .map((u) => {
        if (typeof u === 'string' && u.trim()) return u.trim()
        if (typeof u === 'object' && u !== null) {
          const formatted = formatNameWithShift(u.user_name ?? u, u.shift)
          return formatted || null
        }
        return null
      })
      .filter(Boolean)
  }
  if (record?.user_name && typeof record.user_name === 'string') {
    return record.user_name.split(',').map((n) => n.trim()).filter(Boolean)
  }
  return []
}

/** Compact time parts for card layout: date line + time range line */
export function getScheduleTimeParts(record) {
  const date = record?.execution_date
  if (!date) return { dateLabel: '—', timeLabel: null, fullLabel: '—' }

  const showTime =
    record.work_type === 'incident'
    || record.work_type === 'repair'
    || record.work_type === 'maintenance'
    || record.work_type === 'construction'
    || record.work_type === 'project'

  const startDt = record.incident_execution_datetime || (showTime ? record.execution_date : null)
  const endDt = record.incident_end_datetime || (showTime ? record.end_date : null)
  const hasTime =
    showTime
    && (startDt || endDt)
    && (String(startDt || '').includes('T') || String(endDt || '').includes('T'))

  const dateLabel = dayjs(date).format('DD/MM/YYYY')
  if (!hasTime) {
    return { dateLabel, timeLabel: null, fullLabel: dateLabel }
  }

  const start = startDt ? dayjs(startDt) : null
  const end = endDt ? dayjs(endDt) : null
  const timeLabel =
    start?.isValid()
      ? `${start.format('HH:mm')}${end?.isValid() ? `-${end.format('HH:mm')}` : ''}`
      : null

  let fullLabel = dateLabel
  if (hasTime && start?.isValid()) {
    if (end?.isValid() && start.isSame(end, 'day')) {
      fullLabel = `${start.format('DD/MM/YYYY')} | ${start.format('HH:mm')}-${end.format('HH:mm')}`
    } else if (end?.isValid()) {
      fullLabel = formatDateRange(startDt, endDt)
    } else {
      fullLabel = start.format('DD/MM/YYYY HH:mm')
    }
  }
  return { dateLabel, timeLabel, fullLabel }
}

/** Legacy single-line date label (mobile / tooltips) */
export function formatScheduleDate(record) {
  const { fullLabel } = getScheduleTimeParts(record)
  return fullLabel
}

export function systemsList(record) {
  if (Array.isArray(record?.system_type_names) && record.system_type_names.length) {
    return record.system_type_names
  }
  if (record?.system_type_name) return [record.system_type_name]
  return []
}

export function systemsLabel(record) {
  const systems = systemsList(record)
  return systems.length ? systems.join(', ') : null
}

export function dotsList(record) {
  if (Array.isArray(record?.so_thu_tu_dot_list) && record.so_thu_tu_dot_list.length > 0) {
    return record.so_thu_tu_dot_list
  }
  if (record?.so_thu_tu_dot != null) return [record.so_thu_tu_dot]
  return []
}

export function dotsLabel(record) {
  const dots = dotsList(record)
  if (!dots.length) return null
  return dots.length === 1 ? `Đợt ${dots[0]}` : `Đợt ${dots.join(',')}`
}

const WEEKDAY_LABELS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']

export function formatDayGroupLabel(dateStr) {
  const d = dayjs(dateStr)
  if (!d.isValid()) return dateStr || '—'
  const today = dayjs().startOf('day')
  const diff = d.startOf('day').diff(today, 'day')
  const weekday = WEEKDAY_LABELS[d.day()]
  const datePart = d.format('DD/MM/YYYY')
  if (diff === 0) return `Hôm nay · ${weekday}, ${datePart}`
  if (diff === 1) return `Ngày mai · ${weekday}, ${datePart}`
  if (diff === -1) return `Hôm qua · ${weekday}, ${datePart}`
  return `${weekday}, ${datePart}`
}

function buildDayGroup(dateKey, rows = []) {
  const employeeIds = new Set()
  rows.forEach((r) => {
    if (Array.isArray(r.user_ids) && r.user_ids.length) {
      r.user_ids.forEach((id) => employeeIds.add(id))
    } else {
      extractEmployeeNames(r).forEach((n) => employeeIds.add(n))
    }
  })
  return {
    dateKey,
    label: dateKey === '_unknown' ? 'Chưa có ngày' : formatDayGroupLabel(dateKey),
    rows,
    scheduleCount: rows.length,
    employeeCount: employeeIds.size,
    buildingCount: new Set(rows.map((r) => r.building_id || r.building_name).filter(Boolean)).size,
  }
}

/**
 * Group schedule rows by execution_date.
 * @param {object} [options]
 * @param {import('dayjs').Dayjs|string|Date} [options.rangeStart]
 * @param {import('dayjs').Dayjs|string|Date} [options.rangeEnd]
 * @param {boolean} [options.fillEmptyDays] — tạo đủ ngày trong khoảng (kể cả ngày không có lịch)
 * @param {boolean} [options.newestFirst=true]
 */
export function groupScheduleByDate(items = [], options = {}) {
  const {
    rangeStart = null,
    rangeEnd = null,
    fillEmptyDays = false,
    newestFirst = true,
  } = options

  const map = new Map()
  items.forEach((item) => {
    const key = item?.execution_date
      ? dayjs(item.execution_date).format('YYYY-MM-DD')
      : '_unknown'
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(item)
  })

  let dateKeys
  if (fillEmptyDays && rangeStart && rangeEnd) {
    const start = dayjs(rangeStart).startOf('day')
    const end = dayjs(rangeEnd).startOf('day')
    dateKeys = []
    if (start.isValid() && end.isValid() && !end.isBefore(start, 'day')) {
      let cursor = end
      // luôn duyệt từ mới → cũ để khớp lịch công tác
      while (!cursor.isBefore(start, 'day')) {
        dateKeys.push(cursor.format('YYYY-MM-DD'))
        cursor = cursor.subtract(1, 'day')
      }
    }
    // Giữ ngày ngoài khoảng (nếu có) ở cuối
    map.forEach((_, key) => {
      if (key !== '_unknown' && !dateKeys.includes(key)) dateKeys.push(key)
    })
    if (map.has('_unknown')) dateKeys.push('_unknown')
  } else {
    dateKeys = Array.from(map.keys())
    dateKeys.sort((a, b) => {
      if (a === '_unknown') return 1
      if (b === '_unknown') return -1
      return newestFirst
        ? dayjs(b).valueOf() - dayjs(a).valueOf()
        : dayjs(a).valueOf() - dayjs(b).valueOf()
    })
  }

  return dateKeys.map((dateKey) => buildDayGroup(dateKey, map.get(dateKey) || []))
}
