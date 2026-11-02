import { createElement } from 'react'
import { Modal, message } from 'antd'

/** "host:port" hiển thị trong bảng / thẻ. */
export function endpointLabel(record) {
  const host = record?.host || ''
  if (!host) return ''
  if (record.port == null || record.port === '') return host
  return `${host}:${record.port}`
}

function line(label, value) {
  const text = value == null ? '' : String(value).trim()
  if (!text) return ''
  return `${label}: ${text}`
}

/** Nội dung chép một thiết bị. Mật khẩu không có trong danh sách — truyền vào sau khi lấy qua API `reveal/`. */
export function systemConfigCopyText(record, password = '') {
  const port = record?.port == null || record.port === '' ? '' : String(record.port)
  return [
    line('Thiết bị', record?.device_name),
    line('Công trình', record?.building_name),
    line('Hệ thống', record?.system_type_name),
    line('IP / Tên miền', record?.host),
    line('Port', port),
    line('Tên đăng nhập', record?.username),
    line('Mật khẩu', password),
    line('Ghi chú', record?.note),
  ].filter(Boolean).join('\n')
}

function copyWithSelection(text) {
  let copied = false
  const onCopy = (event) => {
    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
    copied = true
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '0'
  area.style.left = '0'
  area.style.width = '1px'
  area.style.height = '1px'
  area.style.padding = '0'
  area.style.border = 'none'
  area.style.outline = 'none'
  area.style.boxShadow = 'none'
  area.style.background = 'transparent'
  document.addEventListener('copy', onCopy)
  document.body.appendChild(area)
  area.focus()
  area.select()
  area.setSelectionRange(0, text.length)
  try {
    copied = document.execCommand('copy') || copied
  } catch {
    // Giữ kết quả từ sự kiện copy nếu trình duyệt đã chép được.
  } finally {
    document.removeEventListener('copy', onCopy)
    area.remove()
  }
  return copied
}

export function copyTextToClipboard(text) {
  if (copyWithSelection(text)) return Promise.resolve()
  window.focus()
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text)
  }
  return Promise.reject(new Error('copy failed'))
}

function openManualCopy(text) {
  Modal.info({
    title: 'Sao chép cấu hình',
    okText: 'Đóng',
    width: 520,
    content: createElement(
      'div',
      null,
      createElement(
        'div',
        { style: { marginBottom: 8 } },
        'Chọn nội dung bên dưới rồi nhấn Ctrl+C.',
      ),
      createElement('textarea', {
        className: 'sc-copy-fallback',
        readOnly: true,
        defaultValue: text,
        style: {
          width: '100%',
          minHeight: 160,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          fontSize: 13,
        },
      }),
    ),
  })
  window.setTimeout(() => {
    const area = document.querySelector('.sc-copy-fallback')
    if (!area) return
    area.focus()
    area.select()
  }, 30)
}

export async function copySystemConfig(record, password = '') {
  const text = systemConfigCopyText(record, password)
  if (!text) {
    message.warning('Không có nội dung để sao chép')
    return
  }
  try {
    await copyTextToClipboard(text)
    message.success('Đã sao chép cấu hình')
  } catch {
    openManualCopy(text)
  }
}
