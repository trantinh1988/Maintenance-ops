import dayjs from 'dayjs'

export const formatDate = (value) =>
  value && dayjs(value).isValid() ? dayjs(value).format('DD/MM/YYYY') : '-'

export const formatDateTime = (value) =>
  value && dayjs(value).isValid() ? dayjs(value).format('DD/MM/YYYY HH:mm') : '-'

export const formatMoneyVnd = (value) => {
  if (value == null || value === '') return '-'
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value)
}

export const formatRepairLocation = (location) => {
  if (location === 'at_company') return 'Sửa tại công ty'
  if (location === 'at_site') return 'Sửa tại công trình'
  return '-'
}

export const formatPersonNames = (names) => {
  if (Array.isArray(names)) return names.filter(Boolean).join(', ') || '-'
  if (typeof names === 'string' && names.trim()) return names
  return '-'
}

export const formatScheduleDateDisplay = (record) => {
  if (!record) return '-'
  const startDt = record.incident_execution_datetime || record.execution_date
  const endDt = record.incident_end_datetime || record.end_date
  const hasTime = startDt && String(startDt).includes('T')
  if (hasTime && startDt) {
    const endPart = endDt ? `-${dayjs(endDt).format('HH:mm')}` : ''
    return `${dayjs(startDt).format('DD/MM/YYYY')} | ${dayjs(startDt).format('HH:mm')}${endPart}`
  }
  return record.execution_date ? dayjs(record.execution_date).format('DD/MM/YYYY') : '-'
}
