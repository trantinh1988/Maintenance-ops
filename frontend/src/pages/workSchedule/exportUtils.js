import { formatNameWithShift } from '../assignments/staffingUtils'

/** Chuỗi tiêu đề cột export — tránh React element từ cột bảng hiển thị */
export function getExportColumnTitle(col) {
  if (typeof col?.title === 'string') return col.title
  if (col?.exportTitle) return col.exportTitle
  return col?.key || ''
}

export function formatEmployeeNamesForExport(item) {
  if (!item) return '-'
  const userNamesArray = item.user_names || []
  if (Array.isArray(userNamesArray) && userNamesArray.length > 0) {
    const names = userNamesArray
      .map((u) => {
        if (typeof u === 'object' && u !== null && u.user_name) {
          return formatNameWithShift(u.user_name, u.shift)
        }
        if (typeof u === 'string' && u.trim()) return u.trim()
        return null
      })
      .filter(Boolean)
    if (names.length > 0) return names.join(', ')
  }
  if (item.user_name && typeof item.user_name === 'string') return item.user_name
  return '-'
}

export function getExportCellClass(col) {
  return col?.exportClass || ''
}
