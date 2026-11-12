import { TONE } from '../../theme'

/** Định dạng số liệu trang Cấu hình máy chủ (logic thuần). */

export const formatBytes = (bytes) => {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value < 1024) return `${Math.round(value)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = value / 1024
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  const digits = size >= 10 ? 1 : 2
  return `${size.toFixed(digits)} ${units[index]}`
}

export const formatPercent = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  if (n > 0 && n < 0.1) return '<0.1%'
  return `${n.toFixed(n >= 10 ? 0 : 1)}%`
}

export const formatCount = (value) => Number(value || 0).toLocaleString('vi-VN')

export const formatUptime = (seconds) => {
  const total = Number(seconds)
  if (!Number.isFinite(total) || total < 0) return '—'
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days} ngày ${hours} giờ`
  if (hours > 0) return `${hours} giờ ${minutes} phút`
  return `${minutes} phút`
}

/** Mức dùng tài nguyên → tông màu: ≥90% cần xử lý ngay, ≥75% cần chú ý. */
export const usageTone = (percent) => {
  const n = Number(percent)
  if (!Number.isFinite(n)) return 'neutral'
  if (n >= 90) return 'danger'
  if (n >= 75) return 'warning'
  return 'info'
}

export const usageColor = (percent) => TONE[usageTone(percent)].color

/** Phần trăm a / b (null khi b = 0). */
export const shareOf = (part, whole) => {
  const w = Number(whole) || 0
  return w > 0 ? ((Number(part) || 0) / w) * 100 : null
}
