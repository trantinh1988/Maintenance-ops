import { Button, Space, message } from 'antd'
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons'

export default function ConfigSecret({ value, revealed = false, onToggle }) {
  const secret = value || ''
  const copy = async (event) => {
    event?.stopPropagation?.()
    if (!secret) return
    try {
      await navigator.clipboard.writeText(secret)
      message.success('Đã chép mật khẩu')
    } catch {
      message.error('Không chép được mật khẩu')
    }
  }

  if (!secret) return '—'

  return (
    <Space size={0} onClick={(event) => event.stopPropagation()}>
      <span className="system-config-secret">{revealed ? secret : '••••••••'}</span>
      <Button
        type="text"
        size="small"
        icon={revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
        onClick={(event) => {
          event.stopPropagation()
          onToggle?.()
        }}
        aria-label={revealed ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
      />
      {revealed && (
        <Button type="text" size="small" icon={<CopyOutlined />} onClick={copy} aria-label="Chép mật khẩu" />
      )}
    </Space>
  )
}
