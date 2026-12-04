/**
 * Kênh bot nhận tin của một người (backend services/messaging.channel_of): Telegram hoặc Zalo.
 * Dùng chung cho Sự kiện và Thông báo (cột «Đã gửi», hộp gửi, danh sách nhân sự).
 */
export const CHANNEL_LABEL = { telegram: 'Telegram', zalo: 'Zalo', manual: 'Gửi tay' }

export const channelLabel = (channel) => CHANNEL_LABEL[channel] || ''

/** Gửi qua bot (không phải gửi tay). */
export const isBotChannel = (channel) => channel === 'telegram' || channel === 'zalo'

/** «3 Telegram · 2 Zalo» — bỏ kênh 0 người. */
export const channelSplitText = (byChannel) => {
  if (!byChannel) return ''
  return ['telegram', 'zalo']
    .filter((k) => byChannel[k])
    .map((k) => `${byChannel[k]} ${CHANNEL_LABEL[k]}`)
    .join(' · ')
}
