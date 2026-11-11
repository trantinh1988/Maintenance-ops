import { CheckCircleFilled, CloseCircleOutlined } from '@ant-design/icons'
import { TONE } from '../../theme'
import { passwordChecks } from '../../utils/passwordRules'

/** Danh sách luật mật khẩu, tích xanh khi đạt — cập nhật theo ô đang nhập. */
export default function PasswordRuleList({ value }) {
  return (
    <ul style={{ listStyle: 'none', margin: '0 0 12px', padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '2px 12px', fontSize: 13 }}>
      {passwordChecks(value).map((check) => (
        <li key={check.key} style={{ color: check.ok ? TONE.success.color : 'var(--app-text-secondary)' }}>
          {check.ok ? <CheckCircleFilled /> : <CloseCircleOutlined />} {check.label}
        </li>
      ))}
    </ul>
  )
}
