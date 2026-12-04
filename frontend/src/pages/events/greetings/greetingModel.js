// Logic thuần của tab Thiệp chúc mừng (nhãn, trạng thái, ngày giờ).
import dayjs from 'dayjs'

export const KIND_META = {
  birthday: { label: 'Sinh nhật', icon: '🎂' },
  anniversary: { label: 'Kỷ niệm năm làm việc', icon: '🏅' },
  welcome: { label: 'Chào mừng nhân viên mới', icon: '👋' },
  commend: { label: 'Tuyên dương', icon: '🏆' },
}

export const STATUS_META = {
  planned: { label: 'Sẽ gửi', tone: 'info' },
  scheduled: { label: 'Sẽ gửi', tone: 'info' },
  off: { label: 'Loại thiệp đang tắt', tone: 'neutral' },
  sending: { label: 'Đang gửi', tone: 'info' },
  sent: { label: 'Đã gửi', tone: 'success' },
  failed: { label: 'Lỗi', tone: 'danger' },
  skipped: { label: 'Bỏ qua', tone: 'neutral' },
}

export const CHANNEL_LABEL = { telegram: 'Telegram', zalo: 'Zalo' }

export const PLACEHOLDER_HELP = 'Chèn {ten} = họ tên, {ten_goi} = tên gọi, {so_nam} = số năm làm việc, {cong_ty} = tên công ty.'

export const fmtDay = (iso) => (iso ? dayjs(iso).format('DD/MM/YYYY') : '')
export const fmtSendAt = (iso) => (iso ? dayjs(iso).format('HH:mm · DD/MM') : '')

/** Thiệp còn sửa / bỏ qua / gửi ngay được (chưa gửi xong). */
export const isOpen = (item) => !['sent', 'sending'].includes(item.status)

export const kindLabel = (item) => {
  const meta = KIND_META[item.kind] || { label: item.kind, icon: '' }
  if (item.kind === 'anniversary' && item.years) return `${meta.icon} ${item.years} năm làm việc`
  return `${meta.icon} ${meta.label}`
}
