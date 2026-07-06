import { getOvertimeExportFields } from '../../utils/sundayOvertimeUtils'

export function rowIsOvertimeRow(record) {
  if (!record) return false
  const ot = getOvertimeExportFields(record)
  return (
    Boolean(record.is_overtime) ||
    ot.overtime_time_period !== '-' ||
    ot.overtime_note_text !== '-'
  )
}

export function matchesOvertimeFilter(record, filter) {
  if (!filter || filter === 'all') return true
  const isOvertime = rowIsOvertimeRow(record)
  return filter === 'overtime' ? isOvertime : !isOvertime
}
