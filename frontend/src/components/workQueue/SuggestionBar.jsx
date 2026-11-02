import { Button } from 'antd'
import { BulbOutlined } from '@ant-design/icons'
import './workQueuePage.css'

/**
 * Thanh gợi ý (vd. gợi ý phân công). Giai đoạn sau mới có dữ liệu — mặc định ẩn (`visible={false}`).
 *   actions: [{ key, label, type?, onClick }]
 */
const SuggestionBar = ({ visible = false, title, text, actions = [] }) => {
  if (!visible) return null
  return (
    <div className="wqp-suggest">
      <span className="wqp-suggest-icon" aria-hidden="true"><BulbOutlined /></span>
      <div className="wqp-suggest-text">
        {title && <strong>{title} </strong>}
        {text}
      </div>
      {actions.map((a) => (
        <Button key={a.key} size="small" type={a.type || 'default'} onClick={a.onClick}>{a.label}</Button>
      ))}
    </div>
  )
}

export default SuggestionBar
