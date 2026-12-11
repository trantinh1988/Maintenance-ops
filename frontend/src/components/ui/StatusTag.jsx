import { Tag } from 'antd'
import { toneTagColor, workStatusTagColor } from '../../constants/statusTones'

/**
 * Thẻ trạng thái thống nhất toàn app.
 *   <StatusTag status="in_progress">Đang làm</StatusTag>   — màu theo trạng thái công việc
 *   <StatusTag tone="danger">Quá hạn</StatusTag>          — màu theo ý nghĩa
 */
const StatusTag = ({ status, tone, children, className, ...rest }) => {
  const color = tone ? toneTagColor(tone) : workStatusTagColor(status)
  return (
    <Tag bordered={false} color={color} className={className ? `ui-status-tag ${className}` : 'ui-status-tag'} {...rest}>
      {children}
    </Tag>
  )
}

export default StatusTag
