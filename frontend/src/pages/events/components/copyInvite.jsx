// Copy đoạn lời mời (chữ thường, có link riêng) để dán vào Zalo / email, rồi đánh dấu «Gửi tay».
import { Modal, message } from 'antd'
import { getApiErrorMessage } from '../../../utils/api'
import { eventApi } from '../eventApi'

export async function copyGuestInvite(guest, onMarked) {
  let text
  try {
    text = await eventApi.inviteText(guest.id)
  } catch (err) {
    message.error(getApiErrorMessage(err, 'Không lấy được lời mời'))
    return
  }
  const mark = async () => {
    try {
      await eventApi.markSent(guest.id)
      onMarked?.()
    } catch { /* đánh dấu lỗi không chặn việc copy */ }
  }
  try {
    await navigator.clipboard.writeText(text)
    message.success('Đã copy lời mời — dán vào Zalo / email. Đã đánh dấu «Gửi tay».')
    mark()
  } catch {
    // Trình duyệt chặn clipboard (http, iframe): hiện ô để copy tay
    Modal.confirm({
      title: 'Copy lời mời',
      width: 560,
      content: <textarea readOnly value={text} rows={10} style={{ width: '100%' }} onFocus={(e) => e.target.select()} autoFocus />,
      okText: 'Đã copy — đánh dấu gửi tay',
      cancelText: 'Đóng',
      onOk: mark,
    })
  }
}
