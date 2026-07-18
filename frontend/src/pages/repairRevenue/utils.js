import dayjs from 'dayjs'
import { getRepairTitle } from '../repairs/utils'

export function formatVnd(value) {
  if (value == null || value === '') return '—'
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(value))
}

export function formatVndCompact(value) {
  const n = Number(value) || 0
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} tỷ`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} tr`
  return new Intl.NumberFormat('vi-VN').format(Math.round(n))
}

export function getRevenueTitle(repair) {
  return getRepairTitle(repair)
}

export function formatReturnDate(value) {
  if (!value) return '—'
  return dayjs(value).format('DD/MM/YYYY')
}
