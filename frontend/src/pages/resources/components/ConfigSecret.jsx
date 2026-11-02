import { Button, Tooltip, message } from 'antd'
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons'
import { copyTextToClipboard } from '../copySystemConfig'

/**
 * Ô mật khẩu thiết bị. Mật khẩu không tải sẵn trong danh sách: bấm con mắt mới gọi API `reveal/`
 * (có ghi log) — trang giữ giá trị trong `value` cho tới khi ẩn lại.
 */
export default function ConfigSecret({
  hasPassword = false,
  value = '',
  revealed = false,
  loading = false,
  onToggle,
  compact = false,
}) {
  if (!hasPassword) return <span className="sc-muted">—</span>

  const copy = async (event) => {
    event?.stopPropagation?.()
    if (!value) return
    try {
      await copyTextToClipboard(value)
      message.success('Đã chép mật khẩu')
    } catch {
      message.error('Không chép được mật khẩu')
    }
  }

  return (
    <span
      className={`sc-secret${compact ? ' is-compact' : ''}`}
      onClick={(event) => event.stopPropagation()}
    >
      <span className="sc-secret-value" title={revealed ? value : undefined}>
        {revealed ? value : (compact ? '••••' : '••••••••')}
      </span>
      <Tooltip title={revealed ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
        <Button
          type="text"
          size="small"
          loading={loading}
          icon={revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
          onClick={(event) => {
            event.stopPropagation()
            onToggle?.()
          }}
          aria-label={revealed ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        />
      </Tooltip>
      {revealed && value ? (
        <Tooltip title="Chép mật khẩu">
          <Button type="text" size="small" icon={<CopyOutlined />} onClick={copy} aria-label="Chép mật khẩu" />
        </Tooltip>
      ) : null}
    </span>
  )
}
