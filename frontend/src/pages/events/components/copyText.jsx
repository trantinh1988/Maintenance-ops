// Copy link thiệp: Clipboard API (https / localhost), không có thì ô chọn sẵn để người dùng tự copy.
import { Modal } from 'antd'

export async function copyText(text, message, label = 'link') {
  try {
    await navigator.clipboard.writeText(text)
    message.success(`Đã copy ${label}`)
  } catch {
    Modal.info({
      title: `Copy ${label}`,
      content: <input readOnly value={text} style={{ width: '100%' }} onFocus={(e) => e.target.select()} autoFocus />,
      okText: 'Đóng',
    })
  }
}
