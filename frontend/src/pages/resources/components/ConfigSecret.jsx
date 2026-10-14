import { Button, message } from 'antd'
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons'
import { copyTextToClipboard } from '../copySystemConfig'

export default function ConfigSecret({ value, revealed = false, onToggle, compact = false }) {
  const secret = value || ''
  const copy = async (event) => {
    event?.stopPropagation?.()
    if (!secret) return
    try {
      await copyTextToClipboard(secret)
      message.success('Đã chép mật khẩu')
    } catch {
      message.error('Không chép được mật khẩu')
    }
  }

  if (!secret) return <span className="sc-muted">—</span>

  return (
    <span
      className={`system-config-secret-row${compact ? ' is-compact' : ''}`}
      onClick={(event) => event.stopPropagation()}
    >
      <span className="system-config-secret" title={revealed ? secret : undefined}>
        {revealed ? secret : (compact ? '••••' : '••••••••')}
      </span>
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
    </span>
  )
}
